import {
  SENSOR,
  providerOffer,
  installParams,
  PLAN,
  array,
  capabilities,
  isHost,
  permitted,
  report,
  ready,
  validPlan,
  dispatch,
  intervals,
} from "./policy.js?v=0.3.0b2";

const now = () => Date.now() / 1000;
const text = (v) => (["string", "number"].includes(typeof v) ? String(v).slice(0, 512) : "—");
function el(tag, cls = "", ...nodes) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const item of nodes) if (item != null) node.append(item instanceof Node ? item : text(item));
  return node;
}
const note = (v) => el("small", "", v);
const inventory = (k, v) =>
  k.startsWith("sensor.") && typeof v?.attributes?.patch_panel_machine === "string";
const body = (title, detail) => el("div", "", el("strong", "", title), note(detail));
const actions = (...buttons) => el("div", "actions", ...buttons);
const row = (...items) => el("div", "row", ...items);
function btn(label, click, cls = "", disabled = false) {
  const b = el("button", cls, label);
  b.disabled = disabled;
  b.onclick = click;
  return b;
}
function input(type, label, value, edit) {
  const i = el("input");
  i.type = type;
  if (type === "search") i.placeholder = label;
  i.setAttribute("aria-label", label);
  if (type === "checkbox") i.checked = value;
  else i.value = value;
  i.oninput = () => edit(type === "checkbox" ? i.checked : i.value);
  return i;
}
const fmt = (t) => (Number.isFinite(t) && t > 0 ? new Date(t * 1000).toLocaleString() : "Unknown");
const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const job = (k) =>
  k.startsWith("restart_")
    ? "Restart guest " + k.slice(8)
    : /^\d+$/.test(k)
      ? "Install packages on guest " + k
      : "Update " + k;
const limit = 60;
const machineFilters = {
  All: () => true,
  Packages: (g) => g.count > 0,
  Security: (g) => g.security > 0 || g.held_security > 0,
  Held: (g) => g.held_count > 0 || array(g.held).length > 0,
  Restarts: (g) => g.reboot === true,
};

class PatchPanel extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    const css = el("link");
    css.rel = "stylesheet";
    css.href = new URL("./panel.css?v=0.3.0b2", import.meta.url).href;
    this.main = el("main");
    this.dialog = el("dialog");
    root.append(css, this.main, this.dialog);
    this.query = "";
    this.machineFilter = "All";
    this.machineQuery = "";
    this.count = limit;
    this.dialog.onclose = () => {
      if (!this.dialog.open && this.batch?.phase === "review" && !this.sending && !this.waiting)
        this.send({ key: "cancel" });
      if (!this.dialog.open) this.dialog.replaceChildren();
      this.draw();
    };
    try {
      this.toggleAttribute("light", localStorage.getItem("patch-panel-theme") === "light");
    } catch {}
  }
  connectedCallback() {
    this.clock = setInterval(() => {
      if ((this.nativeJob || this.bridge || this.tab === "Inventory") && this.isConnected)
        this.draw();
    }, 30000);
    this.draw();
  }
  disconnectedCallback() {
    this.batch = null;
    clearInterval(this.clock);
    clearTimeout(this.timer);
    this.timer = null;
    this.dialog.close();
  }
  set panel(p) {
    this.controls = p?.config?.controls === true;
    this.demo = p?.config?.demo === true;
    const sources = p?.config?.sources;
    this.groups = {
      docker: new Set(array(sources?.docker)),
      linux: new Set(array(sources?.linux)),
      installs: new Set(array(sources?.installs)),
    };
    this.draw();
  }
  set hass(h) {
    const prev = this.h;
    const stamp = h.states[SENSOR]?.last_updated;
    const changed = this.reportStamp !== stamp;
    this.reportStamp = stamp;
    this.h = h;
    if (
      !prev ||
      changed ||
      prev.user !== h.user ||
      prev.entities !== h.entities ||
      prev.connected !== h.connected ||
      prev.states[SENSOR] !== h.states[SENSOR] ||
      prev.states["sensor.homelab_images"] !== h.states["sensor.homelab_images"]
    ) {
      this.draw();
      return;
    }
    if (prev.states === h.states || this.timer || !this.isConnected) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const current = this.h.states;
      if (
        Object.keys(current).some(
          (k) =>
            current[k] !== prev.states[k] &&
            (/^(update\.|sensor\.homelab_packages_|input_(button|text)\.lab_)/.test(k) ||
              inventory(k, current[k]) ||
              inventory(k, prev.states[k])),
        ) ||
        Object.keys(prev.states).some(
          (k) =>
            !current[k] &&
            (/^(update\.|sensor\.homelab_packages_)/.test(k) || inventory(k, prev.states[k])),
        )
      )
        this.draw();
    }, 500);
  }
  set narrow(value) {
    this.mobile = value;
    this.draw();
  }
  get bridge() {
    return this.h && report(this.h.states);
  }
  get enabled() {
    return (
      !this.nativeJob &&
      this.controls === true &&
      this.isConnected &&
      this.h?.user?.is_admin === true
    );
  }
  get open() {
    return !this.sending && ready(this.h, this.enabled, now());
  }
  change(t) {
    this.notice = "";
    this.tab = t;
    this.count = limit;
    this.query = "";
    this.main.scrollTop = 0;
    this.draw();
  }
  show(title, detail, ok, confirm, danger = false) {
    if (this.dialog.open) return;
    this.dialog.replaceChildren(
      el("h2", "", title),
      ...detail.map((s) => el("p", "", s)),
      actions(
        btn("Cancel", () => this.dialog.close()),
        btn(
          ok,
          () => {
            this.dialog.close();
            confirm();
          },
          danger ? "danger" : "primary",
        ),
      ),
    );
    this.dialog.setAttribute("aria-label", title);
    this.dialog.showModal();
  }
  restartList() {
    const a = this.bridge,
      at = now();
    const usable = (key) => {
      const helper = this.h.states["input_button.lab_patch_" + key];
      return helper && helper.state !== "unavailable";
    };
    if (!usable("confirm") || !usable("cancel") || !ready(this.h, this.enabled, at)) return [];
    return array(a.hosts)
      .filter(
        (g) =>
          isHost(g) &&
          g.reboot === true &&
          usable("restart_" + g.id) &&
          permitted(this.h, this.enabled, "restart_" + g.id, at),
      )
      .map(({ id, name, kind }) => ({ id, name, kind }));
  }
  startRestarts(list, checked) {
    if (
      this.batch ||
      this.waiting ||
      this.sending ||
      this.bridge?.pending ||
      !list?.length ||
      this.bridge?.checked !== checked ||
      JSON.stringify(list) !== JSON.stringify(this.restartList())
    ) {
      this.batchMessage = "Inventory changed. Review the restart list again.";
      this.draw();
      return;
    }
    this.batchMessage = "";
    this.batch = { list, index: 0 };
    this.selectRestart();
  }
  selectRestart() {
    const q = this.batch,
      a = this.bridge,
      g = q.list[q.index];
    if (
      !this.restartList().some((v) => v.id === g.id && v.kind === g.kind && v.name === g.name) ||
      a.pending ||
      this.waiting ||
      this.sending ||
      document.hidden
    ) {
      this.endRestarts();
      return;
    }
    q.key = "restart_" + g.id;
    q.checked = a.checked;
    q.previous = a.history?.[0]?.time || 0;
    q.phase = "select";
    this.send({ key: q.key });
  }
  endRestarts(done = false) {
    this.batch = null;
    this.batchMessage = done
      ? "All queued restarts verified."
      : "Restart queue stopped. Review the latest report and Activity.";
    if (this.dialog.open) this.dialog.close();
  }
  validRestart() {
    const q = this.batch,
      a = this.bridge,
      g = q.list[q.index],
      now = Date.now() / 1000;
    return (
      this.restartList().some((v) => v.id === g.id && v.kind === g.kind && v.name === g.name) &&
      a.checked === q.checked &&
      a.pending === q.key &&
      Number.isFinite(a.expires) &&
      a.expires > now &&
      a.expires <= now + 180 &&
      a.expires === q.expires
    );
  }
  trackRestarts() {
    const q = this.batch,
      a = this.bridge;
    if (!q) return;
    if (
      !(this.enabled && this.h.user?.is_owner === true) ||
      this.h.connected === false ||
      !a ||
      a.failed ||
      a.heartbeat < Date.now() / 1000 - 380
    )
      return this.endRestarts();
    if (this.sending || this.waiting) return;
    if (q.phase === "select") {
      q.expires = a.expires;
      q.phase = "review";
      if (!this.validRestart()) return this.endRestarts();
      this.showRestartStep(q);
    } else if (q.phase === "review") {
      if (!this.validRestart()) this.endRestarts();
    } else if (a.busy) {
      if (a.active !== q.key && a.active !== "refresh") return this.endRestarts();
      if (a.active === q.key) q.phase = "running";
    } else {
      const last = a.history?.[0],
        g = q.list[q.index];
      const rows = array(a.hosts).filter((v) => v?.id === g.id);
      if (
        q.phase !== "running" ||
        a.pending ||
        !(a.checked > q.checked) ||
        last?.job !== "Restart " + g.id ||
        last.code !== "OK" ||
        !Number.isSafeInteger(last.time) ||
        last.time <= q.previous ||
        last.time < q.checked ||
        last.time > a.checked ||
        rows.length !== 1 ||
        rows[0].name !== g.name ||
        rows[0].kind !== g.kind ||
        rows[0].status !== "running" ||
        rows[0].reboot !== false
      )
        return this.endRestarts();
      if (++q.index === q.list.length) return this.endRestarts(true);
      this.selectRestart();
    }
  }

  showRestartStep(q) {
    const g = q.list[q.index];
    this.show(
      "Restart " + g.name + " · " + g.id,
      [
        "Restart " +
          (q.index + 1) +
          " of " +
          q.list.length +
          ". Services on this guest will disconnect. Cancel stops the queue.",
      ],
      "Restart now",
      () => this.send({ key: q.key, checked: q.checked, expires: q.expires, confirm: true }),
      true,
    );
  }
  previewRestarts(list, hosts, checked) {
    const skipped = hosts.filter((g) => g.reboot === true && !list.some((v) => v.id === g.id));
    this.show(
      "Restart All",
      [
        "Confirm each restart separately. The next guest waits for health checks and a fresh report.",
        ...list.map((g, i) => i + 1 + ". " + g.name + " · " + g.id),
        ...skipped.map((g) => "Excluded · " + g.name + " · " + g.id),
      ],
      "Review first",
      () => this.startRestarts(list, checked),
    );
  }
  async send(request) {
    if (this.sending || this.waiting) return;
    if (this.batch) {
      if (request.key === "cancel") this.endRestarts();
      else if (request.confirm) {
        if (
          this.batch.phase !== "review" ||
          !this.validRestart() ||
          this.batch.key !== request.key
        ) {
          this.endRestarts();
          this.draw();
          return;
        }
        this.batch.phase = "confirmed";
      } else if (this.batch.phase !== "select" || this.batch.key !== request.key) return;
    }
    this.sending = true;
    this.message = "";
    try {
      const call = dispatch(this.h, this.enabled, request, now());
      this.draw();
      await call;
      this.message = "Request sent. Wait for the bridge to confirm.";
      this.waiting = request;
      this.until = now() + 35;
      if (request.key === "plan") this.draft = null;
    } catch (e) {
      if (this.batch) this.endRestarts();
      this.message = e.message || "Request failed. Check the bridge before retrying.";
    } finally {
      this.sending = false;
      this.draw();
    }
  }
  group(id) {
    for (const kind of ["docker", "linux"]) if (this.groups?.[kind].has(id)) return kind;
    const platform = this.h.entities?.[id]?.platform;
    if (
      ["dockhand", "monitor_docker", "portainer"].includes(platform) ||
      (platform === "mqtt" && /^update\.wud_/.test(id))
    )
      return "docker";
    return "";
  }
  offer(id) {
    return providerOffer(
      this.h,
      this.groups,
      id,
      this.isConnected && !this.nativeJob && !this.sending && !this.waiting && !this.batch,
    );
  }
  confirmInstall(offer) {
    const expires = now() + 120;
    this.show(
      "Install update?",
      [
        offer.id + " · " + offer.platform,
        offer.from + " → " + offer.to,
        offer.pin
          ? "Request this exact version."
          : "This provider installs its latest version, which may change.",
        offer.backup
          ? "A provider backup will be requested."
          : "No backup option. Verify your backup first.",
        "Check for service interruptions. Cancel if the provider might reboot the machine.",
      ],
      "Confirm install",
      () => this.install(offer, expires),
    );
  }
  async install(offer, expires) {
    if (now() >= expires || JSON.stringify(this.offer(offer.id)) !== JSON.stringify(offer)) {
      this.notice = "Update details or permissions changed. Review again.";
      this.draw();
      return;
    }
    const params = installParams(offer);
    this.notice = "";
    const job = (this.nativeJob = { ...offer, start: now() });
    this.draw();
    try {
      await this.h.callService("update", "install", params);
    } catch {
      if (this.nativeJob === job) {
        this.nativeJob = null;
        this.notice = "Unable to confirm installation. Check " + offer.id + " before retrying.";
      }
    }
    this.draw();
  }
  progress(area) {
    const job = this.nativeJob;
    if (job) {
      const state = this.h.states[job.id];
      if (
        state?.state === "off" &&
        !state.attributes.in_progress &&
        state.attributes.installed_version === job.to
      ) {
        this.notice = job.id + " updated to " + job.to;
        this.nativeJob = null;
      } else if (now() - job.start >= 900 && !state?.attributes.in_progress) {
        this.notice = "Installation unverified. Check " + job.id + " before retrying.";
        this.nativeJob = null;
      }
    }
    if (this.nativeJob || this.notice) {
      const status = el(
        "div",
        "hint",
        this.nativeJob ? "Waiting for " + job.id + " to report " + job.to : this.notice,
      );
      status.setAttribute("role", "status");
      area.append(status);
    }
  }
  providers(area, kind, native) {
    const states = this.h.states;
    let ids = native;
    if (kind) {
      const link = el("a", "setup", "Configure providers");
      link.href = this.demo
        ? "getting-started.html#docker-and-linux-providers"
        : "/config/integrations/integration/patch_panel";
      ids = native.filter((id) => this.group(id) === kind);
      area.append(
        row(
          body(
            kind === "docker" ? "Container updates" : "Linux updates",
            ids.length
              ? "From Home Assistant · " + ids.length + " connected"
              : "Choose update entities in Patch Panel settings.",
          ),
          link,
        ),
      );
      if (!ids.length) return;
    }
    const all = !!this.filters?.[kind];
    area.append(
      row(
        input("search", "Search updates", this.query, (v) => {
          this.query = v;
          this.count = limit;
          this.draw();
        }),
        btn(all ? "Available only" : "Show all", () => {
          (this.filters ??= {})[kind] = !all;
          this.count = limit;
          this.draw();
        }),
      ),
    );
    const list = el("section");
    const items = ids.filter(
      (id) =>
        (all ||
          states[id].state === "on" ||
          states[id].attributes.in_progress ||
          this.nativeJob?.id === id) &&
        (id + " " + text(states[id].attributes.friendly_name))
          .toLowerCase()
          .includes(this.query.toLowerCase()),
    );
    for (const id of items.slice(0, this.count)) {
      const state = states[id],
        d = state.attributes,
        offer = this.offer(id);
      const status = d.in_progress
        ? "Installing" +
          (Number.isFinite(d.update_percentage) ? " " + d.update_percentage + "%" : "")
        : this.nativeJob?.id === id
          ? "Verifying"
          : d.skipped_version
            ? "Skipped"
            : state.state === "on"
              ? "Available"
              : state.state === "off"
                ? "Current"
                : "Unavailable";
      list.append(
        row(
          body(
            d.friendly_name || id,
            status + " · " + text(d.installed_version) + " → " + text(d.latest_version),
          ),
          actions(
            btn("Review", () =>
              this.dispatchEvent(
                new CustomEvent("hass-more-info", {
                  detail: { entityId: id },
                  bubbles: true,
                  composed: true,
                }),
              ),
            ),
            offer ? btn("Install", () => this.confirmInstall(offer), "primary") : null,
          ),
        ),
      );
    }
    if (!items.length)
      list.append(
        el(
          "div",
          "empty",
          !native.length ? "No update entities discovered." : "No matching updates.",
        ),
      );
    area.append(list);
    if (items.length > this.count)
      area.append(
        btn("Show more", () => {
          this.count += limit;
          this.draw();
        }),
      );
    area.append(
      el(
        "p",
        "",
        "Review opens the provider’s update dialog. Check release notes and backups before installing.",
      ),
    );
  }
  draw() {
    if (!this.isConnected || !this.h) return;
    if (!this.h.user?.is_admin) {
      this.batch = null;
      this.dialog.close();
      this.dialog.replaceChildren();
      this.draft = null;
      this.main.replaceChildren(el("p", "", "Administrator access required."));
      return;
    }
    const a = this.bridge,
      states = this.h.states;
    const active = this.shadowRoot.activeElement;
    if (active?.type === "time" && this.open && !a?.pending) return;
    const position = this.main.scrollTop;
    const hosts = array(a?.hosts).filter(isHost);
    const pending = a?.pending;
    const paired = Object.entries(states)
      .filter(([k, v]) => inventory(k, v))
      .map(([, v]) => v.attributes);
    const view = (this.tab ||= hosts.length
      ? "Machines"
      : paired.length
        ? "Inventory"
        : "Home Assistant");
    const native = Object.keys(states).filter((k) => /^update\.[a-z0-9_]+$/.test(k));
    const updates = native.filter(
      (k) =>
        states[k].state === "on" &&
        !states[k].attributes.in_progress &&
        !states[k].attributes.skipped_version,
    );
    const area = el("article");
    const mode = this.hasAttribute("light") ? "Dark" : "Light";
    area.append(
      el(
        "header",
        "",
        el(
          "div",
          "",
          el("h1", "", "Patch Panel"),
          note(
            "Home Assistant" +
              (hosts.length ? " · " + hosts.length + " managed" : "") +
              (paired.length ? " · " + paired.length + " paired" : ""),
          ),
        ),
        actions(
          this.mobile
            ? btn("Menu", () =>
                this.dispatchEvent(
                  new CustomEvent("hass-toggle-menu", { bubbles: true, composed: true }),
                ),
              )
            : null,
          btn(mode, () => {
            this.toggleAttribute("light");
            try {
              localStorage.setItem("patch-panel-theme", mode.toLowerCase());
            } catch {}
            this.draw();
          }),
        ),
      ),
    );
    area.append(
      el(
        "div",
        "hero",
        el("div", "mark", "↑"),
        el(
          "div",
          "",
          el("h2", "", updates.length + " available in Home Assistant"),
          note(
            hosts.length
              ? text(states[SENSOR].state) +
                  " packages · " +
                  text(a.security) +
                  " security · " +
                  fmt(a.checked)
              : native.length + " update entities · Managed by their integrations",
          ),
        ),
      ),
    );
    const nav = el("nav");
    for (const t of [
      ...(hosts.length ? ["Machines"] : []),
      "Docker",
      ...(hosts.length ? ["Automatic Updates", "Activity"] : []),
      "Inventory",
      "Home Assistant",
    ])
      nav.append(btn(t, () => this.change(t), view === t ? "active" : ""));
    area.append(nav);
    this.progress(area);
    if (this.waiting) {
      const r = this.waiting;
      if (r.key === "plan" && a?.schedule?.plan?.v >= r.plan.v) {
        this.draft = null;
        this.message =
          JSON.stringify(a.schedule.plan) === JSON.stringify(r.plan)
            ? "Schedule saved."
            : "Settings changed. Check the current schedule.";
        this.waiting = null;
      } else if (
        a &&
        r.key !== "plan" &&
        (a?.busy ||
          (!r.confirm && pending === r.key) ||
          (["confirm", "cancel"].includes(r.confirm ? "confirm" : r.key) && !pending))
      ) {
        this.waiting = null;
        this.message = "";
      } else if (now() > this.until) {
        this.message = "No acknowledgement. Check Activity before retrying.";
        this.waiting = null;
      }
    }
    this.trackRestarts();
    if (this.batch) {
      const q = this.batch;
      area.append(
        row(
          body("Restart " + (q.index + 1) + " of " + q.list.length, q.list[q.index].name),
          btn("Stop queue", () => {
            if (this.bridge?.pending === q.key && this.open && !this.waiting)
              this.send({ key: "cancel" });
            else {
              this.endRestarts();
              this.draw();
            }
          }),
        ),
      );
    } else if (this.batchMessage)
      area.append(
        row(
          note(this.batchMessage),
          btn("Dismiss", () => {
            this.batchMessage = "";
            this.draw();
          }),
        ),
      );
    if (this.message) area.append(el("div", "hint", this.message));
    if (hosts.length) {
      if (!this.enabled || !this.h.user.is_owner)
        area.append(
          el(
            "p",
            "",
            "Viewing inventory. Bridge actions require owner access and Configure → Allow owner requests.",
          ),
        );
      else if (!this.open || a.failed)
        area.append(
          el(
            "div",
            "hint",
            a.busy ? text(a.message) : "Report delayed or unavailable. Check the bridge.",
          ),
        );
      if (pending && permitted(this.h, this.enabled, pending, now())) {
        const req = { key: pending, checked: a.checked, expires: a.expires, confirm: true };
        const restart = pending.startsWith("restart_");
        area.append(
          el(
            "div",
            "hint",
            body(job(pending), "Expires " + fmt(a.expires)),
            actions(
              btn("Cancel request", () => this.send({ key: "cancel" }), "", !!this.waiting),
              btn(
                "Review",
                () =>
                  this.show(
                    job(pending),
                    [
                      restart
                        ? "This will interrupt the guest and its services."
                        : "Verify backups. Services may restart and eligible tools may change.",
                      "This action affects one target.",
                    ],
                    restart ? "Restart now" : "Install now",
                    () => this.send(req),
                    true,
                  ),
                "primary",
                !!this.waiting || !this.open || a.expires <= now(),
              ),
            ),
          ),
        );
      } else if (pending && this.open)
        area.append(btn("Cancel pending request", () => this.send({ key: "cancel" })));
      if (!pending && this.open && a.schedule?.restart?.[1] > now())
        for (const id of array(a.schedule.reminders)) {
          const key = "restart_" + text(id);
          if (permitted(this.h, this.enabled, key, now()))
            area.append(
              el(
                "div",
                "hint",
                body("Restart required · " + id, "Reminder only"),
                this.action(key, "Select for restart"),
              ),
            );
        }
    }
    if (!hosts.length && ["Machines", "Activity", "Automatic Updates"].includes(view)) {
      if (this.dialog.open) this.dialog.close();
      const status = el(
        "div",
        "hint",
        "Machine report unavailable. Waiting for the bridge to reconnect.",
      );
      status.setAttribute("role", "status");
      area.append(status);
    }
    if (view === "Inventory") {
      const setup = el("a", "setup", "Configure pairing");
      setup.href = this.demo
        ? "getting-started.html#pair-a-linux-machine"
        : "/config/integrations/integration/patch_panel";
      area.append(row(body("Paired machines", "Read-only · Reports every five minutes"), setup));
      if (!paired.length)
        area.append(
          el(
            "section",
            "pad",
            el("strong", "", "Add your first Linux machine"),
            el(
              "p",
              "",
              "Open Configure, enter a machine name and use the five-minute invitation with the Patch Panel reporter. No Home Assistant token is needed.",
            ),
          ),
        );
      const grid = el("div", "inventory");
      for (const d of paired) {
        const pending = !d.reported,
          stale = d.stale || now() - d.reported >= 900 || this.h.connected === false;
        const known = !pending && !stale && Number.isSafeInteger(d.count);
        const state = pending
          ? "Waiting for first report"
          : stale
            ? "Report delayed"
            : d.manager === "unsupported"
              ? "Unsupported package manager"
              : !known
                ? "Check unavailable"
                : d.count === 0
                  ? "No updates in cache"
                  : d.count + " package update" + (d.count === 1 ? "" : "s");
        const section = el(
          "section",
          "pad",
          el("strong", "", d.patch_panel_machine),
          note(pending ? "Start the reporter on this machine" : fmt(d.reported)),
          el("h3", known ? "" : "delayed", state),
        );
        if (!pending && !stale) {
          section.append(note(text(d.os) + " · " + text(d.manager).toUpperCase()));
          if (known)
            section.append(
              note(
                d.security == null
                  ? "Security status unknown"
                  : text(d.security) + " from security repositories",
              ),
            );
          section.append(
            note(
              d.reboot === true
                ? "Restart required"
                : d.reboot === false
                  ? "No restart flag"
                  : "Restart status unknown",
            ),
          );
          const items = array(d.packages).slice(0, 50);
          if (known && items.length) {
            const details = el(
              "details",
              "",
              el("summary", "", "Packages · " + items.length + " of " + d.count),
              el("p", "", items.map(text).join(", ")),
            );
            this.inventoryOpen ??= new Set();
            details.open = this.inventoryOpen.has(d.patch_panel_machine);
            details.ontoggle = () => {
              if (details.isConnected)
                this.inventoryOpen[details.open ? "add" : "delete"](d.patch_panel_machine);
            };
            section.append(details);
          }
        }
        grid.append(section);
      }
      area.append(
        grid,
        el(
          "p",
          "",
          "Counts use cached package metadata. A recent report can still use an old package index. Pairing never enables installs or restarts.",
        ),
      );
      this.providers(area, "linux", native);
    } else if (view === "Home Assistant" || (!hosts.length && view !== "Docker")) {
      this.providers(area, "", native);
    } else if (view === "Machines") {
      area.append(
        row(
          body(
            "Package inventory",
            "Security counts come from repositories. Verify advisory details separately.",
          ),
          this.action("refresh", "Refresh"),
        ),
      );
      const list = this.restartList();
      if (list.length && !this.batch && !a.pending)
        area.append(
          row(
            body(
              "Restart required",
              list.length + " eligible across all machines · Confirm each restart",
            ),
            btn(
              "Restart All",
              () => this.previewRestarts(list, hosts, a.checked),
              "primary",
              !!this.waiting || this.sending,
            ),
          ),
        );
      const search = input("search", "Find machine by name or ID", this.machineQuery, (v) => {
        this.machineQuery = v;
        this.draw();
      });
      const filters = el("div", "machine-filters");
      filters.setAttribute("role", "group");
      filters.setAttribute("aria-label", "Filter machines");
      const query = this.machineQuery.trim().toLowerCase();
      const matches = hosts.filter((g) => (g.name + " " + g.id).toLowerCase().includes(query));
      for (const [name, include] of Object.entries(machineFilters)) {
        const selected = this.machineFilter === name;
        const button = btn(
          name + " · " + matches.filter(include).length,
          () => {
            this.machineFilter = name;
            this.draw();
            this.main
              .querySelector('.machine-filters [aria-pressed="true"]')
              .focus({ preventScroll: true });
          },
          selected ? "active" : "",
        );
        button.setAttribute("aria-pressed", String(selected));
        filters.append(button);
      }
      area.append(el("div", "machine-search", search, filters));
      const section = el("section");
      for (const g of matches.filter(machineFilters[this.machineFilter])) {
        const k = String(g.id),
          pkg = states["sensor.homelab_packages_" + k]?.attributes,
          held = array(g.held);
        const details = el("details");
        const desc =
          text(g.status) +
          " · " +
          text(g.count) +
          " packages · " +
          text(g.security) +
          " security" +
          (held.length ? " · " + text(g.held_count ?? held.length) + " held for review" : "") +
          (g.reboot ? " · Restart required" : "");
        details.append(el("summary", "", g.name + " · " + k, note(desc)));
        const box = el(
          "div",
          "pad",
          actions(this.action(k, "Update"), this.action("restart_" + k, "Restart")),
        );
        if (held.length)
          box.append(
            el("p", "", "Held by package policy · " + held.slice(0, 150).map(text).join(", ")),
            note(
              text(g.held_security ?? 0) + " held from security repositories. Review separately.",
            ),
          );
        if (pkg && pkg.checked === a.checked && g.count > 0)
          box.append(
            el(
              "p",
              "",
              array(pkg.packages).slice(0, 150).map(text).join(" · ") || "No reported packages.",
            ),
            el(
              "p",
              "",
              "Security · " +
                (array(pkg.security).slice(0, 150).map(text).join(", ") || "None reported"),
            ),
          );
        if (g.count === 0) box.append(note("No eligible OS packages."));
        details.open = this.expanded?.has(k) || false;
        details.firstElementChild.onclick = (event) => {
          event.preventDefault();
          details.open = !details.open;
          this.expanded ??= new Set();
          if (details.open) this.expanded.add(k);
          else this.expanded.delete(k);
        };
        details.append(box);
        section.append(details);
      }
      if (!section.childElementCount) {
        const empty = el("div", "empty", "No machines match these filters.");
        empty.setAttribute("role", "status");
        section.append(empty);
      }
      area.append(section);
      if (array(a.npm?.tools).length) {
        area.append(el("h3", "", "Command-line tools"));
        const tools = el("section");
        for (const tool of a.npm.tools.slice(0, 100))
          tools.append(
            row(body(text(tool?.[0]), text(tool?.[1]) + " → " + text(tool?.[2])), text(tool?.[3])),
          );
        area.append(tools);
      }
    } else if (view === "Docker") {
      this.providers(area, "docker", native);
      if (hosts.length || states["sensor.homelab_images"]) {
        const list = el("section");
        for (const item of array(states["sensor.homelab_images"]?.attributes.containers).slice(
          0,
          150,
        ))
          list.append(
            row(
              body(text(item?.[1]), "Guest " + text(item?.[0]) + " · " + text(item?.[2])),
              text(item?.[3]),
            ),
          );
        if (!list.childElementCount) list.append(el("div", "empty", "No image report."));
        area.append(
          actions(
            this.action("scrypted", "Update Scrypted"),
            this.action("immich", "Review Immich maintenance"),
          ),
          el("p", "", "Image availability depends on the connected bridge."),
          list,
        );
      }
    } else if (view === "Activity") {
      const list = el(
        "section",
        row(body("Bridge status", text(a.message) + " · " + fmt(a.heartbeat))),
      );
      for (const item of array(a.history).slice(0, 30))
        list.append(row(body(text(item?.job), text(item?.status)), note(fmt(item?.time))));
      area.append(list);
    } else this.schedule(area, a, hosts);
    this.main.replaceChildren(area);
    this.main.scrollTop = position;
    if (active?.type === "search") {
      const field = area.querySelector("input[type=search]");
      field?.focus({ preventScroll: true });
      field?.setSelectionRange(active.selectionStart, active.selectionEnd);
    }
  }
  action(key, label) {
    if (!permitted(this.h, this.enabled, key, now())) return null;
    return btn(
      label,
      () => this.send({ key }),
      "",
      Boolean(this.sending || this.waiting || this.bridge.pending),
    );
  }
  schedule(area, a, hosts) {
    const states = this.h.states,
      data = a.schedule,
      p = data?.plan;
    if (!states[PLAN] || states[PLAN].state === "unavailable" || !validPlan(p, states, hosts)) {
      area.append(
        el(
          "p",
          "",
          "A compatible schedule and matching target helpers are required. Check the bridge configuration.",
        ),
      );
      return;
    }
    const d = (this.draft ??= structuredClone(p));
    const changed = p.v !== d.v;
    area.append(
      el("h3", "", "Automatic Updates · Eastern time"),
      el(
        "div",
        "hint",
        body(
          data.held
            ? "Automatic installs paused"
            : p.u[0]
              ? "Automatic installs on"
              : "Automatic installs off",
          data.last || "New schedules start at the next window.",
        ),
        note(data.notice || ""),
      ),
    );
    if (changed)
      area.append(el("p", "", "Settings changed elsewhere. Discard this draft to continue."));
    const field = el("fieldset");
    field.disabled = !!(!this.open || a.pending || this.waiting || changed);
    const select = el("select");
    select.setAttribute("aria-label", "Check interval");
    for (const c of intervals) select.add(new Option(c ? "Every " + c + " h" : "Off", String(c)));
    select.value = String(d.c);
    select.onchange = () => {
      d.c = Number(select.value);
    };
    field.append(
      el(
        "section",
        "",
        row(body("Check for updates", "Package inventory and image reports"), select),
      ),
    );
    for (const kind of ["u", "r"]) {
      const restart = kind === "r",
        title = restart ? "Restart reminders" : "Automatic installs",
        spec = d[kind];
      const section = el(
        "section",
        "",
        row(
          body(
            title,
            restart
              ? "Every reboot requires manual confirmation."
              : "OS packages and eligible tools. Services may restart.",
          ),
          input("checkbox", title, spec[0], (v) => {
            spec[0] = v;
            this.draw();
          }),
        ),
      );
      if (spec[0]) {
        const days = el("div", "line"),
          targets = el("div", "line");
        names.forEach((name, n) => {
          const day = String(n + 1);
          days.append(
            el(
              "label",
              "",
              input("checkbox", title + " " + name, spec[1].includes(day), (v) => {
                spec[1] = v ? [...spec[1], day].sort().join("") : spec[1].replace(day, "");
              }),
              name,
            ),
          );
        });
        for (const id of capabilities(states, hosts, restart)) {
          const label = hosts.find((g) => String(g.id) === id).name + " · " + id;
          targets.append(
            el(
              "label",
              "",
              input("checkbox", title + " " + id, spec[4].includes(id), (v) => {
                spec[4] = v ? [...spec[4], id] : spec[4].filter((k) => k !== id);
              }),
              label,
            ),
          );
        }
        section.append(
          el(
            "div",
            "pad",
            days,
            el(
              "div",
              "line",
              ...["Start", "End"].map((label, i) =>
                el(
                  "label",
                  "",
                  label,
                  input("time", title + " " + label, spec[i + 2], (v) => {
                    spec[i + 2] = v;
                  }),
                ),
              ),
            ),
            note(
              "An earlier end time means the following day. Running jobs can finish after closing.",
            ),
            targets,
          ),
        );
      }
      field.append(el("h3", "", restart ? "Restart window" : "Installation window"), section);
    }
    field.append(
      el(
        "p",
        "",
        "Only running guests are eligible. Docker, host and Home Assistant updates stay manual. Verify your backups first.",
      ),
    );
    const review = btn(
      "Review changes",
      () => {
        const plan = structuredClone(d);
        plan.v++;
        if (!validPlan(plan, states, hosts)) {
          this.message =
            "Select a day, different start and end times and at least one machine per enabled window.";
          this.draw();
          this.main.scrollTop = 0;
          return;
        }
        const describe = ([on, days, start, end, ids]) =>
          on
            ? [...days].map((i) => names[Number(i) - 1]).join(", ") +
              " · " +
              start +
              " – " +
              end +
              (end < start ? " next day" : "") +
              " · " +
              ids
                .map((id) => hosts.find((g) => String(g.id) === id).name + " (" + id + ")")
                .join(", ")
            : "Off";
        this.show(
          "Save schedule?",
          [
            "Eastern time · " + (plan.c ? "Check every " + plan.c + " h" : "Checks off"),
            "Automatic installs · " + describe(plan.u),
            "Restart reminders · " + describe(plan.r),
            plan.u[0]
              ? "Selected machines may install packages without further approval. Every reboot still needs confirmation."
              : "Every reboot needs confirmation.",
          ],
          plan.u[0] ? "Enable schedule" : "Save schedule",
          () => this.send({ key: "plan", plan }),
          plan.u[0],
        );
      },
      "primary",
    );
    field.append(review);
    area.append(
      field,
      el("p", ""),
      btn("Discard draft", () => {
        this.draft = null;
        this.message = "";
        this.draw();
      }),
    );
  }
}
if (!customElements.get("ha-patch-panel")) customElements.define("ha-patch-panel", PatchPanel);

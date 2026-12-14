import {
  SENSOR,
  PLAN,
  array,
  capabilities,
  isHost,
  permitted,
  ready,
  validPlan,
  dispatch,
  intervals,
} from "./policy.js?v=0.1.0b1";

const now = () => Date.now() / 1000;
const text = (v) => (["string", "number"].includes(typeof v) ? String(v).slice(0, 512) : "—");
function el(tag, cls = "", ...nodes) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const item of nodes) if (item != null) node.append(item instanceof Node ? item : text(item));
  return node;
}
const note = (v) => el("small", "", v);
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

class PatchPanel extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    const css = el("link");
    css.rel = "stylesheet";
    css.href = new URL("./panel.css?v=0.1.0b1", import.meta.url).href;
    this.main = el("main");
    this.dialog = el("dialog");
    root.append(css, this.main, this.dialog);
    this.query = "";
    this.count = limit;
    this.dialog.onclose = () => {
      if (!this.dialog.open) this.dialog.replaceChildren();
      this.draw();
    };
    try {
      this.toggleAttribute("light", localStorage.getItem("patch-panel-theme") === "light");
    } catch {}
  }
  connectedCallback() {
    this.clock = setInterval(() => {
      if (this.bridge && this.isConnected) this.draw();
    }, 30000);
    this.draw();
  }
  disconnectedCallback() {
    clearInterval(this.clock);
    clearTimeout(this.timer);
    this.timer = null;
    this.dialog.close();
  }
  set panel(p) {
    this.controls = p?.config?.controls === true;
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
            /^(update\.|sensor\.homelab_packages_|input_(button|text)\.lab_)/.test(k) &&
            current[k] !== prev.states[k],
        ) ||
        Object.keys(prev.states).some(
          (k) => /^(update\.|sensor\.homelab_packages_)/.test(k) && !current[k],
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
    return this.h?.states[SENSOR]?.attributes;
  }
  get enabled() {
    return this.controls === true && this.isConnected && this.h?.user?.is_admin === true;
  }
  get open() {
    return !this.sending && ready(this.h, this.enabled, now());
  }
  change(t) {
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
  async send(request) {
    if (this.sending || this.waiting) return;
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
      this.message = e.message || "Request failed. Check the bridge before retrying.";
    } finally {
      this.sending = false;
      this.draw();
    }
  }
  draw() {
    if (!this.isConnected || !this.h) return;
    if (!this.h.user?.is_admin) {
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
    const view = (this.tab ||= hosts.length ? "Machines" : "Home Assistant");
    const native = Object.keys(states).filter((k) => /^update\.[a-z0-9_]+$/.test(k));
    const updates = native.filter((k) => states[k].state === "on");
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
          note("Home Assistant" + (hosts.length ? " · " + hosts.length + " machines" : "")),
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
      ...(hosts.length ? ["Machines", "Docker", "Automatic Updates", "Activity"] : []),
      "Home Assistant",
    ])
      nav.append(btn(t, () => this.change(t), view === t ? "active" : ""));
    if (hosts.length) area.append(nav);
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
    if (!hosts.length || view === "Home Assistant") {
      area.append(
        row(
          input("search", "Search updates", this.query, (v) => {
            this.query = v;
            this.count = limit;
            this.draw();
          }),
          btn(this.all ? "Available only" : "Show all", () => {
            this.all = !this.all;
            this.count = limit;
            this.draw();
          }),
        ),
      );
      const list = el("section");
      const items = (this.all ? native : updates).filter((k) =>
        (k + " " + text(states[k].attributes.friendly_name))
          .toLowerCase()
          .includes(this.query.toLowerCase()),
      );
      for (const id of items.slice(0, this.count)) {
        const state = states[id],
          d = state.attributes;
        const status =
          state.state === "on"
            ? "Available"
            : state.state === "off"
              ? "Current or skipped"
              : "Unavailable";
        list.append(
          row(
            body(
              d.friendly_name || id,
              status + " · " + text(d.installed_version) + " → " + text(d.latest_version),
            ),
            btn("Review", () =>
              this.dispatchEvent(
                new CustomEvent("hass-more-info", {
                  detail: { entityId: id },
                  bubbles: true,
                  composed: true,
                }),
              ),
            ),
          ),
        );
      }
      if (!items.length)
        list.append(
          el("div", "empty", !native.length ? "No update entities discovered." : "No matching updates."),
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
      const section = el("section");
      for (const g of hosts) {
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
            note(text(g.held_security ?? 0) + " held from security repositories. Review separately."),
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
      const list = el("section");
      for (const item of array(states["sensor.homelab_images"]?.attributes.containers).slice(0, 150))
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
    } else if (view === "Activity") {
      const list = el("section", row(body("Bridge status", text(a.message) + " · " + fmt(a.heartbeat))));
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
    if (!states[PLAN] || !validPlan(p, states, hosts)) {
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
    if (changed) area.append(el("p", "", "Settings changed elsewhere. Discard this draft to continue."));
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
      el("section", "", row(body("Check for updates", "Package inventory and image reports"), select)),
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
            note("An earlier end time means the following day. Running jobs can finish after closing."),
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
              ids.map((id) => hosts.find((g) => String(g.id) === id).name + " (" + id + ")").join(", ")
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

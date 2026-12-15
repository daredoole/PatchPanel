import {
  SENSOR,
  providerOffer,
  installParams,
  PLAN,
  array,
  capabilities,
  isHost,
  permitted,
  orderRollout,
  rolloutBlock,
  protectedTarget,
  report,
  ready,
  validPlan,
  advancedSchedule,
  validBlackouts,
  schedulePreview,
  dispatch,
  intervals,
} from "./policy.js?v=1.0.0b3";

const impacts = ["Low impact", "Standard", "Critical"];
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
const alerts = ["Off", "Failures only", "Failures and summaries"];
const isoDay = (n) => (n ? String(n).replace(/^(....)(..)(..)$/, "$1-$2-$3") : "");
const spans = (b) =>
  b.map(([a, z]) => (a === z ? isoDay(a) : isoDay(a) + " – " + isoDay(z))).join(", ") || "None";
function maintenanceSummary(area, data) {
  const m = data?.digest;
  if (!m) return;
  area.append(
    el("h3", "", "Maintenance · " + (m.done ? "Last window" : "In progress")),
    el(
      "section",
      "",
      row(
        body(
          fmt(m.start) + " – " + fmt(m.end),
          text(m.checked) +
            " of " +
            text(m.selected) +
            " checked · " +
            text(m.updated) +
            " updated · " +
            text(m.blocked) +
            " blocked",
        ),
      ),
      row(
        body(
          text(m.failures) + " failed · " + text(m.restarts) + " pending restart",
          data.delivery || "Every restart needs confirmation.",
        ),
      ),
    ),
  );
}
function calendarControls(field, d, draw) {
  const group = el(
    "section",
    "",
    row(
      body(
        "Blackout dates",
        "Skip entire install and reminder windows touching these dates. Both dates count. Inventory checks continue.",
      ),
      btn(
        "Add blackout",
        () => {
          d.b.push([0, 0]);
          draw();
        },
        "",
        d.b.length >= 2,
      ),
    ),
  );
  d.b.forEach((pair, i) => {
    group.append(
      el(
        "div",
        "pad line",
        ...["Start", "End"].map((label, j) => {
          const date = input("date", "Blackout " + (i + 1) + " " + label, isoDay(pair[j]), (v) => {
            pair[j] = Number(v.replaceAll("-", ""));
          });
          date.min = "2000-01-01";
          date.max = "2099-12-31";
          return el("label", "", label, date);
        }),
        btn("Remove range " + (i + 1), () => {
          d.b.splice(i, 1);
          draw();
        }),
      ),
    );
  });
  const mode = el("select");
  mode.setAttribute("aria-label", "Maintenance notifications");
  alerts.forEach((label, i) => mode.add(new Option(label, String(i))));
  mode.value = String(d.n);
  mode.onchange = () => {
    d.n = Number(mode.value);
  };
  group.append(
    row(
      body(
        "Maintenance notifications",
        "Counts only in Home Assistant notifications. Other users may see them.",
      ),
      mode,
    ),
  );
  field.append(el("h3", "", "Exceptions & notifications"), group);
}
function preview(plan) {
  const lines = ["Blackouts · " + spans(plan.b), "Notifications · " + alerts[plan.n]];
  const format = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  for (const [label, spec] of [
    ["Installs", plan.u],
    ["Reminders", plan.r],
  ]) {
    if (spec[0])
      lines.push(
        label + " · Next windows in " + format.resolvedOptions().timeZone,
        ...schedulePreview(spec, plan.b, now()).map(([a, b]) =>
          format.formatRange(a * 1000, b * 1000),
        ),
      );
  }
  return lines;
}
function safetyDetails(g) {
  const s = g.safety;
  const issues = [];
  if (s?.connected !== true) issues.push("Connection unverified");
  if (s?.dependencies !== true) issues.push("Check package dependencies");
  if (s?.services !== true) issues.push("Check system services");
  if (s?.containers !== true) issues.push("Check containers");
  const space = Number.isInteger(s?.free_pct) ? text(s.free_pct) + "% free" : "Space unknown";
  return el(
    "div",
    "pad",
    body("Recovery point", s?.backup_at ? fmt(s.backup_at) : "No recent backup confirmed"),
    body(
      "Preflight · " + space,
      issues.join(" · ") || "Connected · Dependencies, services and containers passed",
    ),
    note(
      "Installs require 15% free space and a backup less than 24 hours old. The bridge checks again before installing.",
    ),
  );
}
function protectionSummary(a, hosts) {
  const targets = hosts.filter((g) => g.status === "running" && g.id && g.policy === "apply");
  const passed = targets.filter((g) => protectedTarget(a, String(g.id), now())).length;
  return row(
    tile("shield"),
    body(
      "Safety & recovery",
      a.protection?.v !== 1
        ? "Unknown protection policy · Installs blocked"
        : a.protection.online !== true
          ? "Backup storage offline · Manual and scheduled installs blocked"
          : passed +
            " of " +
            targets.length +
            " passed preflight · Backups required within 24 hours",
    ),
  );
}
function activityEntry(item) {
  const meta = [fmt(item?.time)];
  if (Number.isSafeInteger(item?.duration)) meta.push(text(item.duration) + "s");
  if (item?.backup_at) meta.push("Backup " + fmt(item.backup_at));
  const recovery = {
    BLOCKED:
      "No install started. Check the guest’s recovery point, disk and services in Machines. Refresh after fixing the issue.",
    RESTORED:
      "The previous image was restored. Verify the application and its data before scheduling another update.",
    EXPIRED: "No automatic install started. Check the maintenance window and refresh inventory.",
    RECOVERY:
      "Image recovery failed. Keep automatic installs paused. Check the application log and verify a backup before a manual restore.",
    INTERRUPTED:
      "The bridge stopped mid-job. Check the guest and its logs before retrying. A change may have completed.",
    PENDING: "Review pending configuration changes before trying again.",
  };
  const box = el("div", "", body(text(item?.job), text(item?.status)), note(meta.join(" · ")));
  if (item?.code && item.code !== "OK")
    box.append(
      el(
        "p",
        "warn",
        Object.hasOwn(recovery, item.code)
          ? recovery[item.code]
          : "Check the guest’s services and update log. Verify the last good backup before restoring manually. Refresh before retrying.",
      ),
    );
  return row(box);
}
const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const job = (k) =>
  k.startsWith("restart_")
    ? "Restart guest " + k.slice(8)
    : /^\d+$/.test(k)
      ? "Install packages on guest " + k
      : "Update " + k;
const limit = 60;
const pages = {
  Machines: ["server", "Software Updates"],
  "Automatic Updates": ["clock", "Automatic Updates", "Schedule"],
  Docker: ["docker", "Docker"],
  "Home Assistant": ["home", "Home Assistant", "Home"],
  Security: ["shield", "Security"],
  Tools: ["terminal", "Tools"],
  Inventory: ["box", "Inventory"],
  Activity: ["activity", "Activity"],
  Setup: ["shield", "Setup"],
};
const icon = (name) => {
  const i = el("span", "glyph " + name);
  i.setAttribute("aria-hidden", "true");
  return i;
};
const tile = (name) => el("span", "tile " + name, icon(name));
const link = (label, path) => {
  const a = el("a", "setup", label);
  a.href = path;
  return a;
};
const machineID = (g) =>
  !g.id ? "Host" : (g.kind === "lxc" ? "CT " : g.kind === "qemu" ? "VM " : "Guest ") + g.id;
const imageChange = (item) => item[3] === "tag changed" || text(item[3]).startsWith("release ");
const held = (g) => (Number.isSafeInteger(g.held_count) ? g.held_count : array(g.held).length);
const networkScore = "sensor.unifi_security_score";
const threats = "sensor.unifi_threats_24h";
const machineFilters = {
  All: () => true,
  Offline: (g) => g.status !== "running",
  Packages: (g) => g.count > 0,
  Security: (g) => g.security > 0 || g.held_security > 0,
  Held: (g) => g.held_count > 0 || array(g.held).length > 0,
  Restarts: (g) => g.reboot === true,
};

// Keep the active search box and its ancestors mounted. Replacing the box
// interrupts IME composition and makes screen readers repeat its label.
function refreshSearch(field, area) {
  let next = area.querySelector('input[type="search"]');
  if (
    !next ||
    next.getAttribute("aria-label") !== field.getAttribute("aria-label") ||
    next.value !== field.value
  )
    return false;
  const path = [];
  for (let prior = field; next !== area; prior = prior.parentElement, next = next.parentElement) {
    const a = prior.parentElement,
      b = next.parentElement;
    if (!a || a.tagName !== b.tagName || a.className !== b.className || a.lang !== b.lang)
      return false;
    path.push([prior, next]);
  }
  for (const [prior, fresh] of path) {
    while (prior.previousSibling) prior.previousSibling.remove();
    while (prior.nextSibling) prior.nextSibling.remove();
    while (fresh.previousSibling) prior.parentNode.prepend(fresh.previousSibling);
    while (fresh.nextSibling) prior.parentNode.append(fresh.nextSibling);
  }
  return true;
}
class PatchPanel extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    const css = el("link");
    css.rel = "stylesheet";
    css.href = new URL("./panel.css?v=1.0.0b3", import.meta.url).href;
    this.main = el("main");
    this.dialog = el("dialog");
    this.nav = el("nav");
    this.nav.setAttribute("aria-label", "Patch Panel");
    this.live = el("div", "visually-hidden");
    this.live.setAttribute("role", "status");
    this.live.setAttribute("aria-live", "polite");
    this.live.setAttribute("aria-atomic", "true");
    root.append(css, this.nav, this.main, this.dialog, this.live);
    this.query = "";
    this.machineFilter = "All";
    this.machineQuery = "";
    this.count = limit;
    this.dialog.onclose = () => {
      if (!this.dialog.open) this.reviewingCore = false;
      if (!this.dialog.open && this.batch?.phase === "review" && !this.sending && !this.waiting)
        this.send({ key: "cancel" });
      if (!this.dialog.open) this.dialog.replaceChildren();
      this.draw();
      if (!this.dialog.open && this.returnInstall) {
        const target = this.returnInstall;
        this.returnInstall = null;
        const button = [...this.main.querySelectorAll("button[data-install]")].find(
          (b) => b.dataset.install === target.id && b.getAttribute("aria-label") === target.label,
        );
        (button || this.main.querySelector("h1"))?.focus({ preventScroll: true });
      }
    };
    try {
      this.toggleAttribute("light", localStorage.getItem("patch-panel-theme") === "light");
    } catch {}
  }
  connectedCallback() {
    this.clock = setInterval(() => {
      if (
        (this.nativeJob || this.bridge || ["Inventory", "Setup"].includes(this.tab)) &&
        this.isConnected
      )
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
    const owner =
      h.connected === true && h.user?.is_admin === true && h.user.is_owner === true
        ? h.user.id
        : null;
    const sessionChanged = this.sessionOwner !== owner;
    this.sessionOwner = owner;
    if (prev && sessionChanged) {
      this.returnInstall = null;
      this.batch = null;
      this.draft = null;
      this.dialog.close();
      this.dialog.replaceChildren();
      this.reviewingCore = false;
    }
    if (
      !prev ||
      sessionChanged ||
      changed ||
      prev.user !== h.user ||
      prev.language !== h.language ||
      prev.entities !== h.entities ||
      prev.panels !== h.panels ||
      prev.states["sensor.patch_panel_guard"] !== h.states["sensor.patch_panel_guard"] ||
      prev.connected !== h.connected ||
      prev.states[networkScore] !== h.states[networkScore] ||
      prev.states[threats] !== h.states[threats] ||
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
    this.planning = false;
    this.notice = "";
    if (t === "Setup") {
      this.previous = this.tab;
      this.sourceQuery = "";
      this.sourcePage = 0;
    }
    this.tab = t;
    this.focusTitle = true;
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
  fleetMembers() {
    const key = "patch-panel-fleet-v1-" + (this.demo ? "demo" : this.h.user.id);
    if (this.fleetKey !== key) {
      this.fleetKey = key;
      this.fleetSelection = new Set();
      this.canary = "";
      this.fleetFilter = "";
      this.profiles = new Map();
      this.fleetNotice = "";
      try {
        const saved = JSON.parse(localStorage.getItem(key) || "[]");
        if (!Array.isArray(saved) || saved.length > 256) throw Error();
        for (const entry of saved) {
          if (
            typeof entry.ref !== "string" ||
            typeof entry.service !== "string" ||
            !entry.service.trim() ||
            entry.service.length > 48 ||
            ![0, 1, 2].includes(entry.rank) ||
            !Array.isArray(entry.needs) ||
            entry.needs.length > 256 ||
            !entry.needs.every((k) => typeof k === "string")
          )
            throw Error();
          this.profiles.set(entry.ref, entry);
        }
      } catch {
        this.fleetNotice = "Could not read saved services. Check the dependencies in this browser.";
      }
    }
    return array(this.bridge?.hosts)
      .filter((g) => isHost(g) && g.id > 0)
      .map((g) => {
        const ref = JSON.stringify([g.id, g.name, g.kind || ""]);
        const saved = this.profiles.get(ref);
        return {
          ...g,
          ref,
          service:
            saved?.service ||
            (g.kind === "lxc" ? "Containers" : g.kind === "qemu" ? "Virtual machines" : "Guests"),
          rank: saved?.rank ?? 1,
          needs: saved?.needs || [],
        };
      });
  }
  editService(g, members) {
    const label = input("text", "Service group", g.service, () => {});
    label.maxLength = 48;
    const impact = el("select");
    impact.setAttribute("aria-label", "Service impact");
    for (const name of impacts) impact.append(el("option", "", name));
    impact.selectedIndex = g.rank;
    const needs = new Set(g.needs);
    const options = el("div", "fleet-options");
    for (const other of members.filter((item) => item.id !== g.id)) {
      options.append(
        el(
          "label",
          "",
          input("checkbox", "Requires " + other.name, needs.has(other.ref), (checked) => {
            if (checked) needs.add(other.ref);
            else needs.delete(other.ref);
          }),
          other.name + " · " + other.id,
        ),
      );
    }
    for (const ref of g.needs.filter((k) => !members.some((x) => x.ref === k))) {
      options.append(
        el(
          "label",
          "warn",
          input("checkbox", "Missing dependency", true, (on) =>
            on ? needs.add(ref) : needs.delete(ref),
          ),
          "Missing dependency · Uncheck to remove",
        ),
      );
    }
    const save = btn(
      "Save service",
      () => {
        if (!label.value.trim()) {
          label.focus();
          return;
        }
        const entry = {
          ref: g.ref,
          service: label.value.trim(),
          rank: impact.selectedIndex,
          needs: [...needs],
        };
        this.profiles.set(g.ref, entry);
        this.fleetFilter = "";
        try {
          localStorage.setItem(this.fleetKey, JSON.stringify([...this.profiles.values()]));
          this.fleetNotice = "Service saved in this browser.";
        } catch {
          this.fleetNotice = "Storage unavailable. Changes last only while this panel is open.";
        }
        this.dialog.close();
      },
      "primary",
    );
    this.dialog.replaceChildren(
      el("h2", "", g.name + " · " + g.id),
      el(
        "div",
        "fleet-fields",
        el("label", "", "Service group", label),
        el("label", "", "Impact", impact),
      ),
      el("h3", "", "Depends on"),
      options,
      note("Dependencies are checked before this guest. Names and rules stay in this browser."),
      actions(
        btn("Cancel", () => this.dialog.close()),
        save,
      ),
    );
    this.dialog.setAttribute("aria-label", "Edit service");
    this.dialog.showModal();
  }
  planFleet(completed = 0) {
    const { targets, prerequisites, downstream } = orderRollout(
      this.fleetMembers(),
      this.fleetSelection,
      this.canary,
    );
    const list = targets.map((g, i) => ({
      ...g,
      block: rolloutBlock(this.h, this.enabled, g, now(), i < completed ? "verified" : "target"),
    }));
    const required = prerequisites.map((g) => ({
      ...g,
      block: rolloutBlock(this.h, this.enabled, g, now(), "dependency"),
    }));
    const stamp = JSON.stringify(
      [list, required, downstream].map((set) =>
        set.map((g) => [g.ref, g.service, g.rank, g.needs]),
      ),
    );
    return {
      list,
      required,
      downstream,
      stamp,
      blocked: [...list, ...required].some((g) => g.block),
    };
  }
  validFleet(q, completed = q.index) {
    try {
      const plan = this.planFleet(completed);
      return (
        !document.hidden &&
        !plan.blocked &&
        plan.stamp === q.stamp &&
        plan.list.slice(completed).every((g, i) => g.count === q.list[i + completed].count)
      );
    } catch {
      return false;
    }
  }
  previewFleet(plan, checked) {
    const { list, stamp, required, downstream } = plan;
    this.show(
      "Review rollout",
      [
        "Confirm each install separately. After the canary, check the service before approving the next guest.",
        ...list.map(
          (g, i) =>
            (i ? "Step " + (i + 1) : "Canary") +
            " · " +
            g.name +
            " · " +
            g.id +
            " · " +
            g.service +
            " · " +
            g.count +
            " packages",
        ),
        ...required.map((g) => "Dependency only · " + g.name),
        ...downstream.map((g) => "May be interrupted · " + g.name + " · " + g.service),
        "A failure, changed report or pending restart stops the rollout. No automatic reboots.",
      ],
      "Review canary",
      () => {
        const q = { fleet: true, list, index: 0, stamp };
        if (
          this.batch ||
          this.sending ||
          this.waiting ||
          this.bridge?.pending ||
          this.bridge?.checked !== checked ||
          !this.validFleet(q)
        ) {
          this.batchMessage = "Fleet changed. Review the rollout again.";
          this.draw();
          return;
        }
        this.batchMessage = "";
        this.batch = q;
        this.selectStep();
      },
    );
  }
  fleetView(area, a) {
    const members = this.fleetMembers();
    const selected = this.fleetSelection,
      locked = !!(this.batch || this.waiting || this.sending || a.pending || a.busy);
    area.append(
      btn("‹ Machines", () => this.change("Machines"), "link"),
      el(
        "div",
        "hero",
        tile("server"),
        body(
          "Fleet rollout",
          "Check one canary, then confirm each guest in order. No automatic restarts.",
        ),
      ),
    );
    if (this.fleetNotice) area.append(note(this.fleetNotice));
    const filter = el("select");
    filter.setAttribute("aria-label", "Filter by service");
    const groups = [...new Set(members.map((g) => g.service))].sort();
    if (!groups.includes(this.fleetFilter)) this.fleetFilter = "";
    for (const name of ["", ...groups]) {
      const option = el("option", "", name || "All services");
      option.value = name;
      filter.append(option);
    }
    filter.value = this.fleetFilter;
    filter.onchange = () => {
      this.fleetFilter = filter.value;
      this.draw();
    };
    const visible = members.filter((g) => !this.fleetFilter || g.service === this.fleetFilter);
    const choices = visible.filter(
      (g) => g.policy === "apply" && g.status === "running" && g.count > 0,
    );
    area.append(
      el(
        "div",
        "fleet-tools",
        filter,
        btn(
          "Select updates",
          () => {
            for (const g of choices) selected.add(g.ref);
            this.draw();
          },
          "",
          locked || !choices.length,
        ),
        btn(
          "Clear",
          () => {
            selected.clear();
            this.canary = "";
            this.draw();
          },
          "link",
          locked || !selected.size,
        ),
      ),
    );
    const list = el("section", "fleet-list");
    for (const g of visible) {
      const block = rolloutBlock(this.h, this.enabled, g, now(), "target");
      const box = input("checkbox", "Include " + g.name, selected.has(g.ref), (on) => {
        if (on) selected.add(g.ref);
        else selected.delete(g.ref);
        this.draw();
      });
      box.disabled = locked || g.policy !== "apply" || g.status !== "running";
      const info = [g.service, impacts[g.rank]];
      if (Number.isSafeInteger(g.count))
        info.push(g.count + (g.count === 1 ? " package" : " packages"));
      if (g.needs.length)
        info.push(
          "Requires " +
            g.needs
              .map((k) => members.find((m) => m.ref === k)?.name || "missing guest")
              .join(", "),
        );
      const copy = body(g.name + " · " + g.id, info.join(" · "));
      if (block && !this.batch) copy.append(el("small", g.count > 0 ? "warn" : "", block));
      const edit = btn("Edit", () => this.editService(g, members), "", locked);
      edit.setAttribute("aria-label", "Edit service for " + g.name);
      list.append(row(el("label", "", box, copy), edit));
    }
    area.append(
      list,
      el("h3", "", "Update order · " + selected.size + " selected across all services"),
    );
    if (!selected.size) {
      area.append(
        note(
          "Select guests to preview the order. Dependencies go first, followed by lower-impact guests. Only checked guests can be updated.",
        ),
      );
      return;
    }
    if (!selected.has(this.canary)) this.canary = "";
    if (selected.size > 1) {
      const first = el("select");
      first.setAttribute("aria-label", "Canary guest");
      const auto = el("option", "", "Automatic order");
      auto.value = "";
      first.append(auto);
      for (const g of members.filter((g) => selected.has(g.ref))) {
        const option = el("option", "", g.name + " · " + g.id);
        option.value = g.ref;
        first.append(option);
      }
      first.value = this.canary;
      first.disabled = locked;
      first.onchange = () => {
        this.canary = first.value;
        this.draw();
      };
      area.append(el("label", "fleet-tools", "Canary", first));
    }
    let plan;
    try {
      plan = this.planFleet(this.batch?.fleet ? this.batch.index : 0);
    } catch (error) {
      area.append(el("p", "warn", error.message));
      return;
    }
    const order = el("section", "fleet-list");
    plan.list.forEach((g, i) =>
      order.append(
        row(
          body(
            (i ? "Step " + (i + 1) : "Canary") + " · " + g.name,
            g.service + " · " + impacts[g.rank],
          ),
          el(
            "small",
            g.block && !this.batch ? "warn" : "",
            this.batch?.fleet
              ? i < this.batch.index
                ? "Verified"
                : i === this.batch.index
                  ? "Current"
                  : "Waiting"
              : g.block || "Ready",
          ),
        ),
      ),
    );
    for (const g of plan.required)
      order.append(row(body("Dependency only · " + g.name, g.block || "Health checks passed")));
    for (const g of plan.downstream)
      order.append(row(body("May be interrupted · " + g.name, g.service)));
    area.append(order);
    if (this.batch) return;
    area.append(
      actions(
        btn(
          "Review rollout",
          () => this.previewFleet(plan, a.checked),
          "primary",
          locked || plan.blocked,
        ),
      ),
    );
    area.append(
      note(
        plan.blocked
          ? "Resolve every blocker before starting. No guest will be skipped."
          : "Only eligible packages and tools are included. Services can restart during an install.",
      ),
    );
  }
  stepAllowed(q, g) {
    if (q.fleet) return this.validFleet(q);
    return this.restartList().some((v) => v.id === g.id && v.kind === g.kind && v.name === g.name);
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
    this.selectStep();
  }
  selectStep() {
    const q = this.batch,
      a = this.bridge,
      g = q.list[q.index];
    if (!this.stepAllowed(q, g) || a.pending || this.waiting || this.sending || document.hidden) {
      this.endQueue();
      return;
    }
    q.key = (q.fleet ? "" : "restart_") + g.id;
    q.checked = a.checked;
    q.previous = a.history?.[0]?.time || 0;
    q.phase = "select";
    this.send({ key: q.key });
  }
  endQueue(done = false) {
    const fleet = this.batch?.fleet;
    this.batch = null;
    if (fleet && done) {
      this.fleetSelection.clear();
      this.canary = "";
    }
    this.batchMessage = fleet
      ? done
        ? "All rollout installs verified."
        : "Rollout stopped. Check the latest report and Activity before retrying."
      : done
        ? "All queued restarts verified."
        : "Restart queue stopped. Review the latest report and Activity.";
    if (this.dialog.open) this.dialog.close();
  }
  validStep() {
    const q = this.batch,
      a = this.bridge,
      g = q.list[q.index],
      now = Date.now() / 1000;
    return (
      this.stepAllowed(q, g) &&
      a.checked === q.checked &&
      a.pending === q.key &&
      Number.isFinite(a.expires) &&
      a.expires > now &&
      a.expires <= now + 180 &&
      a.expires === q.expires
    );
  }
  trackQueue() {
    const q = this.batch,
      a = this.bridge;
    if (!q) return;
    if (
      !(this.enabled && this.h.user?.is_owner === true) ||
      this.h.connected === false ||
      (q.fleet && (document.hidden || !Number.isSafeInteger(a?.heartbeat))) ||
      !a ||
      a.failed ||
      a.heartbeat < Date.now() / 1000 - 380
    )
      return this.endQueue();
    if (this.sending || this.waiting) return;
    if (q.phase === "select") {
      q.expires = a.expires;
      q.phase = "review";
      if (!this.validStep()) return this.endQueue();
      this.showStep(q);
    } else if (q.phase === "review") {
      if (!this.validStep()) this.endQueue();
    } else if (a.busy) {
      if (a.active !== q.key && a.active !== "refresh") return this.endQueue();
      if (a.active === q.key) q.phase = "running";
    } else {
      const last = a.history?.[0],
        g = q.list[q.index];
      const rows = array(a.hosts).filter((v) => v?.id === g.id);
      if (
        q.phase !== "running" ||
        a.pending ||
        !(a.checked > q.checked) ||
        last?.job !== (q.fleet ? "Update " : "Restart ") + g.id ||
        (q.fleet &&
          (!this.validFleet(q, q.index + 1) ||
            last.trigger !== "owner" ||
            !Number.isSafeInteger(last.started) ||
            last.started < q.checked ||
            last.started > last.time)) ||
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
        return this.endQueue();
      if (++q.index === q.list.length) return this.endQueue(true);
      this.selectStep();
    }
  }

  showStep(q) {
    const g = q.list[q.index];
    if (q.fleet) {
      this.show(
        (q.index ? "Install on " : "Canary install on ") + g.name + " · " + g.id,
        [
          q.index
            ? "The previous guest passed verification. Check its service before continuing."
            : "Verify this canary before approving any other guest.",
          "Step " +
            (q.index + 1) +
            " of " +
            q.list.length +
            " · " +
            g.service +
            " · " +
            impacts[g.rank],
          g.count +
            " packages and any eligible tools. Services may restart. Cancel stops the rollout.",
        ],
        "Install now",
        () => this.send({ key: q.key, checked: q.checked, expires: q.expires, confirm: true }),
        true,
      );
      return;
    }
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
      if (request.key === "cancel") this.endQueue();
      else if (request.confirm) {
        if (this.batch.phase !== "review" || !this.validStep() || this.batch.key !== request.key) {
          this.endQueue();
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
      if (this.batch) this.endQueue();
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
  confirmInstall(offer, label) {
    this.returnInstall = { id: offer.id, label };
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
      () => {
        this.returnInstall = null;
        this.install(offer, expires);
      },
    );
  }
  async install(offer, expires) {
    if (
      document.hidden ||
      now() >= expires ||
      JSON.stringify(this.offer(offer.id)) !== JSON.stringify(offer)
    ) {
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
    const missingOnly = !kind && this.missingOnly;
    area.append(
      row(
        input("search", "Search updates", this.query, (v) => {
          this.query = v;
          this.count = limit;
          this.draw();
        }),
        !kind && ids.some((id) => !["on", "off"].includes(states[id].state))
          ? btn(
              missingOnly ? "Clear filter" : "Unavailable",
              () => {
                this.missingOnly = !missingOnly;
                this.count = limit;
                this.draw();
              },
              missingOnly ? "active" : "",
            )
          : null,
        btn(all ? "Available only" : "Show all", () => {
          this.missingOnly = false;
          (this.filters ??= {})[kind] = !all;
          this.count = limit;
          this.draw();
        }),
      ),
    );
    const list = el("section");
    const items = ids.filter(
      (id) =>
        (missingOnly
          ? !["on", "off"].includes(states[id].state)
          : all ||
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
      const name = d.friendly_name ? text(d.friendly_name) + " · " + id : id;
      const review = btn("Review", () =>
        this.dispatchEvent(
          new CustomEvent("hass-more-info", {
            detail: { entityId: id },
            bubbles: true,
            composed: true,
          }),
        ),
      );
      review.setAttribute("aria-label", "Review " + name);
      const install = offer
        ? btn("Install", () => this.confirmInstall(offer, "Install " + name), "primary")
        : null;
      if (install) {
        install.dataset.install = id;
        install.setAttribute("aria-label", "Install " + name);
      }
      list.append(
        row(
          body(
            d.friendly_name || id,
            status + " · " + text(d.installed_version) + " → " + text(d.latest_version),
          ),
          actions(review, install),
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
  canRestartCore() {
    return (
      !this.demo &&
      this.open &&
      !this.waiting &&
      !this.batch &&
      !this.bridge.pending &&
      this.bridge.failed === false &&
      this.h.connected === true &&
      !!this.h.services?.homeassistant?.restart &&
      !Object.entries(this.h.states).some(
        ([id, v]) => id.startsWith("update.") && v.attributes?.in_progress,
      )
    );
  }
  reviewCore() {
    if (!this.canRestartCore()) return;
    const user = this.h.user.id,
      checked = this.bridge.checked,
      expires = now() + 60;
    this.reviewingCore = true;
    this.show(
      "Restart Home Assistant Core?",
      [
        "Home Assistant and its automations will briefly go offline. Wait for the dashboard to reconnect.",
        "This restarts Core only. Guest machines stay online.",
      ],
      "Restart Core now",
      async () => {
        if (
          !this.reviewingCore ||
          !this.canRestartCore() ||
          this.h.user.id !== user ||
          this.bridge.checked !== checked ||
          now() >= expires ||
          document.hidden
        ) {
          this.notice = "Restart cancelled. Check the connection and review again.";
        } else {
          this.sending = true;
          this.notice = "Requesting a Core restart…";
          this.draw();
          try {
            await this.h.callService("homeassistant", "restart", {});
            this.notice = "Restart requested. Wait for Home Assistant to reconnect.";
          } catch {
            this.notice = "Restart unverified. Check Home Assistant before retrying.";
          } finally {
            this.sending = false;
          }
        }
        this.draw();
      },
      true,
    );
  }
  advisories(area, machines) {
    const levels = ["critical", "high", "medium", "unknown", "low", "negligible"];
    const entries = [];
    let covered = 0,
      matches = 0,
      delayed = 0;
    const reports = el("section");
    for (const [name, info, stale] of machines) {
      const items = array(info?.findings);
      const supported = [
        "debian/bookworm",
        "debian/trixie",
        "ubuntu/jammy",
        "ubuntu/noble",
        "ubuntu/resolute",
      ].includes(info?.source);
      const valid =
        supported &&
        Number.isSafeInteger(info.total) &&
        info.total >= 0 &&
        info.total <= 100000 &&
        items.length === Math.min(8, info.total) &&
        Number.isSafeInteger(info.published) &&
        info.published > 0 &&
        items.every(
          (r) =>
            Array.isArray(r) &&
            r.length === 5 &&
            r.every((v) => typeof v === "string" && v.length <= 122) &&
            /^CVE-[0-9]{4}-[0-9]{4,12}$/.test(r[0]) &&
            levels.includes(r[4]),
        );
      const old =
        valid && (stale || now() - info.published >= 7 * 86400 || info.published > now() + 21600);
      if (old) delayed++;
      if (valid && !old) {
        covered++;
        matches += info.total;
        for (const entry of items) entries.push({ name, source: info.source, entry });
      }
      reports.append(
        row(
          body(
            name,
            valid
              ? info.source +
                  " · " +
                  fmt(info.published) +
                  " · " +
                  (old ? "Stale or clock mismatch" : info.total + " version matches")
              : "No compatible advisory report",
          ),
        ),
      );
    }
    const summary = el(
      "details",
      "pad",
      el(
        "summary",
        "",
        body(
          "Advisory coverage",
          covered + " of " + machines.length + " current · " + delayed + " stale",
        ),
        icon("arrow"),
      ),
      reports,
    );
    area.append(el("h3", "", "Vendor advisories"), el("section", "", summary));
    if (!covered) {
      area.append(note("No current results. Check feed availability and machine report times."));
      return;
    }
    area.append(
      note(
        matches +
          " possible CVE and package matches · Showing " +
          Math.min(30, entries.length) +
          " by vendor priority. Only supported version checks are included.",
      ),
    );
    const findings = el("section");
    entries.sort(
      (a, b) =>
        levels.indexOf(a.entry[4]) - levels.indexOf(b.entry[4]) ||
        b.entry[0].localeCompare(a.entry[0], "en", { numeric: true }),
    );
    for (const {
      name,
      source,
      entry: [cve, pkg, current, fixed, priority],
    } of entries.slice(0, 30)) {
      const level =
        priority === "unknown" ? "Unrated" : priority[0].toUpperCase() + priority.slice(1);
      const detail = el(
        "div",
        "",
        el("strong", ["critical", "high"].includes(priority) ? "warn" : "", level + " · " + cve),
        note(name + " · " + source + " · " + pkg),
        note("Installed " + current + " · Fixed in " + fixed),
      );
      findings.append(row(detail));
    }
    if (entries.length) area.append(findings);
    area.append(
      note(
        "Check the vendor notice for affected components and backports. A fixed version may be unavailable in your repositories.",
      ),
    );
  }
  security(area, a, hosts, heldCount) {
    const states = this.h.states,
      score = states[networkScore],
      audit = a.npm?.vulns;
    area.append(
      el(
        "div",
        "hero",
        tile("shield"),
        el(
          "div",
          "",
          el("h2", "", text(a.security) + " security packages"),
          note(heldCount + " more held for review · Based on repository labels"),
          btn("Review affected machines", () => this.changeMachines("Security"), "link"),
        ),
      ),
    );
    this.advisories(
      area,
      hosts
        .filter((g) => g.status === "running")
        .map((g) => {
          const pkg = states["sensor.homelab_packages_" + g.id];
          const attrs = pkg?.attributes;
          return [
            g.name,
            attrs?.checked === a.checked ? attrs?.advisories : null,
            a.failed !== false ||
              !Number.isFinite(a.checked) ||
              now() - a.checked >= Math.min(a.max_age || 0, 90000) ||
              this.h.connected === false ||
              ["unknown", "unavailable"].includes(pkg?.state),
          ];
        }),
    );
    const report = el("section");
    for (const g of hosts.filter(machineFilters.Security)) {
      report.append(
        row(
          body(
            g.name,
            machineID(g) +
              " · " +
              text(g.security) +
              " eligible · " +
              text(g.held_security ?? 0) +
              " held",
          ),
          btn("Details", () => {
            this.expanded = new Set([String(g.id)]);
            this.machineQuery = g.name;
            this.machineFilter = "Security";
            this.change("Machines");
          }),
        ),
      );
    }
    if (report.childElementCount) area.append(report);
    area.append(
      el("h3", "", "Dependency audit"),
      el(
        "section",
        "",
        row(
          body(
            "npm audit",
            audit
              ? text(audit.critical) +
                  " critical · " +
                  text(audit.high) +
                  " high · " +
                  text(audit.moderate) +
                  " moderate"
              : "Audit unavailable",
          ),
          btn("View tools", () => this.change("Tools")),
        ),
      ),
    );
    if (score) {
      const available = !["unavailable", "unknown"].includes(score.state);
      const network = el(
        "section",
        "",
        row(
          body(
            "Network checks",
            available ? "Score " + text(score.state) + " / 100" : "Report unavailable",
          ),
          states[threats] ? note(text(states[threats].state) + " threats in 24 hours") : null,
        ),
      );
      if (available)
        for (const item of array(score.attributes?.checks).slice(0, 100)) {
          if (["warn", "fail"].includes(item?.status))
            network.append(
              row(
                body(item.check, item.detail),
                el("span", "warn", item.status === "warn" ? "Warning" : "Failed"),
              ),
            );
        }
      area.append(el("h3", "", "Network"), network);
    }
    if (!this.demo) area.append(actions(link("Home Assistant repairs", "/config/repairs")));
  }
  tools(area, a, hosts, tools) {
    const eligible = tools.filter((t) => t[3] === "eligible").length;
    area.append(
      el(
        "div",
        "hero",
        tile("terminal"),
        el(
          "div",
          "",
          el("h2", "", "Command-line tools"),
          note(eligible + " eligible · " + tools.length + " reported"),
          note("Checked " + fmt(Date.parse(a.npm?.time) / 1000)),
        ),
      ),
    );
    const list = el("section");
    for (const [name, from, to, status] of tools)
      list.append(
        row(
          body(name, text(from) + " → " + text(to)),
          el("span", status === "eligible" ? "ok" : "warn", status),
        ),
      );
    if (!tools.length)
      list.append(
        el("p", "empty", a.npm ? "No tool changes reported." : "Waiting for a tool report."),
      );
    area.append(list);
    if (eligible) {
      const target = hosts.find((g) => g.id === a.npm.host_id);
      area.append(
        el(
          "p",
          "",
          "Guest updates can install eligible tools and OS packages together. Check the target and backup before continuing.",
        ),
        target
          ? row(
              body(target.name, machineID(target)),
              this.action(String(target.id), "Update packages and tools"),
            )
          : btn("Review machines", () => this.changeMachines("All")),
      );
    }
  }
  navigation(view, hosts, paired, updates, images, tools, security) {
    const name =
      hosts.find((g) => g.id === 0)?.name || this.h.config?.location_name || "Patch Panel";
    const online = hosts.filter((g) => g.id && g.status === "running").length;
    const profile = el(
      "div",
      "profile",
      tile("server"),
      body(
        name,
        hosts.length
          ? online + " guests online"
          : paired.length
            ? paired.length + " paired"
            : "Home Assistant",
      ),
    );
    const counts = {
      Machines: hosts.filter((g) => g.count > 0).length,
      Docker: images.filter(imageChange).length,
      "Home Assistant": updates.length,
      Security: security,
      Tools: tools.filter((t) => t[3] === "eligible").length,
    };
    const buttons = [profile, el("small", "label", "Updates")];
    for (const [tab, [glyph, , short]] of Object.entries(pages)) {
      if (tab === "Setup") continue;
      if (!hosts.length && !["Docker", "Home Assistant", "Inventory"].includes(tab)) continue;
      if (tab === (hosts.length ? "Security" : "Inventory"))
        buttons.push(el("small", "label", "Management"));
      const item = btn("", () => this.change(tab), tab === view ? "active" : "");
      item.setAttribute("aria-label", tab);
      if (tab === view) item.setAttribute("aria-current", "page");
      item.append(tile(glyph), el("span", "long", tab), el("span", "short", short || tab));
      if (counts[tab] > 0) item.append(el("span", "count", counts[tab]));
      buttons.push(item);
    }
    this.nav.replaceChildren(...buttons);
  }
  changeMachines(filter) {
    this.machineQuery = "";
    this.machineFilter = filter;
    this.change("Machines");
  }
  draw() {
    if (!this.isConnected || !this.h) return;
    if (!this.h.user?.is_admin) {
      this.batch = null;
      this.dialog.close();
      this.dialog.replaceChildren();
      this.draft = null;
      this.nav.replaceChildren();
      this.live.textContent = "";
      this.sourceQuery = "";
      this.main.replaceChildren(el("p", "", "Administrator access required."));
      return;
    }
    const a = this.bridge,
      states = this.h.states;
    const active = this.shadowRoot.activeElement;
    const focusedNav = active?.closest("nav") && active.getAttribute("aria-label");
    if (["time", "date"].includes(active?.type) && this.open && !a?.pending) return;
    if (this.reviewingCore && !this.canRestartCore()) this.reviewingCore = false;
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
    const images = array(states["sensor.homelab_images"]?.attributes?.containers)
      .filter(Array.isArray)
      .slice(0, 150);
    const tools = array(a?.npm?.tools).filter(Array.isArray).slice(0, 100);
    const heldCount = hosts.reduce(
      (n, g) => n + (Number.isSafeInteger(g.held_security) ? g.held_security : 0),
      0,
    );
    const security = Number.isSafeInteger(a?.security) ? a.security + heldCount : heldCount;
    this.navigation(view, hosts, paired, updates, images, tools, security);
    const mode = this.hasAttribute("light") ? "Dark" : "Light";
    const theme = btn(
      "",
      () => {
        this.toggleAttribute("light");
        try {
          localStorage.setItem("patch-panel-theme", mode.toLowerCase());
        } catch {}
        this.draw();
      },
      "theme",
    );
    theme.append(icon(mode === "Light" ? "sun" : "moon"));
    theme.title = "Switch to " + mode.toLowerCase() + " mode";
    theme.setAttribute("aria-label", mode);
    const nativeView = view === "Home Assistant";
    const setupView = view === "Setup";
    if (!setupView && this.live.textContent) this.live.textContent = "";
    const spanish = /^es(?:-|$)/i.test(this.h.language || "");
    const tr = (en, es) => (spanish ? es : en);
    const setupButton = btn(
      setupView ? tr("Back", "Volver") : tr("Setup", "Configurar"),
      () => this.change(setupView ? this.previous : "Setup"),
      "setup-button",
    );
    setupButton.lang = spanish ? "es" : "en";
    const subtitle = setupView
      ? tr("Discovery and permissions", "Detección y permisos")
      : nativeView
        ? "Apps, integrations and firmware"
        : view === "Automatic Updates"
          ? "Maintenance windows · Eastern time"
          : view === "Inventory"
            ? "Paired machines and Linux providers"
            : view === "Security"
              ? "Packages, dependencies and network checks"
              : view === "Tools"
                ? "Command-line tools"
                : view === "Activity"
                  ? "Recent maintenance"
                  : view === "Docker"
                    ? "Containers and image changes"
                    : "Last checked " + fmt(a?.checked);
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
    this.trackQueue();
    const refresh =
      hosts.length && ["Machines", "Activity", "Automatic Updates", "Docker"].includes(view)
        ? this.action("refresh", "Refresh")
        : null;
    refresh?.prepend(icon("refresh"));
    const menu = this.mobile
      ? btn(
          "",
          () =>
            this.dispatchEvent(
              new CustomEvent("hass-toggle-menu", { bubbles: true, composed: true }),
            ),
          "theme",
        )
      : null;
    if (menu) {
      menu.setAttribute("aria-label", "Menu");
      menu.append(icon("menu"));
    }
    area.append(
      el(
        "header",
        "",
        el(
          "div",
          "",
          el("h1", "", setupView ? tr("Setup", "Configuración") : pages[view][1]),
          note(subtitle),
        ),
        actions(menu, setupButton, theme, refresh),
      ),
    );
    if (nativeView && !hosts.length && !paired.length)
      area.append(
        el(
          "div",
          "hint",
          body(
            "Start with a read-only check",
            "See discovered update sources and how to pair your first machine.",
          ),
          btn("Open setup", () => this.change("Setup")),
        ),
      );
    if (nativeView) {
      const missing = native.filter((id) => !["on", "off"].includes(states[id].state)).length;
      area.append(
        el(
          "div",
          "hero",
          tile("home"),
          el(
            "div",
            "",
            el("h2", "", updates.length + " available in Home Assistant"),
            note(native.length + " tracked · " + missing + " unknown or unavailable"),
          ),
        ),
      );
    }
    this.progress(area);
    if (this.batch) {
      const q = this.batch;
      area.append(
        row(
          body(
            (q.fleet ? "Rollout " : "Restart ") + (q.index + 1) + " of " + q.list.length,
            q.list[q.index].name,
          ),
          btn("Stop queue", () => {
            if (this.bridge?.pending === q.key && this.open && !this.waiting)
              this.send({ key: "cancel" });
            else {
              this.endQueue();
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
      if (pending && !this.batch && permitted(this.h, this.enabled, pending, now())) {
        const req = { key: pending, checked: a.checked, expires: a.expires, confirm: true };
        const restart = pending.startsWith("restart_");
        const guest = hosts.find((g) => String(g.id) === pending.replace(/^restart_/, ""));
        const title = job(pending) + (guest ? " · " + guest.name : "");
        area.append(
          el(
            "div",
            "hint",
            body(title, "Expires " + fmt(a.expires)),
            actions(
              btn("Cancel request", () => this.send({ key: "cancel" }), "", !!this.waiting),
              btn(
                "Review",
                () =>
                  this.show(
                    title,
                    [
                      restart
                        ? "This will interrupt the guest and its services."
                        : a.protection
                          ? "A recent backup was reported. The bridge rechecks before installing. Services may restart."
                          : "Verify backups. Services may restart and eligible tools may change.",
                      pending === "immich"
                        ? "Applications may go offline. Verify the VM and database backups."
                        : pending === "scrypted"
                          ? "Camera streams may disconnect during replacement."
                          : "This action affects one target.",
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
    if (
      !hosts.length &&
      ["Machines", "Activity", "Automatic Updates", "Security", "Tools"].includes(view)
    ) {
      if (this.dialog.open) this.dialog.close();
      const status = el(
        "div",
        "hint",
        "Machine report unavailable. Waiting for the bridge to reconnect.",
      );
      status.setAttribute("role", "status");
      area.append(status);
    }
    if (setupView) {
      this.setupView(area, hosts, paired, native, tr, spanish);
    } else if (view === "Inventory") {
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
          if ("advisories" in d)
            this.advisories(section, [[d.patch_panel_machine, d.advisories, false]]);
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
      if (!this.demo)
        area.append(
          row(
            link("Update settings", "/config/updates"),
            this.canRestartCore() ? btn("Restart Core", () => this.reviewCore()) : null,
          ),
        );
      this.providers(area, "", native);
    } else if (view === "Machines" && this.planning && hosts.length) {
      this.fleetView(area, a);
    } else if (view === "Machines") {
      const flagged = hosts.filter((g) => g.reboot === true).length;
      const affected = hosts.filter((g) => g.security > 0).length;
      const summary = el(
        "div",
        "",
        el("h2", "", text(states[SENSOR].state) + " package updates"),
        note(
          text(a.security) +
            " security updates across " +
            affected +
            (affected === 1 ? " machine" : " machines"),
        ),
        heldCount
          ? el("small", "warn", heldCount + " additional security packages held for review")
          : null,
      );
      if (flagged)
        summary.append(
          btn(
            this.machineFilter === "Restarts"
              ? "Show all machines"
              : flagged + (flagged === 1 ? " machine needs" : " machines need") + " a restart ›",
            () => this.changeMachines(this.machineFilter === "Restarts" ? "All" : "Restarts"),
            "link",
          ),
        );
      area.append(el("div", "hero", el("span", "gear"), summary));
      const bridges = hosts.filter((g) => g.bridge_host === true);
      const guard = this.h.panels?.["patch-panel-bridge"];
      const phase = this.h.states["sensor.patch_panel_guard"]?.state;
      for (const g of bridges) {
        const tracked =
          bridges.length === 1 &&
          guard?.require_admin === true &&
          guard.config?.bridge_id === g.id &&
          guard.config?.bridge_name === g.name;
        const observing =
          tracked &&
          [
            "checking",
            "review",
            "requested",
            "restarting",
            "verifying",
            "unverified",
            "blocked",
          ].includes(phase);
        if (g.reboot !== true && !observing) continue;
        const available =
          tracked &&
          this.controls &&
          !this.demo &&
          this.h.user?.is_owner === true &&
          this.h.user.is_admin === true &&
          this.h.connected === true &&
          !!this.h.user.id;
        area.append(
          row(
            body(
              "Bridge host · " + g.name + " · " + machineID(g),
              observing
                ? "Bridge restart · " + phase + ". Restart All skips this host."
                : available
                  ? "This machine runs the update bridge. Review its restart separately."
                  : "Restart All skips the update bridge. Ask the owner to review this host separately.",
            ),
            available
              ? link(observing ? "View restart" : "Review bridge restart", "/patch-panel-bridge")
              : null,
          ),
        );
      }
      if ("protection" in a) area.append(protectionSummary(a, hosts));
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
      if (a.schedule?.plan) {
        const shortcut = btn("", () => this.change("Automatic Updates"), "shortcut");
        const scheduleStatus = a.schedule.held
          ? "Paused"
          : a.schedule.plan.u?.[0]
            ? "Scheduled installs on"
            : "Automatic installs off";
        shortcut.append(
          tile("clock"),
          body("Automatic Updates", scheduleStatus + " · Manual restarts"),
          icon("arrow"),
        );
        area.append(shortcut);
      }
      const rollout = btn(
        "",
        () => {
          this.planning = true;
          this.main.scrollTop = 0;
          this.draw();
        },
        "shortcut",
      );
      rollout.append(
        tile("server"),
        body("Fleet rollout", "Service groups, dependencies and canary checks"),
        icon("arrow"),
      );
      area.append(rollout);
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
      const groups = new Map(
        ["Ready to update", "Install blocked", "Other machines", "Offline"].map((k) => [
          k,
          el("section", "machines"),
        ]),
      );
      for (const g of matches
        .filter(machineFilters[this.machineFilter])
        .sort((x, y) => (y.security || 0) - (x.security || 0) || (y.count || 0) - (x.count || 0))) {
        const running = g.status === "running";
        const eligible =
          running &&
          g.policy === "apply" &&
          g.id > 0 &&
          (g.count > 0 || array(a.allowed).includes(String(g.id)));
        const guarded = running && g.id > 0 && g.policy === "apply" && "protection" in a;
        const blocked = guarded && !protectedTarget(a, String(g.id), now());
        const section = groups.get(
          !running
            ? "Offline"
            : eligible && blocked
              ? "Install blocked"
              : eligible
                ? "Ready to update"
                : "Other machines",
        );
        const k = String(g.id),
          pkg = states["sensor.homelab_packages_" + k]?.attributes,
          held = array(g.held);
        const details = el("details");
        const number = machineID(g);
        const info = !running
          ? text(g.status)
          : g.count == null
            ? "Unchecked"
            : g.count === 0
              ? eligible
                ? "Tool update available"
                : g.review_failed
                  ? "Review unavailable"
                  : "No eligible OS updates"
              : text(g.count) +
                " packages" +
                (g.security ? " · " + text(g.security) + " security" : "");
        const glyph = !running ? "power" : !g.id ? "server" : g.kind === "lxc" ? "box" : "vm";
        const summary = el(
          "summary",
          "",
          tile(glyph),
          el(
            "div",
            "copy",
            el("strong", "", g.name),
            note(number + " · " + info),
            blocked
              ? el(
                  "small",
                  "warn",
                  g.safety?.backup === "fresh" && g.safety.backup_at > now() - 86400
                    ? "Review preflight checks"
                    : "Fresh backup required",
                )
              : null,
            g.held_count || held.length
              ? el(
                  "small",
                  "warn",
                  text(g.held_count ?? held.length) +
                    " held for review" +
                    (g.held_security ? " · " + text(g.held_security) + " security" : ""),
                )
              : null,
            g.reboot
              ? el(
                  "small",
                  "warn",
                  g.bridge_host === true
                    ? "Bridge host · Separate restart required"
                    : "Restart required",
                )
              : null,
          ),
          !g.id ? note("Read only") : null,
          icon("arrow"),
        );
        details.append(summary);
        const box = el("div", "pad");
        const update = this.action(k, "Update"),
          restart = this.action("restart_" + k, "Restart");
        if (update || restart) box.append(actions(update, restart));
        if (g.reboot === true && !restart && running && g.id)
          box.append(
            note(
              g.bridge_host === true
                ? "The bridge cannot verify its own restart. See Bridge host above."
                : "Restart unavailable. Check owner access, bridge permissions and report freshness.",
            ),
          );
        if (guarded) box.append(safetyDetails(g));
        if (!running) box.append(note("Offline machines stay off."));
        else if (g.policy !== "apply" || !g.id)
          box.append(note("Read-only inventory. Review maintenance separately."));
        if (g.review_failed) box.append(el("p", "warn", "Could not verify held packages."));
        if (Number.isSafeInteger(g.index) && g.index > 0) {
          const hours = Math.max(0, Math.floor((now() - g.index) / 3600));
          box.append(note("Package index · " + hours + " hours old"));
          if (hours > 48)
            box.append(
              el(
                "p",
                "warn",
                "Index may be stale. Refreshing repositories can change the update list.",
              ),
            );
        }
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
        if (g.count > 0 && (!pkg || pkg.checked !== a.checked))
          box.append(note("Waiting for matching package details."));
        details.open = this.expanded?.has(k) || false;
        details.firstElementChild.onclick = (event) => {
          event.preventDefault();
          details.open = !details.open;
          this.expanded ??= new Set();
          if (details.open) this.expanded.add(k);
          else this.expanded.delete(k);
        };
        details.append(box);
        const quick = update ? this.action(k, "Update") : null;
        if (quick) {
          quick.className = "quick";
          quick.setAttribute("aria-label", "Select update for " + g.name);
        }
        section.append(el("div", "machine", details, quick));
      }
      for (const [title, section] of groups)
        if (section.childElementCount) area.append(el("h3", "", title), section);
      if (![...groups.values()].some((section) => section.childElementCount)) {
        const empty = el("div", "empty", "No machines match these filters.");
        empty.setAttribute("role", "status");
        area.append(empty);
      }
      area.append(
        el(
          "p",
          "foot",
          "Select a machine for package details and restart options. Offline guests stay off.",
        ),
      );
    } else if (view === "Security") this.security(area, a, hosts, heldCount);
    else if (view === "Tools") this.tools(area, a, hosts, tools);
    else if (view === "Docker") {
      if (images.length)
        area.append(
          el(
            "div",
            "hero",
            tile("docker"),
            el(
              "div",
              "",
              el("h2", "", images.filter(imageChange).length + " image changes"),
              note(images.length + " containers checked"),
            ),
          ),
        );
      this.providers(area, "docker", native);
      if (hosts.length || states["sensor.homelab_images"]) {
        const toggle = btn(this.changesOnly ? "All containers" : "Changes only", () => {
          this.changesOnly = !this.changesOnly;
          this.draw();
        });
        area.append(row(body("Image reports", "Grouped by machine"), toggle));
        const grouped = new Map();
        for (const item of images
          .filter((i) => !this.changesOnly || imageChange(i))
          .sort((x, y) => Number(imageChange(y)) - Number(imageChange(x)))) {
          const [id, name, tag, status] = item;
          if (!grouped.has(id)) grouped.set(id, el("section"));
          grouped
            .get(id)
            .append(row(body(name, tag), el("span", imageChange(item) ? "warn" : "", status)));
        }
        for (const [id, list] of grouped)
          area.append(
            el("h3", "", (hosts.find((g) => g.id === id)?.name || "Guest") + " · " + text(id)),
            list,
          );
        if (!grouped.size)
          area.append(el("div", "empty", images.length ? "No image changes." : "No image report."));
        area.append(
          actions(
            this.action("scrypted", "Update Scrypted"),
            this.action("immich", "Review Immich maintenance"),
          ),
        );
        if (a?.backup_ready === false)
          area.append(note("Immich maintenance requires a recent verified backup."));
      }
    } else if (view === "Activity") {
      const list = el(
        "section",
        "",
        row(body("Bridge status", text(a.message) + " · " + fmt(a.heartbeat))),
      );
      for (const item of array(a.history).slice(0, 30)) list.append(activityEntry(item));
      maintenanceSummary(area, a.schedule);
      area.append(list);
    } else this.schedule(area, a, hosts);
    const heading = area.querySelector("h1");
    heading.tabIndex = -1;
    if (setupView) heading.parentNode.lang = spanish ? "es" : "en";
    const label = active?.getAttribute("aria-label");
    const keep = active && this.main.contains(active) && !this.dialog.open;
    if (keep && !this.focusTitle && active.type === "search" && refreshSearch(active, area)) {
      this.main.scrollTop = position;
      return;
    }
    this.main.replaceChildren(area);
    this.main.scrollTop = position;
    if (this.focusTitle) {
      this.focusTitle = false;
      heading.focus({ preventScroll: true });
      return;
    }
    if (keep && active.type !== "search") {
      const matches = [...area.querySelectorAll("button,a,input,select,summary")].filter(
        (n) =>
          n.tagName === active.tagName &&
          n.type === active.type &&
          !n.disabled &&
          (label
            ? n.getAttribute("aria-label") === label
            : (active.matches("a,.setup-button") || active.closest(".onboarding")) &&
              active.textContent &&
              n.textContent === active.textContent),
      );
      (matches.length === 1 ? matches[0] : heading).focus({ preventScroll: true });
    } else if (focusedNav)
      (
        [...this.nav.querySelectorAll("button")].find(
          (n) => n.getAttribute("aria-label") === focusedNav,
        ) || heading
      ).focus({ preventScroll: true });
    if (active?.type === "search") {
      const field = area.querySelector("input[type=search]");
      field?.focus({ preventScroll: true });
      field?.setSelectionRange(active.selectionStart, active.selectionEnd);
    }
  }
  action(key, label) {
    if (this.batch || !permitted(this.h, this.enabled, key, now())) return null;
    return btn(
      label,
      () => this.send({ key }),
      "",
      Boolean(this.sending || this.waiting || this.bridge.pending),
    );
  }
  setupView(area, hosts, paired, native, t, spanish) {
    const h = this.h,
      states = h.states,
      a = this.bridge,
      at = now(),
      online = h.connected !== false;
    const root = el("div", "onboarding");
    root.lang = spanish ? "es" : "en";
    const configure = (name, anchor) =>
      link(
        name,
        this.demo
          ? "getting-started.html#" + anchor
          : "/config/integrations/integration/patch_panel",
      );
    const good = (id) => ["on", "off"].includes(states[id]?.state);
    const assigned = new Set([...(this.groups?.docker || []), ...(this.groups?.linux || [])]);
    const missing = [...assigned].filter((id) => !good(id));
    const received = paired.filter(
      (d) =>
        online &&
        !d.stale &&
        Number.isSafeInteger(d.reported) &&
        d.reported <= at + 5 &&
        at - d.reported < 900,
    ).length;
    const managed = hosts.filter((g) => g.id && g.policy === "apply");
    const current =
      online &&
      a?.failed === false &&
      Number.isSafeInteger(a.heartbeat) &&
      a.heartbeat <= at + 5 &&
      at - a.heartbeat < 380 &&
      Number.isSafeInteger(a.checked) &&
      a.checked <= at + 5 &&
      Number.isSafeInteger(a.max_age) &&
      a.max_age > 0 &&
      at - a.checked < Math.min(a.max_age, 90000);
    const protectedCount = current
      ? managed.filter((g) => protectedTarget(a, String(g.id), at)).length
      : 0;
    const status = online
      ? native.filter(good).length +
        " / " +
        native.length +
        t(" update entities responding", " entidades de actualización disponibles")
      : t("Disconnected · Showing cached data", "Sin conexión · Datos en caché");
    root.append(
      el(
        "div",
        "hero",
        tile("home"),
        el(
          "div",
          "",
          el("h2", "", t("Read-only discovery", "Detección de solo lectura")),
          note(status),
          note(
            t(
              "Uses Home Assistant states. No network scan or changes.",
              "Usa los estados de Home Assistant. No explora la red ni realiza cambios.",
            ),
          ),
        ),
      ),
    );
    const group = el("section", "setup-group");
    const step = (glyph, title, detail, action) =>
      group.append(row(tile(glyph), body(title, detail), action));
    step(
      "box",
      t("Pair a Linux machine", "Vincular un equipo Linux"),
      received +
        " / " +
        paired.length +
        t(
          " recent reports. In Configure, enter a machine name. Use the one-time code in the reporter, verify its fingerprint and start reporting.",
          " informes recientes. En Configurar, introduce un nombre. Usa el código de un solo uso, verifica la huella e inicia el envío de informes.",
        ),
      configure(t("Pairing settings", "Vinculación"), "pair-a-linux-machine"),
    );
    step(
      "docker",
      t("Group update sources", "Agrupar fuentes"),
      assigned.size +
        t(" assigned · ", " asignadas · ") +
        missing.length +
        t(
          " unavailable or missing. Choose Docker or Linux in Configure. Leave direct installs empty for review only.",
          " no disponibles. Elige Docker o Linux en Configurar. Deja vacías las instalaciones directas para solo revisar.",
        ),
      configure(t("Provider settings", "Proveedores"), "docker-and-linux-providers"),
    );
    if (missing.length) group.append(el("div", "pad warn", missing.join(", ")));
    root.append(el("h3", "", t("Connect inventory", "Conectar inventario")), group);
    const permission =
      this.controls === true
        ? h.user.is_owner === true
          ? t("Owner requests enabled", "Solicitudes del propietario activadas")
          : t("Owner access required", "Se requiere acceso de propietario")
        : t("Bridge controls off", "Controles del puente desactivados");
    const access = el("section", "setup-group");
    access.append(
      row(
        tile("power"),
        body(
          permission,
          (this.groups?.installs.size || 0) +
            t(
              " direct install permissions. Pairing grants no control. Bridge controls also allow a confirmed Core restart.",
              " permisos de instalación directa. Vincular no otorga control. El puente también permite reiniciar Core con confirmación.",
            ),
        ),
      ),
    );
    const health = !hosts.length
      ? t("No fleet bridge detected", "No se detectó un puente")
      : !current
        ? t("Bridge report unavailable or delayed", "Informe del puente no disponible o atrasado")
        : !managed.length
          ? t("No managed guests", "Sin equipos gestionados")
          : protectedCount +
            " / " +
            managed.length +
            t(" passed backup and health checks", " superaron los controles de copia y estado");
    access.append(
      row(
        tile("shield"),
        body(
          health,
          !hosts.length
            ? t(
                "Optional for Home Assistant updates and Linux inventory.",
                "Opcional para las actualizaciones de Home Assistant y el inventario de Linux.",
              )
            : t(
                "Guest installs require fresh recovery evidence. Every guest reboot needs confirmation.",
                "Se requiere una copia reciente para instalar. Cada reinicio requiere confirmación.",
              ),
        ),
        hosts.length ? btn(t("View machines", "Ver equipos"), () => this.change("Machines")) : null,
      ),
    );
    root.append(el("h3", "", t("Permissions and recovery", "Permisos y recuperación")), access);
    const label = t("Find a source", "Buscar una fuente");
    const query = this.sourceQuery || "";
    const search = input("search", label, query, (value) => {
      this.sourceQuery = value;
      this.sourcePage = 0;
      this.draw();
    });
    const matches = native.filter((id) =>
      [id, states[id].attributes.friendly_name, h.entities?.[id]?.platform]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    );
    const perPage = 8;
    const page = (this.sourcePage = Math.min(
      this.sourcePage || 0,
      Math.max(0, Math.ceil(matches.length / perPage) - 1),
    ));
    const list = el("section", "sources");
    const tally = t("Sources", "Fuentes") + " · " + matches.length;
    const announcement = [status, tally, health].join(". ");
    this.live.lang = root.lang;
    if (this.live.textContent !== announcement) this.live.textContent = announcement;
    root.append(el("h3", "", tally), search, list);
    if (!matches.length)
      list.append(
        el(
          "div",
          "pad",
          native.length
            ? t("No matching sources", "Sin coincidencias")
            : t(
                "No update entities found. Connect a provider in Home Assistant.",
                "Sin entidades de actualización. Conecta un proveedor en Home Assistant.",
              ),
        ),
      );
    for (const id of matches.slice(page * perPage, (page + 1) * perPage)) {
      const kind = this.group(id);
      list.append(
        row(
          body(
            states[id].attributes.friendly_name || id,
            id + " · " + (h.entities?.[id]?.platform || "Home Assistant"),
          ),
          el(
            "span",
            good(id) ? "" : "warn",
            !good(id)
              ? t("Unavailable", "No disponible")
              : kind === "docker"
                ? "Docker"
                : kind === "linux"
                  ? "Linux"
                  : t("Ungrouped", "Sin grupo"),
          ),
        ),
      );
    }
    if (matches.length > perPage)
      root.append(
        actions(
          btn(
            t("Previous", "Anterior"),
            () => {
              this.sourcePage--;
              this.draw();
            },
            "",
            page === 0,
          ),
          note(page + 1 + " / " + Math.ceil(matches.length / perPage)),
          btn(
            t("Next", "Siguiente"),
            () => {
              this.sourcePage++;
              this.draw();
            },
            "",
            (page + 1) * perPage >= matches.length,
          ),
        ),
      );
    area.append(root);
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
    if ("protection" in a) area.append(protectionSummary(a, hosts));
    const d = (this.draft ??= structuredClone(p));
    const advanced = advancedSchedule(data);
    if (advanced) {
      d.b ??= [];
      d.n ??= 0;
    }
    const changed = p.v !== d.v || (!advanced && "b" in d);
    maintenanceSummary(area, data);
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
    if (advanced)
      area.append(
        note("Saved blackouts · " + spans(p.b || []) + " · Notifications · " + alerts[p.n ?? 0]),
        note(
          "Window times below use " +
            Intl.DateTimeFormat().resolvedOptions().timeZone +
            ". Edit times in Eastern time.",
        ),
      );
    if (data.next_check) area.append(note("Next check · " + fmt(data.next_check)));
    for (const [label, window] of [
      ["Next install window", data.install],
      ["Restart reminders", data.restart],
    ]) {
      if (Array.isArray(window) && window[0] > 0)
        area.append(note(label + " · " + fmt(window[0]) + " – " + fmt(window[1])));
    }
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
    if (advanced) calendarControls(field, d, () => this.draw());
    const review = btn(
      "Review changes",
      () => {
        const plan = structuredClone(d);
        plan.v++;
        if (!validPlan(plan, states, hosts)) {
          this.message =
            advanced && !validBlackouts(plan.b)
              ? "Enter both dates for each blackout in chronological order without overlap (2000–2099)."
              : JSON.stringify(plan).length > 255
                ? "Schedule exceeds 255 characters. Remove a range or target."
                : "Select a day, different start and end times and at least one machine per enabled window.";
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
            ...(advanced ? preview(plan) : []),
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

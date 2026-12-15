// Backup telemetry is display-only. It can never supply an installation permission.
export const JOBS = "sensor.homelab_backup_progress";
const phases = ["queued", "copying", "finished", "failed"];
const number = (n) => Number.isSafeInteger(n) && n >= 0;
export function telemetry(entity, now) {
  const d = entity?.attributes;
  if (!entity) return null;
  if (
    !["running", "idle"].includes(entity.state) ||
    d?.v !== 1 ||
    !number(d.checked) ||
    d.checked > now + 5 ||
    now - d.checked >= 380 ||
    typeof d.store !== "string" ||
    !/^[\w .-]{1,48}$/.test(d.store) ||
    !number(d.free) ||
    !number(d.total) ||
    !d.total ||
    d.free > d.total ||
    !Array.isArray(d.jobs) ||
    d.jobs.length > 128 ||
    new Set(d.jobs.map((x) => x?.id)).size !== d.jobs.length ||
    !d.jobs.every(
      (x) =>
        number(x?.id) &&
        x.id > 0 &&
        x.id < 1e9 &&
        phases.includes(x.phase) &&
        (x.percent == null || (x.phase === "copying" && number(x.percent) && x.percent <= 100)),
    ) ||
    (entity.state === "idle" && d.jobs.some((j) => ["queued", "copying"].includes(j.phase)))
  )
    return { delayed: true };
  return { ...d, running: entity.state === "running" };
}
export function recovery(g, now) {
  const s = g.safety;
  if (!number(s?.backup_at) || !s.backup_at || s.backup_at > now)
    return "No recent backup confirmed";
  if (now - s.backup_at >= 86400) return "Backup expired";
  return s.backup === "fresh" ? "Fresh backup" : "Backup unconfirmed";
}
export function phaseLabel(j) {
  if (j.phase === "copying")
    return "Backing up" + (j.percent == null ? "" : " · " + j.percent + "%");
  if (j.phase === "queued") return "Backup queued";
  if (j.phase === "failed") return "Backup failed";
  return "Copy finished";
}
const bytes = (n) => (n / 2 ** 30).toLocaleString(undefined, { maximumFractionDigits: 1 }) + " GiB";
export function workspace(ui) {
  const {
    el,
    btn,
    icon,
    tile,
    body,
    note,
    fmt,
    machineID,
    permitted,
    array,
    text,
    protectedTarget,
    now,
  } = ui;
  const tabs = ["Updates", "Machines", "Backups", "Activity"];
  const secondary = [
    "Home Assistant",
    "Docker",
    "Security",
    "Tools",
    "Inventory",
    "Automatic Updates",
  ];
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
  function navigation(card, view, hosts, paired, pages) {
    const fleet = hosts.length > 0;
    const name = hosts.find((g) => !g.id)?.name || card.h.config?.location_name || "Patch Panel";
    const summary = fleet
      ? hosts.filter((g) => g.id && g.status === "running").length + " guests online"
      : paired.length
        ? paired.length + " paired"
        : "Home Assistant";
    const nodes = [el("div", "profile", tile("server"), body(name, summary))];
    const current =
      fleet && secondary.includes(view)
        ? view === "Automatic Updates"
          ? "Activity"
          : view === "Inventory"
            ? "Machines"
            : "Updates"
        : view;
    for (const t of fleet ? tabs : ["Home Assistant", "Docker", "Inventory"]) {
      const b = btn("", () => card.change(t), t === current ? "active" : "");
      b.setAttribute("aria-label", t);
      if (t === current) b.setAttribute("aria-current", "page");
      b.append(tile(pages[t][0]), el("span", "long", t), el("span", "short", pages[t][2] || t));
      nodes.push(b);
    }
    card.nav.replaceChildren(...nodes);
  }
  function more(card, area, view) {
    const b = btn(
      "More",
      () => {
        card.moreOpen = !card.moreOpen;
        card.draw();
      },
      "setup-button",
    );
    b.setAttribute("aria-expanded", String(!!card.moreOpen));
    b.setAttribute("aria-label", "More");
    area.querySelector("header .actions").prepend(b);
    if (card.moreOpen) {
      const menu = el("div", "destinations");
      for (const t of secondary) {
        const item = btn(t, () => card.change(t), view === t ? "primary" : "");
        item.setAttribute("aria-label", t);
        menu.append(item);
      }
      area.append(menu);
    }
  }
  function running(area, card, a, job, hosts, detail) {
    if (!job) return;
    if (job.delayed || card.h.connected !== true) {
      area.append(el("div", "hint", "Backup progress unavailable · Check the backup provider."));
      return;
    }
    if (!job.running && !detail) return;
    const title = job.running ? "Backup in progress" : "Backup storage";
    const groups = phases.map((phase) => job.jobs.filter((x) => x.phase === phase));
    const summary = groups
      .map((v, i) => (v.length ? v.length + " " + phases[i] : ""))
      .filter(Boolean)
      .join(" · ");
    const feature = el(
      "section",
      "recovery-card",
      el("h2", "", title),
      note(job.store + " · " + bytes(job.free) + " free of " + bytes(job.total)),
    );
    if (summary) {
      const bar = el("div", "segments");
      bar.setAttribute("aria-hidden", "true");
      for (const j of job.jobs) bar.append(el("i", j.phase));
      feature.append(bar, note(summary));
    }
    for (const j of groups[1]) {
      const name = hosts.find((g) => g.id === j.id)?.name || "Guest " + j.id;
      feature.append(el("strong", "", name + " · " + phaseLabel(j)));
      if (j.percent != null) {
        const p = el("progress");
        p.max = 100;
        p.value = j.percent;
        p.setAttribute("aria-label", name + " backup");
        feature.append(p);
      }
    }
    feature.append(note("Reported " + fmt(job.checked)));
    if (!detail) feature.append(btn("View queue", () => card.change("Backups")));
    area.append(feature);
  }
  function list(area, title, rows) {
    if (rows.length)
      area.append(el("h3", "work-title", title), el("section", "work-list", ...rows));
  }
  function entry(label, sub, status, glyph, go) {
    const b = btn("", go, "work-link");
    b.setAttribute("aria-label", label + " · " + status);
    b.append(tile(glyph), body(label, sub), el("span", "work-action", status), icon("arrow"));
    return b;
  }
  function backups(card, area, a, hosts, job) {
    running(area, card, a, job, hosts, true);
    if (job?.jobs?.length && card.h.connected) {
      list(
        area,
        job.running ? "Current batch" : "Last reported batch",
        job.jobs.map((j) => {
          const g = hosts.find((g) => g.id === j.id);
          return el(
            "div",
            "row",
            body(g?.name || "Guest " + j.id, g ? machineID(g) : "Guest " + j.id),
            el("strong", j.phase === "failed" ? "warn" : "", phaseLabel(j)),
          );
        }),
      );
    }
    if (!job) area.append(note("This bridge does not report live backup jobs."));
    if (a.protection?.v !== 1) {
      area.append(
        el(
          "div",
          "hint",
          "Recovery checks unavailable. Ask the bridge provider about backup support.",
        ),
      );
      return;
    }
    area.append(
      el(
        "p",
        "",
        job?.running
          ? "Installs wait for the batch to finish and the bridge to recheck recovery points."
          : a.protection.online === true
            ? "Recovery points must be less than 24 hours old."
            : "Backup storage unavailable. Check the provider and refresh.",
      ),
    );
    const guests = hosts.filter((g) => g.id && g.policy === "apply");
    const points = guests.map((g) => {
      const status = recovery(g, now());
      const d = el(
        "details",
        "",
        el(
          "summary",
          "",
          tile("shield"),
          body(g.name, machineID(g) + " · " + status),
          icon("arrow"),
        ),
        safetyDetails(g),
      );
      d.dataset.recovery = String(g.id);
      if (card.main.querySelector('details[data-recovery="' + g.id + '"][open]')) d.open = true;
      if (status === "Fresh backup")
        d.append(el("p", "pad", "Expires " + fmt(g.safety.backup_at + 86400)));
      return d;
    });
    list(area, "Recovery points · Inventory from " + fmt(a.checked), points);
    area.append(
      el(
        "p",
        "foot",
        "A completed copy still needs a matching recovery point. Freshness does not prove that a restore will succeed.",
      ),
    );
  }
  function overview(card, area, a, hosts, job, updates, images, tools, security) {
    running(area, card, a, job, hosts, false);
    const ready = [],
      waiting = [],
      attention = [],
      review = [];
    const open = (g) => () => {
      card.expanded = new Set([String(g.id)]);
      card.machineQuery = g.name + " " + g.id;
      card.drill = true;
      card.machineFilter = "All";
      card.change("Machines");
    };
    for (const g of hosts) {
      if (g.status !== "running") continue;
      const sub = machineID(g);
      if (g.reboot === true)
        attention.push(
          entry(g.name, sub, g.bridge_host ? "Bridge restart" : "Review restart", "power", open(g)),
        );
      const managed = g.id && g.policy === "apply";
      const failed =
        managed &&
        a.protection?.v === 1 &&
        g.safety &&
        ["services", "containers", "dependencies", "connected"].some((k) => g.safety[k] === false);
      if (failed) attention.push(entry(g.name, sub, "Check health", "activity", open(g)));
      if (!(Number.isSafeInteger(g.count) && g.count > 0)) continue;
      const detail =
        sub +
        " · " +
        g.count +
        (g.count === 1 ? " package" : " packages") +
        (g.security > 0 ? " · " + text(g.security) + " security" : "");
      const item = job?.jobs?.find((j) => j.id === g.id);
      if (!managed) review.push(entry(g.name, detail, "Read only", "server", open(g)));
      else if (job?.running || (a.protection?.v === 1 && recovery(g, now()) !== "Fresh backup")) {
        waiting.push(
          entry(
            g.name,
            detail,
            item ? phaseLabel(item) : job?.running ? "Batch running" : recovery(g, now()),
            "shield",
            () => card.change("Backups"),
          ),
        );
      } else if (!failed) {
        const ok =
          !a.pending &&
          !card.batch &&
          !card.waiting &&
          !card.sending &&
          permitted(card.h, card.enabled, String(g.id), now());
        (ok ? ready : review).push(
          entry(
            g.name,
            detail,
            ok
              ? "Review update"
              : a.protection && !protectedTarget(a, String(g.id), now())
                ? "Review checks"
                : "View details",
            "box",
            open(g),
          ),
        );
      }
    }
    if (updates.length)
      review.unshift(
        entry("Home Assistant", updates.length + " available", "Review providers", "home", () =>
          card.change("Home Assistant"),
        ),
      );
    if (images)
      review.push(
        entry(
          "Docker",
          images + (images === 1 ? " image change" : " image changes"),
          "Review images",
          "docker",
          () => card.change("Docker"),
        ),
      );
    if (tools)
      review.push(
        entry("Tools", tools + " eligible", "Review tools", "terminal", () => card.change("Tools")),
      );
    if (security)
      review.push(
        entry(
          "Security",
          security + (security === 1 ? " security candidate" : " security candidates"),
          "Review findings",
          "shield",
          () => card.change("Security"),
        ),
      );
    list(area, "Ready to install", ready);
    list(area, "Waiting for backup", waiting);
    list(area, "Needs attention", attention);
    list(area, "Review", review);
    if (!ready.length && !waiting.length && !attention.length && !review.length)
      area.append(
        el("p", "hint", "No pending actions reported. Open Machines to review coverage."),
      );
    list(area, "Maintenance", [
      entry(
        "Automatic updates",
        a.schedule?.held
          ? "Paused"
          : a.schedule?.plan?.u?.[0]
            ? "Scheduled installs on"
            : "Automatic installs off",
        "View schedule",
        "clock",
        () => card.change("Automatic Updates"),
      ),
    ]);
  }
  function progress(area, a, native, states) {
    const rows = [];
    if (a?.busy) {
      rows.push(
        el(
          "div",
          "row",
          tile("activity"),
          body(
            a.active === "refresh" ? "Checking inventory" : "Maintenance in progress",
            text(a.message),
          ),
        ),
      );
    }
    for (const id of native) {
      const v = states[id].attributes;
      if (!v.in_progress) continue;
      const amount = typeof v.in_progress === "number" ? v.in_progress : v.update_percentage;
      const line = el(
        "div",
        "row",
        body(text(v.friendly_name || id), "Installing · " + text(v.latest_version)),
      );
      if (Number.isFinite(amount) && amount >= 0 && amount <= 100) {
        const p = el("progress");
        p.max = 100;
        p.value = amount;
        p.setAttribute("aria-label", text(v.friendly_name || id));
        line.append(p, note(amount + "%"));
      } else line.append(note("In progress"));
      rows.push(line);
      if (rows.length === 20) break;
    }
    list(area, "In progress", rows);
  }
  function review(g, states, a, restart) {
    if (!g) return [];
    const details = [machineID(g) + " · " + g.name];
    if (!restart) {
      const pkg = states["sensor.homelab_packages_" + g.id]?.attributes;
      if (pkg?.checked === a.checked && array(pkg.packages).length)
        details.push("Package preview · " + pkg.packages.slice(0, 12).map(text).join(", "));
      if (g.safety) details.push(recovery(g, now()) + " · " + fmt(g.safety.backup_at));
    }
    if (!restart && g.reboot) details.push("Restart required. Confirm separately.");
    return details;
  }
  return { safetyDetails, navigation, more, overview, backups, progress, review };
}

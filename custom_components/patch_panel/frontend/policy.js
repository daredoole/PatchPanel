// UI safeguards. Home Assistant and the maintenance bridge authorize independently.
export const SENSOR = "sensor.homelab_updates";
export const PLAN = "input_text.lab_update_schedule";
export const PREFIX = "input_button.lab_patch_";
export const intervals = [0, 1, 3, 6, 12, 24];
const idPattern = /^[1-9][0-9]{0,8}$/;
const validTime = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
export const array = (v) => (Array.isArray(v) ? v : []);
export const isHost = (g) =>
  Number.isInteger(g?.id) &&
  g.id >= 0 &&
  g.id < 1e9 &&
  typeof g.name === "string" &&
  g.name.length > 0 &&
  g.name.length <= 128;
export function capabilities(states, hosts, restart) {
  return array(hosts)
    .filter(
      (g) =>
        isHost(g) &&
        !(restart && g.bridge_host === true) &&
        g.policy === "apply" &&
        idPattern.test(g.id) &&
        states[PREFIX + (restart ? "restart_" : "") + g.id],
    )
    .map((g) => String(g.id));
}
export function validPlan(plan, states, hosts) {
  if (
    !Number.isSafeInteger(plan?.v) ||
    plan.v < 0 ||
    !intervals.includes(plan.c) ||
    !(
      Object.keys(plan).sort().join() === "c,r,u,v" ||
      (Object.keys(plan).sort().join() === "b,c,n,r,u,v" &&
        validBlackouts(plan.b) &&
        [0, 1, 2].includes(plan.n))
    )
  )
    return false;
  for (const kind of ["u", "r"]) {
    const spec = plan[kind];
    if (!Array.isArray(spec) || spec.length !== 5) return false;
    const [on, days, start, end, ids] = spec;
    const allowed = capabilities(states, hosts, kind === "r");
    if (
      typeof on !== "boolean" ||
      typeof days !== "string" ||
      !/^[1-7]{1,7}$/.test(days) ||
      [...new Set(days)].sort().join("") !== days ||
      typeof start !== "string" ||
      typeof end !== "string" ||
      !validTime.test(start) ||
      !validTime.test(end) ||
      start === end ||
      !Array.isArray(ids) ||
      ids.length > 64 ||
      (on && !ids.length) ||
      new Set(ids).size !== ids.length ||
      !ids.every((id) => allowed.includes(id))
    )
      return false;
  }
  return JSON.stringify(plan).length <= 255;
}

export function report(states) {
  const sensor = states[SENSOR];
  if (sensor?.state === "unavailable" || sensor?.state === "unknown") return;
  return sensor?.attributes;
}

function usable(entity) {
  // A button is "unknown" until its first press.
  return !!entity && entity.state !== "unavailable";
}

export function ready(h, enabled, now) {
  const a = report(h.states);
  return (
    enabled === true &&
    h.user?.is_owner === true &&
    h.user.is_admin === true &&
    h.connected === true &&
    typeof h.user.id === "string" &&
    h.user.id.length > 0 &&
    a?.busy === false &&
    Number.isSafeInteger(a.heartbeat) &&
    a.heartbeat <= now + 5 &&
    now - a.heartbeat < 380
  );
}

// Legacy bridges have no recovery contract. Once advertised, missing evidence blocks installs.
export function protectedTarget(a, key, now) {
  const p = a.protection;
  if (p?.v !== 1 || p.online !== true) return false;
  const id = key === "immich" || key === "scrypted" ? p.apps?.[key] : key;
  if (typeof id !== "string" || !idPattern.test(id)) return false;
  const rows = array(a.hosts).filter((g) => isHost(g) && String(g.id) === id);
  if (rows.length !== 1) return false;
  const g = rows[0],
    s = g.safety;
  return (
    g.status === "running" &&
    g.policy === "apply" &&
    s?.ready === true &&
    s.backup === "fresh" &&
    Number.isSafeInteger(s.backup_at) &&
    s.backup_at > 0 &&
    s.backup_at <= now &&
    now - s.backup_at < 86400 &&
    Number.isInteger(s.free_pct) &&
    s.free_pct >= 15 &&
    s.free_pct <= 100 &&
    ["connected", "dependencies", "services", "containers"].every((k) => s[k] === true)
  );
}
export function permitted(h, enabled, key, now) {
  if (!ready(h, enabled, now) || typeof key !== "string" || !usable(h.states[PREFIX + key]))
    return false;
  const a = h.states[SENSOR].attributes;
  if (key === "cancel") return Boolean(a.pending);
  if (key === "refresh") return !a.pending;
  if (
    a.failed !== false ||
    !Number.isSafeInteger(a.checked) ||
    a.checked > now + 5 ||
    !Number.isSafeInteger(a.max_age) ||
    a.max_age <= 0 ||
    now - a.checked >= Math.min(a.max_age, 90000) ||
    !array(a.allowed).includes(key)
  )
    return false;
  if ("protection" in a && !key.startsWith("restart_") && !protectedTarget(a, key, now))
    return false;
  if (key === "immich" || key === "scrypted") return true;
  const id = key.replace(/^restart_/, "");
  if (!idPattern.test(id)) return false;
  const rows = array(a.hosts).filter((g) => isHost(g) && String(g.id) === id);
  return (
    rows.length === 1 &&
    rows[0].status === "running" &&
    rows[0].policy === "apply" &&
    !(key.startsWith("restart_") && rows[0].bridge_host === true)
  );
}

// Revalidate against current state immediately before dispatch. No generic service names.
export function dispatch(h, enabled, request, now) {
  if (!ready(h, enabled, now))
    throw Error("Controls unavailable. Check the connection and owner access.");
  const a = h.states[SENSOR].attributes;
  const { key } = request;
  if (key === "plan") {
    if (
      a.pending ||
      !usable(h.states[PLAN]) ||
      !validPlan(request.plan, h.states, a.hosts) ||
      request.plan.v !== a.schedule?.plan?.v + 1 ||
      ("b" in request.plan && !advancedSchedule(a.schedule)) ||
      ("b" in a.schedule.plan && !("b" in request.plan)) ||
      (a.failed !== false && request.plan.u[0])
    )
      throw Error("Check times, machines and current revision. Refresh before enabling installs.");
    return h.callService("input_text", "set_value", {
      entity_id: PLAN,
      value: JSON.stringify(request.plan),
    });
  }
  if (!permitted(h, enabled, key, now)) throw Error("Action unavailable. Check the latest report.");
  let button = key;
  if (request.confirm === true) {
    if (
      key === "cancel" ||
      key === "refresh" ||
      !usable(h.states[PREFIX + "confirm"]) ||
      a.pending !== key ||
      request.expires !== a.expires ||
      !Number.isFinite(a.expires) ||
      a.expires <= now ||
      a.expires > now + 180 ||
      a.checked !== request.checked
    )
      throw Error("Selection changed or expired. Review again.");
    button = "confirm";
  } else if (a.pending && key !== "cancel") throw Error("An action is already pending.");
  return h.callService("input_button", "press", { entity_id: PREFIX + button });
}

// Classifying an entity for display never grants install permission.
export function providerOffer(h, groups, id, idle) {
  const state = h.states[id],
    d = state?.attributes,
    provider = h.entities?.[id];
  if (
    !idle ||
    h.user?.is_owner !== true ||
    h.user.is_admin !== true ||
    h.connected !== true ||
    typeof h.user.id !== "string" ||
    !h.user.id ||
    h.states[SENSOR]?.attributes?.busy ||
    h.states[SENSOR]?.attributes?.pending ||
    !groups?.installs.has(id) ||
    !(groups.docker.has(id) || groups.linux.has(id)) ||
    !/^update\.[a-z0-9_]+$/.test(id) ||
    !provider?.platform ||
    [
      "hassio",
      "homeassistant",
      "hacs",
      "marketplace",
      "homeassistant_os",
      "homeassistant_core",
    ].includes(provider.platform) ||
    state?.state !== "on" ||
    typeof state.last_updated !== "string" ||
    !Number.isFinite(Date.parse(state.last_updated)) ||
    d.device_class === "firmware" ||
    d.in_progress ||
    d.skipped_version ||
    !Number.isSafeInteger(d.supported_features) ||
    d.supported_features < 1 ||
    !(d.supported_features & 1) ||
    ![d.installed_version, d.latest_version].every(
      (v) =>
        typeof v === "string" &&
        v.trim() &&
        v.length <= 120 &&
        !["unknown", "unavailable"].includes(v),
    ) ||
    d.installed_version === d.latest_version
  )
    return null;
  return {
    id,
    group: groups.docker.has(id) ? "docker" : "linux",
    platform: provider.platform,
    owner: h.user.id,
    entry: provider.config_entry_id,
    device: provider.device_id,
    stamp: state.last_updated,
    from: d.installed_version,
    to: d.latest_version,
    pin: Boolean(d.supported_features & 2),
    backup: Boolean(d.supported_features & 8),
  };
}

export function installParams(offer) {
  const params = { entity_id: offer.id };
  if (offer.pin) params.version = offer.to;
  if (offer.backup) params.backup = true;
  return params;
}

// Metadata may constrain the selection. It can never add an install target.
export function orderRollout(members, selected, canary) {
  const group = new Map(members.map((g) => [g.ref, g]));
  const scope = new Set(selected);
  if (
    !scope.size ||
    members.length > 256 ||
    group.size !== members.length ||
    new Set(members.map((g) => g.id)).size !== members.length
  )
    throw Error("Select machines with unique identities in a fleet of at most 256 guests.");
  for (const ref of scope) {
    const g = group.get(ref);
    if (!g)
      throw Error("A selected machine or dependency has changed. Check the service settings.");
    for (const parent of g.needs) scope.add(parent);
  }
  const remaining = new Set(scope),
    ordered = [];
  while (remaining.size) {
    const next = Array.from(remaining, (ref) => group.get(ref))
      .filter((g) => g.needs.every((ref) => !remaining.has(ref)))
      .sort(
        (a, b) =>
          Number(selected.has(a.ref)) - Number(selected.has(b.ref)) ||
          Number(b.ref === canary) - Number(a.ref === canary) ||
          a.rank - b.rank ||
          a.id - b.id,
      )[0];
    if (!next) throw Error("Dependency cycle. Edit the service settings to remove the loop.");
    ordered.push(next);
    remaining.delete(next.ref);
  }
  if (canary && ordered.find((g) => selected.has(g.ref)).ref !== canary)
    throw Error("Choose a canary that does not depend on another selected guest.");
  const affected = new Set(selected);
  for (let previous = -1; previous !== affected.size; ) {
    previous = affected.size;
    for (const g of members) if (g.needs.some((ref) => affected.has(ref))) affected.add(g.ref);
  }
  return {
    targets: ordered.filter((g) => selected.has(g.ref)),
    prerequisites: ordered.filter((g) => !selected.has(g.ref)),
    downstream: members.filter((g) => affected.has(g.ref) && !selected.has(g.ref)),
  };
}

export function rolloutBlock(h, enabled, g, now, phase) {
  const key = String(g.id);
  if (g.status !== "running") return "Offline";
  if (g.policy !== "apply") return "Read only";
  if (g.reboot !== false) return g.reboot === true ? "Restart needed" : "Check restart status";
  if (!protectedTarget(report(h.states), key, now)) return "Backup or health check required";
  if (phase === "dependency") return "";
  if (phase === "verified") return g.count === 0 ? "" : "Update remains unverified";
  if (!Number.isSafeInteger(g.count) || g.count < 1) return "No eligible packages";
  if (
    !permitted(h, enabled, key, now) ||
    !usable(h.states[PREFIX + "confirm"]) ||
    !usable(h.states[PREFIX + "cancel"])
  )
    return "Owner access and current bridge approval required";
  return "";
}

// Calendar dates are inclusive in the scheduler's Eastern time zone.
export const zone = "America/New_York";
const dayMs = 86400000;
const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: zone,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  hourCycle: "h23",
});
function wall(t) {
  const parts = Object.fromEntries(eastern.formatToParts(t).map((p) => [p.type, Number(p.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
}
function instant(t) {
  // Try both offsets around a transition. The first occurrence wins on a fold.
  const options = [t - dayMs, t + dayMs].map((at) => t + at - wall(at));
  return options.sort((a, b) => a - b).find((at) => wall(at) === t);
}
function midnight(d) {
  return Date.UTC(Math.floor(d / 10000), (Math.floor(d / 100) % 100) - 1, d % 100);
}
function civil(t) {
  const d = new Date(t);
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
}
export function validBlackouts(ranges) {
  if (!Array.isArray(ranges) || ranges.length > 2) return false;
  return ranges.every(
    (pair, i) =>
      Array.isArray(pair) &&
      pair.length === 2 &&
      pair.every(
        (d) =>
          Number.isSafeInteger(d) && d >= 20000101 && d <= 20991231 && civil(midnight(d)) === d,
      ) &&
      pair[0] <= pair[1] &&
      (i === 0 || ranges[i - 1][1] < pair[0]),
  );
}

export function schedulePreview(spec, ranges, after) {
  const [on, days, start, end] = spec;
  const result = [];
  if (
    !on ||
    !days ||
    !validTime.test(start) ||
    !validTime.test(end) ||
    start === end ||
    !validBlackouts(ranges)
  )
    return result;
  const minutes = (s) => (Number(s.slice(0, 2)) * 60 + Number(s.slice(-2))) * 60000;
  let day = Math.floor(wall(after * 1000) / dayMs) * dayMs;
  for (let i = 0; i < 48 && result.length < 3; i++, day += dayMs) {
    if (!days.includes(String(new Date(day).getUTCDay() || 7))) continue;
    const a = day + minutes(start),
      b = day + minutes(end) + (end < start ? dayMs : 0);
    const conflict = ranges.find(([from, to]) => from <= civil(b - 1) && civil(a) <= to);
    if (conflict) {
      day = midnight(conflict[1]);
      continue;
    }
    const first = instant(a),
      last = instant(b);
    if (first > after * 1000 && last > first) result.push([first / 1000, last / 1000]);
  }
  return result;
}

export function advancedSchedule(data) {
  return data?.automation === 1 && data.zone === zone;
}

// Restrict the UI to the existing bridge protocol. The bridge must authorize independently.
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
    Object.keys(plan).sort().join() !== "c,r,u,v"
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

export function ready(h, enabled, now) {
  const a = h.states[SENSOR]?.attributes;
  return (
    enabled === true &&
    h.user?.is_owner === true &&
    h.user.is_admin === true &&
    h.connected !== false &&
    a?.busy === false &&
    Number.isSafeInteger(a.heartbeat) &&
    a.heartbeat <= now + 5 &&
    now - a.heartbeat < 380
  );
}

export function permitted(h, enabled, key, now) {
  if (!ready(h, enabled, now) || typeof key !== "string" || !h.states[PREFIX + key]) return false;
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
  if (key === "immich" || key === "scrypted") return true;
  const id = key.replace(/^restart_/, "");
  if (!idPattern.test(id)) return false;
  const rows = array(a.hosts).filter((g) => isHost(g) && String(g.id) === id);
  return rows.length === 1 && rows[0].status === "running" && rows[0].policy === "apply";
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
      !h.states[PLAN] ||
      !validPlan(request.plan, h.states, a.hosts) ||
      request.plan.v !== a.schedule?.plan?.v + 1 ||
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
      !h.states[PREFIX + "confirm"] ||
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

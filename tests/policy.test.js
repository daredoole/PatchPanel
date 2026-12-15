import test from "node:test";
import assert from "node:assert/strict";
import {
  permitted,
  schedulePreview,
  validBlackouts,
  orderRollout,
  rolloutBlock,
  providerOffer,
  installParams,
  ready,
  dispatch,
  validPlan,
  PLAN,
  PREFIX,
  SENSOR,
} from "../custom_components/patch_panel/frontend/policy.js";

const t = 100000;
const plan = {
  c: 6,
  v: 2,
  u: [true, "17", "23:59", "00:00", ["7"]],
  r: [true, "3", "09:00", "11:00", ["7"]],
};
test("a bridge cannot reboot itself even with an ordinary restart helper", () => {
  const { h, a } = fixture();
  a.hosts[0].bridge_host = true;
  assert(!permitted(h, true, "restart_7", t));
  assert(!validPlan(plan, h.states, a.hosts));
  assert.throws(() => dispatch(h, true, { key: "restart_7", checked: a.checked }, t));
});
function fixture() {
  const host = { id: 7, name: "compute", status: "running", policy: "apply" };
  const a = {
    pending: "",
    allowed: ["7", "restart_7", "scrypted", "immich"],
    heartbeat: t,
    checked: t - 2,
    busy: false,
    failed: false,
    hosts: [host],
    max_age: 25200,
    schedule: { plan: { v: 1 } },
  };
  const calls = [];
  const states = { [SENSOR]: { attributes: a }, [PLAN]: {} };
  for (const k of [...a.allowed, "confirm", "cancel", "refresh"]) states[PREFIX + k] = {};
  return {
    h: {
      user: { id: "owner", is_admin: true, is_owner: true },
      connected: true,
      states,
      callService: (...args) => calls.push(args),
    },
    a,
    host,
    calls,
    states,
  };
}
test("only the connected owner can request actions with explicit opt-in", () => {
  const { h, a, states, calls } = fixture();
  assert(ready(h, true, t));
  for (const end of [false, undefined, 1, "true"]) assert(!ready(h, end, t));
  for (const user of [undefined, { is_admin: true }, { is_owner: true }]) {
    assert.throws(() => dispatch({ ...h, user }, true, { key: "refresh" }, t));
  }
  assert(!ready({ ...h, connected: false }, true, t));
  assert(!ready({ ...h, connected: undefined }, true, t));
  assert(!ready({ ...h, user: { ...h.user, id: "" } }, true, t));
  delete states[SENSOR];
  assert(!ready(h, true, t));
  states[SENSOR] = { attributes: a };
  for (const heartbeat of [null, "1", NaN, t - 380, t + 10])
    assert(!ready({ ...h, states: { [SENSOR]: { attributes: { ...a, heartbeat } } } }, true, t));
  a.busy = true;
  assert(!permitted(h, true, "refresh", t));
  assert.equal(calls.length, 0);
});
test("a cached report cannot authorize requests during a bridge or helper outage", () => {
  const { h, a, states, calls } = fixture();
  for (const state of ["unavailable", "unknown"]) {
    states[SENSOR].state = state;
    for (const key of ["refresh", "7", "restart_7", "plan"])
      assert.throws(() => dispatch(h, true, { key, plan }, t));
  }
  states[SENSOR].state = "2";
  states[PLAN].state = "unavailable";
  assert.throws(() => dispatch(h, true, { key: "plan", plan }, t));
  states[PREFIX + "7"].state = "unavailable";
  assert(!permitted(h, true, "7", t));
  states[PREFIX + "7"].state = "unknown";
  assert(permitted(h, true, "7", t));
  Object.assign(a, { pending: "7", expires: t + 20 });
  states[PREFIX + "confirm"].state = "unavailable";
  const req = { key: "7", confirm: true, expires: a.expires, checked: a.checked };
  assert.throws(() => dispatch(h, true, req, t));
  assert.deepEqual(calls, []);
});
test("restrict the target set even when supplied data is inconsistent", () => {
  const { h, a, host, calls, states } = fixture();
  for (const key of [
    7,
    null,
    "0",
    "all",
    "confirm",
    "bad",
    "restart_all",
    "07",
    "restart_0",
    "7.0",
    "7 ",
    "restart_7_7",
    "9",
  ]) {
    a.allowed.push(key);
    states[PREFIX + key] = {};
    assert.throws(() => dispatch(h, true, { key }, t));
  }
  assert(!permitted(h, true, "8", t));
  assert(!permitted(h, true, "cancel", t));
  for (const key of ["restart_7", "7", "immich", "scrypted", "refresh"])
    assert(permitted(h, true, key, t));
  for (const attr of [
    { failed: true },
    { checked: t + 20 },
    { checked: t - 25200 },
    { checked: null },
    { max_age: null },
    { max_age: 0 },
    { allowed: [] },
    { allowed: null },
    { hosts: [host, host] },
    { hosts: [null, {}] },
    { hosts: null },
  ]) {
    assert(
      !permitted(
        { ...h, states: { ...states, [SENSOR]: { attributes: { ...a, ...attr } } } },
        true,
        "7",
        t,
      ),
    );
  }
  for (const diff of [
    { policy: "audit" },
    { status: "stopped" },
    { name: null },
    { name: "" },
    { name: "x".repeat(140) },
    { id: -1 },
    { id: 1e9 },
    { id: 0 },
    { id: 8 },
  ]) {
    a.hosts = [{ ...host, ...diff }];
    assert(!permitted(h, true, "7", t));
  }
  assert.equal(calls.length, 0);
});
test("fresh confirmation stays bound to action, inventory and expiry", () => {
  const { h, a, calls, states } = fixture();
  const key = "restart_7",
    req = { key, confirm: true, checked: a.checked, expires: t + 100.5 };
  const send = (r) => dispatch(h, true, r, t);
  send({ key });
  assert.equal(calls.at(-1)[2].entity_id, PREFIX + key);
  assert.throws(() => send(req));
  a.pending = key;
  a.expires = req.expires;
  assert.throws(() => send({ key }));
  assert.throws(() => send({ ...req, key: "cancel" }));
  assert.throws(() => send({ ...req, key: "refresh" }));
  assert.throws(() => send({ ...req, checked: 0 }));
  assert.throws(() => send({ ...req, expires: t + 1 }));
  assert.throws(() => send({ ...req, key: "7" }));
  delete states[PREFIX + "confirm"];
  assert.throws(() => send(req));
  states[PREFIX + "confirm"] = {};
  for (const expires of [null, t, t + 181]) {
    a.expires = expires;
    assert.throws(() => send({ ...req, expires }));
  }
  a.expires = req.expires;
  send(req);
  assert.deepEqual(calls.at(-1), ["input_button", "press", { entity_id: PREFIX + "confirm" }]);
  send({ key: "cancel" });
  assert.equal(calls.length, 3);
});
test("reject stale, malformed and out-of-scope plans", () => {
  const { h, a, states, calls } = fixture();
  const send = (p) => dispatch(h, true, { key: "plan", plan: p }, t);
  for (const patch of [
    { v: -1 },
    { v: 1 },
    { v: "2" },
    { c: 4 },
    { extra: "x" },
    { r: null },
    { r: [] },
    { u: "" },
  ])
    assert.throws(() => send({ ...plan, ...patch }));
  for (const [i, v] of [
    [0, 1],
    [1, 1],
    [1, ""],
    [1, "77"],
    [1, "71"],
    [1, "8"],
    [2, 1],
    [3, 2],
    [2, "4:10"],
    [3, "24:00"],
    [3, "23:59"],
    [4, []],
    [4, "7"],
    [4, ["7", "7"]],
    [4, ["restart_7"]],
    [4, Array(65).fill("7")],
  ]) {
    const p = structuredClone(plan);
    p.u[i] = v;
    assert.throws(() => send(p));
  }
  assert(!validPlan(null, states, []));
  a.failed = true;
  assert.throws(() => send(plan));
  a.failed = false;
  a.pending = "7";
  assert.throws(() => send(plan));
  a.pending = "";
  delete states[PLAN];
  assert.throws(() => send(plan));
  states[PLAN] = {};
  delete states[PREFIX + "restart_7"];
  assert.throws(() => send(plan));
  states[PREFIX + "restart_7"] = {};
  assert.equal(calls.length, 0);
  send(plan);
  assert.deepEqual(calls[0], [
    "input_text",
    "set_value",
    { entity_id: PLAN, value: JSON.stringify(plan) },
  ]);
  const off = { ...plan, u: [false, "7", "03:00", "05:00", []] };
  a.failed = true;
  send(off);
  const large = structuredClone(plan);
  for (let id = 10; id < 60; id++) {
    a.hosts.push({ ...a.hosts[0], id });
    states[PREFIX + id] = {};
    large.u[4].push(String(id));
  }
  assert(!validPlan(large, states, a.hosts));
});

test("Only explicitly enabled, ready providers can request a single installation", () => {
  const id = "update.media";
  const attributes = { installed_version: "1", latest_version: "2", supported_features: 11 };
  const h = {
    connected: true,
    user: { id: "owner", is_admin: true, is_owner: true },
    states: { [id]: { state: "on", last_updated: "2026-01-01T00:00:00Z", attributes } },
    entities: { [id]: { platform: "example", device_id: "demo" } },
  };
  const groups = { docker: new Set([id]), linux: new Set(), installs: new Set([id]) };
  const offer = () => providerOffer(h, groups, id, true);
  assert.deepEqual(installParams(offer()), { entity_id: id, version: "2", backup: true });
  assert.equal(offer().group, "docker");
  const original = offer();
  for (const last_updated of [undefined, null, "invalid"]) {
    assert.equal(
      providerOffer(
        { ...h, states: { [id]: { ...h.states[id], last_updated } } },
        groups,
        id,
        true,
      ),
      null,
    );
  }
  assert.equal(providerOffer({ ...h, connected: undefined }, groups, id, true), null);
  assert.equal(providerOffer({ ...h, user: { ...h.user, id: "" } }, groups, id, true), null);
  assert.notDeepEqual(
    providerOffer({ ...h, user: { ...h.user, id: "other" } }, groups, id, true),
    original,
  );
  assert.equal(providerOffer(h, groups, id, false), null);
  assert.equal(providerOffer(h, undefined, id, true), null);
  groups.docker.clear();
  assert.equal(offer(), null);
  groups.linux.add(id);
  assert.equal(offer().group, "linux");
  attributes.supported_features = 1;
  assert.deepEqual(installParams(offer()), { entity_id: id });
  for (const change of [
    { installed_version: "unknown" },
    { latest_version: " " },
    { latest_version: "1" },
    { latest_version: "x".repeat(121) },
    { installed_version: null },
    { skipped_version: "2" },
    { in_progress: true },
    { device_class: "firmware" },
    ...[-1, 0, 2, 4, 8, "1", null].map((supported_features) => ({ supported_features })),
  ]) {
    h.states[id].attributes = { ...attributes, ...change };
    assert.equal(offer(), null);
  }
  h.states[id].attributes = attributes;
  for (const platform of [
    "hacs",
    "marketplace",
    "hassio",
    "homeassistant",
    "homeassistant_core",
    "homeassistant_os",
    null,
  ]) {
    h.entities[id].platform = platform;
    assert.equal(offer(), null);
  }
  h.entities[id].platform = "example";
  for (const change of [
    { connected: false },
    { user: {} },
    { user: { is_owner: true } },
    { entities: {} },
    { states: {} },
    { states: { [id]: { state: "off" } } },
    ...[{ busy: true }, { pending: "7" }].map((attributes) => ({
      states: { ...h.states, [SENSOR]: { attributes } },
    })),
  ]) {
    assert.equal(providerOffer({ ...h, ...change }, groups, id, true), null);
  }
  groups.installs.clear();
  assert.equal(offer(), null);
});

test("strict recovery evidence is target-specific and checked again at confirmation", () => {
  const { a, h, host, calls } = fixture();
  const s = (host.safety = {
    ready: true,
    backup: "fresh",
    backup_at: t - 1,
    connected: true,
    free_pct: 15,
    dependencies: true,
    services: true,
    containers: true,
  });
  a.protection = { v: 1, online: true, apps: { immich: "7" } };
  const may = (key = "7") => permitted(h, true, key, t);
  assert(may());
  assert(may("immich"));
  assert(!may("scrypted"));
  for (const [k, v] of Object.entries({ ...s, backup_at: t - 1 })) {
    const old = s[k];
    delete s[k];
    assert(!may(), k);
    s[k] = old;
  }
  for (const [k, v] of [
    ["backup_at", 0],
    ["backup_at", t + 1],
    ["backup_at", t - 86400],
    ["free_pct", 14],
    ["free_pct", 101],
    ["ready", 1],
    ["backup", "stale"],
  ]) {
    const old = s[k];
    s[k] = v;
    assert(!may());
    s[k] = old;
  }
  const good = a.protection;
  for (const p of [
    null,
    { v: 2 },
    { v: 1 },
    { ...good, apps: null },
    { ...good, apps: { immich: "07" } },
  ]) {
    a.protection = p;
    assert(!may("immich"));
    assert(may("restart_7"));
  }
  a.protection = good;
  a.hosts.push(host);
  assert(!may());
  a.hosts.pop();
  host.status = "offline";
  assert(!may());
  host.status = "running";
  host.policy = "audit_only";
  assert(!may());
  host.policy = "apply";
  delete host.safety;
  assert(!may());
  host.safety = s;
  a.pending = "7";
  a.expires = t + 60;
  a.protection.online = false;
  assert.throws(() =>
    dispatch(h, true, { key: "7", confirm: true, expires: a.expires, checked: a.checked }, t),
  );
  assert(may("cancel"));
  assert.equal(calls.length, 0);
});

test("fleet order honors prerequisites, impact, stable ties and explicit selection", () => {
  const guest = (id, rank = 1, ...needs) => ({ ref: String(id), id, rank, needs });
  const all = [
    guest(8, 0, "9"),
    guest(9, 2, "7"),
    guest(7),
    guest(6),
    guest(5, 0),
    guest(11, 1, "8"),
    guest(10, 1, "11"),
  ];
  const chosen = new Set(["8", "5", "7", "6"]);
  const { targets, prerequisites, downstream } = orderRollout(all, chosen);
  assert.deepEqual(
    targets.map((g) => g.id),
    [5, 6, 7, 8],
  );
  assert.deepEqual(
    prerequisites.map((g) => g.id),
    [9],
  );
  assert.deepEqual(
    downstream.map((g) => g.id),
    [9, 11, 10],
  );
  assert.deepEqual([...chosen], ["8", "5", "7", "6"]);
  assert.equal(orderRollout(all, chosen, "7").targets[0].id, 7);
  assert.throws(() => orderRollout(all, chosen, "8"), /canary/);
  for (const invalid of [
    [],
    [guest(5, 0, "5")],
    [guest(5, 0, "8"), guest(8, 0, "5")],
    [guest(5), guest(5)],
    [guest(5), { ...guest(5), ref: "other" }],
    Array.from({ length: 257 }, (_, i) => guest(i)),
  ])
    assert.throws(() => orderRollout(invalid, new Set(["5"])));
  assert.throws(() => orderRollout(all, new Set()));
});
test("rollout blocks failures, incomplete reports, revoked access and missing helpers", () => {
  const { h, a, host, states } = fixture();
  a.protection = { v: 1, online: true };
  Object.assign(host, {
    count: 2,
    reboot: false,
    safety: {
      ready: true,
      backup: "fresh",
      backup_at: t - 2,
      free_pct: 25,
      connected: true,
      dependencies: true,
      services: true,
      containers: true,
    },
  });
  const block = (change = {}, phase = "target") =>
    rolloutBlock(h, true, { ...host, ...change }, t, phase);
  assert.equal(block(), "");
  for (const change of [
    { status: "stopped" },
    { policy: "audit_only" },
    { reboot: true },
    { count: 0 },
    { count: "2" },
  ])
    assert(block(change));
  assert(block({}, "verified"));
  assert(block({ reboot: null }));
  assert.equal(block({ count: 0 }, "verified"), "");
  assert.equal(block({ count: 0 }, "dependency"), "");
  for (const key of ["confirm", "cancel", "7"]) {
    const value = states[PREFIX + key];
    delete states[PREFIX + key];
    assert(block());
    states[PREFIX + key] = value;
  }
  host.safety.services = false;
  assert(block({}, "dependency"));
});

test("extended plans require bridge support and cannot silently drop blackout rules", () => {
  const { h, a, calls } = fixture();
  const send = (p) => dispatch(h, true, { key: "plan", plan: p }, t);
  const extended = { ...plan, b: [[20261223, 20261228]], n: 2 };
  assert.throws(() => send(extended));
  a.schedule.automation = 1;
  assert.throws(() => send(extended));
  a.schedule.zone = "America/New_York";
  for (const n of [3, null, true, "1"]) assert.throws(() => send({ ...extended, n }));
  for (const b of [
    null,
    ["20260201"],
    [[1]],
    [[20260229, 20260301]],
    [[20991232, 20991232]],
    [[19991231, 20000101]],
    [[20260310, 20260305]],
    [
      [20260101, 20260301],
      [20260301, 20260302],
    ],
    [[], [], []],
  ]) {
    assert(!validBlackouts(b));
    assert.throws(() => send({ ...extended, b }));
  }
  assert.equal(calls.length, 0);
  send(extended);
  assert.deepEqual(JSON.parse(calls[0][2].value), extended);
  a.schedule.plan = { ...extended, v: 1 };
  assert.throws(() => send(plan));
  send({ ...extended, b: [], n: 0 });
  assert(
    validBlackouts([
      [20240229, 20240301],
      [20240302, 20240302],
    ]),
  );
});
test("Eastern calendar uses the first repeated boundary and skips nonexistent times", () => {
  const next = (start, end, date, blocks = [], days = "7") =>
    schedulePreview([true, days, start, end, []], blocks, Date.parse(date) / 1000).map((pair) =>
      pair.map((t) => new Date(t * 1000).toISOString().slice(0, 16)),
    );
  assert.deepEqual(next("01:15", "02:30", "2026-11-01")[0], [
    "2026-11-01T05:15",
    "2026-11-01T07:30",
  ]);
  assert.equal(next("02:15", "03:30", "2027-03-13")[0][0], "2027-03-21T06:15");
  assert.equal(next("01:15", "02:30", "2027-03-13")[0][0], "2027-03-21T05:15");
  assert.equal(next("03:00", "04:00", "2026-12-20T08:00:00Z")[0][0], "2026-12-27T08:00");
  assert.equal(
    next("23:00", "03:00", "2026-12-20", [[20261221, 20261224]])[0][0],
    "2026-12-28T04:00",
  );
  assert.equal(
    next("23:00", "00:00", "2026-12-20", [[20261221, 20261224]])[0][0],
    "2026-12-21T04:00",
  );
  assert.equal(
    next("15:00", "18:00", "2026-12-20", [
      [20261220, 20271231],
      [20280102, 20280102],
    ])[0][0],
    "2028-01-09T20:00",
  );
  assert.deepEqual(next("15:00", "15:00", "2026-12-20"), []);
  assert.deepEqual(schedulePreview([false, "7", "03:00", "04:00", []], [], t), []);
  assert.deepEqual(next("03:00", "05:00", "2026-12-20", [], ""), []);
  assert.deepEqual(next("03:00", "", "2026-12-20"), []);
  assert.deepEqual(next("", "03:00", "2026-12-20"), []);
  assert.deepEqual(next("01:00", "03:00", "2026-12-20", [[0, 0]]), []);
});

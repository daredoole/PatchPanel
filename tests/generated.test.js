// Exercise the shipped policy against in-memory fixtures only.
import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import {
  PLAN,
  orderRollout,
  PREFIX,
  SENSOR,
  dispatch,
  installParams,
  providerOffer,
} from "../custom_components/patch_panel/frontend/policy.js";

const numRuns = Number(process.env.FC_RUNS ?? 1000);
assert(Number.isInteger(numRuns) && numRuns >= 1 && numRuns <= 50000);
const seed = Number(process.env.FC_SEED ?? Date.now() | 0);
assert(Number.isInteger(seed) && seed === (seed | 0));
console.log("Generated policy tests", { seed, numRuns });
const check = (...args) => fc.assert(fc.property(...args), { numRuns, seed });

const now = 200000;
const guest = fc.integer({ min: 1, max: 999999999 });
const features = fc.integer({ min: 0, max: 31 });
const owner = { id: "owner", is_owner: true, is_admin: true };
function fleet(ids) {
  const calls = [];
  const hosts = ids.map((id) => ({
    id,
    name: "Guest " + id,
    policy: "apply",
    status: "running",
    reboot: true,
  }));
  const allowed = ids.flatMap((id) => [String(id), "restart_" + id]);
  const report = {
    hosts,
    allowed,
    heartbeat: now,
    checked: now - 30,
    max_age: 600,
    busy: false,
    failed: false,
    pending: "",
    schedule: { plan: { v: 0 } },
  };
  const states = { [SENSOR]: { attributes: report }, [PLAN]: {} };
  for (const k of [...allowed, "confirm", "cancel"]) states[PREFIX + k] = {};
  const h = {
    user: { ...owner },
    connected: true,
    states,
    callService: (...args) => calls.push(args),
  };
  return { calls, h, report };
}

function blocked(send, calls) {
  assert.throws(send, {
    message: /^(Controls unavailable|Action unavailable|Selection changed|Check times)/,
  });
  assert.deepEqual(calls, []);
}

test("Guest selection and confirmation stay separate across changes in eligibility", () => {
  check(guest, fc.boolean(), fc.integer({ min: 1, max: 180 }), (id, restart, ttl) => {
    const key = restart ? "restart_" + id : String(id);
    const { h, report, calls } = fleet([id]);
    dispatch(h, true, { key }, now);
    assert.deepEqual(calls, [["input_button", "press", { entity_id: PREFIX + key }]]);
    calls.length = 0;
    report.pending = key;
    report.expires = now + ttl;
    const confirm = { key, confirm: true, expires: report.expires, checked: report.checked };
    const send = () => dispatch(h, true, confirm, now);
    for (const change of [
      { checked: now },
      { pending: "" },
      { pending: restart ? String(id) : "restart_" + id },
      { expires: report.expires + 1 },
      { allowed: [] },
      { busy: true },
      { failed: true },
      { hosts: [...report.hosts, ...report.hosts] },
      { hosts: [{ ...report.hosts[0], policy: "audit_only" }] },
      { hosts: [{ ...report.hosts[0], status: "stopped" }] },
    ]) {
      const initial = { ...report };
      Object.assign(report, change);
      blocked(send, calls);
      Object.assign(report, initial);
    }
    h.user.is_owner = false;
    blocked(send, calls);
    h.user.is_owner = true;
    blocked(() => dispatch(h, false, confirm, now), calls);
    blocked(() => dispatch(h, true, confirm, report.expires), calls);
    send();
    assert.deepEqual(calls, [["input_button", "press", { entity_id: PREFIX + "confirm" }]]);
  });
});

test("Freshness limits are enforced independently of the requested guest", () => {
  check(guest, fc.integer({ min: 1, max: 180000 }), fc.boolean(), (id, maxAge, restart) => {
    const { h, report, calls } = fleet([id]);
    const key = restart ? "restart_" + id : String(id);
    const send = () => dispatch(h, true, { key }, now);
    report.max_age = maxAge;
    const cutoff = now - Math.min(90000, maxAge);
    for (const checked of [now + 6, cutoff, cutoff - 1]) {
      report.checked = checked;
      blocked(send, calls);
    }
    report.checked = cutoff + 1;
    for (const heartbeat of [now - 380, now + 6]) {
      report.heartbeat = heartbeat;
      blocked(send, calls);
    }
    report.heartbeat = now - 379;
    send();
    assert.deepEqual(calls, [["input_button", "press", { entity_id: PREFIX + key }]]);
  });
});

const minute = fc.integer({ min: 0, max: 1439 });
function time(m) {
  return [Math.floor(m / 60), m % 60].map((v) => String(v).padStart(2, "0")).join(":");
}
const days = fc
  .subarray(["1", "2", "3", "4", "5", "6", "7"], { minLength: 1 })
  .map((v) => v.join(""));
test("Install and reminder windows round trip as one revision without pressing a button", () => {
  check(
    fc.uniqueArray(guest, { minLength: 2, maxLength: 5 }),
    days,
    minute,
    fc.integer({ min: 1, max: 1439 }),
    fc.integer({ min: 0, max: 1000000 }),
    fc.constantFrom(0, 1, 3, 6, 12, 24),
    (ids, week, start, duration, v, c) => {
      const { h, report, calls } = fleet(ids);
      report.schedule.plan.v = v;
      const end = (start + duration) % 1440;
      const plan = {
        v: v + 1,
        c,
        u: [true, week, time(start), time(end), ids.slice(1).map(String)],
        r: [true, week, time(end), time(start), [String(ids[0])]],
      };
      const save = (p) => dispatch(h, true, { key: "plan", plan: p }, now);
      blocked(() => save({ ...plan, v }), calls);
      for (const k of ["u", "r"]) {
        const [enabled, d, from, to, targets] = plan[k];
        for (const invalid of [
          [enabled, d + d, from, to, targets],
          [enabled, d, from, from, targets],
          [enabled, d, from, to, []],
          [enabled, d, from, to, [...targets, ...targets]],
          [enabled, d, from, to, ["0"]],
        ])
          blocked(() => save({ ...plan, [k]: invalid }), calls);
      }
      save(plan);
      assert.deepEqual(calls, [
        ["input_text", "set_value", { entity_id: PLAN, value: JSON.stringify(plan) }],
      ]);
    },
  );
});

test("Schedules respect the helper length limit even for large inventories", () => {
  check(fc.integer({ min: 1, max: 64 }), fc.integer({ min: 0, max: 999999900 }), (size, offset) => {
    const ids = Array.from({ length: size }, (_, i) => offset + i + 1);
    const { h, calls } = fleet(ids);
    const plan = {
      c: 6,
      v: 1,
      u: [true, "1", "01:00", "02:00", ids.map(String)],
      r: [false, "7", "02:00", "03:00", []],
    };
    const save = () => dispatch(h, true, { key: "plan", plan }, now);
    const value = JSON.stringify(plan);
    if (value.length > 255) blocked(save, calls);
    else {
      save();
      assert.deepEqual(calls, [["input_text", "set_value", { entity_id: PLAN, value }]]);
    }
  });
});

test("Provider options can only narrow the explicitly selected update", () => {
  check(
    guest,
    features,
    fc.boolean(),
    fc.integer({ min: 1, max: 9999 }),
    (suffix, flags, docker, version) => {
      const id = "update.demo_" + suffix;
      const group = docker ? "docker" : "linux";
      const groups = { installs: new Set([id]), linux: new Set(), docker: new Set() };
      const { h, report, calls } = fleet([]);
      const latest = String(version + 1);
      const attributes = {
        installed_version: String(version),
        latest_version: latest,
        supported_features: flags,
      };
      h.states[id] = { state: "on", last_updated: "2026-01-01T00:00:00Z", attributes };
      h.entities = { [id]: { platform: "sample" } };
      const offer = () => providerOffer(h, groups, id, true);
      assert.equal(offer(), null);
      groups[group].add(id);
      groups.installs.clear();
      assert.equal(offer(), null);
      groups.installs.add(id);
      report.busy = true;
      assert.equal(offer(), null);
      report.busy = false;
      h.user.is_owner = false;
      assert.equal(offer(), null);
      h.user.is_owner = true;
      attributes.in_progress = true;
      assert.equal(offer(), null);
      attributes.in_progress = false;
      const result = offer();
      if (flags % 2 === 0) assert.equal(result, null);
      else {
        const params = { entity_id: id };
        if (flags % 4 >= 2) params.version = latest;
        if (flags % 16 >= 8) params.backup = true;
        assert.equal(result.group, group);
        assert.deepEqual(installParams(result), params);
      }
      assert.deepEqual(calls, []);
    },
  );
});

test("a generated acyclic rollout never adds unselected guests or inverts prerequisites", () => {
  check(
    fc.array(
      fc.record({ parent: fc.nat(200), rank: fc.integer({ min: 0, max: 2 }), pick: fc.boolean() }),
      { minLength: 1, maxLength: 40 },
    ),
    (rows) => {
      const members = rows.map(({ rank, parent }, i) => ({
        id: i + 1,
        ref: String(i),
        needs: i ? [String(parent % i)] : [],
        rank,
      }));
      const selected = new Set(members.filter((g, i) => i === 0 || rows[i].pick).map((g) => g.ref));
      const result = orderRollout(members, selected).targets;
      assert.deepEqual(new Set(result.map((g) => g.ref)), selected);
      assert.equal(result.length, selected.size);
      result.forEach((g, i) => {
        let dep = g.needs[0];
        while (dep) {
          if (selected.has(dep)) assert(result.slice(0, i).some((v) => v.ref === dep));
          dep = members[Number(dep)].needs[0];
        }
      });
    },
  );
});

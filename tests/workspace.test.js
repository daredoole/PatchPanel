import { test } from "node:test";
import assert from "node:assert/strict";
import {
  telemetry,
  recovery,
  phaseLabel,
} from "../custom_components/patch_panel/frontend/workspace.js";
import { protectedTarget } from "../custom_components/patch_panel/frontend/policy.js";
const now = 1800000000;
const data = {
  v: 1,
  checked: now,
  store: "Archive 1",
  free: 0,
  total: 100,
  jobs: [{ id: 10, phase: "copying", percent: 0 }],
};
const read = (attrs, state = "running") =>
  telemetry({ state, attributes: { ...data, ...attrs } }, now);
test("An absent provider remains distinct from a delayed one", () => {
  assert.equal(telemetry(undefined, now), null);
  assert.equal(read({}).running, true);
  assert.equal(read({ jobs: [] }, "idle").running, false);
  assert.equal(read({ checked: now - 379 }).checked, now - 379);
  for (const v of [
    null,
    {},
    ...["unknown", "unavailable", "idle"].map((state) => ({ state, attributes: data })),
  ].slice(1))
    assert.equal(telemetry(v, now).delayed, true);
});
test("Invalid, ambiguous, oversized or stale backup reports have no current status", () => {
  for (const attrs of [
    { v: 0 },
    { checked: now - 380 },
    { checked: now + 6 },
    { free: -1 },
    { total: 0 },
    { free: 101 },
    { store: "<script>" },
    { total: 1.1 },
    { jobs: 1 },
    { jobs: [null] },
    { jobs: Array.from({ length: 129 }, (_, i) => ({ id: i + 1, phase: "finished" })) },
    { jobs: [...data.jobs, ...data.jobs] },
    ...[
      { id: 0 },
      { id: "10" },
      { percent: -1 },
      { percent: 0.5 },
      { percent: 101 },
      { phase: "done" },
      { phase: "finished" },
    ].map((d) => ({ jobs: [{ ...data.jobs[0], ...d }] })),
  ])
    assert.deepEqual(read(attrs), { delayed: true });
});
test("Health, expiry and permission remain independent of task completion", () => {
  const g = {
    id: 10,
    status: "running",
    policy: "apply",
    safety: { backup: "fresh", backup_at: now - 86399 },
  };
  assert.equal(recovery(g, now), "Fresh backup");
  assert.equal(recovery(g, now + 1), "Backup expired");
  assert.equal(recovery(g, now - 86400), "No recent backup confirmed");
  const done = read({ jobs: [{ id: 10, phase: "finished" }] }, "idle");
  assert.equal(phaseLabel(done.jobs[0]), "Copy finished");
  assert.equal(
    protectedTarget({ hosts: [g], protection: { online: true, v: 1 }, ...done }, "10", now),
    false,
  );
  assert.equal(phaseLabel(data.jobs[0]), "Backing up · 0%");
  assert.equal(phaseLabel({ phase: "copying" }), "Backing up");
});

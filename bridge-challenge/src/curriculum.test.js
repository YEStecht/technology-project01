import test from "node:test";
import assert from "node:assert/strict";
import { MISSIONS, FREE } from "./missions.js";
import { createProgress } from "./mission-progress.js";
import { availableTools, TOOLS } from "./construction-tools.js";
import { startSession } from "./mission-experiment.js";
import { eraserTap, createPointerInteraction } from "./editor-pointers.js";
import { buildFixture } from "../test-support/mission-designs.js";

function score(m, version = m.version, economy = 100) {
  return {
    mode: "mission",
    missionId: m.id,
    version,
    economy,
    strength: 300,
    service: 200,
    total: economy + 500,
    cost: 200,
    maxStructuralUse: 0.2,
    safetyMargin: 0.8,
    maxDeflectionM: 0.001,
  };
}
function memory(initial) {
  let state = initial;
  return {
    load: () => structuredClone(state),
    save: (next) => {
      state = structuredClone(next);
    },
  };
}
test("chapter opens construction tools in order; acknowledged lessons remain available on reload and replay", () => {
  const repo = memory(null);
  let p = createProgress(repo);
  assert.deepEqual(availableTools(p.toolOrder), ["road", "erase", "pan"]);
  assert.equal(p.seen("road"), false);
  p.acknowledge(["road", "erase"]);
  p.approve(score(MISSIONS[0]));
  p = createProgress(repo);
  assert.ok(p.seen("erase") && p.seen("road") && !p.seen("pier"));
  assert.deepEqual(availableTools(p.toolOrder), ["road", "erase", "pier", "pan"]);
  p.approve(score(MISSIONS[1]));
  assert.deepEqual(availableTools(p.toolOrder), Object.keys(TOOLS));
  assert.ok(p.unlocked(MISSIONS[0].id));
  for (const t of Object.values(TOOLS)) assert.ok(t.name && t.role && t.use);
});

test("all v1 approvals, free design and versioned bests survive migration and lower new scores", () => {
  const scores = MISSIONS.map((m) => score(m, "ch1-v1", 250));
  const repo = memory({ best: Object.fromEntries(scores.map((s) => [s.missionId, s])) });
  let p = createProgress(repo);
  assert.ok(p.unlocked(FREE));
  assert.equal(p.toolOrder, 8);
  assert.equal(p.best(MISSIONS[0].id), undefined);
  assert.deepEqual(p.previous(MISSIONS[0].id), [scores[0]]);
  assert.deepEqual(p.best(MISSIONS[4].id), scores[4]);
  const fresh = score(MISSIONS[0]);
  assert.equal(p.approve(fresh), false);
  p = createProgress(repo);
  assert.deepEqual(p.best(MISSIONS[0].id), fresh);
  assert.deepEqual(p.previous(MISSIONS[0].id), [scores[0]]);
  assert.ok(p.unlocked(FREE));
  assert.equal(p.approve(scores[0]), false);
});
test("partial v1 progress survives a new tool acknowledgement and retries", () => {
  const a = MISSIONS[0],
    old = score(a, "ch1-v1");
  const repo = memory({ best: { [a.id]: old } });
  const first = createProgress(repo),
    other = createProgress(repo);
  first.approve(score(MISSIONS[1]));
  other.acknowledge(["road"]);
  const restored = createProgress(repo);
  assert.equal(restored.toolOrder, 3);
  assert.ok(
    restored.approved(a.id) && restored.unlocked(MISSIONS[2].id) && !restored.unlocked(MISSIONS[3].id)
  );
  assert.deepEqual(restored.previous(a.id), [old]);
});

test("worker checks the unlocked tools independently and accepts them on a later replay", () => {
  const mission = MISSIONS[1];
  const d = buildFixture(mission, { panels: 2 });
  assert.equal(startSession(d, mission.id, {}, 2).error.failureDetails[0].code, "tool_locked");
  assert.ok(startSession(d, mission.id, {}, 3).advance(Infinity).score);
  const pier = buildFixture(mission, { piers: [5] });
  assert.equal(startSession(pier, mission.id, {}, 1).error.failureDetails[0].code, "tool_locked");
});
test("each early mission can be approved on its first run with a road-only design", () => {
  const schedules = [{ walker: 1 }, { walker: 1, bicycle: 1 }, { bicycle: 3 }, { car: 2 }];
  MISSIONS.slice(0, 4).forEach((m, i) => {
    assert.deepEqual(m.traffic, schedules[i]);
    assert.ok(startSession(buildFixture(m, {}), m.id).advance(Infinity).score);
  });
});

const member = { kind: "member", id: "M1" };
const touch = (x = 0, id = 1) => ({ x, y: 0, id, type: "touch" });
test("release must hit the same object and tolerate touch jitter; excursions, empty hits and other types cancel", () => {
  assert.deepEqual(eraserTap(touch(), member).released(touch(8), member), member);
  const mouse = { ...touch(), type: "mouse" };
  assert.equal(eraserTap(mouse, member).released(touch(8), member), null);
  assert.equal(eraserTap(mouse, member).released(mouse, { ...member, kind: "pier" }), null);
  assert.equal(eraserTap(touch(), null).released(touch(), member), null);
  const tap = eraserTap(touch(), member);
  tap.track(touch(30));
  assert.equal(tap.released(touch(), member), null);
});
test("cancel and two-finger navigation never commit an erase; a new tap commits once", () => {
  let tap,
    edits = 0;
  const p = createPointerInteraction({
    begin: (v) => {
      tap = eraserTap(v, member);
    },
    update: (v) => tap.track(v),
    cancel: () => {
      tap = null;
    },
    navigate: () => {},
    finish: (v) => {
      if (tap.released(v, member)) edits++;
    },
  });
  p.down(touch());
  p.end(touch(), true);
  p.down(touch());
  p.down(touch(20, 2));
  p.end(touch(20, 2));
  p.end(touch());
  assert.equal(edits, 0);
  p.down(touch());
  p.end(touch());
  p.end(touch());
  assert.equal(edits, 1);
});

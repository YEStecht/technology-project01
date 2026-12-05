import test from "node:test";
import assert from "node:assert/strict";
import { addDesignMember, addPier, createEditHistory, movePier } from "./bridge-model.js";
import { FREE, MISSIONS } from "./missions.js";
import {
  designCost,
  groundAt,
  initialDesign,
  PRICES,
  terrainProblem,
  touchesZone,
} from "./mission-design.js";
import { evaluateMission, runMission, startSession } from "./mission-experiment.js";
import { createProgress, localProgressRepository } from "./mission-progress.js";
import { MAX_COUNT, TRAFFIC } from "./traffic.js";
import { playTraffic } from "./traffic-controls.js";
import { buildFixture, CASES } from "../test-support/mission-designs.js";

import legacySites from "../test-support/legacy-sites.json" with {type:"json"};
const [village, tourism, budget, valley] = MISSIONS;
const [shipping, freight] = legacySites;
const point = (x, y) => ({ x, y });
const run = (m, design, counts) => {
  // Preserve mechanics coverage for the archived v1 sites behind the curriculum gate.
  const session = m.inDevelopment ? runMission(design, m) : startSession(design, m.id, counts);
  return session.error ? { error: session.error } : session.advance(Infinity);
};
test("chapter catalogue includes ordered, grid-aligned sites, valid schedules and lesson criteria", () => {
  assert.equal(MISSIONS.length, 8);
  assert.equal(new Set(MISSIONS.map((m) => m.id)).size, 8);
  for (const [i, m] of MISSIONS.entries()) {
    assert.equal(m.order, i + 1);
    assert.equal(m.chapter, 1);
    assert.ok(m.difficulty >= 1 && m.difficulty <= 5);
    for (const s of m.supports) assert.equal(groundAt(m, s.x), s.y);
    assert.equal(m.supports[1].x - m.supports[0].x, m.spanM * 40);
    for (const [id, n] of Object.entries(m.traffic)) {
      assert.ok(TRAFFIC.some((t) => t.id === id) && Number.isInteger(n) && n > 0 && n <= MAX_COUNT);
    }
    assert.ok(Object.keys(m.traffic).length);
    for (const field of ["title", "background", "request", "tools", "hint", "knowledge"])
      assert.ok(m[field].length);
    assert.ok(
      m.approval.structuralLimit === 1 &&
        m.budget > 0 &&
        m.evaluation.marginTarget > 0 &&
        m.evaluation.deflectionTargetM > 0
    );
  }
});

for (const [i, m] of MISSIONS.entries()) {
  test(`${m.id} approves two constructed alternatives and rejects a broken road`, () => {
    const scores = CASES[i].map((options) => {
      const design = buildFixture(m, options);
      const before = structuredClone(design);
      const record = run(m, design, { walker: 0, car: 0 });
      assert.ok(record.done && record.frame.result.passed);
      assert.equal(
        record.total,
        Object.values(m.traffic).reduce((a, b) => a + b)
      );
      assert.equal(record.frame.arrived, record.total);
      const score = record.score;
      assert.equal(score.total, score.economy + score.strength + score.service);
      for (const [n, max] of [
        [score.economy, 300],
        [score.strength, 400],
        [score.service, 300],
      ]) {
        assert.ok(Number.isInteger(n) && n >= 0 && n <= max);
      }
      assert.equal(score.cost, designCost(design, m));
      assert.equal(score.safetyMargin, 1 - record.maxStructuralUse);
      assert.deepEqual(design, before);
      design.members = design.members.filter((member) => member.type !== "road");
      assert.equal(run(m, design).error.failureDetails[0].code, "road_disconnected");
      return score;
    });
    assert.notEqual(scores[0].cost, scores[1].cost);
    assert.notEqual(scores[0].total, scores[1].total);
  });
}
test("cost sums actual length before rounding for automatic intersections and manual cuts", () => {
  const d = initialDesign(valley),
    a = point(320, 320),
    b = point(480, 240),
    mid = point(400, 280);
  const full = addDesignMember(d, a, b, { snap: false }).design;
  const half = addDesignMember(d, a, mid, { snap: false }).design;
  const split = addDesignMember(half, mid, b, { snap: false }).design;
  assert.equal(designCost(split, valley), designCost(full, valley));
  const roadA = point(320, 280),
    roadB = point(480, 280);
  const crossed = addDesignMember(full, roadA, roadB, { type: "road", snap: false }).design;
  assert.equal(crossed.members.length, 4);
  assert.equal(designCost(crossed, valley), designCost(full, valley) + 4 * PRICES.road);
});
test("pier installation and moving charge actual ground-to-joint height", () => {
  const base = initialDesign(tourism);
  const d = addPier(base, point(480, 320), { groundY: groundAt(tourism, 480) }).design;
  assert.equal(designCost(d, tourism), PRICES.foundation + 2.5 * PRICES.pierHeight);
  const taller = movePier(d, d.piers[0].id, point(520, 280), { groundY: groundAt(tourism, 520) }).design;
  taller.piers[0].height = 1;
  assert.equal(designCost(taller, tourism) - designCost(d, tourism), PRICES.pierHeight);
  assert.equal(groundAt(tourism, 300), 370);
});
test("clearance detects crossing and thickness even when both endpoints are outside", () => {
  const z = shipping.terrain.clearances[0];
  for (const type of ["road", "truss"]) {
    const d = addDesignMember(initialDesign(shipping), point(360, 320), point(600, 320), { type }).design;
    assert.equal(terrainProblem(d, shipping).code, "clearance");
    assert.equal(run(shipping, d).error.failureDetails[0].code, "clearance");
    const radius = type === "road" ? 7 : 3.5;
    assert.ok(touchesZone(point(360, z.top - radius), point(600, z.top - radius), radius, z));
    assert.equal(
      touchesZone(point(360, z.top - radius - 1), point(600, z.top - radius - 1), radius, z),
      false
    );
  }
  // Isolate pier collision from the independent foundation-zone restriction.
  const site = {
    ...shipping,
    terrain: { ...shipping.terrain, pierZones: [[240, 720]], clearances: [{ ...z, bottom: 478 }] },
  };
  const pierAt = (x) => addPier(initialDesign(site), point(x, 280), { snap: false, groundY: 480 }).design;
  assert.equal(terrainProblem(pierAt(480), site).code, "clearance");
  assert.equal(terrainProblem(pierAt(361), site).code, "clearance"); // foot reaches the lower corner
  assert.equal(terrainProblem(pierAt(350), site), null);
});
test("valley and foundation edges reject forbidden and forged intermediate supports", () => {
  const d = addPier(initialDesign(valley), point(480, 320), { groundY: 500 }).design;
  assert.equal(run(valley, d).error.failureDetails[0].code, "pier_zone");
  const side = addPier(initialDesign(budget), point(290, 320), { snap: false, groundY: 440 }).design;
  assert.equal(terrainProblem(side, budget).code, "pier_zone");
  const forged = buildFixture(valley, { panels: 3 });
  forged.nodes.at(-1).restraints = { y: true };
  assert.equal(terrainProblem(forged, valley).code, "support_invalid");
  const badBase = buildFixture(tourism, CASES[1][1]);
  badBase.piers[0].ground.y -= 40;
  assert.equal(terrainProblem(badBase, tourism).code, "pier_zone");
});
test("a weaker schedule cannot approve an unsafe deck, and failure preserves the design", () => {

  const d = buildFixture(freight, {}),
    original = structuredClone(d);
  const result = run(freight, d, { walker: 1 });
  assert.equal(result.frame.result.passed, false);
  assert.ok(result.frame.active.every((v) => v.type === "heavyTruck"));
  assert.equal(result.score, undefined);
  assert.deepEqual(d, original);
  const free = startSession(d, FREE, { walker: 1 }).advance(Infinity);
  assert.ok(free.frame.result.passed);
  assert.equal(free.score, undefined);
});
test("over-budget approval, capped and monotonic categories and rejection of incomplete or invalid results", () => {
  const d = buildFixture(budget, CASES[2][1]),
    record = run(budget, d);
  assert.ok(record.score.cost > budget.budget);
  const assess = (changes, m = budget) => evaluateMission(d, m, { ...record, ...changes });
  assert.ok(assess({ maxStructuralUse: record.maxStructuralUse / 2 }).score.strength >= record.score.strength);
  assert.equal(assess({ maxStructuralUse: 0 }).score.strength, 400);
  assert.equal(assess({ maxDeflection: 0 }).score.service, 300);
  assert.ok(assess({ maxDeflection: budget.approval.verticalLimitM }).score.service < record.score.service);
  assert.ok(assess({}, { ...budget, budget: budget.budget + 30 }).score.economy > record.score.economy);
  for (const patch of [
    { maxDeflection: NaN },
    { peakToolForceN: NaN },
    { peakToolForceN: Infinity },
    { peakToolForceN: budget.approval.minForceN - 0.01 },
    { maxStructuralUse: Infinity },
    { maxStructuralUse: 1.01 },
    { maxDeflection: 0.061 },
    { done: false },
    { total: 0 },
    { frame: { ...record.frame, arrived: 0 } },
    { frame: { ...record.frame, result: { analysisStatus: "numeric_error", passed: true } } },
  ]) {
    assert.ok(assess(patch).error);
    assert.equal(assess(patch).score, undefined);
  }
  const unstable = addDesignMember(d, point(240, 320), point(240, 240)).design;
  assert.ok(run(budget, unstable).error);
});
test("stepped 1x, 2x and instant mission playback produce the same score", () => {
  const d = buildFixture(valley, CASES[3][1]);
  const results = [1, 2, Infinity].map((rate) => {
    const session = startSession(d, valley.id);
    let t = 0,
      state;
    do {
      t += rate / 30;
      state = session.advance(t);
    } while (!state.done);
    return [state.samples, state.score];
  });
  assert.deepEqual(results[0], results[1]);
  assert.deepEqual(results[1], results[2]);
});
test("only consecutive approvals unlock missions, best retries survive reload, last approval unlocks free mode", () => {
  const memory = new Map();
  const repo = localProgressRepository({
    getItem: (k) => memory.get(k),
    setItem: (k, v) => memory.set(k, v),
  });
  let progress = createProgress(repo);
  const scores = MISSIONS.map((m, i) => run(m, buildFixture(m, CASES[i][0])).score);
  assert.equal(progress.approve(scores[1]), false);
  for (const [i, m] of MISSIONS.entries()) {
    assert.ok(progress.unlocked(m.id));
    assert.equal(progress.unlocked(MISSIONS[i + 1]?.id ?? FREE), false);
    const low = { ...scores[i], economy: 0, strength: 0, service: 0, total: 0 };
    if (m.inDevelopment) {
      assert.equal(progress.canEnter(m.id), false);
      assert.equal(progress.approve(low), false);
      // Import a genuine v1 result as if this learner had played the earlier release.
      const state = repo.load();
      state.records.push(scores[i]);
      repo.save(state);
      progress = createProgress(repo);
    } else assert.ok(progress.approve(low));
    assert.equal(progress.approve(scores[i]), false);
    progress = createProgress(repo);
    assert.deepEqual(progress.best(m.id), scores[i]);
    progress.approve(low);
    assert.deepEqual(progress.best(m.id), scores[i]);
  }
  assert.ok(progress.unlocked(FREE));
  assert.equal(progress.unlocked("ch2"), false);
  assert.equal(progress.approve({ ...scores[0], mode: "free" }), false);
  assert.equal(
    createProgress({ load: () => ({ best: { [tourism.id]: scores[1] } }) }).unlocked(tourism.id),
    false
  );
  assert.ok(
    createProgress({
      load() {
        throw Error("unavailable");
      },
    }).storageError
  );
});
test("changing mission cancels late worker completion and errors and starts a fresh undo history", () => {
  const previous = [globalThis.Worker, globalThis.cancelAnimationFrame];
  let worker,
    deliveries = 0;
  globalThis.Worker = class {
    constructor() {
      worker = this;
    }
    postMessage(m) {
      this.sent = m;
    }
    terminate() {
      this.closed = true;
    }
  };
  globalThis.cancelAnimationFrame = () => {};
  try {
    const history = createEditHistory(initialDesign(village));
    history.apply((d) => addDesignMember(d, village.supports[0], point(480, 320), { type: "road" }));
    const callback = () => deliveries++;
    const stop = playTraffic(
      history.design,
      { walker: 1 },
      () => "instant",
      callback,
      callback,
      callback,
      village.id
    );
    assert.equal(worker.sent.modeId, village.id);
    stop();
    const next = createEditHistory(initialDesign(tourism));
    worker.onmessage({ data: { done: true } });
    worker.onerror();
    assert.equal(deliveries, 0);
    assert.ok(worker.closed);
    assert.deepEqual(next.design, initialDesign(tourism));
    assert.equal(next.canUndo, false);
  } finally {
    [globalThis.Worker, globalThis.cancelAnimationFrame] = previous;
  }
});

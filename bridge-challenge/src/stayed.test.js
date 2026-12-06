import assert from "node:assert/strict";
import test from "node:test";
import { fanBenchmark, stayedDesign, maximumStayed } from "../test-support/stayed-design.js";
import { prepareBridgeAnalysis, MATERIAL, ROAD_MATERIAL } from "./truss-analysis.js";
import { trafficRoute, trafficSchedule, trafficAt } from "./traffic.js";
import { MISSIONS } from "./missions.js";
import { addTower, addCable, addDesignMember, removeMember, createEditHistory } from "./bridge-model.js";
import { initialDesign, designCost, terrainProblem } from "./mission-design.js";
import { startSession, runMission } from "./mission-experiment.js";
import { cableSnap } from "./editor-geometry.js";
import { toolState } from "./construction-tools.js";

const m = MISSIONS[6];
const near = (a, b, tol = 1e-6) =>
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), a + " vs " + b);
const force = (r, id) => r.memberForces.find((f) => f.memberId === id);
const pt = (x, y) => ({ x, y });
const solve = prepareBridgeAnalysis(fanBenchmark());
const q = (nodeId, fy = 10000) => ({ nodeId, fy });
test("6-1A symmetric and eccentric fan gives reference cable tension, tower moment and deflection", () => {
  const s = solve({ loads: [q("DL", 5000), q("DR", 5000)], profile: true });
  near(force(s, "left").force, 3180.958297);
  near(force(s, "right").force, 3180.958297);
  near(s.reactions.base.moment, 0);
  const left = solve({ loads: [q("DL")], profile: true }),
    right = solve({ loads: [q("DR")] });
  near(left.reactions.base.moment, 2666.331861);
  near(right.reactions.base.moment, -left.reactions.base.moment);
  near(force(left, "left").force, 2978.6995);
  assert.ok(force(left, "lower").force < 0 && Math.abs(force(left, "lower").shear) > 0);
  const peak = Math.max(
    ...left.memberForces
      .filter((f) => f.memberId.startsWith("deck"))
      .flatMap((f) => f.profile.map((p) => Math.abs(p.y))),
  );
  near(peak * 1000, 0.535267081);
});
test("all car positions agree with independent exhaustive four-mask 6-1A oracle; a slack cable retensions", () => {
  const d = fanBenchmark(),
    route = trafficRoute(d),
    trips = trafficSchedule(route, { car: 1 });
  const stays = d.members.filter((e) => e.type === "cable");
  const candidates = Array.from({ length: 4 }, (_, mask) =>
    prepareBridgeAnalysis({
      ...d,
      members: d.members.flatMap((e) => {
        const i = stays.indexOf(e);
        return i < 0 ? [e] : mask & (1 << i) ? [{ ...e, type: "truss" }] : [];
      }),
    }),
  );
  let slack = false,
    reactivated = false;
  for (let i = 0; i <= 120; i++) {
    const time = i / 10 / trips[0].item.speed;
    const loads = trafficAt(route, trips, time).map(({ memberId, position, fy }) => ({
      memberId,
      position,
      fy,
    }));
    const r = solve({ loads });
    assert.equal(r.analysisStatus, "completed");
    const ref = candidates
      .map((f, mask) => ({ r: f({ loads }), mask }))
      .find(({ r, mask }) =>
        stays.every((s, j) => {
          const a = d.nodes.find((n) => n.id === s.startNodeId),
            b = d.nodes.find((n) => n.id === s.endNodeId);
          const dx = (b.x - a.x) / 40,
            dy = (b.y - a.y) / 40,
            ua = r.displacements[a.id],
            ub = r.displacements[b.id];
          const trial =
            (MATERIAL.elasticModulus * MATERIAL.area * ((ub.x - ua.x) * dx + (ub.y - ua.y) * dy)) /
            (dx * dx + dy * dy);
          return mask & (1 << j) ? trial >= -1e-5 : trial <= 1e-5;
        }),
      );
    assert.ok(ref);
    for (const s of stays) near(force(r, s.id).force, force(ref.r, s.id)?.force ?? 0);
    for (const n of d.nodes)
      for (const dir of ["x", "y"]) near(r.displacements[n.id][dir], ref.r.displacements[n.id][dir], 1e-10);
    if (i > 0 && i < 120) {
      if (force(r, "right").slack) slack = true;
      else if (slack) reactivated = true;
    }
  }
  assert.ok(slack && reactivated);
});
test("slack is zero in all force fields; a true mechanism, nonconvergence, numerical error and overload differ", () => {
  const load = { loads: [{ memberId: "deck3", position: 0.1, fy: 10000 }] };
  const r = solve(load),
    f = force(r, "right");
  assert.ok(r.passed && f.slack);
  assert.equal(f.force, 0);
  assert.ok(f.sections.every((s) => s.axial === 0) && f.localEndForces.every((v) => v === 0));
  near(force(r, "left").force, 325.13535157);
  assert.equal(
    prepareBridgeAnalysis(fanBenchmark(), { maxCableIterations: 1 })(load).analysisStatus,
    "nonconverged",
  );
  assert.equal(
    prepareBridgeAnalysis(fanBenchmark(), { roadMaterial: { ...ROAD_MATERIAL, area: Number.MAX_VALUE } })(
      load,
    ).analysisStatus,
    "numeric_error",
  );
  const sling = {
    nodes: [
      { id: "top", x: 0, y: -80, restraints: { x: true, y: true } },
      { id: "wall", x: 80, y: 0, restraints: { x: true, y: true } },
      { id: "load", x: 0, y: 0 },
    ],
    members: [
      { id: "base", type: "truss", startNodeId: "top", endNodeId: "wall" },
      { id: "bar", type: "truss", startNodeId: "wall", endNodeId: "load" },
      { id: "sling", type: "cable", startNodeId: "top", endNodeId: "load" },
    ],
    piers: [],
  };
  const analyze = prepareBridgeAnalysis(sling);
  near(force(analyze({ loads: [q("load")] }), "sling").force, 10000);
  assert.equal(analyze({ loads: [q("load", -10000)] }).analysisStatus, "unstable");
  assert.ok(
    analyze({ loads: [q("load", 160000)] }).failureDetails.some(
      (e) => e.memberId === "sling" && e.code === "tension_strength",
    ),
  );
  assert.ok(
    solve({ loads: [{ nodeId: "top", fx: 1e6 }] }).failureDetails.some(
      (e) => ["upper", "lower"].includes(e.memberId) && e.code === "bending_strength",
    ),
  );
});
test("only designated tower footings add a clamp; cable crossings are not joints; removal and history preserve roads", () => {
  const base = stayedDesign(m, { stays: [] }),
    before = structuredClone(base);
  assert.equal(addTower(base, pt(480, 440), pt(480, 160), m.towerSeats).code, "tower_base");
  assert.equal(addTower(initialDesign(m), m.towerSeats[0], pt(320, 480), m.towerSeats).code, "tower_height");
  const h = createEditHistory(base);
  const first = h.apply((d) => addCable(d, pt(320, 200), pt(520, 320)));
  const second = h.apply((d) => addCable(d, pt(640, 200), pt(440, 320)));
  assert.ok(first.ok && second.ok);
  assert.equal(second.design.members.filter((e) => e.type === "cable").length, 2);
  assert.equal(second.design.nodes.length, base.nodes.length + 2);
  assert.equal(addCable(second.design, pt(440, 320), pt(640, 200)).code, "overlap");
  assert.equal(addCable(base, pt(320, 200), pt(640, 200)).code, "cable_anchor");
  assert.equal(addCable(base, pt(320, 200), pt(800, 320)).code, "cable_length");
  const e = second.design.members.find((e) => e.type === "tower");
  const removed = h.apply((d) => ({ ok: true, design: removeMember(d, e.id) })).design;
  assert.equal(removed.members.filter((e) => e.type === "cable").length, 1);
  assert.ok(!removed.nodes.some((n) => n.id === e.towerBaseId));
  assert.deepEqual(h.undo(), second.design);
  assert.deepEqual(h.redo(), removed);
  assert.deepEqual(base, before);
  const forged = structuredClone(base);
  forged.nodes.find((n) => n.restraints?.rotation).x += 20;
  assert.equal(terrainProblem(forged, m).code, "tower_base");
  const blocked = addDesignMember(base, pt(400, 360), pt(560, 360), { type: "road", snap: false });
  assert.equal(terrainProblem(blocked.design, m).code, "clearance");
});
test("typed magnetic anchors work for touch and mouse; commission rechecks tool gates", () => {
  const d = stayedDesign(m);
  for (const unitsPerPixel of [1, 1.5]) {
    assert.equal(
      cableSnap(d, pt(323, 201), {unitsPerPixel}).point.id,
      d.nodes.find((n) => n.x === 320 && n.y === 200).id,
    );
    assert.equal(cableSnap(d, pt(457, 324), {unitsPerPixel}).target, "segment");
  }
  for (const t of ["tower", "cable"]) {
    assert.equal(toolState(t, 6, m), "locked");
    assert.equal(toolState(t, 7, m), "available");
    assert.equal(toolState(t, 8, MISSIONS[5]), "restricted");
  }
  for (const t of ["pier", "truss", "rib"]) assert.equal(toolState(t, 8, m), "available");
  assert.equal(startSession(d, m.id, {}, 6).error.failureDetails[0].code, "tool_locked");
});
test("road-only, tower-only and decorative backstays cannot earn a score", () => {
  for (const opts of [
    { stays: [], towers: 0 },
    { stays: [] },
    {
      stays: [
        [0, 160],
        [1, 800],
      ],
    },
  ]) {
    const d = stayedDesign(m, opts);
    assert.ok(!startSession(d, m.id).advance(Infinity).score);
    const weak = runMission(d, { ...m, approval: { ...m.approval, verticalLimitM: 0.2 } }).advance(Infinity);
    assert.equal(
      weak.frame.result.failureDetails[0].code,
      opts.towers === 0 ? "bending_strength" : "cable_load",
    );
    assert.equal(weak.peakToolForceN, 0);
  }
});
test("mission size ceilings, stay costs, maximum-size traffic and deterministic replay", () => {
  const d = stayedDesign(m, maximumStayed);
  assert.equal(d.nodes.length, m.designLimits.nodes);
  assert.equal(d.members.length, m.designLimits.members);
  assert.equal(d.members.filter((e) => e.type === "cable").length, m.designLimits.cables);
  const exceeded = addCable(d, pt(320, 160), pt(480, 320));
  assert.equal(terrainProblem(exceeded.design, m).code, "design_limit");
  const r = startSession(d, m.id).advance(Infinity);
  assert.ok(r.score && r.frame.arrived === 2);
  const single = d.members.find((e) => e.type === "cable");
  const nodes = new Map(d.nodes.map((n) => [n.id, n])),
    a = nodes.get(single.startNodeId),
    b = nodes.get(single.endNodeId);
  near(
    designCost(d, m) - designCost(removeMember(d, single.id), m),
    (4 * Math.hypot(a.x - b.x, a.y - b.y)) / 40,
  );
  const replay = startSession(d, m.id);
  let elapsed = 0,
    s;
  do {
    s = replay.advance((elapsed += 0.11));
  } while (!s.done);
  assert.deepEqual(s.score, r.score);
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { addDesignMember, addPier, movePier, createDesign, createEditHistory, GRID_SIZE } from "./bridge-model.js";
import { BUILD_VIEW, editorSnap, FIT_VIEW, nodeMagnetRadius, pointerRadius } from "./editor-geometry.js";
import { analyzeBridge, ROAD_MATERIAL } from "./truss-analysis.js";
import { createExperiment, EXPERIMENT, TRAFFIC, trafficAt, trafficRoute, trafficSchedule } from "./traffic.js";
import { playTraffic } from "./traffic-controls.js";
import { selectTrafficVariant, TRAFFIC_ASSETS, trafficArt, trafficFrameIndex } from "./traffic-art.js";
import { roadsideTraffic, TRAFFIC_VISUAL_SCALE } from "./traffic-display.js";

const point = (x, y = 360) => ({ x, y });
const near = (a, b, tol = 1e-8) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≠ ${b}`);
const car = TRAFFIC.find(t => t.id === "car");
function beam({ inclined = false, piers = false } = {}) {
  let design = createDesign();
  const nodes = [point(120), point(360, inclined ? 280 : 360), point(600), point(840)];
  for (let i = 1; i < nodes.length; i++) {
    // Deliberately store members against the direction of travel.
    design = addDesignMember(design, nodes[i], nodes[i - 1], { type: "road", snap: false }).design;
  }
  if (piers) for (const n of nodes.slice(1, -1)) design = addPier(design, n, { snap: false }).design;
  return design;
}
const loadsOf = active => active.map(({ memberId, position, fy }) => ({ memberId, position, fy }));
function sample(design, distance) {
  const route = trafficRoute(design);
  const active = trafficAt(route, trafficSchedule(route, { car: 1 }), distance / car.speed);
  return { active, result: analyzeBridge(design, { loads: loadsOf(active), profile: true }) };
}

test("moving point load matches simple beam support reactions, bending and midspan deflection", () => {
  const design = beam(), L = 18, P = car.forceN;
  for (const x of [0, 1.23, 6, 9, 12, 14.8, L]) {
    const { active, result } = sample(design, x);
    assert.equal(active.length, 1);
    near(active[0].x, 120 + x * GRID_SIZE);
    near(result.reactions.N1.y, -P * (L - x) / L);
    near(result.reactions.N2.y, -P * x / L);
    near(Math.max(...result.memberForces.map(f => Math.abs(f.moment))), P * x * (L - x) / L);
    if (x === 9) {
      const y = Math.max(...result.memberForces.flatMap(f => f.profile.map(p => p.y)));
      near(y, P * L ** 3 / (48 * ROAD_MATERIAL.elasticModulus * ROAD_MATERIAL.momentOfInertia));
    }
  }
  const joint = sample(design, 6).active;
  assert.deepEqual(loadsOf(joint), [{ memberId: design.members[0].id, position: 0, fy: P }]);
});

test("entry, exit and spacing remain consistent for every type, including coincident traffic", () => {
  const route = trafficRoute(beam());
  const trips = trafficSchedule(route, Object.fromEntries(TRAFFIC.map(t => [t.id, 10])));
  assert.equal(trips.length, 60);
  assert.equal(trafficAt(route, trips, -1).length, 0);
  assert.equal(trafficAt(route, trips, trips.at(-1).exit + 1).length, 0);
  for (const trip of trips) {
    near(trafficAt(route, trips, trip.enter).find(v => v.id === trip.id).distance, 0);
    near(trafficAt(route, trips, trip.exit).find(v => v.id === trip.id).distance, route.length);
  }
  assert.throws(() => trafficSchedule(route, { walker: 11 }), RangeError);
  let simultaneous = false;
  for (let t = 0; t < trips.at(-1).exit; t += 0.08) {
    const vehicles = trafficAt(route, trips, t);
    for (let i = 1; i < vehicles.length; i++) {
      simultaneous = true;
      const pair = vehicles.slice(i - 1, i + 1).map(v => TRAFFIC.find(item => item.id === v.type));
      assert.ok(vehicles[i - 1].distance - vehicles[i].distance + 1e-8 >=
        (pair[0].width + pair[1].width) / 2 + Math.max(pair[0].gap, pair[1].gap));
    }
  }
  assert.ok(simultaneous);
});

test("inclined route uses global gravity and simultaneous responses superpose", () => {
  const design = beam({ inclined: true }), route = trafficRoute(design);
  const active = trafficAt(route, trafficSchedule(route, { car: 2 }), 1.25);
  assert.equal(active.length, 2);
  assert.ok(active.every(v => v.angle < 0 && v.y < 360));
  const loads = loadsOf(active);
  const both = analyzeBridge(design, { loads });
  const [a, b] = loads.map(load => analyzeBridge(design, { loads: [load] }));
  near(both.reactions.N1.x, 0);
  near(both.reactions.N1.y + both.reactions.N2.y, -2 * car.forceN);
  for (const id of Object.keys(both.displacements)) for (const axis of ["x", "y", "rotation"]) {
    near(both.displacements[id][axis], a.displacements[id][axis] + b.displacements[id][axis]);
  }
  for (const [i, f] of both.memberForces.entries()) f.localEndForces.forEach((v, j) =>
    near(v, a.memberForces[i].localEndForces[j] + b.memberForces[i].localEndForces[j]));
});

test("preflight rejects empty traffic, missing roads, disconnected pieces and a mechanism", () => {
  assert.equal(createExperiment(createDesign()).error.failureDetails[0].code, "road_disconnected");
  assert.equal(createExperiment(beam(), {}).error.failureDetails[0].code, "empty_traffic");
  const separate = addDesignMember(beam(), point(200, 200), point(280, 200), { type: "truss" }).design;
  assert.equal(createExperiment(separate).error.failureDetails[0].code, "disconnected_structure");
  const unstable = addDesignMember(beam(), point(360), point(360, 200), { type: "truss" }).design;
  assert.equal(createExperiment(unstable).error.analysisStatus, "unstable");
});

test("failure freezes the first overloaded road, actual vehicle position and running extrema", () => {
  const design = beam();
  const run = createExperiment(design, { heavyTruck: 1 });
  const partial = run.advance(0);
  assert.ok(partial.frame.result.passed);
  const failed = run.advance(Infinity);
  assert.equal(failed.frame.result.passed, false);
  const [v] = failed.frame.active;
  assert.ok(v.position > 0 && v.position < 1);
  const result = failed.frame.result;
  assert.ok(result.riskMemberIds.length && result.failureDetails.some(f => f.code === "deflection"));
  assert.equal(failed.frame, failed.worst);
  assert.ok(failed.maxDeflection > EXPERIMENT.verticalLimitM);
  assert.deepEqual(run.advance(Infinity), failed);
});

test("position refinement converges for two cars and records worst transient before the unloaded finish", () => {
  const design = beam(), counts = { car: 2 };
  const runs = [0.2, 0.1, 0.05, 0.025].map(stepM =>
    createExperiment(design, counts, { stepM, verticalLimitM: 1 }).advance(Infinity));
  const reference = runs.at(-1);
  for (const r of runs) {
    assert.ok(r.frame.result.passed && r.done && r.frame.arrived === 2);
    assert.ok(r.maxRisk > r.frame.result.maxUtilization);
    assert.equal(r.worst.active.length, 2);
    assert.ok(Math.abs(r.maxRisk / reference.maxRisk - 1) < 0.001);
    assert.ok(Math.abs(r.maxDeflection / reference.maxDeflection - 1) < 0.001);
  }
});

test("1x, 2x and instant consume identical load cases and preserve the editor undo history", () => {
  for (const counts of [{ car: 2 }, { heavyTruck: 1 }]) {
    const history = createEditHistory(beam());
    const original = history.design;
    const runs = [1, 2, Infinity].map(rate => {
      const run = createExperiment(history.design, counts);
      let state, t = 0;
      do { t += rate / 30; state = run.advance(t); } while (!state.done);
      return state;
    });
    assert.deepEqual(runs[0], runs[1]);
    assert.deepEqual(runs[1], runs[2]);
    assert.deepEqual(history.design, original);
    assert.equal(history.canUndo, false);
  }
});

test("cancelling playback terminates pending worker and rejects an in-flight frame", () => {
  const design = beam(), original = structuredClone(design);
  let worker, terminated = false, delivered = 0;
  class FakeWorker {
    constructor() { worker = this; }
    postMessage(data) { assert.deepEqual(data.design, original); }
    terminate() { terminated = true; }
  }
  const previous = [globalThis.Worker, globalThis.cancelAnimationFrame];
  globalThis.Worker = FakeWorker;
  globalThis.cancelAnimationFrame = () => {};
  try {
    const increment = () => delivered++;
    const cancel = playTraffic(design, { car: 1 }, () => "instant", increment, increment, increment);
    cancel();
    worker.onmessage({ data: { done: true } });
    assert.equal(delivered, 0);
    assert.ok(terminated);
    assert.deepEqual(design, original);
  } finally {
    [globalThis.Worker, globalThis.cancelAnimationFrame] = previous;
  }
});

test("mobile magnets use screen pixels, prefer joint IDs, and resist jitter without changing physics", () => {
  const design = beam(), target = design.nodes.find(n => n.x === 360);
  const results = [];
  for (const view of [FIT_VIEW, BUILD_VIEW]) {
    const scale = 360 / view.width, matrix = { a: scale, b: 0 };
    const magnet = nodeMagnetRadius(matrix, "touch"), segment = pointerRadius(matrix, "touch");
    near(magnet * scale, 16);
    const snap = editorSnap(design, point(target.x + 12 / scale, target.y + 3), segment, undefined, magnet);
    assert.equal(snap.point.id, target.id);
    const joined = addDesignMember(design, snap.point, point(360, 240), { type: "truss", snap: false }).design;
    assert.equal(joined.members.at(-1).startNodeId, target.id);
    results.push(createExperiment(design, { walker: 1 }).advance(Infinity).maxRisk);
  }
  assert.equal(results[0], results[1]);
  const nearby = { nodes: [point(10), point(20)].map((n,i) => ({ ...n, id: String(i) })), members: [] };
  assert.equal(editorSnap(nearby, point(15.5), 2, undefined, 10, "0").point.id, "0");
  assert.equal(editorSnap(nearby, point(19), 2, undefined, 10, "0").point.id, "1");
});


test("moving a pier to an ordinary road joint reuses its ID and moves its attached brace", () => {
  const road = beam();
  const target = road.nodes.find(n => n.x === 360);
  const standalone = addPier(road, point(320, 200)).design;
  const withBrace = addDesignMember(standalone, point(320, 200), point(280, 240), { type: "truss" }).design;
  const oldId = withBrace.piers[0].topNodeId;
  const moved = movePier(withBrace, withBrace.piers[0].id, target, { snap: false });
  assert.ok(moved.ok, moved.message);
  assert.equal(moved.design.piers[0].topNodeId, target.id);
  assert.equal(moved.design.members.at(-1).startNodeId, target.id);
  assert.ok(!moved.design.nodes.some(n => n.id === oldId));
  assert.equal(withBrace.piers[0].topNodeId, oldId);
});

test("approved traffic assets exist on disk, animate deterministically, and keep SVG fallback", () => {
  const assetRoot = path.resolve(import.meta.dirname, "../public/assets/traffic");
  for (const entry of Object.values(TRAFFIC_ASSETS)) {
    for (const variant of entry.variants) {
      for (const file of variant.frames) {
        assert.ok(fs.existsSync(path.join(assetRoot, file)), `missing asset: ${file}`);
      }
    }
  }
  const walkerMale = selectTrafficVariant("walker", "walker-0");
  const walkerFemale = selectTrafficVariant("walker", "walker-1");
  assert.equal(walkerMale.id, "walker-male");
  assert.equal(walkerFemale.id, "walker-female");
  assert.deepEqual(
    [0, 1, 2, 3, 4].map(i => trafficFrameIndex(walkerMale, i * walkerMale.stepM, true)),
    [0, 1, 2, 1, 0],
  );
  assert.equal(trafficFrameIndex(walkerMale, 0.42, false, 2), 1);

  const bikeMale = selectTrafficVariant("bicycle", "bicycle-0");
  const bikeFemale = selectTrafficVariant("bicycle", "bicycle-1");
  assert.equal(bikeMale.id, "bicycle-male");
  assert.equal(bikeFemale.id, "bicycle-female");
  assert.deepEqual(
    [0, 1, 2, 3, 4].map(i => trafficFrameIndex(bikeMale, i * bikeMale.stepM, true)),
    [0, 1, 2, 3, 0],
  );
  assert.equal(trafficFrameIndex(bikeMale, 1.35, false, 3), 3);

  for (const type of ["car", "bus", "lightTruck", "heavyTruck"]) {
    const picked = [0, 1, 2, 3].map(i => selectTrafficVariant(type, `${type}-${i}`).id);
    assert.deepEqual(picked, [`${type}-01`, `${type}-02`, `${type}-03`, `${type}-04`]);
    assert.equal(selectTrafficVariant(type, `${type}-2`).id, `${type}-03`);
  }
  for (const item of TRAFFIC) {
    assert.ok(trafficArt(item.graphic).includes("<g"));
  }
});

test("traffic visual scale is reduced 20% and gender placement follows mission, alternating, and repeat rules", () => {
  assert.equal(TRAFFIC_VISUAL_SCALE, 0.8);

  // Mission 1: first walker is male; repeating flips to female
  assert.equal(selectTrafficVariant("walker", "walker-0", { missionId: "ch1-1", attemptParity: 0, counts: { walker: 1 } }).id, "walker-male");
  assert.equal(selectTrafficVariant("walker", "walker-0", { missionId: "ch1-1", attemptParity: 1, counts: { walker: 1 } }).id, "walker-female");

  // Mission 2: first bicycle is female, walker is male; repeating swaps both
  const m2Counts = { walker: 1, bicycle: 1 };
  assert.equal(selectTrafficVariant("bicycle", "bicycle-0", { missionId: "ch1-2", attemptParity: 0, counts: m2Counts }).id, "bicycle-female");
  assert.equal(selectTrafficVariant("walker", "walker-0", { missionId: "ch1-2", attemptParity: 0, counts: m2Counts }).id, "walker-male");
  assert.equal(selectTrafficVariant("bicycle", "bicycle-0", { missionId: "ch1-2", attemptParity: 1, counts: m2Counts }).id, "bicycle-male");
  assert.equal(selectTrafficVariant("walker", "walker-0", { missionId: "ch1-2", attemptParity: 1, counts: m2Counts }).id, "walker-female");

  // Multiple of same type alternate male/female
  assert.deepEqual(
    [0, 1, 2, 3].map(i => selectTrafficVariant("walker", `walker-${i}`, { missionId: "ch1-1", attemptParity: 0, counts: { walker: 4 } }).id),
    ["walker-male", "walker-female", "walker-male", "walker-female"],
  );

  // Mixed walker + bicycle in other missions prioritize opposite genders
  const mixed = { walker: 1, bicycle: 1 };
  assert.notEqual(
    selectTrafficVariant("walker", "walker-0", { missionId: "ch1-3", attemptParity: 0, counts: mixed }).id.split("-")[1],
    selectTrafficVariant("bicycle", "bicycle-0", { missionId: "ch1-3", attemptParity: 0, counts: mixed }).id.split("-")[1],
  );
});

test("roadside motion starts and parks on the banks without duplicating loads or changing the worker frame", () => {
  const design = beam(), counts = {car:1,walker:1};
  const route = trafficRoute(design), trips = trafficSchedule(route,counts);
  const visual = roadsideTraffic(design,counts);
  near(visual.at(-visual.lead)[0].x,60);
  for (const trip of trips) {
    for (const time of [trip.enter,trip.exit]) {
      const active = trafficAt(route,trips,time), copy = structuredClone(active);
      const visible = visual.at(time,active);
      assert.deepEqual(active,copy);
      assert.deepEqual(visible.filter(v=>v.memberId),copy);
      assert.equal(visible.filter(v=>v.id===trip.id).length,1);
      const delta = time===trip.enter ? -0.00001 : 0.00001;
      const extension = visual.at(time+delta).find(v=>v.id===trip.id);
      assert.ok(Math.abs(extension.x-active.find(v=>v.id===trip.id).x)<0.01);
      assert.ok(!("fy" in extension));
    }
  }
  const finish = trips.at(-1).exit + visual.tail;
  const parked = visual.at(finish+1);
  assert.deepEqual(parked,visual.at(finish+10));
  assert.ok(parked.at(-1).x > 840 && parked.at(-1).x <= 900);
  assert.ok(parked.every(v=>v.parked && v.x>840));
});

test("roadside speed matches each deck speed, with smooth starts, stops and reproducible restarts", () => {
  const design = beam(), route = trafficRoute(design);
  for (const item of TRAFFIC) {
    const counts = {[item.id]:1};
    const visual = roadsideTraffic(design,counts);
    const [trip] = trafficSchedule(route,counts);
    const x = t => visual.at(t)[0].x;
    const finish = trip.exit+visual.tail;
    near(x(-visual.lead),60);
    assert.ok(x(-visual.lead+0.01)-60 < 0.05);
    near((x(-0.01)-x(-0.05))/0.04,item.speed*GRID_SIZE);
    near((x(trip.exit+0.05)-x(trip.exit+0.01))/0.04,item.speed*GRID_SIZE);
    assert.ok(900-x(finish-0.01)<0.05);
    near(x(finish+1),900);
    near(x(-visual.lead),60);
  }
});

test("two cars come to rest together inside the mission 4 arrival bank", () => {
  const design = beam();
  design.nodes.find(n=>n.id==="N1").x = 240;
  design.nodes.find(n=>n.id==="N2").x = 720;
  const counts = {car:2};
  const visual = roadsideTraffic(design,counts);
  const last = trafficSchedule(trafficRoute(design),counts).at(-1);
  const [front,back] = visual.at(last.exit+visual.tail+1);
  near((front.x+back.x)/2,840);
  assert.ok(front.x<916 && back.x>764 && front.x-back.x>88);
});

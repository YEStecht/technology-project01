import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeCollapseState,
  analyzeUnstableState,
  COLLAPSE_TIMING,
  computeCollapseSnapshot,
  computeDeflectionSnapshot,
  computeUnstableSnapshot,
  DEFORM_TIMING,
  hasDeflectionOnlyFailure,
  hasStructuralFailure,
  hasUnstableFailure,
} from "./collapse-animation.js";
import { TRAFFIC_VEHICLE_SCALE } from "./traffic-display.js";

function sampleDesign() {
  return {
    nodes: [
      { id: "N1", x: 120, y: 320, fixed: true },
      { id: "N2", x: 840, y: 320, fixed: true },
      { id: "N3", x: 480, y: 320, fixed: false },
    ],
    members: [
      { id: "M1", type: "road", startNodeId: "N1", endNodeId: "N3" },
      { id: "M2", type: "road", startNodeId: "N3", endNodeId: "N2" },
    ],
    piers: [],
  };
}

test("collapse triggers only on real structural fracture, not on pass or deflection-only failure", () => {
  const design = sampleDesign();
  assert.ok(Math.abs(COLLAPSE_TIMING.totalS - (0.35 + 1.55 + 1.85 / 3)) < 1e-9);
  assert.ok(Math.abs(DEFORM_TIMING.totalS - (0.35 + 0.6 + 0.2 + 2 / 3)) < 1e-9);
  assert.ok(Math.abs(COLLAPSE_TIMING.settleS - 1.85 / 3) < 1e-9);
  assert.ok(Math.abs(DEFORM_TIMING.settleS - 2 / 3) < 1e-9);
  assert.equal(TRAFFIC_VEHICLE_SCALE, 0.68);

  const passed = { passed: true, analysisStatus: "completed", failureDetails: [] };
  assert.equal(hasStructuralFailure(passed), false);
  assert.equal(hasDeflectionOnlyFailure(passed), false);
  assert.equal(analyzeCollapseState(design, passed), null);

  const deflectionOnly = {
    passed: false,
    analysisStatus: "completed",
    failureDetails: [{ code: "deflection", memberId: "M1", utilization: 1.5 }],
    displacements: { N1: { x: 0, y: 0 }, N2: { x: 0, y: 0 }, N3: { x: 0, y: 0.008 } },
    memberForces: [{ memberId: "M1", profile: [{ position: 0.5, x: 0, y: 0.008 }] }],
  };
  assert.equal(hasStructuralFailure(deflectionOnly), false);
  assert.equal(hasDeflectionOnlyFailure(deflectionOnly), true);
  assert.equal(analyzeCollapseState(design, deflectionOnly), null);

  const startDeflect = computeDeflectionSnapshot(design, deflectionOnly, [{ id: "car-0", memberId: "M1", position: 0.5 }], 0);
  assert.equal(startDeflect.phase, "risk");
  assert.equal(startDeflect.ease, 0);
  const midDeflect = computeDeflectionSnapshot(design, deflectionOnly, [{ id: "car-0", memberId: "M1", position: 0.5 }], 0.65);
  assert.equal(midDeflect.phase, "deforming");
  assert.ok(midDeflect.ease > 0.5 && midDeflect.ease < 1);
  assert.equal(midDeflect.traffic[0].falling, false);
  const bounceDeflect = computeDeflectionSnapshot(design, deflectionOnly, [{ id: "car-0", memberId: "M1", position: 0.5 }], 1.05);
  assert.equal(bounceDeflect.phase, "bounce");
  assert.ok(bounceDeflect.ease < 1);
});

test("isolated span falls with traffic while supported span remains stable", () => {
  const design = {
    nodes: [
      { id: "N1", x: 120, y: 320, fixed: true },
      { id: "N10", x: 360, y: 320, fixed: false },
      { id: "N11", x: 600, y: 320, fixed: false },
      { id: "N2", x: 840, y: 320, fixed: true },
      { id: "N12", x: 720, y: 320, fixed: true },
    ],
    members: [
      { id: "M1", type: "road", startNodeId: "N1", endNodeId: "N10" },
      { id: "M2", type: "road", startNodeId: "N10", endNodeId: "N11" },
      { id: "M3", type: "road", startNodeId: "N11", endNodeId: "N2" },
      { id: "M4", type: "road", startNodeId: "N2", endNodeId: "N12" },
    ],
    piers: [],
  };
  const result = {
    passed: false,
    analysisStatus: "completed",
    failureDetails: [
      { code: "tension_strength", memberId: "M1", utilization: 1.4 },
      { code: "tension_strength", memberId: "M3", utilization: 1.3 },
    ],
    displacements: {},
    memberForces: [],
  };
  const collapse = analyzeCollapseState(design, result);
  assert.ok(collapse);
  const isolatedGroup = collapse.components[collapse.nodeGroup.get("N10")];
  const stableGroup = collapse.components[collapse.nodeGroup.get("N2")];
  assert.equal(isolatedGroup.mode, "fall");
  assert.equal(stableGroup.mode, "stable");

  const active = [
    { id: "car-0", memberId: "M2", position: 0.5, x: 480, y: 320, angle: 0 },
    { id: "car-1", memberId: "M4", position: 0.5, x: 780, y: 320, angle: 0 },
  ];
  const riskSnap = computeCollapseSnapshot(collapse, design, result, active, 0.2, () => 440);
  assert.equal(riskSnap.phase, "risk");
  assert.equal(riskSnap.memberShapes.size, 0);
  assert.equal(riskSnap.traffic[0].falling, false);

  const fallSnap = computeCollapseSnapshot(collapse, design, result, active, 1.5, () => 440);
  assert.equal(fallSnap.phase, "collapse");
  assert.ok(fallSnap.memberShapes.has("M1"));
  assert.ok(fallSnap.nodePositions.get("N10").y > 320);
  assert.equal(fallSnap.nodePositions.get("N2").y, 320);
  assert.equal(fallSnap.traffic[0].falling, true);
  assert.ok(fallSnap.traffic[0].overrideY > 320);
  assert.equal(fallSnap.traffic[1].falling, false);
});

test("deflection failure boosts tiny millimeter sag visually while preserving direction and no fracture", () => {
  const design = sampleDesign();
  const tinyDeflection = {
    passed: false,
    analysisStatus: "completed",
    failureDetails: [{ code: "deflection", memberId: "M1", utilization: 4.9 }],
    displacements: { N1: { x: 0, y: 0 }, N2: { x: 0, y: 0 }, N3: { x: 0, y: 0.00059 } },
    memberForces: [{ memberId: "M1", profile: [{ position: 0.5, x: 0, y: 0.00059 }] }],
  };
  const settled = computeDeflectionSnapshot(design, tinyDeflection, [], DEFORM_TIMING.totalS);
  assert.equal(settled.done, true);
  assert.equal(settled.exaggerated, true);
  assert.ok(settled.visualBoost > 50);
  assert.ok(settled.nodePositions.get("N3").y >= 340);
  assert.equal(settled.memberShapes.size, 0);
});

test("unstable failure animates sway-sag (~3x scale) without breaking members or penetrating ground", () => {
  const design = sampleDesign();
  const unstableError = {
    passed: false,
    analysisStatus: "unstable",
    failureDetails: [{ code: "unstable" }],
    failureReasons: ["지지가 부족해 구조가 움직일 수 있어요."],
  };
  assert.equal(hasUnstableFailure(unstableError), true);
  const unstable = analyzeUnstableState(design, unstableError);
  assert.ok(unstable);
  const settled = computeUnstableSnapshot(unstable, design, DEFORM_TIMING.totalS, () => 440);
  assert.equal(settled.done, true);
  assert.equal(settled.educational, true);
  assert.equal(settled.memberShapes.size, 0);
  assert.equal(settled.nodePositions.get("N1").y, 320);
  assert.equal(settled.nodePositions.get("N2").y, 320);
  assert.ok(settled.nodePositions.get("N3").y >= 400 && settled.nodePositions.get("N3").y <= 434);
});

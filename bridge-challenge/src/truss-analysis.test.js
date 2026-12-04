import test from "node:test";
import assert from "node:assert/strict";
import { MATERIAL, analyzeTruss, findLoadNode } from "./truss-analysis.js";

const triangle = () => ({
  nodes: [
    { id: "N1", x: 0, y: 0, fixed: true },
    { id: "N2", x: 80, y: 0, fixed: true },
    { id: "N3", x: 40, y: -40, fixed: false },
  ],
  members: [
    { id: "M1", startNodeId: "N1", endNodeId: "N2" },
    { id: "M2", startNodeId: "N1", endNodeId: "N3" },
    { id: "M3", startNodeId: "N3", endNodeId: "N2" },
  ],
});

test("알려진 삼각 트러스의 축력과 대칭 반력", () => {
  const result = analyzeTruss(triangle(), { loadN: 100_000, loadNodeId: "N3" });
  assert.equal(result.analysisStatus, "completed");
  assert.ok(Math.abs(result.reactions.N1.y + 50_000) < 0.01);
  assert.ok(Math.abs(result.reactions.N2.y + 50_000) < 0.01);
  const forces = Object.fromEntries(result.memberForces.map(({ memberId, force }) => [memberId, force]));
  assert.ok(Math.abs(forces.M1 - 50_000) < 0.01);
  assert.ok(Math.abs(forces.M2 + Math.SQRT2 * 50_000) < 0.01);
  assert.ok(Math.abs(forces.M3 + Math.SQRT2 * 50_000) < 0.01);
});

test("하중이 두 배면 모든 부재 축력도 두 배", () => {
  const one = analyzeTruss(triangle(), { loadN: 20_000, loadNodeId: "N3" });
  const two = analyzeTruss(triangle(), { loadN: 40_000, loadNodeId: "N3" });
  one.memberForces.forEach(({ force }, index) => assert.ok(Math.abs(two.memberForces[index].force / force - 2) < 1e-10));
});

test("부재가 부족한 연결 구조와 특이행렬을 불안정으로 처리", () => {
  const unstable = triangle();
  unstable.members.splice(2, 1);
  const result = analyzeTruss(unstable, { loadN: 10_000, loadNodeId: "N3" });
  assert.equal(result.analysisStatus, "unstable");
  assert.equal(result.failureDetails[0].code, "unstable");
});

test("하중점과 양쪽 연결이 없으면 해석을 제한", () => {
  assert.equal(findLoadNode({ nodes: triangle().nodes.slice(0, 2), members: [triangle().members[0]] }), null);
  assert.equal(analyzeTruss(triangle(), { loadN: 10_000, loadNodeId: null }).analysisStatus, "invalid");
  const disconnected = triangle();
  disconnected.members = disconnected.members.slice(1, 2);
  const disconnectedResult = analyzeTruss(disconnected, { loadN: 10_000, loadNodeId: "N3" });
  assert.equal(disconnectedResult.analysisStatus, "invalid");
  assert.equal(disconnectedResult.failureDetails[0].code, "disconnected");
});

test("허용 강도 초과와 좌굴 초과를 실패로 판정", () => {
  const strength = analyzeTruss(triangle(), { loadN: 400_000, loadNodeId: "N3" });
  assert.equal(strength.passed, false);
  assert.ok(strength.failureReasons.some((reason) => reason.includes("허용 강도")));
  assert.ok(strength.failureDetails.some(({ code }) => code === "tension_strength"));
  assert.ok(strength.failureDetails.some(({ code }) => code === "compression_strength"));
  const buckling = analyzeTruss(triangle(), {
    loadN: 20_000,
    loadNodeId: "N3",
    material: { ...MATERIAL, momentOfInertia: 1e-9 },
  });
  assert.equal(buckling.passed, false);
  assert.ok(buckling.failureReasons.some((reason) => reason.includes("좌굴")));
  assert.ok(buckling.failureDetails.some(({ code }) => code === "buckling"));
});

test("독립 구조와 중복 부재를 해석 전에 거부", () => {
  const isolated = triangle();
  isolated.nodes.push({ id: "N4", x: 200, y: 200, fixed: false });
  assert.equal(analyzeTruss(isolated, { loadN: 10_000, loadNodeId: "N3" }).analysisStatus, "invalid");
  const duplicate = triangle();
  duplicate.members.push({ id: "M4", startNodeId: "N2", endNodeId: "N1" });
  assert.equal(analyzeTruss(duplicate, { loadN: 10_000, loadNodeId: "N3" }).analysisStatus, "invalid");
});

test("향후 점수 계산용 결과 필드를 모두 반환", () => {
  const result = analyzeTruss(triangle(), { loadN: 10_000, loadNodeId: "N3" });
  for (const key of ["analysisStatus", "passed", "load", "nodeCount", "memberCount", "totalMemberLength", "memberForces", "memberUtilizations", "maxUtilization", "reactions", "failureReasons"]) {
    assert.ok(Object.hasOwn(result, key), key);
  }
});

test("도로와 교각은 기존 트러스 해석에서 명시적으로 거부한다", () => {
  const withRoad = triangle();
  withRoad.members[0].type = "road";
  const withPier = triangle();
  withPier.piers = [{ id: "P1", topNodeId: "N3" }];
  for (const design of [withRoad, withPier]) {
    const result = analyzeTruss(design, { loadN: 10_000, loadNodeId: "N3" });
    assert.equal(result.analysisStatus, "invalid");
    assert.equal(result.failureDetails[0].code, "unsupported_model");
  }
});

test("좌굴 계산은 구간 길이보다 원본 비지지 길이를 우선한다", () => {
  const design = triangle();
  const options = { loadN: 20_000, loadNodeId: "N3", material: { ...MATERIAL, momentOfInertia: 1e-9 } };
  const base = analyzeTruss(design, options);
  design.members[1].unsupportedLength = 2 * Math.hypot(40, 40);
  const extended = analyzeTruss(design, options);
  assert.equal(extended.memberForces[1].force, base.memberForces[1].force);
  assert.ok(Math.abs(extended.memberUtilizations[1].capacity / base.memberUtilizations[1].capacity - 0.25) < 1e-10);
});

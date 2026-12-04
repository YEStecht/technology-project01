import test from "node:test";
import assert from "node:assert/strict";
import { analyzeBridge, MATERIAL, ROAD_MATERIAL } from "./truss-analysis.js";
import { addDesignMember, addPier, createDesign } from "./bridge-model.js";
import { selectMemberHint } from "./failure-hints.js";

const L = 8, P = 12000;
const EI = ROAD_MATERIAL.elasticModulus * ROAD_MATERIAL.momentOfInertia;
const pin = { x: true, y: true }, roller = { y: true };
const node = (id, x, y, restraints = {}) => ({ id, x, y, restraints });
const member = (id, startNodeId, endNodeId, type = "road") => ({ id, startNodeId, endNodeId, type });
const beam = () => ({ nodes: [node("A", 0, 0, pin), node("B", L, 0, roller)], members: [member("AB", "A", "B")] });
const split = () => ({ nodes: [...beam().nodes, node("C", L / 2, 0)], members: [member("AC", "A", "C"), member("CB", "C", "B")] });
const point = (memberId, position, fy = P, fx = 0) => ({ memberId, position, fx, fy });
const run = (design, loads, options) => analyzeBridge(design, { gridSize: 1, loads, ...options });
const close = (actual, expected, atol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= atol + 1e-9 * Math.abs(expected), actual + " vs " + expected);
function solved(design, loads, options) {
  const r = run(design, loads, options);
  assert.equal(r.analysisStatus, "completed", JSON.stringify(r.failureDetails));
  for (const value of Object.values(r.balance)) close(value, 0, 1e-6);
  for (const value of Object.values(r.residuals)) close(value, 0, 1e-6);
  return r;
}

test("단일 요소 단순보의 반력, 단부 모멘트, 중앙 모멘트·처짐·전단 점프", () => {
  const r = solved(beam(), [point("AB", 0.5)]);
  close(r.reactions.A.y, -P / 2);
  close(r.reactions.B.y, -P / 2);
  const [a, left, right, b] = r.memberForces[0].sections;
  close(a.moment, 0);
  close(b.moment, 0);
  close(left.moment, P * L / 4);
  close(left.y, P * L ** 3 / (48 * EI), 1e-13);
  close(right.shear - left.shear, -P);
  close(left.rotation, 0);
});

test("양단 고정보 반력으로 비대칭 내부 하중의 등가 절점력·모멘트 검증", () => {
  const d = beam();
  d.nodes.forEach(n => { n.restraints = { ...pin, rotation: true }; });
  const t = 0.25, b = 1 - t;
  const r = solved(d, [point("AB", t, P, 300)]);
  close(r.reactions.A.x, -300 * b);
  close(r.reactions.B.x, -300 * t);
  close(r.reactions.A.y, -P * b * b * (1 + 2 * t));
  close(r.reactions.B.y, -P * t * t * (3 - 2 * t));
  close(r.reactions.A.moment, -P * L * t * b * b);
  close(r.reactions.B.moment, P * L * t * t * b);
});

test("경사 캔틸레버의 전역 중력, 국부 축력·전단과 회전 변환", () => {
  const d = beam();
  Object.assign(d.nodes[0], { restraints: { ...pin, rotation: true } });
  Object.assign(d.nodes[1], { x: 3, y: 4, restraints: {} });
  const r = solved(d, [point("AB", 0.6)]);
  const [a, left, right] = r.memberForces[0].sections;
  close(r.reactions.A.x, 0);
  close(r.reactions.A.y, -P);
  close(r.reactions.A.moment, -P * 1.8);
  close(a.axial, 0.8 * P);
  close(a.shear, 0.6 * P);
  close(right.axial, 0);
  close(right.shear, 0);
  const along = P * 0.8 * 3 / (ROAD_MATERIAL.elasticModulus * ROAD_MATERIAL.area);
  const normal = P * 0.6 * 3 ** 3 / (3 * EI);
  close(left.x, 0.6 * along - 0.8 * normal, 1e-13);
  close(left.y, 0.8 * along + 0.6 * normal, 1e-13);
});

test("같은 두 경간의 연속 거더와 중앙 교각", () => {
  const d = split();
  d.piers = [{ id: "pier", topNodeId: "C" }];
  const r = solved(d, [point("AC", 0.5), point("CB", 0.5)]);
  close(r.reactions.A.y, -5 * P / 16);
  close(r.reactions.B.y, -5 * P / 16);
  close(r.reactions.C.y, -22 * P / 16);
  close(r.displacements.C.y, 0);
  close(r.memberForces[0].sections.at(-1).moment, -3 * P * (L / 2) / 16);
  close(r.memberForces[1].sections[0].moment, -3 * P * (L / 2) / 16);
});

test("중앙 트러스의 축강성과 거더의 휨강성이 하중을 분담", () => {
  const d = split();
  d.nodes.push(node("D", L / 2, 2, pin));
  d.members.push(member("CD", "C", "D", "truss"));
  const r = solved(d, [{ nodeId: "C", fy: P }]);
  const k = MATERIAL.elasticModulus * MATERIAL.area / 2;
  const delta = P / (k + 48 * EI / L ** 3);
  close(r.displacements.C.y, delta, 1e-13);
  close(r.memberForces[2].force, -k * delta);
  close(r.reactions.D.y, -k * delta);
  assert.equal(r.displacements.D.rotation, undefined);
});

test("복수 절점 및 내부 하중의 선형 중첩", () => {
  const d = split();
  const first = [{ nodeId: "C", fx: 500, fy: -2000 }, point("AC", 0.3)];
  const second = [{ nodeId: "B", fx: -200 }, point("CB", 0.8, 4500, 60)];
  const a = solved(d, first), b = solved(d, second), sum = solved(d, [...first, ...second]);
  for (const id of ["A", "B", "C"]) for (const field of ["x", "y", "rotation"])
    close(sum.displacements[id][field], a.displacements[id][field] + b.displacements[id][field], 1e-13);
  for (const id of ["A", "B"]) close(sum.reactions[id].y, a.reactions[id].y + b.reactions[id].y);
  for (let i = 0; i < 2; i++) {
    const forces = r => r.memberForces[i].localEndForces;
    forces(sum).forEach((v, j) => close(v, forces(a)[j] + forces(b)[j]));
  }
});

test("공유 절점의 하중은 어느 인접 구간에서 지정해도 한 번만 적용", () => {
  const d = split();
  const expected = solved(d, [{ nodeId: "C", fy: P, fx: 0 }]);
  for (const load of [point("AC", 1), point("CB", 0)]) {
    const r = solved(d, [load]);
    assert.deepEqual(r.reactions, expected.reactions);
    assert.deepEqual(r.memberForces, expected.memberForces);
    close(r.reactions.B.y, -P / 2);
  }
});

test("비대칭 복합 집중하중을 받는 거더의 분할 불변성", () => {
  const a = solved(beam(), [point("AB", 0.25, P, 1000)]);
  const b = solved(split(), [point("AC", 0.5, P, 1000)]);
  for (const id of ["A", "B"]) {
    for (const key of ["x", "y", "rotation"]) close(a.displacements[id][key], b.displacements[id][key], 1e-13);
    for (const key of ["x", "y", "moment"]) close(a.reactions[id][key], b.reactions[id][key]);
  }
  const before = a.memberForces[0].sections, after = b.memberForces[0].sections;
  for (const i of [1, 2]) for (const key of ["x", "y", "rotation", "axial", "shear", "moment"]) {
    close(after[i][key], before[i][key]);
  }
  close(b.memberForces[1].sections[0].moment, b.memberForces[0].sections.at(-1).moment);
});

test("압축 트러스의 실제 분할 전후 좌굴 허용하중 유지", () => {
  for (const d of [beam(), split()]) {
    for (const m of d.members) Object.assign(m, { type: "truss", sourceMemberId: "original", unsupportedLength: L });
    if (d.nodes[2]) d.nodes[2].restraints = roller;
    const r = solved(d, [{ nodeId: "B", fx: -P }]);
    for (const u of r.memberUtilizations) {
      close(u.capacity, Math.PI ** 2 * MATERIAL.elasticModulus * MATERIAL.momentOfInertia / L ** 2 / 2);
      close(u.utilization, P / u.capacity);
    }
  }
});

test("휨 및 축력 조합 응력의 기준 초과와 위험 부재 힌트", () => {
  const r = solved(beam(), [point("AB", 0.5, 10 * P), { nodeId: "B", fx: -2e5 }]);
  const sigma = 2e5 / ROAD_MATERIAL.area + 10 * P * L / 4 / ROAD_MATERIAL.sectionModulus;
  close(r.maxUtilization, sigma / ROAD_MATERIAL.allowableCompressiveStress);
  assert.deepEqual(r.riskMemberIds, ["AB"]);
  assert.equal(selectMemberHint(r, "AB").code, "bending_strength");
  assert.equal(r.passed, false);
});

test("부족한 지지 구속, 분리 구조, 혼합 구조의 기구 운동", () => {
  const d = beam();
  d.nodes[0].restraints = roller;
  assert.equal(run(d, []).analysisStatus, "unstable");
  d.nodes.push(node("D", 1, 1));
  assert.equal(run(d, []).failureDetails[0].code, "disconnected_structure");
  d.members.push(member("AD", "A", "D", "truss"));
  d.nodes[0].restraints = pin;
  assert.equal(run(d, []).analysisStatus, "unstable");
});

test("아주 짧은 거더와 크게 다른 축·회전 강성의 대각 스케일링", () => {
  const d = beam();
  const span = 1e-5;
  d.nodes[1].x = span;
  const r = solved(d, [point("AB", 0.5), { nodeId: "B", fx: 100 }]);
  close(r.reactions.B.y, -P / 2);
  close(r.memberForces[0].sections[1].y, P * span ** 3 / (48 * EI), 1e-30);
  close(r.displacements.B.x, 100 * span / (ROAD_MATERIAL.elasticModulus * ROAD_MATERIAL.area), 1e-24);
});

test("잘못된 참조·길이·물성·하중·비정상 수치의 실패 결과", () => {
  for (const edit of [d => { d.nodes[1].x = 0; }, d => { d.nodes[0].x = NaN; },
    d => { d.members[0].endNodeId = "missing"; }, d => { d.members[0].unsupportedLength = -1; },
    d => { d.piers = [{ id: "P", topNodeId: "missing" }]; }]) {
    const d = beam();
    edit(d);
    assert.equal(run(d, []).analysisStatus, "invalid");
  }
  for (const options of [{ gridSize: 0 }, { roadMaterial: { ...ROAD_MATERIAL, sectionModulus: 0 } }])
    assert.equal(run(beam(), [], options).analysisStatus, "invalid");
  for (const load of [point("AB", 1.1), point("AB", 0.5, NaN), { nodeId: "absent", fy: P }])
    assert.equal(run(beam(), [load]).analysisStatus, "invalid");
  const overflow = run(beam(), [], { roadMaterial: { ...ROAD_MATERIAL, elasticModulus: 1e308, area: 100 } });
  assert.equal(overflow.analysisStatus, "numeric_error");
  assert.equal(overflow.maxUtilization, null);
});

test("혼합 구조의 강성비가 매우 커도 연약한 트러스 변위를 복원", () => {
  const d = beam();
  d.nodes.push(node("T", L, 1, { x: true }));
  d.members.push(member("BT", "B", "T", "truss"));
  const material = { ...MATERIAL, elasticModulus: 20000 };
  const r = solved(d, [{ nodeId: "T", fy: 1 }, point("AB", 0.5)], { material });
  close(r.displacements.T.y, 1 / (material.elasticModulus * material.area));
  close(r.memberForces[1].force, 1);
  close(r.reactions.B.y, -P / 2 - 1);
});

test("기하적으로 안정하지만 배정밀도로 풀기 어려운 강성비는 수치 실패", () => {
  const d = beam();
  d.nodes[1].restraints = {};
  Object.assign(d.nodes[1], { x: 3, y: 4 });
  d.nodes[0].restraints = { ...pin, rotation: true };
  const roadMaterial = { ...ROAD_MATERIAL, momentOfInertia: 1e-30 };
  const r = run(d, [{ nodeId: "B", fy: 1 }], { roadMaterial });
  assert.equal(r.analysisStatus, "numeric_error");
  assert.equal(r.maxUtilization, null);
});

test("편집기가 자동 분할한 도로와 교각을 기본 격자 단위로 해석", () => {
  const initial = createDesign();
  const [a, b] = initial.nodes;
  const road = addDesignMember(initial, a, b, { type: "road", maxRoadLength: 800 });
  assert.ok(road.ok);
  const pier = addPier(road.design, { x: 480, y: 360 });
  assert.ok(pier.ok);
  const { design } = pier;
  const r = analyzeBridge(design, { loads: design.members.map(m => point(m.id, 0.5)) });
  assert.equal(r.analysisStatus, "completed");
  close(r.totalMemberLength, 18);
  close(r.reactions[design.piers[0].topNodeId].y, -22 * P / 16);
  close(r.memberForces[0].sections.at(-1).moment, -3 * P * 9 / 16);
});

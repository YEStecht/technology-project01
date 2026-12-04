import test from "node:test";
import assert from "node:assert/strict";
import {
  addDesignMember, addPier, createDesign, createEditHistory, findRoadPath, memberLength,
  memberType, movePier, nodeRestraints, removeMember, removePier, snapDesignPoint, totalLength,
} from "./bridge-model.js";

const point = (x, y) => ({ x, y });
const road = { type: "road" };

function assertIntegrity(design) {
  const ids = new Set(design.nodes.map(({ id }) => id));
  assert.equal(ids.size, design.nodes.length);
  assert.equal(new Set(design.members.map(({ id }) => id)).size, design.members.length);
  assert.equal(new Set(design.piers.map(({ id }) => id)).size, design.piers.length);
  for (const [index, node] of design.nodes.entries()) {
    assert.ok(design.nodes.slice(index + 1).every((other) => memberLength(node, other) > 1e-7));
  }
  for (const { startNodeId, endNodeId } of design.members) {
    assert.ok(ids.has(startNodeId) && ids.has(endNodeId));
    assert.notEqual(startNodeId, endNodeId);
  }
  for (const { topNodeId } of design.piers) assert.ok(ids.has(topNodeId));
}

function added(design, a, b, options) {
  const result = addDesignMember(design, a, b, options);
  assert.equal(result.ok, true, result.message);
  assertIntegrity(result.design);
  return result.design;
}

test("격자보다 가까운 기존 절점을 우선하고 스냅 거리를 설정한다", () => {
  const design = createDesign();
  design.nodes.push({ id: "N3", ...point(147, 350) });
  const pointer = point(151, 350);
  assert.equal(snapDesignPoint(design, pointer).id, "N3");
  assert.deepEqual(snapDesignPoint(design, pointer, { snapDistance: 3 }), point(160, 360));
  assert.deepEqual(snapDesignPoint(design, point(151, 151), { gridSize: 20 }), point(160, 160));
  assert.equal(added(design, pointer, point(240, 350)).members[0].startNodeId, "N3");
});

test("기존 부재는 트러스이고 도로만 출발점과 도착점 사이의 경로를 만든다", () => {
  const design = createDesign();
  assert.equal(memberType({}), "truss");
  const a = point(120, 360);
  const b = point(360, 280);
  const c = point(600, 280);
  const d = point(840, 360);
  const first = added(design, a, b, road);
  const mixed = added(added(first, b, c), c, d, road);
  assert.equal(findRoadPath(mixed), null);
  assert.deepEqual(mixed.members.map(memberType), ["road", "truss", "road"]);
  const continuous = added(removeMember(mixed, mixed.members[1].id), b, c, road);
  const path = findRoadPath(continuous);
  assert.equal(path.nodeIds.length, 4);
  assert.equal(path.nodeIds[0], "N1");
  assert.equal(path.nodeIds.at(-1), "N2");
  assert.equal(path.memberIds.length, 3);
  assert.equal(findRoadPath(removeMember(continuous, path.memberIds[1])), null);
});

test("영길이, 중복·부분 겹침, 길이 및 도로 경사 제한을 적용한다", () => {
  const a = point(200, 200);
  const b = point(400, 200);
  const empty = createDesign();
  const design = added(empty, a, b);
  const before = structuredClone(design);
  assert.equal(addDesignMember(design, a, a).code, "zero_length");
  assert.equal(addDesignMember(design, b, a, road).code, "overlap");
  assert.equal(addDesignMember(design, point(360, 200), point(480, 200)).code, "overlap");
  assert.equal(addDesignMember(empty, a, point(480, 200), { maxTrussLength: 240 }).code, "length_limit");
  assert.equal(addDesignMember(empty, a, b, { ...road, maxRoadLength: 160 }).code, "length_limit");
  assert.equal(addDesignMember(empty, a, point(240, 280), road).code, "road_slope");
  assert.equal(addDesignMember(empty, a, point(200, 280), road).code, "road_slope");
  assert.equal(added(empty, a, point(240, 280), { ...road, maxRoadSlope: 2 }).members.length, 1);
  assert.deepEqual(design, before);
});

test("격자 안팎 교차의 공유 절점과 원본 길이를 보존한다", () => {
  for (const x of [280, 280.5]) {
    const horizontal = added(createDesign(), point(160, 240), point(400, 240), road);
    const design = added(horizontal, point(x, 160), point(x, 320), { gridSize: 0.5 });
    const joint = design.nodes.find((node) => node.x === x && node.y === 240);
    assert.ok(joint);
    assert.equal(design.members.filter((member) =>
      [member.startNodeId, member.endNodeId].includes(joint.id)).length, 4);
    const roadSegments = design.members.filter((member) => memberType(member) === "road");
    assert.equal(roadSegments.length, 2);
    assert.ok(roadSegments.every((member) =>
      member.sourceMemberId === horizontal.members[0].id && member.unsupportedLength === 240));
    assert.equal(totalLength(design), totalLength(horizontal) + 160);
  }
});

test("정수 격자 끝점으로 그려도 실제 비격자 교차점에서 분할한다", () => {
  const base = added(createDesign(), point(160, 240), point(400, 240), road);
  const crossed = added(base, point(200, 160), point(240, 280));
  const joint = crossed.nodes.find((node) => Math.abs(node.x - (200 + 80 / 3)) < 1e-7 && node.y === 240);
  assert.ok(joint);
  assert.ok(Math.abs(totalLength(crossed) - 240 - Math.hypot(40, 120)) < 1e-7);
});

test("내부 끝점 접합과 다중 교차는 같은 절점을 사용한다", () => {
  const base = added(createDesign(), point(160, 240), point(400, 240), road);
  const tee = added(base, point(280, 160), point(280, 240));
  const junction = tee.nodes.find((node) => node.x === 280 && node.y === 240);
  const crossed = added(tee, point(200, 160), point(360, 320));
  assert.equal(crossed.nodes.find((node) => node.x === 280 && node.y === 240).id, junction.id);
  assert.equal(crossed.members.filter((member) =>
    [member.startNodeId, member.endNodeId].includes(junction.id)).length, 5);
});

test("교각은 기존 부재 내부에 접합하며 삭제 후 연결 절점을 유지한다", () => {
  const base = added(createDesign(), point(160, 240), point(400, 240), road);
  const supported = addPier(base, point(280, 240), { groundY: 480 }).design;
  assertIntegrity(supported);
  const [pier] = supported.piers;
  const top = supported.nodes.find(({ id }) => id === pier.topNodeId);
  assert.deepEqual(pier.ground, point(280, 480));
  assert.equal(pier.height, 240);
  assert.equal(top.fixed, false);
  assert.deepEqual(nodeRestraints(top), { x: false, y: true, rotation: false });
  assert.deepEqual(nodeRestraints(supported.nodes[0]), { x: true, y: true, rotation: false });
  assert.deepEqual(nodeRestraints(supported.nodes[1]), { x: false, y: true, rotation: false });
  assert.equal(addPier(supported, top).code, "support_exists");
  assert.equal(supported.members.length, 2);
  const removed = removePier(supported, pier.id).design;
  assertIntegrity(removed);
  assert.deepEqual(nodeRestraints(removed.nodes.find(({ id }) => id === top.id)), {});
  const unused = supported.members.reduce((design, member) => removeMember(design, member.id), supported);
  assert.ok(unused.nodes.some(({ id }) => id === top.id));
  assert.deepEqual(removePier(unused, pier.id).design.nodes, createDesign().nodes);
});

test("교각 이동은 절점 ID와 부재 연결을 유지하고 새 교차를 연결한다", () => {
  const base = added(createDesign(), point(160, 240), point(400, 240), road);
  const supported = addPier(base, point(280, 240)).design;
  const withBrace = added(supported, point(200, 320), point(360, 320));
  const [pier] = withBrace.piers;
  const result = movePier(withBrace, pier.id, point(280, 360), { maxRoadLength: 360 });
  assert.equal(result.ok, true, result.message);
  const moved = result.design;
  assertIntegrity(moved);
  assert.equal(moved.piers[0].topNodeId, pier.topNodeId);
  assert.equal(moved.nodes.find(({ id }) => id === pier.topNodeId).y, 360);
  assert.equal(moved.members.filter((member) =>
    [member.startNodeId, member.endNodeId].includes(pier.topNodeId)).length, 2);
  assert.equal(moved.members.length, 7);
  assert.equal(moved.piers[0].height, 80);
  assert.ok(moved.members.filter((member) => memberType(member) === "road")
    .every((member) => member.unsupportedLength >= 240));
});

test("교각의 충돌·겹침·길이·경사 위반은 이동 전체를 취소한다", () => {
  const base = added(createDesign(), point(160, 240), point(400, 240), road);
  const supported = addPier(base, point(280, 240)).design;
  const withBrace = added(supported, point(160, 240), point(240, 320));
  const before = structuredClone(withBrace);
  const [pier] = withBrace.piers;
  assert.equal(movePier(withBrace, pier.id, point(160, 240)).code, "node_collision");
  assert.equal(movePier(withBrace, pier.id, point(280, 360)).code, "length_limit");
  assert.equal(movePier(withBrace, pier.id, point(240, 360), { maxRoadLength: 400 }).code, "road_slope");
  assert.equal(movePier(withBrace, pier.id, point(320, 400), { maxRoadLength: 500, maxRoadSlope: 2 }).code, "overlap");
  assert.deepEqual(withBrace, before);
});

test("분할과 교각 이동을 한 번에 실행 취소·다시 실행한다", () => {
  const base = added(createDesign(), point(160, 240), point(400, 240), road);
  const history = createEditHistory(base);
  const cross = history.apply((design) => addDesignMember(design, point(280, 160), point(280, 320)));
  assert.ok(cross.ok);
  assert.equal(cross.design.members.length, 4);
  assert.deepEqual(history.undo(), base);
  assert.equal(history.canRedo, true);
  assert.equal(history.apply((design) => addDesignMember(design, point(0, 0), point(0, 0))).ok, false);
  assert.deepEqual(history.redo(), cross.design);
  const supported = history.apply((design) => addPier(design, point(400, 240))).design;
  const moved = history.apply((design) => movePier(design, supported.piers[0].id, point(400, 280))).design;
  assertIntegrity(moved);
  assert.deepEqual(history.undo(), supported);
  assert.deepEqual(history.redo(), moved);
  history.undo();
  history.apply((design) => removePier(design, supported.piers[0].id));
  assert.equal(history.canRedo, false);
});

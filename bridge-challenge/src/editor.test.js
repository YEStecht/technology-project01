import test from "node:test";
import assert from "node:assert/strict";
import { addDesignMember, addPier, createDesign, DEFAULT_EDIT_SETTINGS, findRoadPath, memberLength, movePier } from "./bridge-model.js";
import { selectFailureHints } from "./failure-hints.js";
import { prepareStaticTest, runStaticTest } from "./editor-analysis.js";
import { BUILD_VIEW, editorSnap, firstRoadStart, FIT_VIEW, hitDesign, memberEnd, moveView, pointerPoint, pointerRadius } from "./editor-geometry.js";
import { createPointerInteraction, pinchGeometry } from "./editor-pointers.js";

const point = (x, y) => ({ x, y });
function add(design, a, b, type) {
  const result = addDesignMember(design, a, b, { type, snap: false });
  assert.equal(result.ok, true, result.message);
  return result.design;
}

test("격자와 부재 내부보다 기존 절점을 우선하고 비격자 투영점을 정확히 연결한다", () => {
  let design = add(createDesign(), point(120, 320), point(360, 320), "road");
  const nearEnd = editorSnap(design, point(356, 323), 12);
  assert.equal(nearEnd.target, "node");
  assert.equal(nearEnd.point.x, 360);

  const projected = editorSnap(design, point(193, 325), 12);
  assert.equal(projected.target, "segment");
  assert.equal(projected.point.x, 193);
  const start = point(200, 400);
  design = add(design, start, projected.point, "truss");
  const junction = design.nodes.find(({ x, y }) => x === 193 && y === 320);
  assert.ok(junction);
  assert.equal(design.members.filter(({ startNodeId, endNodeId }) =>
    [startNodeId, endNodeId].includes(junction.id)).length, 3);
  const selection = hitDesign(design, point(156, 320), 15);
  assert.equal(selection.kind, "member");
  assert.equal(design.members.find(({ id }) => id === selection.id).endNodeId, junction.id);
});

test("교각 상단을 부재의 비격자 좌표로 옮기면 실제 공유 절점이 된다", () => {
  let design = add(createDesign(), point(280, 280), point(440, 360), "road");
  design = addPier(design, point(360, 200)).design;
  const [pier] = design.piers;
  const projected = editorSnap(design, point(357, 319), 12, pier.topNodeId);
  assert.equal(projected.target, "segment");
  const moved = movePier(design, pier.id, projected.point, { snap: false });
  assert.equal(moved.ok, true, moved.message);
  const top = moved.design.nodes.find(({ id }) => id === pier.topNodeId);
  assert.equal(top.x, projected.point.x);
  assert.equal(top.y, projected.point.y);
  assert.equal(moved.design.members.length, 2);
  assert.ok(moved.design.members.every(({ startNodeId, endNodeId }) => [startNodeId, endNodeId].includes(top.id)));
});

test("도로 미리보기는 길이와 경사를 제한하고 일반 부재에는 수직 미리보기를 허용한다", () => {
  const start = point(120, 120);
  const requested = { point: point(170, 440), target: "node" };
  for (const type of ["road", "truss"]) {
    const end = memberEnd(start, requested, type);
    assert.equal(end.limited, true);
    assert.equal(end.target, null);
    assert.ok(memberLength(start, end.point) <= DEFAULT_EDIT_SETTINGS.maxRoadLength);
    if (type === "road") assert.ok(Math.abs(end.point.y - start.y) <= Math.abs(end.point.x - start.x));
    add(createDesign(), start, end.point, type);
  }
  const vertical = { point: point(120, 280), target: null };
  assert.deepEqual(memberEnd(start, vertical, "truss"), { ...vertical, limited: false });
});

test("화면 확대와 이동 후 동일한 설계 좌표를 복원하며 터치 선택 허용 범위가 더 넓다", () => {
  const anchor = point(480, 260);
  const zoomed = moveView(FIT_VIEW, anchor, anchor, 2);
  assert.deepEqual(zoomed, { x: 240, y: 130, width: 480, height: 260 });
  const panned = moveView(zoomed, anchor, point(500, 270));
  const matrix = { a: 1.5, b: 0, c: 0, d: 1.5, e: 12 - 1.5 * panned.x, f: 140 - 1.5 * panned.y };
  const screen = point(1.5 * 400 + matrix.e, 1.5 * 240 + matrix.f);
  assert.deepEqual(pointerPoint(matrix, screen), point(400, 240));
  assert.ok(pointerRadius(matrix, "touch") > pointerRadius(matrix, "mouse"));
  assert.equal(pointerRadius({ ...matrix, a: 3 }, "mouse") * 3, pointerRadius(matrix, "mouse") * 1.5);
});

test("두 번째 접촉은 제작을 취소하고 나머지 손가락을 떼기 전까지 편집을 재개하지 않는다", () => {
  const events = [];
  const interaction = createPointerInteraction({
    begin: () => events.push("begin"), update: () => events.push("update"),
    cancel: () => events.push("cancel"), finish: () => events.push("finish"),
    navigate: (before, after) => {
      assert.equal(pinchGeometry(before).distance, 60);
      assert.equal(pinchGeometry(after).distance, 80);
      events.push("navigate");
    },
  });
  const left = { id: 1, x: 50, y: 20, type: "touch" };
  const right = { id: 2, x: 110, y: 20, type: "touch" };
  interaction.down(left);
  interaction.down(right);
  interaction.move({ ...right, x: 130 });
  interaction.end(right);
  interaction.move(left);
  interaction.end(left);
  interaction.down(left);
  interaction.end(left);
  interaction.down(right);
  interaction.end(right, true);
  assert.deepEqual(events, ["begin", "cancel", "navigate", "begin", "finish", "begin", "cancel"]);
});

function mixedDesign() {
  let design = createDesign();
  const ends = [120, 360, 600, 840];
  // Store all elements right-to-left to exercise the load fraction orientation.
  for (let i = 1; i < ends.length; i += 1) design = add(design, point(ends[i], 360), point(ends[i - 1], 360), "road");
  design = addPier(design, point(400, 360), { snap: false }).design;
  design = add(design, point(400, 360), point(480, 240), "truss");
  return add(design, point(600, 360), point(480, 240), "truss");
}

test("정적 실험은 도로 경로상의 실제 구간과 방향을 사용해 혼합 교량을 해석한다", () => {
  const design = mixedDesign();
  const { target } = prepareStaticTest(design);
  assert.ok(findRoadPath(design).memberIds.includes(target.memberId));
  assert.deepEqual(target.point, point(480, 360));
  assert.equal(target.position, 0.6);
  const result = runStaticTest(design, 50000);
  assert.equal(result.analysisStatus, "completed");
  assert.equal(result.load, 50000);
  assert.equal(result.memberForces.length, design.members.length);
  assert.ok(result.memberForces.some(({ moment }) => Math.abs(moment) > 0));
  assert.ok(result.reactions[design.piers[0].topNodeId].y < 0);
});

test("일반 부재만 있는 기존 교량은 중앙 절점 하중으로 해석한다", () => {
  let design = createDesign();
  const bottom = [120, 360, 600, 840].map((x) => point(x, 360));
  const peaks = [240, 480, 720].map((x) => point(x, 240));
  for (let i = 0; i < peaks.length; i += 1) {
    design = add(design, bottom[i], bottom[i + 1]);
    design = add(design, bottom[i], peaks[i]);
    design = add(design, bottom[i + 1], peaks[i]);
    if (i) design = add(design, peaks[i - 1], peaks[i]);
  }
  assert.deepEqual(prepareStaticTest(design).target.point, design.nodes.find(({ x }) => x === 480));
  const result = runStaticTest(design, 10000);
  assert.equal(result.analysisStatus, "completed");
  assert.ok(result.memberForces.some(({ type }) => type === "compression"));
  assert.ok(result.memberForces.some(({ type }) => type === "tension"));
});

test("정적 실험 안내는 도로 단절, 지지 부족, 해석 불안정과 휨 초과를 구분한다", () => {
  const oneRoad = add(createDesign(), point(120, 360), point(360, 360), "road");
  const oneTruss = add(createDesign(), point(120, 360), point(360, 360));
  let unstable = oneTruss;
  for (const [a, b] of [[360, 480], [480, 600], [600, 840]]) unstable = add(unstable, point(a, 360), point(b, 360));
  const cases = [
    [oneRoad, 50000, "road_disconnected", /도로가 끊어져/],
    [oneTruss, 50000, "insufficient_support", /지지가 부족/],
    [unstable, 50000, "unstable", /모양이 쉽게 변할/],
    [mixedDesign(), 2e6, "bending_strength", /응력이 허용 기준/],
  ];
  for (const [design, load, code, cause] of cases) {
    const hint = selectFailureHints(runStaticTest(design, load)).find((item) => item.code === code);
    assert.match(hint?.cause ?? "", cause);
  }
});

test("빈 설계의 첫 도로는 시작 지지점을 사용하고 기존 설계에서는 자유롭게 시작한다", () => {
  let design = createDesign();
  const start = firstRoadStart(design, true);
  assert.equal(start.id, "N1");
  assert.equal(firstRoadStart(design, false), null);
  design = add(design, start, point(360, 360), "road");
  assert.equal(design.members[0].startNodeId, "N1");
  assert.equal(firstRoadStart(design, true), null);
});

test("편집기 실험은 일반 부재로 연결된 교량에서도 실제 도로 경로가 필요하다", () => {
  const requireRoad = { requireRoad: true };
  let design = createDesign();
  assert.equal(runStaticTest(design, 50000, requireRoad).failureDetails[0].code, "road_disconnected");
  design = add(design, point(120, 360), point(360, 360), "road");
  design = add(design, point(360, 360), point(600, 360), "truss");
  design = add(design, point(600, 360), point(840, 360), "road");
  assert.equal(runStaticTest(design, 50000, requireRoad).failureDetails[0].code, "road_disconnected");
  const complete = mixedDesign();
  assert.equal(runStaticTest(complete, 50000, requireRoad).analysisStatus, "completed");
});

test("초기 확대와 전체 보기에서 같은 절점을 선택하고 해석 결과가 같다", () => {
  const design = mixedDesign();
  const before = structuredClone(design);
  const results = [FIT_VIEW, BUILD_VIEW].map((view) => {
    const scale = 360 / view.width;
    const matrix = { a: scale, b: 0, c: 0, d: scale, e: -view.x * scale, f: -view.y * scale };
    const raw = pointerPoint(matrix, point(840 * scale + matrix.e - 3, 360 * scale + matrix.f));
    assert.equal(editorSnap(design, raw, pointerRadius(matrix, "touch")).point.id, "N2");
    assert.ok(pointerRadius(matrix, "touch") < DEFAULT_EDIT_SETTINGS.gridSize / 2);
    return runStaticTest(design, 50000, { requireRoad: true });
  });
  assert.deepEqual(results[0], results[1]);
  assert.deepEqual(design, before);
});

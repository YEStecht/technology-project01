import test from "node:test";
import assert from "node:assert/strict";
import { MAX_MEMBER_LENGTH, addFirstMember, addMember, clampMemberEnd, createDesign, isBridgeConnected, memberLength, removeMember, snapToGrid, totalLength } from "./bridge-model.js";

test("격자 스냅과 기존 절점 재사용", () => {
  assert.equal(snapToGrid(137), 120);
  const first = addMember(createDesign(), { x: 121, y: 359 }, { x: 280, y: 280 });
  assert.equal(first.ok, true);
  assert.equal(first.design.nodes.length, 3);
  assert.equal(first.design.members[0].startNodeId, "N1");
});

test("0 길이, 중복, 최대 길이, 독립 부재를 거부", () => {
  const base = createDesign();
  assert.equal(addMember(base, { x: 120, y: 360 }, { x: 120, y: 360 }).ok, false);
  assert.equal(addMember(base, { x: 120, y: 360 }, { x: 440, y: 360 }).ok, false);
  assert.equal(addMember(base, { x: 200, y: 200 }, { x: 240, y: 200 }).ok, false);
  const first = addMember(base, { x: 120, y: 360 }, { x: 280, y: 280 }).design;
  assert.equal(addMember(first, { x: 280, y: 280 }, { x: 120, y: 360 }).ok, false);
});

test("삭제 시 사용하지 않는 일반 절점만 정리하고 길이를 계산", () => {
  const added = addMember(createDesign(), { x: 120, y: 360 }, { x: 280, y: 280 }).design;
  assert.ok(totalLength(added) > 0);
  const removed = removeMember(added, "M1");
  assert.equal(removed.nodes.length, 2);
  assert.equal(removed.members.length, 0);
});

test("기존 부재의 중간에는 새 절점을 만들지 않음", () => {
  const first = addMember(createDesign(), { x: 120, y: 360 }, { x: 280, y: 280 }).design;
  const branch = addMember(first, { x: 200, y: 320 }, { x: 200, y: 240 });
  assert.equal(branch.ok, false);
});

test("첫 부재는 왼쪽 시작 지지점에서만 생성", () => {
  const wrongDirection = addMember(createDesign(), { x: 280, y: 360 }, { x: 120, y: 360 });
  const fromDestination = addMember(createDesign(), { x: 840, y: 360 }, { x: 680, y: 360 });
  assert.equal(wrongDirection.ok, false);
  assert.equal(fromDestination.ok, false);
  const automatic = addFirstMember(createDesign(), { x: 280, y: 280 });
  assert.equal(automatic.ok, true);
  assert.equal(automatic.design.members[0].startNodeId, "N1");
});

test("시작과 연결된 절점에서만 부재를 추가", () => {
  const first = addMember(createDesign(), { x: 120, y: 360 }, { x: 360, y: 360 }).design;
  assert.equal(addMember(first, { x: 360, y: 360 }, { x: 600, y: 360 }).ok, true);
  assert.equal(addMember(first, { x: 840, y: 360 }, { x: 680, y: 360 }).ok, false);
});

test("도착 연결을 판정하고 부재 삭제 후 즉시 해제", () => {
  let design = createDesign();
  design = addMember(design, { x: 120, y: 360 }, { x: 360, y: 360 }).design;
  design = addMember(design, { x: 360, y: 360 }, { x: 600, y: 360 }).design;
  design = addMember(design, { x: 600, y: 360 }, { x: 840, y: 360 }).design;
  assert.equal(isBridgeConnected(design), true);
  assert.equal(isBridgeConnected(removeMember(design, "M2")), false);
});

test("최대 길이 안에서는 그대로 두고 초과하면 유효한 격자점에서 제한", () => {
  const start = { x: 120, y: 360 };
  assert.deepEqual(clampMemberEnd(start, { x: 280, y: 280 }), { point: { x: 280, y: 280 }, limited: false });
  const horizontal = clampMemberEnd(start, { x: 800, y: 360 });
  assert.deepEqual(horizontal, { point: { x: 400, y: 360 }, limited: true });
  const diagonal = clampMemberEnd(start, { x: 800, y: 40 });
  assert.equal(diagonal.limited, true);
  assert.ok(memberLength(start, diagonal.point) <= MAX_MEMBER_LENGTH);
  assert.equal(diagonal.point.x % 40, 0);
  assert.equal(diagonal.point.y % 40, 0);
});

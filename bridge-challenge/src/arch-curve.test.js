import assert from "node:assert/strict";
import test from "node:test";
import { curveLength, curvePoints } from "./arch-curve.js";
import { addArch, addDesignMember, createEditHistory, removeMember } from "./bridge-model.js";
import { designCost, initialDesign } from "./mission-design.js";
import { editorSnap } from "./editor-geometry.js";
import { MISSIONS } from "./missions.js";
import { startSession, runMission } from "./mission-experiment.js";
import { buildFixture } from "../test-support/mission-designs.js";

const m = MISSIONS[4],
  empty = initialDesign(m),
  [a, b] = empty.nodes;

test("two upward rises set the midpoint; the preview follows the analysis nodes", () => {
  for (const y of [200, 260]) {
    const pts = curvePoints(a, b, y);
    assert.equal(pts[pts.length >> 1].y, y);
    const result = addArch(empty, a, b, y);
    assert.ok(result.ok);
    assert.equal(result.design.members.length, pts.length - 1);
    assert.ok(pts.every((p) => result.design.nodes.some((n) => n.x === p.x && n.y === p.y)));
    assert.equal(result.design.members[0].startNodeId, a.id);
    assert.equal(result.design.members.at(-1).endNodeId, b.id);
    assert.ok(Math.abs(designCost(result.design, m) - curveLength(a, b, y) / 4) < 1e-6);
    assert.equal(designCost(result.design, m), designCost(addArch(empty, a, b, y, 2).design, m));
  }
});

test("curve, intersecting member and second arch keep independent history and connectivity", () => {
  const history = createEditHistory(empty);
  history.apply((d) => addArch(d, a, b, 200));
  const original = history.design;
  assert.deepEqual(history.undo(), empty);
  assert.deepEqual(history.redo(), original);
  const crown = editorSnap(original, { x: 483, y: 202 }, 9).point;
  assert.ok(crown.id && crown.x === 480 && crown.y === 200);
  // The crossing at x=420 is interior to a frame element.
  history.apply((d) =>
    addDesignMember(d, { x: 420, y: 160 }, { x: 420, y: 320 }, { snap: false, type: "truss" })
  );
  history.apply((d) => addArch(d, a, b, 260));
  const before = history.design,
    group = original.members[0].archId;
  const cut = before.members.filter((e) => e.archId === group);
  assert.ok(cut.length > original.members.length);
  assert.equal(new Set(before.members.filter((e) => e.archId).map((e) => e.archId)).size, 2);
  const crossing = before.nodes.find((n) => n.x === 420 && n.y > 160 && n.y < 320);
  assert.ok(crossing && cut.some((e) => [e.startNodeId, e.endNodeId].includes(crossing.id)));
  history.apply((d) => ({ ok: true, design: removeMember(d, cut.at(-1).id) }));
  const after = history.design;
  assert.deepEqual(
    after.members,
    before.members.filter((e) => e.archId !== group)
  );
  assert.ok(after.nodes.some((n) => n.id === crossing.id));
  assert.ok(
    after.nodes.every(
      (n) => n.fixed || after.members.some((e) => [e.startNodeId, e.endNodeId].includes(n.id))
    )
  );
  assert.deepEqual(history.undo(), before);
  assert.deepEqual(history.redo(), after);
  assert.equal(history.apply((d) => addArch(d, a, b, 260)).ok, false);
  assert.deepEqual(history.design, after);
});

test("legacy ungrouped ribs retain their original deletion unit and cost", () => {
  const d = buildFixture(m, { archRise: 3 }),
    original = structuredClone(d);
  const rib = d.members.find((e) => e.type === "rib"),
    updated = removeMember(d, rib.id);
  assert.equal(updated.members.length, d.members.length - 1);
  assert.deepEqual(original, d);
  assert.equal(designCost(d, m), 239.899805);
});

for (const mission of MISSIONS.slice(4, 6)) {
  test(mission.id + " preserves two historic editable curve benchmarks under their original bearings", () => {
    for (const archRise of [3, 4]) {
      const run = (refinement) => {
        const d = buildFixture(mission, { curve: true, archRise, tie: mission.order === 6, refinement });
        if (mission.approval.rockSeatsOnly) {
          assert.equal(startSession(d, mission.id).advance(Infinity).score, undefined);
          return runMission(d, {...mission, approval:{...mission.approval, rockSeatsOnly:false, deckPosition:undefined}}).advance(Infinity);
        }
        return startSession(d, mission.id).advance(Infinity);
      };
      const base = run(1),
        fine = run(4);
      assert.ok(base.score && fine.score);
      assert.equal(base.score.cost, fine.score.cost);
      assert.equal(base.frame.arrived, base.total);
      assert.ok(Math.abs(base.maxDeflection / fine.maxDeflection - 1) < 0.01);
      assert.ok(Math.abs(base.maxStructuralUse / fine.maxStructuralUse - 1) < 0.01);
    }
  });
}
test("roller arch still needs a tensile tie on the generated curve", () => {
  const mission = MISSIONS[5];
  const run = (tie) =>
    startSession(buildFixture(mission, { curve: true, archRise: 3, tie }), mission.id).advance(Infinity);
  const without = run(false),
    withTie = run(true);
  assert.equal(without.score, undefined);
  assert.equal(without.arch.tieN, 0);
  assert.ok(withTie.score && withTie.arch.tieN > 5000 && withTie.arch.spreadM < without.arch.spreadM);
});

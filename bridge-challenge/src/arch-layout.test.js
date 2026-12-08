import test from "node:test";
import assert from "node:assert/strict";
import { addArch, addDesignMember, createEditHistory } from "./bridge-model.js";
import { drawConnectedArch, editConnectedDesign } from "./arch-connections.js";
import { designCost, initialDesign, terrainProblem } from "./mission-design.js";
import { startSession, runMission } from "./mission-experiment.js";
import { MISSIONS } from "./missions.js";
import { automaticArch } from "../test-support/automatic-arch.js";
import savedInverted from "../test-support/v12-inverted-arch.json" with { type: "json" };

const [rock, river] = MISSIONS.slice(4, 6);
// Reconstruct v16 inputs for the mixed-elevation physics regression.
const v16 = { ...river, archOnRoadSupports:false, archSeats:river.legacyArchSeats };
const trip = (d, m) => startSession(d, m.id).advance(Infinity);
const failed = (record, code) => {
  assert.equal(record.score, undefined);
  assert.equal(record.frame.result.failureDetails[0].code, code);
};

test("new curves use the chord through both ends; archived inverted geometry survives editing and undo", () => {
  const archive = JSON.parse(JSON.stringify(savedInverted));
  const h = createEditHistory(archive),
    a = { x: 400, y: 240 },
    b = { x: 560, y: 320 };
  const price = designCost(archive);
  assert.equal(h.apply(d => addDesignMember(d,a,b,{type:"rib"})).code,"arch_shape");
  for (const ends of [
    [a, b],
    [b, a],
  ]) {
    for (const y of [280, 295, 360]) {
      for (const draw of [addArch, drawConnectedArch]) {
        assert.equal(h.apply((d) => draw(d, ...ends, y)).code, "arch_shape");
        assert.deepEqual(h.design, archive);
        assert.equal(h.canUndo, false);
      }
    }
  }
  // An upward bow is measured from the inclined chord, even when its midpoint
  // lies below the higher end. The result uses the student's exact end heights.
  const r = h.apply((d) => drawConnectedArch(d, b, a, 255));
  assert.ok(r.ok);
  assert.ok(r.design.nodes.some((n) => n.x === 480 && n.y === 255));
  assert.deepEqual(h.undo(), savedInverted);
  assert.deepEqual(h.redo(), r.design);
  assert.equal(designCost(savedInverted), price);
});

test("rock gorge commissions require the two lower seats and the traffic road above the compressed rib", () => {
  const empty = initialDesign(rock);
  assert.equal(
    editConnectedDesign(empty, (d) => drawConnectedArch(d, ...rock.supports, 240), rock).code,
    "arch_seats",
  );
  const historical = automaticArch(
    { ...rock, approval: { ...rock.approval, rockSeatsOnly: false } },
    2,
    [0, 0, 0],
    false,
    rock.supports,
  );
  failed(trip(historical, rock), "arch_layout");
  const tooHigh = automaticArch(rock, 3, [0, 0, 0]);
  const over = trip(tooHigh, rock);
  failed(over, "arch_layout");
  assert.ok(over.arch.ribN > 5000 && over.arch.layoutRibN === 0);
  for (const rise of [1, 1.5]) {
    const record = trip(automaticArch(rock, rise, [0, 0, 0]), rock);
    assert.ok(record.score && record.arch.layoutRibN >= 5000 && record.arch.thrustN >= 5000);
  }
});

test("road-support arches and archived bearing elevations admit a loaded through arch; the lower right seat allows horizontal movement", () => {
  for (const [bearings, rise, deck] of [
    [river.supports, 2, [0, 0, 0]], // roadway below the rib
    [river.supports, 2, [0, 2, 0, 0, 0]], // through deck, rising to one side
    [v16.archSeats, 1, [0, 0, 0]], // through deck, ends below the level roadway
    [v16.archSeats, 2, [0, 0, 1, 0, 0]],
    [[river.supports[0], v16.archSeats[1]], 1, [0, 0, 0]], // unequal springing elevations
  ]) {
    const draw = (archFirst) => automaticArch(bearings === river.supports ? river : v16, rise, deck, archFirst, bearings);
    const d = draw(false),
      record = trip(d, river);
    assert.equal(record.frame.arrived, 2);
    assert.equal(record.score.version, "arch-v3");
    assert.ok(record.arch.contributionN >= 5000 && record.arch.tieN >= 5000);
    assert.equal(trip(draw(true), river).score.total, record.score.total);
    assert.equal(designCost(draw(true), river), record.score.cost);
    const right = d.nodes.find((n) => n.x === bearings[1].x && n.y === bearings[1].y);
    assert.ok(right.restraints.y && !right.restraints.x);
    if (bearings === v16.archSeats) {
      const forged = structuredClone(d);
      forged.nodes.find((n) => n.id === right.id).restraints.x = true;
      assert.equal(terrainProblem(forged, river).code, "support_invalid");
    }
  }
});

test("a deck entirely above a tied arch passes mechanics but fails the river commission, even with a decorative rib", () => {
  const d = automaticArch(v16, 1, [0, 1, 1, 1, 0], false, v16.archSeats);
  const control = runMission(d, {
    ...river,
    approval: { ...river.approval, deckPosition: undefined },
  }).advance(Infinity);
  assert.ok(control.score && control.arch.contributionN > 10000);
  const decorated = editConnectedDesign(
    d,
    (s) => addArch(s, { x: 480, y: 280 }, { x: 540, y: 240 }, 225),
    river,
  );
  assert.ok(decorated.ok);
  for (const design of [d, decorated.design]) {
    const record = trip(design, river);
    failed(record, "arch_layout");
    assert.equal(record.frame.arrived, 2);
    assert.ok(record.arch.ribN > 5000 && record.arch.layoutRibN === 0);
  }
});

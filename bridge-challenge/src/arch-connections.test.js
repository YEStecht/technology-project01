import test from "node:test";
import assert from "node:assert/strict";
import { automaticArch } from "../test-support/automatic-arch.js";
import { editConnectedDesign, drawConnectedArch } from "./arch-connections.js";
import { addDesignMember, createEditHistory, removeMember } from "./bridge-model.js";
import { hitDesign, memberSegments } from "./editor-geometry.js";
import { designCost } from "./mission-design.js";
import { MISSIONS } from "./missions.js";
import { startSession } from "./mission-experiment.js";
import { createExperiment } from "./traffic.js";
import { toolState } from "./construction-tools.js";
import { createProgress } from "./mission-progress.js";
import { buildFixture } from "../test-support/mission-designs.js";

const [rock, roller] = MISSIONS.slice(4, 6);
const cases = [
  [rock, 1, [0, 0, 0], ["post"]],
  [rock, 1.5, [0, 0, 0], ["post"]],
  [roller, 2, [0, 0, 0], ["hanger"]],
  [roller, 2, [0, 2, 0, 0, 0], ["hanger", "post", "tie"]],
  [roller, 3, [0, 1, 1, 1, 0], ["hanger", "tie"]],
];
function key(p) {
  return [p.x, p.y].map((v) => v.toFixed(6)).join(",");
}
const geometry = (d) =>
  memberSegments(d)
    .map(({ member, a, b }) => [member.autoRole ?? member.type, ...[key(a), key(b)].sort()].join(":"))
    .sort();
const approval = (d, m) => startSession(d, m.id).advance(Infinity);
for (const [m, rise, deck, roles] of cases) {
  test(`${m.id} rise ${rise}, deck ${deck}: both drawing orders transfer traffic and cost each link once`, () => {
    const d = automaticArch(m, rise, deck);
    const reversed = automaticArch(m, rise, deck, true);
    assert.deepEqual(geometry(d), geometry(reversed));
    const score = approval(d, m);
    assert.ok(score.score && score.frame.arrived === score.total);
    assert.equal(approval(reversed, m).score.total, score.score.total);
    const links = memberSegments(d).filter((s) => s.member.autoRole);
    assert.deepEqual(new Set(links.map((s) => s.member.autoRole)), new Set(roles));
    const price = links.reduce((v, s) => v + (5 * Math.hypot(s.a.x - s.b.x, s.a.y - s.b.y)) / 40, 0);
    assert.ok(Math.abs(score.score.cost - designCost(d.editSource, m) - price) < 0.000002);
    assert.equal(new Set(geometry(d).map((s) => s.slice(s.indexOf(":") + 1))).size, d.members.length);
    const forces = { hanger: 0, post: 0, tie: 0 };
    const byId = new Map(links.map((s) => [s.member.id, s.member.autoRole]));
    createExperiment(d, m.traffic, {
      onSample(r) {
        for (const f of r.memberForces) {
          const role = byId.get(f.memberId);
          if (role) forces[role] = Math.max(forces[role], role === "post" ? -f.force : f.force);
        }
      },
    }).advance(Infinity);
    for (const role of roles) assert.ok(forces[role] > 500, JSON.stringify(forces));
    assert.equal(toolState("truss", 8, m), "restricted");
  });
}
test("automatic cuts and costs follow source edits, undo, redo and serialized restoration", () => {
  const d = automaticArch(roller, 3, [0, 1, 0]);
  const h = createEditHistory(JSON.parse(JSON.stringify(d)));
  const erase = (member) =>
    h.apply((current) =>
      editConnectedDesign(
        current,
        (source) => ({ ok: true, design: removeMember(source, member.editId) }),
        roller,
      ),
    ).design;
  const road = d.members.find((m) => m.type === "road");
  const partial = erase(road);
  assert.ok(partial.members.filter((m) => m.autoRole).length < d.members.filter((m) => m.autoRole).length);
  assert.equal(startSession(partial, roller.id).error.failureDetails[0].code, "road_disconnected");
  assert.deepEqual(h.undo(), d);
  assert.deepEqual(h.redo(), partial);
  h.undo();
  const removed = erase(d.members.find((m) => m.autoConnect));
  assert.ok(removed.members.every((m) => m.type === "road" && !m.autoRole));
  assert.deepEqual(h.undo(), d);
  assert.deepEqual(h.redo(), removed);
});
test("missing bearings, a disconnected road and ineffective arch cannot gain artificial support", () => {
  let d = buildFixture(roller, {});
  const r = editConnectedDesign(
    d,
    (source) => drawConnectedArch(source, { x: 400, y: 240 }, { x: 560, y: 240 }, 200),
    roller,
  );
  assert.equal(r.code, "arch_seats");
  const legacy = editConnectedDesign(d, source =>
    drawConnectedArch(source, {x:400,y:240}, {x:560,y:240}, 200),
    {...roller, archOnRoadSupports:false});
  assert.ok(legacy.ok);
  assert.ok(legacy.design.nodes.filter((n) => n.restraints?.y).length === 2);
  assert.ok(!legacy.design.members.some((m) => m.autoRole === "tie"));
  const session = startSession(legacy.design, roller.id);
  assert.ok(session.error || !session.advance(Infinity).score);
  const empty = { nodes: structuredClone(roller.supports), members: [], piers: [] };
  d = editConnectedDesign(
    empty,
    (source) => drawConnectedArch(source, ...roller.supports, 200),
    roller,
  ).design;
  assert.equal(startSession(d, roller.id).error.failureDetails[0].code, "road_disconnected");
  // A free-ended single axial rod has a transverse mechanism, even with the rest of the arch working.
  d = automaticArch(roller, 2, [0, 0, 0]);
  const loose = editConnectedDesign(
    d,
    (source) =>
      addDesignMember(source, roller.supports[0], { x: 325, y: 180 }, { type: "truss", snap: false }),
    roller,
  ).design;
  assert.equal(startSession(loose, roller.id).error.analysisStatus, "unstable");
});
test("manual archives retain their topology; arch-v1 and arch-v2 approvals and scores survive arch-v3 replays", () => {
  const d = buildFixture(roller, { curve: true, archRise: 3, tie: true });
  const next = editConnectedDesign(d, (source) => ({ ok: true, design: source }), roller);
  assert.deepEqual(next.design, d);
  const score = approval(d, roller).score;
  const old = { ...score, version: "arch-v1" };
  let state = { approved: MISSIONS.map((m) => m.id), records: [old,{...old,version:"arch-v2"}] };
  const p = createProgress({
    load: () => state,
    save: (s) => {
      state = s;
    },
  });
  assert.ok(p.unlocked("free") && p.approved(roller.id));
  p.approve(score);
  assert.equal(p.best(roller.id).version, "arch-v3");
  assert.deepEqual(p.previous(roller.id), [old,{...old,version:"arch-v2"}]);
});

test("at a shared joint the eraser can pick the rib; between joints the automatic rod is inspectable", () => {
  const d = automaticArch(rock, 1, [0, 0, 0]);
  const pick = (y) => d.members.find((m) => m.id === hitDesign(d, { x: 480, y }, 10)?.id);
  assert.ok(pick(360).archId);
  assert.equal(pick(340).autoRole, "post");
});

test("coincident hand-built rods are preserved and billed once across rebuilds", () => {
  const d = automaticArch(rock, 1, [0, 0, 0]);
  const link = memberSegments(d).find((s) => s.member.autoRole === "post" && s.a.x === 480);
  const changed = editConnectedDesign(
    d,
    (source) => addDesignMember(source, link.a, link.b, { type: "truss", snap: false }),
    rock,
  );
  assert.ok(changed.ok);
  assert.equal(designCost(changed.design, rock), designCost(d, rock));
  const retained = editConnectedDesign(
    changed.design,
    (source) => ({ ok: true, design: removeMember(source, source.members.find((m) => m.archId).id) }),
    rock,
  ).design;
  assert.equal(retained.members.filter((m) => m.type === "truss" && !m.autoRole).length, 1);
});

test("M6 retired seats reject new arches and preserve the original saved 977-point design", () => {
  const road = buildFixture(roller, {});
  const [left, right] = roller.legacyArchSeats;
  const attempt = editConnectedDesign(road, source => drawConnectedArch(source, left, right, 300), roller);
  assert.equal(attempt.code, "arch_seats");

  const saved = buildFixture(roller, {automatic: {lowerSeats: true}});
  const original = JSON.stringify(saved);
  const reopened = editConnectedDesign(saved, source => ({ok: true, design: source}), roller);
  assert.ok(reopened.ok);
  assert.deepEqual(geometry(reopened.design), geometry(saved));
  assert.equal(approval(reopened.design, roller).score.total, 977);
  assert.equal(JSON.stringify(saved), original);
});

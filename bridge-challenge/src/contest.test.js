import assert from "node:assert/strict";
import test from "node:test";
import { cableSnap, memberSegments } from "./editor-geometry.js";
import { addCable, addDesignMember, addPier, createEditHistory, removeMember } from "./bridge-model.js";
import { editConnectedDesign } from "./arch-connections.js";
import { designCost, terrainProblem, groundAt } from "./mission-design.js";
import { startSession } from "./mission-experiment.js";
import { createExperiment } from "./traffic.js";
import { createProgress } from "./mission-progress.js";
import { MISSIONS, FREE } from "./missions.js";
import { stayedDesign } from "../test-support/stayed-design.js";
import { automaticArch } from "../test-support/automatic-arch.js";
import { contestDesign } from "../test-support/contest-designs.js";

const [harbor, contest] = MISSIONS.slice(6);
const point = (x, y) => ({ x, y });
const trip = (d, m) => startSession(d, m.id).advance(Infinity);

test("long drag snaps to actual intermediate anchors in either direction, ignoring truss and rib", () => {
  const d = stayedDesign(harbor, { stays: [] });
  const start = cableSnap(d, point(271, 259));
  const end = cableSnap(d, point(450, 405), { start, origin: point(271, 259) });
  assert.deepEqual([start.point.x, start.point.y, end.point.x, end.point.y], [320, 259, 450, 320]);
  const h = createEditHistory(d);
  const placed = h.apply((s) => addCable(s, start.point, end.point)).design;
  const cable = memberSegments(placed).find((s) => s.member.type === "cable");
  for (const [node, role] of [
    [cable.a, "tower"],
    [cable.b, "road"],
  ]) {
    assert.ok(placed.members.some((m) => m.type === role && [m.startNodeId, m.endNodeId].includes(node.id)));
  }
  assert.equal(cableSnap(placed, end.point, { start }), null);
  assert.deepEqual(h.undo(), d);
  assert.deepEqual(h.redo(), placed);
  const reverse = cableSnap(d, point(450, 470));
  const tower = cableSnap(d, point(280, 259), { start: reverse, origin: point(450, 470) });
  assert.deepEqual([tower.point.x, tower.point.y], [320, 259]);
  const other = {
    ...d,
    members: d.members.map((m) => ({ ...m, type: m.type === "road" ? "rib" : "truss" })),
  };
  assert.equal(cableSnap(other, point(350, 240)), null);
  assert.equal(
    cableSnap({ ...d, members: d.members.filter((m) => m.type === "road") }, point(450, 320)),
    null,
  );
});

test("cable targets retain the previous candidate through jitter and switch on deliberate movement", () => {
  const d = stayedDesign(harbor, { stays: [] }),
    origin = point(480, 500);
  const start = cableSnap(d, origin);
  const aim = (x, previous) => cableSnap(d, point(x, 204), { start, origin, previous });
  const left = aim(460);
  assert.equal(left.point.x, 320);
  assert.equal(aim(482, left).point.x, 320);
  assert.equal(aim(495, left).point.x, 640);
  const top = cableSnap(d, point(320, 200));
  const maxX = 320 + Math.sqrt(320 ** 2 - 120 ** 2);
  assert.ok(cableSnap(d, point(maxX, 320), { start: top }));
  assert.equal(cableSnap(d, point(maxX + 1, 320), { start: top }), null);
  assert.equal(cableSnap(d, point(450, 320), { start: top, origin: point(600, 500) }), null);
});

test("mission seven accepts hybrid construction but still measures cable uplift on a traffic node", () => {
  const d = stayedDesign(harbor);
  const pier = addPier(d, point(240, 320), { groundY: groundAt(harbor, 240), snap: false });
  assert.equal(terrainProblem(pier.design, harbor), null);
  const r = trip(pier.design, harbor);
  assert.ok(r.score && r.score.peakToolForceN >= 5000);
  const noStays = { ...pier.design, members: pier.design.members.filter((m) => m.type !== "cable") };
  assert.ok(!trip(noStays, harbor).score);
  const intrudes = addPier(d, point(480, 320), { groundY: groundAt(harbor, 480), snap: false });
  assert.equal(terrainProblem(intrudes.design, harbor).code, "pier_zone");
});

test("mixed traffic transmits load through every member family, a bearing and tension-only stays", () => {
  const d = contestDesign(contest, "mixed");
  const roles = new Map(d.members.map((m) => [m.id, m.autoRole ?? m.type]));
  const forces = new Map(),
    history = new Map();
  let bearing = 0,
    retensioned = false;
  const r = createExperiment(d, contest.traffic, {
    onSample(s) {
      bearing = Math.max(bearing, -s.reactions[d.piers[0].topNodeId].y);
      for (const f of s.memberForces) {
        const role = roles.get(f.memberId);
        forces.set(role, Math.max(forces.get(role) ?? 0, Math.abs(f.force)));
        if (role === "cable") {
          if (f.slack) assert.equal(f.force, 0);
          if (history.get(f.memberId) === true && f.force > 1) retensioned = true;
          history.set(f.memberId, f.slack);
        }
      }
    },
  }).advance(Infinity);
  assert.equal(r.frame.arrived, 3);
  for (const role of ["road", "truss", "rib", "tower", "post", "cable"])
    assert.ok(forces.get(role) > 1000, role);
  assert.ok(bearing > 1000 && retensioned);
  const score = trip(d, contest).score;
  assert.ok(score.cost > contest.budget && score.safetyMargin > 0);
});

test("mixed source edits regenerate each connector once, including after serialization and undo", () => {
  const d = contestDesign(contest, "mixed"),
    h = createEditHistory(JSON.parse(JSON.stringify(d)));
  const segments = memberSegments(d);
  const jointKey = (m) => [m.startNodeId, m.endNodeId].sort().join("/");
  assert.equal(new Set(d.members.map(jointKey)).size, d.members.length);
  const post = segments.find((s) => s.member.autoRole === "post");
  const replacement = h.apply((current) =>
    editConnectedDesign(
      current,
      (source) => addDesignMember(source, post.a, post.b, { type: "truss", snap: false }),
      contest,
    ),
  );
  assert.ok(replacement.ok, replacement.message);
  assert.equal(designCost(replacement.design, contest), designCost(d, contest));
  assert.equal(
    replacement.design.members.filter((m) => m.autoRole === "post").length,
    d.members.filter((m) => m.autoRole === "post").length - 1,
  );
  assert.deepEqual(h.undo(), d);
  assert.deepEqual(h.redo(), replacement.design);
  h.undo();
  const rib = d.members.find((m) => m.type === "rib");
  const removed = h.apply((current) =>
    editConnectedDesign(
      current,
      (source) => ({ ok: true, design: removeMember(source, rib.editId) }),
      contest,
    ),
  ).design;
  assert.ok(!removed.members.some((m) => m.type === "rib" || m.autoRole));
  assert.ok(removed.members.some((m) => m.type === "cable"));
  assert.deepEqual(h.undo(), d);
  assert.deepEqual(h.redo(), removed);
});

test("first chapter completion fires once; a restored legacy winner retains access and separate scores", () => {
  const score = trip(contestDesign(contest, "girder"), contest).score;
  let state = { approved: MISSIONS.slice(0, 7).map((m) => m.id), schema: 3 };
  const repo = {
    load: () => structuredClone(state),
    save: (next) => {
      state = structuredClone(next);
    },
  };
  let progress = createProgress(repo);
  assert.ok(progress.canEnter(contest.id) && !progress.unlocked(FREE));
  assert.deepEqual(progress.recordApproval(score), {
    firstApproval: true,
    chapterComplete: true,
    firstChapterCompletion: true,
  });
  progress = createProgress(repo);
  assert.ok(progress.chapterComplete && progress.unlocked(FREE));
  const legacy = { ...score, version: "ch1-v1" };
  state.records = [legacy];
  progress = createProgress(repo);
  assert.ok(progress.canEnter(FREE));
  assert.deepEqual(progress.recordApproval(score), {
    firstApproval: false,
    chapterComplete: true,
    firstChapterCompletion: false,
  });
  assert.deepEqual(progress.previous(contest.id), [legacy]);
  assert.deepEqual(progress.best(contest.id), score);
});

test("published arch and stayed designs retain their score under the current commission", () => {
  const cases = [
    [MISSIONS[4], automaticArch(MISSIONS[4], 1, [0, 0, 0]), "arch-v3", 919],
    [MISSIONS[4], automaticArch(MISSIONS[4], 1.5, [0, 0, 0]), "arch-v3", 925],
    [MISSIONS[5], automaticArch(MISSIONS[5], 2, [0, 0, 0]), "arch-v3", 994],
    [MISSIONS[5], automaticArch(MISSIONS[5], 3, [0, 1, 1, 1, 0]), "arch-v3", 903],
    [MISSIONS[5], automaticArch(MISSIONS[5], 2, [0, 2, 0, 0, 0]), "arch-v3", 904],
    [harbor, stayedDesign(harbor, { height: 2 }), "stay-v1", 952],
    [harbor, stayedDesign(harbor), "stay-v1", 926],
    [
      harbor,
      stayedDesign(harbor, {
        stays: [
          [0, 440],
          [1, 520],
        ],
      }),
      "stay-v1",
      886,
    ],
    [
      harbor,
      stayedDesign(harbor, {
        stays: [
          [0, 440],
          [1, 520],
          [0, 240],
          [1, 720],
          [0, 480],
          [1, 480],
        ],
      }),
      "stay-v1",
      934,
    ],
  ];
  for (const [mission, design, version, total] of cases) {
    const result = trip(design, mission);
    assert.deepEqual([result.score?.version, result.score?.total], [version, total]);
  }
});

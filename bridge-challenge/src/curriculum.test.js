import test from "node:test";
import assert from "node:assert/strict";
import { MISSIONS, FREE, legacyFinalMission } from "./missions.js";
import { createProgress } from "./mission-progress.js";
import { availableTools, toolState, TOOLS } from "./construction-tools.js";
import { runMission, startSession } from "./mission-experiment.js";
import { eraserTap, createPointerInteraction } from "./editor-pointers.js";
import { addDesignMember, addPier } from "./bridge-model.js";
import { buildFixture, CASES } from "../test-support/mission-designs.js";

function score(m, version = m.version, economy = 100) {
  return {
    mode: "mission",
    missionId: m.id,
    version,
    economy,
    strength: 300,
    service: 200,
    total: economy + 500,
    cost: 200,
    maxStructuralUse: 0.2,
    safetyMargin: 0.8,
    maxDeflectionM: 0.001,
  };
}
function memory(initial) {
  let state = initial;
  return {
    load: () => structuredClone(state),
    save: (next) => {
      state = structuredClone(next);
    },
  };
}
test("chapter opens construction tools in order; acknowledged lessons remain available on reload and replay", () => {
  const repo = memory(null);
  let p = createProgress(repo);
  assert.deepEqual(availableTools(p.toolOrder), ["road", "erase", "pan"]);
  assert.equal(p.seen("road"), false);
  p.acknowledge(["road", "erase"]);
  p.approve(score(MISSIONS[0]));
  p = createProgress(repo);
  assert.ok(p.seen("erase") && p.seen("road") && !p.seen("pier"));
  assert.deepEqual(availableTools(p.toolOrder), ["road", "erase", "pier", "pan"]);
  p.approve(score(MISSIONS[1]));
  assert.deepEqual(availableTools(p.toolOrder), ["road", "erase", "pier", "truss", "pan"]);
  assert.ok(p.unlocked(MISSIONS[0].id));
  for (const t of Object.values(TOOLS)) assert.ok(t.name && t.role && t.use);
});

test("all v1 approvals, free design and versioned bests survive migration and lower new scores", () => {
  const scores = MISSIONS.map((m) => score(m, "ch1-v1", 250));
  const repo = memory({ best: Object.fromEntries(scores.map((s) => [s.missionId, s])) });
  let p = createProgress(repo);
  assert.ok(p.unlocked(FREE));
  assert.equal(p.toolOrder, 8);
  assert.equal(p.best(MISSIONS[0].id), undefined);
  assert.deepEqual(p.previous(MISSIONS[0].id), [scores[0]]);
  assert.deepEqual(p.previous(MISSIONS[4].id), [scores[4]]);
  const fresh = score(MISSIONS[0]);
  assert.equal(p.approve(fresh), false);
  p = createProgress(repo);
  assert.deepEqual(p.best(MISSIONS[0].id), fresh);
  assert.deepEqual(p.previous(MISSIONS[0].id), [scores[0]]);
  assert.ok(p.unlocked(FREE));
  assert.equal(p.approve(scores[0]), false);
});
test("partial v1 progress survives a new tool acknowledgement and retries", () => {
  const a = MISSIONS[0],
    old = score(a, "ch1-v1");
  const repo = memory({ best: { [a.id]: old } });
  const first = createProgress(repo),
    other = createProgress(repo);
  first.approve(score(MISSIONS[1]));
  other.acknowledge(["road"]);
  const restored = createProgress(repo);
  assert.equal(restored.toolOrder, 3);
  assert.ok(
    restored.approved(a.id) && restored.unlocked(MISSIONS[2].id) && !restored.unlocked(MISSIONS[3].id)
  );
  assert.deepEqual(restored.previous(a.id), [old]);
});

test("worker checks the unlocked tools independently and rejects restricted tools even on replay", () => {
  const mission = MISSIONS[1];
  const d = buildFixture(mission, { panels: 2, piers: [5] });
  assert.equal(startSession(d, mission.id, {}, 2).error.failureDetails[0].code, "tool_locked");
  const original = structuredClone(d);
  assert.equal(startSession(d, mission.id, {}, 3).error.failureDetails[0].code, "tool_restricted");
  assert.deepEqual(d, original);
  const pier = buildFixture(mission, { piers: [5] });
  assert.equal(startSession(pier, mission.id, {}, 1).error.failureDetails[0].code, "tool_locked");
});
test("only the introductory mission accepts a road-only design under its assigned traffic", () => {
  const schedules = [{ walker: 1 }, { walker: 1, bicycle: 1 }, { bicycle: 3 }, { car: 2 }];
  MISSIONS.slice(0, 4).forEach((m, i) => {
    assert.deepEqual(m.traffic, schedules[i]);
    const r = startSession(buildFixture(m, {}), m.id, { walker: 1 }).advance(Infinity);
    assert.equal(Boolean(r.score), i === 0);
    if (i > 0) assert.ok(r.frame.result.failureDetails.some((f) => f.code === "deflection"));
  });
});

const member = { kind: "member", id: "M1" };
const touch = (x = 0, id = 1) => ({ x, y: 0, id, type: "touch" });
test("release must hit the same object and tolerate touch jitter; excursions, empty hits and other types cancel", () => {
  assert.deepEqual(eraserTap(touch(), member).released(touch(8), member), member);
  const mouse = { ...touch(), type: "mouse" };
  assert.equal(eraserTap(mouse, member).released(touch(8), member), null);
  assert.equal(eraserTap(mouse, member).released(mouse, { ...member, kind: "pier" }), null);
  assert.equal(eraserTap(touch(), null).released(touch(), member), null);
  const tap = eraserTap(touch(), member);
  tap.track(touch(30));
  assert.equal(tap.released(touch(), member), null);
});
test("cancel and two-finger navigation never commit an erase; a new tap commits once", () => {
  let tap,
    edits = 0;
  const p = createPointerInteraction({
    begin: (v) => {
      tap = eraserTap(v, member);
    },
    update: (v) => tap.track(v),
    cancel: () => {
      tap = null;
    },
    navigate: () => {},
    finish: (v) => {
      if (tap.released(v, member)) edits++;
    },
  });
  p.down(touch());
  p.end(touch(), true);
  p.down(touch());
  p.down(touch(20, 2));
  p.end(touch(20, 2));
  p.end(touch());
  assert.equal(edits, 0);
  p.down(touch());
  p.end(touch());
  p.end(touch());
  assert.equal(edits, 1);
});

test("pier location and truss depth change approval under identical moving loads", () => {
  const poor = [{ piers: [2] }, { sideTriangle: true }, { centerPost: 1 }];
  for (const [i, m] of MISSIONS.slice(1, 4).entries()) {
    const run = (options) => startSession(buildFixture(m, options), m.id).advance(Infinity);
    const failed = run(poor[i]);
    assert.equal(failed.score, undefined);
    assert.ok(failed.maxDeflection > m.approval.verticalLimitM);
    for (const options of CASES[m.order - 1]) {
      const passed = run(options);
      assert.ok(passed.score.peakToolForceN >= m.approval.minForceN);
      assert.ok(passed.maxDeflection <= m.approval.verticalLimitM);
    }
  }
});

test("a restrained pier with only a horizontal link has zero vertical reaction even under a stiff road", () => {
  const m = MISSIONS[1];
  const d = buildFixture(m, { centerPost: -2 });
  const tip = { x: 480, y: 400 },
    top = { x: 400, y: 400 };
  const link = addDesignMember(d, tip, top, { type: "truss", snap: false });
  const pier = addPier(link.design, top, { groundY: 420, snap: false });
  const r = runMission(pier.design, { ...m, allowedTools: undefined }, 3).advance(Infinity);
  assert.ok(r.peakToolForceN < 1e-8 && r.maxDeflection < m.approval.verticalLimitM);
  assert.equal(r.frame.result.failureDetails[0].code, "pier_load");
  assert.equal(r.score, undefined);
});

test("piers and a stable but unloaded triangle cannot satisfy the truss commission", () => {
  const m = MISSIONS[2];
  for (const sideTriangle of [false, true]) {
    const d = buildFixture(m, { piers: [2, 10], sideTriangle });
    const r = runMission(d, { ...m, allowedTools: undefined }).advance(Infinity);
    assert.ok(r.maxDeflection < m.approval.verticalLimitM && r.peakToolForceN < 1e-8);
    assert.equal(r.frame.result.failureDetails[0].code, "truss_load");
    assert.equal(r.score, undefined);
  }
});

test("v2 scores remain separate after v3 retries and developing missions preserve past unlocks", () => {
  const old = MISSIONS.map((m) => score(m, m.order <= 4 ? "ch1-v2" : "ch1-v1", 280));
  const repo = memory({ schema: 2, approved: MISSIONS.map((m) => m.id), records: old, seenTools: ["truss"] });
  let p = createProgress(repo);
  for (const m of MISSIONS.slice(7, 8)) {
    assert.ok(p.approved(m.id) && p.unlocked(m.id) && p.canEnter(m.id));
    assert.equal(startSession(buildFixture(m, CASES[7][0]), m.id).advance(Infinity).score.version, "contest-v1");
    assert.ok(startSession(buildFixture(legacyFinalMission,{piers:[4,14],panels:2}),"legacy-ch1-8").advance(Infinity).score);
    assert.equal(p.approve(score(m)), false);
  }
  for (const m of MISSIONS.slice(1, 4)) {
    assert.equal(p.best(m.id), undefined);
    p.approve(score(m));
    p = createProgress(repo);
    assert.deepEqual(p.best(m.id), score(m));
    assert.deepEqual(p.previous(m.id), [old[m.order - 1]]);
  }
  assert.ok(p.canEnter(FREE) && p.canEnter(MISSIONS[6].id) && p.unlocked(MISSIONS[7].id) && p.seen("truss"));
});

test("introductory deck accepts two profiles but a single dangling bar is unstable on replay", () => {
  const m = MISSIONS[0],
    d = buildFixture(m, {});
  const loose = addDesignMember(d, m.supports[0], { x: 480, y: 240 }, { type: "truss", snap: false });
  assert.equal(runMission(loose.design, { ...m, allowedTools: undefined }, 3).error.analysisStatus, "unstable");
});

test("the valley alternatives expose signed tension and compression under passing traffic", () => {
  const m = MISSIONS[3];
  for (const options of CASES[3]) {
    const design = buildFixture(m, options);
    const trusses = new Set(
      design.members.filter((member) => member.type === "truss").map((member) => member.id)
    );
    const r = startSession(design, m.id).advance(Infinity);
    const forces = r.worst.result.memberForces.filter((f) => trusses.has(f.memberId));
    assert.ok(forces.some((f) => f.force > 1) && forces.some((f) => f.force < -1));
  }
});

test("mission construction palettes stay restricted on replay while navigation and free design remain available", () => {
  const palettes = [["road","erase"],["road","erase","pier"],["road","erase","truss"],["road","erase","truss"]];
  for (const [i, ids] of palettes.entries()) {
    for (const order of [i+1,8]) {
      assert.deepEqual(availableTools(order).filter(id => id !== "pan" && toolState(id,order,MISSIONS[i]) === "available"),ids);
      assert.equal(toolState("pan",order,MISSIONS[i]),"available");
    }
  }
  assert.equal(toolState("pier",1,MISSIONS[0]),"locked");
  assert.equal(toolState("pier",8,MISSIONS[0]),"restricted");
  assert.ok(Object.keys(TOOLS).every(id => toolState(id,8,null) === "available"));
});

test("old arch-site approvals keep free access and separate both new arch scores", () => {
  const past = MISSIONS.map(m => score(m, "ch1-v1"));
  const repo = memory({best:Object.fromEntries(past.map(s => [s.missionId,s]))});
  let p=createProgress(repo);
  for(const m of MISSIONS.slice(4,6)){
    assert.ok(p.approved(m.id) && p.canEnter(m.id));
    const fresh=startSession(buildFixture(m,CASES[m.order-1][0]),m.id).advance(Infinity).score;
    p.approve(fresh);p=createProgress(repo);
    assert.deepEqual(p.previous(m.id),[past[m.order-1]]);
    assert.deepEqual(p.best(m.id),fresh);assert.ok(p.canEnter(FREE));
  }
});

test("class chapter and free design restrictions retain approvals and the normal unlock order", () => {
  const access = {chapterOpen:true,freeDesign:false};
  const p = createProgress(memory(null),access);
  assert.ok(p.canEnter(MISSIONS[0].id));
  assert.ok(!p.canEnter(MISSIONS[1].id));
  for (const m of MISSIONS) assert.ok(p.approve(score(m)));
  assert.ok(p.chapterComplete && !p.canEnter(FREE));
  access.freeDesign=true;
  assert.ok(p.canEnter(FREE));
  access.chapterOpen=false;
  assert.ok(!p.canEnter(FREE) && MISSIONS.every(m=>p.approved(m.id) && !p.canEnter(m.id)));
  access.chapterOpen=true;
  assert.ok(p.canEnter(FREE));
});

test("a verified teacher can demonstrate all implemented missions and restore out-of-order work", () => {
  const repo=memory(null), access={teacherDemo:true};
  const p=createProgress(repo,access);
  const last=MISSIONS.at(-1);
  assert.ok(MISSIONS.every(m=>m.inDevelopment || p.canEnter(m.id)));
  assert.ok(last.allowedTools.every(id=>toolState(id,p.toolOrder,last)==="available"));
  assert.ok(p.approve(score(last)));
  assert.ok(createProgress(repo,access).approved(last.id));
  assert.ok(!createProgress(repo).canEnter(last.id));
});

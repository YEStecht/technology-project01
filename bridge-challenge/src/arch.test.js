import assert from "node:assert/strict";
import test from "node:test";
import { deckArch } from "../test-support/arch-benchmark.js";
import { buildFixture, CASES } from "../test-support/mission-designs.js";
import { prepareBridgeAnalysis } from "./truss-analysis.js";
import { MISSIONS } from "./missions.js";
import { startSession } from "./mission-experiment.js";
import { addDesignMember, findRoadPath } from "./bridge-model.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);
test("6-1A continuous frame reference: symmetry, eccentric load, release and tensile tie", () => {
  for (const [options, node, rx, ry, mm] of [
    [{}, "D2", 6256.787686, -5000, 0.058712],
    [{}, "D1", 3287.376663, -8333.333333, 0.083523],
    [{ horizontal: false }, "D2", 0, -5000, 0.623458],
    [{ horizontal: false, tie: true }, "D2", 0, -5000, 0.155936],
  ]) {
    const r = prepareBridgeAnalysis(deckArch(options))({
      loads: [{ nodeId: node, fy: 10000 }],
      profile: true,
    });
    assert.ok(r.passed);
    near(r.reactions.A0.x, rx);
    near(r.reactions.A0.y, ry);
    near(r.reactions.A4.y, -10000 - ry);
    const decks = r.memberForces.filter((f) => f.memberId.startsWith("deck"));
    near(Math.max(...decks.flatMap((f) => f.profile.map((p) => Math.abs(p.y) * 1000))), mm);
    if (options.tie) near(r.memberForces.find((f) => f.memberId === "tie").force, 5179.649627);
  }
});

test("ribs carry bending and compression, reject road loads and retain distinct solver failures", () => {
  const design = deckArch(),
    solve = prepareBridgeAnalysis(design);
  assert.equal(solve({ loads: [{ memberId: "rib1", position: 0.5, fy: 10 }] }).passed, false);
  const overload = solve({ loads: [{ nodeId: "D1", fy: 1e7 }] });
  assert.equal(overload.analysisStatus, "completed");
  assert.ok(
    overload.failureDetails.some((f) => f.memberId.startsWith("rib") && f.code === "bending_strength")
  );
  assert.ok(overload.failureDetails.some((f) => f.code === "compression_strength" || f.code === "buckling"));
  design.nodes.forEach((n) => {
    n.restraints = {};
  });
  assert.equal(prepareBridgeAnalysis(design)({ loads: [] }).passed, false);
});

test("both commissions reject roads, conventional trusses, isolated and unloaded ribs", () => {
  for (const m of MISSIONS.slice(4, 6)) {
    const road = buildFixture(m, {});
    const decorative = addDesignMember(road, m.supports[0], { x: 400, y: 240 }, { type: "rib" }).design;
    const isolated = addDesignMember(road, { x: 400, y: 240 }, { x: 480, y: 200 }, { type: "rib" }).design;
    for (const d of [road, buildFixture(m, { panels: 4 }), decorative, isolated]) {
      const session = startSession(d, m.id);
      if (session.error) assert.equal(session.error.passed, false);
      else {
        const record = session.advance(Infinity);
        assert.equal(record.frame.result.passed, false);
        assert.equal(record.score, undefined);
      }
    }
    const ribs = buildFixture(m, CASES[m.order - 1][0]);
    ribs.members = ribs.members.filter((e) => e.type === "rib");
    assert.equal(findRoadPath(ribs), null);
  }
});

test("removing the tie increases spread; a roller stays stable while the commission fails", () => {
  const m = MISSIONS[5],
    run = (tie) => startSession(buildFixture(m, { archRise: 3, tie }), m.id).advance(Infinity);
  const free = run(false),
    tied = run(true);
  assert.equal(free.frame.result.failureDetails[0].code, "arch_path");
  assert.equal(free.arch.tieN, 0);
  assert.ok(free.arch.spreadM > m.approval.spreadLimitM);
  assert.ok(tied.score && tied.arch.spreadM < free.arch.spreadM && tied.arch.tieN > 10000);
});

test("arch path evidence and scores are independent of playback step", () => {
  for (const m of MISSIONS.slice(4, 6)) {
    const d = buildFixture(m, CASES[m.order - 1][1]);
    const run = (rate) => {
      const s = startSession(d, m.id);
      let t = 0,
        r;
      do {
        t += rate;
        r = s.advance(t);
      } while (!r.done);
      return [r.score, r.samples, r.frame.arrived];
    };
    assert.deepEqual(run(1 / 30), run(2 / 30));
    assert.deepEqual(run(1 / 30), run(Infinity));
  }
});

test("6-1A three-hinge control agrees with PL/(4f); released mechanism and numerical failure differ", () => {
  const pin = { x: true, y: true };
  const nodes = [
    { id: "L", x: 0, y: 0, restraints: pin },
    { id: "C", x: 120, y: -80 },
    { id: "R", x: 240, y: 0, restraints: pin },
  ];
  const bar = (id, a, b) => ({ id, type: "truss", startNodeId: a, endNodeId: b });
  const d = { nodes, members: [bar("a", "L", "C"), bar("b", "C", "R")], piers: [] };
  const solve = (fy) => prepareBridgeAnalysis(d)({ loads: [{ nodeId: "C", fy }] });
  near(solve(10000).reactions.L.x, 7500);
  nodes[2].restraints = { y: true };
  assert.equal(solve(10000).analysisStatus, "unstable");
  d.members.push(bar("tie", "L", "R"));
  near(solve(10000).memberForces.at(-1).force, 7500);
});

test("splitting a continuous rib preserves the shared rotation, response and unbraced length", () => {
  const m = MISSIONS[4],
    d = buildFixture(m, CASES[4][0]);
  const rib = d.members.find((e) => e.type === "rib");
  const a = d.nodes.find((n) => n.id === rib.startNodeId),
    b = d.nodes.find((n) => n.id === rib.endNodeId);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const edit = addDesignMember(d, mid, { x: mid.x, y: mid.y - 40 }, { type: "rib", snap: false });
  assert.ok(edit.ok);
  const parts = edit.design.members.filter((e) => e.sourceMemberId === rib.sourceMemberId);
  assert.equal(parts.length, 2);
  assert.ok(parts.every((e) => e.unsupportedLength === rib.unsupportedLength));
  const solve = (design) =>
    prepareBridgeAnalysis(design)({ loads: [{ memberId: d.members[0].id, position: 0.3, fy: 10000 }] });
  const ref = solve(d),
    split = solve(edit.design);
  near(ref.reactions.N1.x, split.reactions.N1.x);
  const n = parts[0].endNodeId;
  assert.ok(Number.isFinite(split.displacements[n].rotation));
  for (const part of parts)
    near(
      split.memberForces.find((f) => f.memberId === part.id).force,
      ref.memberForces.find((f) => f.memberId === rib.id).force
    );
});

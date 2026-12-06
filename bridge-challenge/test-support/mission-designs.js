// Development fixtures use the same construction operations as pointer edits.
import { contestDesign } from "./contest-designs.js";
import { stayedDesign } from "./stayed-design.js";
import { addArch, addDesignMember, addPier, GRID_SIZE } from "../src/bridge-model.js";
import { initialDesign, groundAt } from "../src/mission-design.js";

// Distances are grid cells from the left bank. Each fixture is independent of the UI bundle.
export const CASES = [
  [{}, { crest: true }],
  [{ piers: [5] }, { piers: [3, 7] }],
  [{ centerPost: 2 }, { panels: 4 }],
  [{ centerPost: -2 }, { panels: 4 }],
  [{ archRise: 3 }, { archRise: 4, shoulders: true }],
  [
    { archRise: 3, tie: true },
    { archRise: 4, shoulders: true, tie: true },
  ],
  [{ stayed: {height:2} }, { stayed: {height:3,stays:[[0,440],[1,520],[0,240],[1,720],[0,480],[1,480]]} }],
  ["girder", "truss", "arch", "stayed", "mixed"].map(contest => ({contest})),
];
export function buildFixture(
  m,
  {
    contest,
    stayed,
    piers = [],
    panels = 0,
    depth = 2,
    crest = false,
    centerPost = 0,
    sideTriangle = false,
    archRise = 0,
    shoulders = false,
    curve = false,
    refinement = 1,
    tie = false,
  }
) {
  if (contest) return contestDesign(m,contest);
  if (stayed) return stayedDesign(m,stayed);
  let design = initialDesign(m);
  const deck = (i) => ({
    x: m.supports[0].x + i * GRID_SIZE,
    y: m.supports[0].y - ((crest || m.terrain.clearances.length) && i > 0 && i < m.spanM ? GRID_SIZE : 0),
  });
  function take(result) {
    if (!result.ok) throw Error(result.message);
    design = result.design;
  }
  function link(a, b, type) {
    take(addDesignMember(design, a, b, { type, snap: false }));
  }
  if (archRise) {
    const point = (x, rise) => ({ x: deck(x).x, y: deck(0).y - rise * GRID_SIZE });
    const xs = [0, 2, 4, 6, 8];
    const floor = xs.map((x) => point(x, x === 0 || x === 8 ? 0 : 1));
    const rib = xs.map((x) =>
      point(
        x,
        curve
          ? (archRise * x * (8 - x)) / 16
          : x === 4
            ? archRise
            : x === 2 || x === 6
              ? shoulders
                ? 3
                : 2
              : 0
      )
    );
    for (let i = 1; i < xs.length; i++) {
      link(floor[i - 1], floor[i], "road");
      if (!curve) link(rib[i - 1], rib[i], "rib");
    }
    if (curve) take(addArch(design, rib[0], rib[4], rib[2].y, refinement));
    for (const i of [1, 2, 3]) link(floor[i], rib[i], "truss");
    if (tie) {
      link(deck(4), floor[2], "truss");
      link(deck(0), deck(4), "truss");
      link(deck(4), deck(8), "truss");
    }
    return design;
  }
  const joints = new Set([0, m.spanM, ...piers]);
  if (crest) joints.add(m.spanM / 2);
  if (m.terrain.clearances.length) {
    joints.add(1);
    joints.add(m.spanM - 1);
  }
  for (let i = panels || 6; i < m.spanM; i += panels || 6) joints.add(i);
  const ordered = [...joints].sort((a, b) => a - b);
  ordered.slice(1).forEach((i, k) => link(deck(ordered[k]), deck(i), "road"));
  for (const i of piers) take(addPier(design, deck(i), { groundY: groundAt(m, deck(i).x), snap: false }));
  if (centerPost) {
    const center = deck(m.spanM / 2);
    const tip = { x: center.x, y: center.y - centerPost * GRID_SIZE };
    link(deck(0), tip, "truss");
    link(tip, deck(m.spanM), "truss");
    link(tip, center, "truss");
  }
  if (sideTriangle) {
    const tip = { x: deck(3).x, y: deck(3).y - GRID_SIZE };
    link(deck(0), tip, "truss");
    link(tip, deck(6), "truss");
  }
  if (panels) {
    let previous;
    for (let i = 0; i < m.spanM; i += panels) {
      const end = Math.min(i + panels, m.spanM);
      const apex = {
        x: deck(i).x + Math.floor((end - i) / 2) * GRID_SIZE,
        y: Math.min(deck(i).y, deck(end).y) - depth * GRID_SIZE,
      };
      link(deck(i), apex, "truss");
      link(apex, deck(end), "truss");
      if (previous) link(previous, apex, "truss");
      previous = apex;
    }
  }
  return design;
}

// These are editor strokes. Rebuild the derived arch mesh after every edit.
import { addCable, addDesignMember, addPier, addTower } from "../src/bridge-model.js";
import { drawConnectedArch, editConnectedDesign } from "../src/arch-connections.js";
import { initialDesign, groundAt, terrainProblem } from "../src/mission-design.js";

export function contestDesign(m, kind) {
  let design = initialDesign(m);
  const p = (x, y = 320) => ({ x, y });
  function edit(operation) {
    const r = editConnectedDesign(design, operation, m);
    if (!r.ok) throw Error(r.message);
    const problem = terrainProblem(r.design, m);
    if (problem) throw Error(problem.message);
    design = r.design;
  }
  const link = (a, b, type) => edit((d) => addDesignMember(d, a, b, { type, snap: false }));
  const pier = (x) => edit((d) => addPier(d, p(x), { groundY: groundAt(m, x), snap: false }));
  const xs = [120, 240, 360, 480, 600, 720, 840];
  for (let i = 1; i < xs.length; i++) link(p(xs[i - 1]), p(xs[i]), "road");
  if (kind === "girder") {
    pier(280);
    pier(680);
  }
  if (kind === "truss") {
    // Warren triangulation above the traffic deck.
    let previous;
    for (let x = 120; x < 840; x += 120) {
      const apex = p(x + 40, 200);
      link(p(x), apex, "truss");
      link(apex, p(x + 120), "truss");
      if (previous) link(previous, apex, "truss");
      previous = apex;
    }
  }
  if (["arch", "mixed", "maximum"].includes(kind)) {
    edit((d) => drawConnectedArch(d, ...m.archSeats, 320));
  }
  if (["stayed", "mixed", "maximum"].includes(kind)) {
    for (const seat of m.towerSeats) edit((d) => addTower(d, seat, p(seat.x, 200), m.towerSeats));
    for (const [x, deck] of [
      [320, 200],
      [320, 440],
      [640, 520],
      [640, 760],
    ])
      edit((d) => addCable(d, p(x, 200), p(deck)));
  }
  if (["mixed", "maximum"].includes(kind)) {
    pier(240);
    link(p(200, 400), p(280), "truss");
  }
  if (kind === "maximum") {
    for (const x of [320, 640])
      for (const dx of [-80, -40, 40, 80]) edit((d) => addCable(d, p(x, 240), p(x + dx)));
    for (const x of [160, 440, 520, 760, 240, 360, 560, 680]) {
      link(p(x - 40), p(x, 240), "truss");
      link(p(x, 240), p(x + 40), "truss");
    }
  }
  return design;
}

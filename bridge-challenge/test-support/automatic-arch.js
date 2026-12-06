import { drawConnectedArch, editConnectedDesign } from "../src/arch-connections.js";
import { addDesignMember } from "../src/bridge-model.js";
import { initialDesign } from "../src/mission-design.js";

export function automaticArch(mission, rise, deckHeights, archFirst = false, bearings = mission.approval.rockSeatsOnly ? mission.archSeats : mission.supports) {
  const [a, b] = bearings;
  const arch = (d) => drawConnectedArch(d, a, b, (a.y + b.y) / 2 - rise * 40);
  const road = deckHeights.map((h, i) => ({
    x: mission.supports[0].x + (i * mission.spanM * 40) / (deckHeights.length - 1),
    y: 320 - h * 40,
  }));
  const strokes = road
    .slice(1)
    .map((p, i) => (d) => addDesignMember(d, road[i], p, { type: "road", snap: false }));
  let d = initialDesign(mission);
  for (const edit of archFirst ? [arch, ...strokes] : [...strokes, arch]) {
    const r = editConnectedDesign(d, edit, mission);
    if (!r.ok) throw Error(r.message);
    d = r.design;
  }
  return d;
}

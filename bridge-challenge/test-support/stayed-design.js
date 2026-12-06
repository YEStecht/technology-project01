import { addDesignMember, addTower, addCable } from "../src/bridge-model.js";
import { initialDesign } from "../src/mission-design.js";

export function stayedDesign(
  m,
  {
    height = 3,
    stays = [
      [0, 400],
      [0, 240],
      [1, 560],
      [1, 720],
    ],
    towers = 2,
    roadXs = [160, 320, 480, 640, 800],
  } = {},
) {
  let d = initialDesign(m);
  const point = (x, y) => ({ x, y });
  const take = (r) => {
    if (!r.ok) throw Error(r.message);
    d = r.design;
  };
  for (let i = 1; i < roadXs.length; i++)
    take(addDesignMember(d, point(roadXs[i - 1], 320), point(roadXs[i], 320), { type: "road", snap: false }));
  for (const seat of m.towerSeats.slice(0, towers))
    take(addTower(d, seat, point(seat.x, 320 - height * 40), m.towerSeats));
  for (const [idx, x, h = height] of stays)
    take(addCable(d, point(m.towerSeats[idx].x, 320 - h * 40), point(x, 320)));
  return d;
}

// Both fixtures reproduce the coordinates, restraints and unbraced lengths of the 6-1A controls.
export function fanBenchmark() {
  const node = (id, x, z, restraints = {}) => ({ id, x: x * 40, y: -z * 40, restraints });
  const fixed = { x: true, y: true, rotation: true };
  const nodes = [
    node("N1", 0, 0, { y: true }),
    node("DL", 2, 0),
    node("DC", 6, 0),
    node("DR", 10, 0),
    node("N2", 12, 0, { y: true }),
    node("base", 6, -2, fixed),
    node("top", 6, 4),
  ];
  const ids = ["N1", "DL", "DC", "DR", "N2"];
  const bar = (id, type, startNodeId, endNodeId) => ({ id, type, startNodeId, endNodeId });
  return {
    nodes,
    piers: [],
    members: [
      ...ids.slice(1).map((id, i) => bar("deck" + (i + 1), "road", ids[i], id)),
      { ...bar("lower", "tower", "base", "DC"), unsupportedLength: 240 },
      { ...bar("upper", "tower", "DC", "top"), unsupportedLength: 240 },
      bar("left", "cable", "top", "DL"),
      bar("right", "cable", "top", "DR"),
    ],
  };
}

export const maximumStayed = {
  height: 4,
  roadXs: [...Array.from({ length: 17 }, (_, i) => 160 + 40 * i), 500].sort((a, b) => a - b),
  stays: [
    [0, 200],
    [0, 240],
    [0, 280],
    [0, 360],
    [0, 400],
    [0, 440],
    [1, 520],
    [1, 560],
    [1, 600],
    [1, 680],
    [1, 720],
    [1, 760],
  ],
};

// Static 6-1A reference geometry in metres. The posts connect separate deck and rib nodes.
const grid = 40;
const pin = { x: true, y: true },
  roller = { y: true };
const node = (id, x, z, restraints = {}) => ({ id, x: x * grid, y: -z * grid, restraints });
const member = (id, type, startNodeId, endNodeId, unbraced) => ({
  id,
  type,
  startNodeId,
  endNodeId,
  ...(unbraced ? { unsupportedLength: unbraced * grid } : {}),
});
const bridge = (nodes, members) => ({ nodes, members, piers: [] });

export function deckArch({ horizontal = true, tie = false } = {}) {
  const xs = [0, 1, 3, 5, 6],
    zs = [0, 1, 2, 1, 0],
    ids = ["N1", "D1", "D2", "D3", "N2"];
  const nodes = xs.map((x, i) => node(ids[i], x, 3, i === 0 ? { x: true } : {})); // horizontal deck guide
  const members = [];
  const length = 2 * (Math.sqrt(2) + Math.sqrt(5));
  xs.forEach((x, i) => {
    nodes.push(node("A" + i, x, zs[i], i === 0 ? pin : i === 4 ? (horizontal ? pin : roller) : {}));
    members.push(member("post" + i, "truss", "A" + i, ids[i]));
    if (i === 0) return;
    members.push(member("deck" + i, "road", ids[i - 1], ids[i]));
    members.push(member("rib" + i, "rib", "A" + (i - 1), "A" + i, length));
  });
  if (tie) members.push(member("tie", "truss", "A0", "A4"));
  return bridge(nodes, members);
}

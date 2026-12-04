export const GRID_SIZE = 40;
export const MAX_MEMBER_LENGTH = 280;
export const SUPPORTS = [
  { id: "N1", x: 120, y: 360, fixed: true },
  { id: "N2", x: 840, y: 360, fixed: true },
];

export const createDesign = () => ({ nodes: SUPPORTS.map((node) => ({ ...node })), members: [] });
export const snapToGrid = (value) => Math.round(value / GRID_SIZE) * GRID_SIZE;
export const memberLength = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
export function clampMemberEnd(start, end) {
  const snapped = { x: snapToGrid(end.x), y: snapToGrid(end.y) };
  if (memberLength(start, snapped) <= MAX_MEMBER_LENGTH) return { point: snapped, limited: false };
  const cells = Math.floor(MAX_MEMBER_LENGTH / GRID_SIZE);
  let point = { ...start };
  let bestDistance = Infinity;
  for (let x = -cells; x <= cells; x += 1) for (let y = -cells; y <= cells; y += 1) {
    const candidate = { x: start.x + x * GRID_SIZE, y: start.y + y * GRID_SIZE };
    if (memberLength(start, candidate) > MAX_MEMBER_LENGTH) continue;
    const distance = memberLength(candidate, snapped);
    if (distance < bestDistance) { point = candidate; bestDistance = distance; }
  }
  return { point, limited: true };
}
const nextId = (items, prefix) => `${prefix}${Math.max(0, ...items.map(({ id }) => Number(id.slice(1)))) + 1}`;

export function connectedNodeIds(design, startId = "N1") {
  const adjacency = new Map(design.nodes.map(({ id }) => [id, []]));
  design.members.forEach(({ startNodeId, endNodeId }) => {
    adjacency.get(startNodeId)?.push(endNodeId);
    adjacency.get(endNodeId)?.push(startNodeId);
  });
  const visited = new Set([startId]);
  const queue = [startId];
  while (queue.length) {
    for (const neighbor of adjacency.get(queue.shift()) || []) {
      if (!visited.has(neighbor)) { visited.add(neighbor); queue.push(neighbor); }
    }
  }
  return visited;
}

export const isBridgeConnected = (design) => connectedNodeIds(design).has("N2");
export const addFirstMember = (design, end) => addMember(design, SUPPORTS[0], end);
const isOnMemberInterior = (design, point) => {
  const byId = Object.fromEntries(design.nodes.map((node) => [node.id, node]));
  return design.members.some(({ startNodeId, endNodeId }) => {
    const a = byId[startNodeId];
    const b = byId[endNodeId];
    const cross = (point.x - a.x) * (b.y - a.y) - (point.y - a.y) * (b.x - a.x);
    const dot = (point.x - a.x) * (point.x - b.x) + (point.y - a.y) * (point.y - b.y);
    return Math.abs(cross) < 0.001 && dot < 0;
  });
};

export function addMember(design, start, end) {
  const a = { x: snapToGrid(start.x), y: snapToGrid(start.y) };
  const b = { x: snapToGrid(end.x), y: snapToGrid(end.y) };
  const startNode = design.nodes.find((node) => node.x === a.x && node.y === a.y);
  const endNode = design.nodes.find((node) => node.x === b.x && node.y === b.y);
  const length = memberLength(a, b);
  if (!length) return { ok: false, message: "길이가 0인 부재는 만들 수 없어요." };
  if (length > MAX_MEMBER_LENGTH) return { ok: false, message: "부재는 한 번에 7칸까지만 그릴 수 있어요." };
  if (!design.members.length && startNode?.id !== "N1") {
    return { ok: false, message: "첫 부재는 왼쪽 시작 지지점에서 그려 주세요." };
  }
  if (design.members.length && (!startNode || !connectedNodeIds(design).has(startNode.id))) {
    return { ok: false, message: "시작 지점과 이어진 동그란 절점에서 그려 주세요." };
  }
  if ((!startNode && isOnMemberInterior(design, a)) || (!endNode && isOnMemberInterior(design, b))) {
    return { ok: false, message: "부재의 중간이 아닌 동그란 절점에 연결해 주세요." };
  }

  const next = structuredClone(design);
  const getNode = (point, existing) => existing || (() => {
    const node = { id: nextId(next.nodes, "N"), ...point, fixed: false };
    next.nodes.push(node);
    return node;
  })();
  const nodeA = getNode(a, startNode);
  const nodeB = getNode(b, endNode);
  const duplicate = next.members.some(({ startNodeId, endNodeId }) =>
    (startNodeId === nodeA.id && endNodeId === nodeB.id) || (startNodeId === nodeB.id && endNodeId === nodeA.id));
  if (duplicate) return { ok: false, message: "이미 같은 위치에 부재가 있어요." };
  next.members.push({ id: nextId(next.members, "M"), startNodeId: nodeA.id, endNodeId: nodeB.id });
  return { ok: true, design: next, message: "부재를 추가했어요." };
}

export function removeMember(design, memberId) {
  const next = structuredClone(design);
  next.members = next.members.filter(({ id }) => id !== memberId);
  const used = new Set(next.members.flatMap(({ startNodeId, endNodeId }) => [startNodeId, endNodeId]));
  next.nodes = next.nodes.filter(({ fixed, id }) => fixed || used.has(id));
  return next;
}

export function totalLength(design) {
  const byId = Object.fromEntries(design.nodes.map((node) => [node.id, node]));
  return design.members.reduce((sum, member) => sum + memberLength(byId[member.startNodeId], byId[member.endNodeId]), 0);
}

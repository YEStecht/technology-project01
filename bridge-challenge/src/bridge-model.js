import { curveLength, curvePoints } from "./arch-curve.js";
import { GEOMETRY_EPSILON, interiorPosition, memberLength, segmentIntersection } from "./bridge-geometry.js";

export { memberLength };

export const GRID_SIZE = 40;
export const MAX_MEMBER_LENGTH = 280;
export const SUPPORTS = [
  { id: "N1", x: 120, y: 360, fixed: true, restraints: { x: true, y: true, rotation: false } },
  { id: "N2", x: 840, y: 360, fixed: true, restraints: { x: false, y: true, rotation: false } },
];

export const createDesign = () => ({ nodes: structuredClone(SUPPORTS), members: [], piers: [] });
export const snapToGrid = (value) => Math.round(value / GRID_SIZE) * GRID_SIZE;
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
function idGenerator(prefix, ids) {
  const used = new Set(ids);
  let number = 0;
  return () => {
    let id;
    do { id = `${prefix}${++number}`; } while (used.has(id));
    used.add(id);
    return id;
  };
}

const nextId = (items, prefix) => idGenerator(prefix, items.map(({ id }) => id))();
const memberIds = (members) => idGenerator("M", members.flatMap(({ id, sourceMemberId }) => [id, sourceMemberId]));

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
  next.members.push({ id: memberIds(next.members)(), startNodeId: nodeA.id, endNodeId: nodeB.id });
  return { ok: true, design: next, message: "부재를 추가했어요." };
}

export function removeMember(design, memberId) {
  const next = structuredClone(design);
  const selected = next.members.find(m => m.id === memberId);
  next.members = next.members.filter(m => selected?.towerBaseId ? m.towerBaseId !== selected.towerBaseId :
    selected?.archId ? m.archId !== selected.archId : m.id !== memberId);
  if (selected?.towerBaseId) delete next.nodes.find(n => n.id === selected.towerBaseId).restraints;
  if (selected?.type === "tower" || selected?.type === "road") {
    const attached = type => new Set(next.members.filter(m => m.type === type).flatMap(m => [m.startNodeId,m.endNodeId]));
    const towers = attached("tower"), roads = attached("road");
    next.members = next.members.filter(m => m.type !== "cable" || (towers.has(m.startNodeId) && roads.has(m.endNodeId)));
  }
  pruneNodes(next);
  return next;
}

export function totalLength(design) {
  const byId = Object.fromEntries(design.nodes.map((node) => [node.id, node]));
  return design.members.reduce((sum, member) => sum + memberLength(byId[member.startNodeId], byId[member.endNodeId]), 0);
}

export const MEMBER_TYPES = Object.freeze({ TRUSS: "truss", ROAD: "road", RIB: "rib" });
export const DEFAULT_EDIT_SETTINGS = Object.freeze({
  gridSize: GRID_SIZE,
  snapDistance: 12,
  maxTrussLength: MAX_MEMBER_LENGTH,
  maxRoadLength: MAX_MEMBER_LENGTH,
  maxRoadSlope: 1,
  groundY: 440,
});

export const memberType = (member) => member.type ?? MEMBER_TYPES.TRUSS;

const pierRestraints = { x: false, y: true, rotation: false };

export function nodeRestraints(node) {
  return node.restraints ?? SUPPORTS.find(({ id }) => id === node.id)?.restraints ?? {};
}

export function findRoadPath(design, startId = "N1", endId = "N2") {
  const adjacency = new Map(design.nodes.map(({ id }) => [id, []]));
  if (!adjacency.has(startId) || !adjacency.has(endId)) return null;
  for (const member of design.members) {
    if (memberType(member) !== MEMBER_TYPES.ROAD) continue;
    const { id, startNodeId, endNodeId } = member;
    adjacency.get(startNodeId)?.push({ nodeId: endNodeId, memberId: id });
    adjacency.get(endNodeId)?.push({ nodeId: startNodeId, memberId: id });
  }
  const previous = new Map([[startId, null]]);
  const queue = [startId];
  for (const id of queue) {
    if (id === endId) {
      const nodeIds = [id];
      const memberIds = [];
      for (let step = previous.get(id); step; step = previous.get(step.from)) {
        nodeIds.push(step.from);
        memberIds.push(step.memberId);
      }
      return { nodeIds: nodeIds.reverse(), memberIds: memberIds.reverse() };
    }
    for (const { nodeId, memberId } of adjacency.get(id)) {
      if (previous.has(nodeId)) continue;
      previous.set(nodeId, { from: id, memberId });
      queue.push(nodeId);
    }
  }
  return null;
}

const failure = (code, message) => ({ ok: false, code, message });
const finitePoint = (point) => Number.isFinite(point?.x) && Number.isFinite(point?.y);
const positive = (value) => Number.isFinite(value) && value > 0;
const nonNegative = (value) => Number.isFinite(value) && value >= 0;

function validSettings(settings) {
  return positive(settings.gridSize) && nonNegative(settings.snapDistance) &&
    positive(settings.maxTrussLength) && positive(settings.maxRoadLength) &&
    nonNegative(settings.maxRoadSlope) && Number.isFinite(settings.groundY);
}

const invalidSettings = () => failure("invalid_settings", "격자, 스냅 거리 및 부재 제한 설정을 확인해 주세요.");

function closestNode(design, point, radius) {
  let closest;
  let best = radius;
  for (const node of design.nodes) {
    const distance = memberLength(node, point);
    if (distance <= best && (!closest || distance < best)) {
      closest = node;
      best = distance;
    }
  }
  return closest;
}

export function snapDesignPoint(design, point, options = {}) {
  const { gridSize, snapDistance } = { ...DEFAULT_EDIT_SETTINGS, ...options };
  return closestNode(design, point, snapDistance) ?? {
    x: Math.round(point.x / gridSize) * gridSize,
    y: Math.round(point.y / gridSize) * gridSize,
  };
}

// The editor can supply an exact point projected onto a member.
const editPoint = (design, point, settings) =>
  settings.snap === false ? point : snapDesignPoint(design, point, settings);

function nodeAt(design, point, allocateId) {
  const existing = closestNode(design, point, GEOMETRY_EPSILON);
  if (existing) return existing;
  const node = { id: allocateId(), x: point.x, y: point.y, fixed: false };
  design.nodes.push(node);
  return node;
}

function pruneNodes(design) {
  const used = new Set(design.members.flatMap(({ startNodeId, endNodeId }) => [startNodeId, endNodeId]));
  for (const { topNodeId } of design.piers ?? []) used.add(topNodeId);
  design.nodes = design.nodes.filter((node) =>
    node.fixed || used.has(node.id) || Object.values(nodeRestraints(node)).some(Boolean));
}

function validateMember(a, b, type, length, settings) {
  if (memberLength(a, b) <= GEOMETRY_EPSILON) return failure("zero_length", "길이가 0인 부재는 만들 수 없어요.");
  const maxLength = type === MEMBER_TYPES.ROAD ? settings.maxRoadLength : settings.maxTrussLength;
  if (length > maxLength + GEOMETRY_EPSILON) return failure("length_limit", "부재가 허용 길이를 넘었어요.");
  if (type === MEMBER_TYPES.ROAD) {
    const run = Math.abs(b.x - a.x);
    if (run <= GEOMETRY_EPSILON || Math.abs(b.y - a.y) > run * settings.maxRoadSlope + GEOMETRY_EPSILON) {
      return failure("road_slope", "도로가 허용 경사를 넘었어요.");
    }
  }
  return null;
}

// Normalize a draft only. Crossings use geometric coordinates, independent of pointer snapping.
function connectIntersections(design, allocateNodeId) {
  const nodes = new Map(design.nodes.map((node) => [node.id, node]));
  const segments = design.members.map((member) => ({
    member,
    a: nodes.get(member.startNodeId),
    b: nodes.get(member.endNodeId),
  }));
  for (let i = 0; i < segments.length; i += 1) {
    const { a, b } = segments[i];
    for (let j = i + 1; j < segments.length; j += 1) {
      const other = segments[j];
      const { overlap, point } = segmentIntersection(a, b, other.a, other.b);
      if (overlap) return failure("overlap", "이미 부재가 있는 구간과 겹쳐요.");
      if (point && segments[i].member.type !== "cable" && other.member.type !== "cable") nodeAt(design, point, allocateNodeId);
    }
  }
  const allocateMemberId = memberIds(design.members);
  design.members = segments.flatMap(({ member, a, b }) => {
    if (member.type === "cable") return [member]; // Crossing stays have no joint.
    const cuts = design.nodes
      .map((node) => ({ node, position: interiorPosition(a, b, node) }))
      .filter(({ position }) => position !== null)
      .sort((left, right) => left.position - right.position);
    if (!cuts.length) return [member];
    const chain = [a, ...cuts.map(({ node }) => node), b];
    return chain.slice(1).map((end, index) => ({
      ...member,
      id: index === 0 ? member.id : allocateMemberId(),
      startNodeId: chain[index].id,
      endNodeId: end.id,
      sourceMemberId: member.sourceMemberId ?? member.id,
      unsupportedLength: member.unsupportedLength ?? memberLength(a, b),
    }));
  });
  return { ok: true, design };
}

export function addDesignMember(design, start, end, options = {}) {
  const settings = { ...DEFAULT_EDIT_SETTINGS, ...options };
  if (!validSettings(settings)) return invalidSettings();
  const type = options.type ?? MEMBER_TYPES.TRUSS;
  if (type === MEMBER_TYPES.RIB) return failure("arch_shape", "아치 리브는 양끝과 가운데 점으로 설치하세요.");
  if (!Object.values(MEMBER_TYPES).includes(type) || !finitePoint(start) || !finitePoint(end)) {
    return failure("invalid_member", "부재 종류와 끝점을 확인해 주세요.");
  }
  const a = editPoint(design, start, settings);
  const b = editPoint(design, end, settings);
  const length = memberLength(a, b);
  const error = validateMember(a, b, type, length, settings);
  if (error) return error;

  const draft = structuredClone(design);
  const allocateNodeId = idGenerator("N", draft.nodes.map(({ id }) => id));
  const id = memberIds(draft.members)();
  draft.members.push({
    id, type,
    ...(options.autoRole && { autoRole: options.autoRole }),
    startNodeId: nodeAt(draft, a, allocateNodeId).id,
    endNodeId: nodeAt(draft, b, allocateNodeId).id,
    sourceMemberId: id,
    unsupportedLength: length,
  });
  return connectIntersections(draft, allocateNodeId);
}

export function addArch(design, start, end, middleY, refinement = 1) {
  const points = finitePoint(start) && finitePoint(end) && Number.isFinite(middleY) &&
    (start.y + end.y) / 2 - middleY > GEOMETRY_EPSILON ? curvePoints(start,end,middleY,refinement) : [];
  if (!points.length)
    return failure("arch_shape", "양끝을 가로로 벌리고 가운데 점을 양끝을 잇는 선보다 높이 올리세요.");
  if (points.some((p,i) => i && memberLength(points[i-1],p) > MAX_MEMBER_LENGTH)) return failure("length_limit","아치 구간이 너무 길어요.");
  const length = curveLength(start,end,middleY);
  const chordSum = points.slice(1).reduce((sum,p,i) => sum+memberLength(points[i],p),0);
  const draft = structuredClone(design);
  const archId = idGenerator("A", draft.members.map(m=>m.archId))();
  const allocateNode = idGenerator("N",draft.nodes.map(n=>n.id));
  const allocateMember = memberIds(draft.members);
  let from = nodeAt(draft,points[0],allocateNode);
  for (const p of points.slice(1)) {
    const to = nodeAt(draft,p,allocateNode);
    const id = allocateMember();
    // Analytical subdivisions alone provide no lateral bracing.
    draft.members.push({id,type:"rib",archId,startNodeId:from.id,endNodeId:to.id,
      sourceMemberId:id,unsupportedLength:length,curveLengthFactor:length/chordSum});
    from = to;
  }
  return connectIntersections(draft,allocateNode);
}

export const FREE_TOWER_SEATS = [
  { x: 320, y: 440 },
  { x: 640, y: 440 },
];
export const MAX_CABLE_LENGTH = 8 * GRID_SIZE;
export function addTower(design, base, top, seats) {
  if (!base || !seats?.some((p) => memberLength(p, base) < GEOMETRY_EPSILON))
    return failure("tower_base", "표시된 기초에서 위로 끌어 주세요.");
  if (!finitePoint(top) || top.x !== base.x || top.y < GRID_SIZE || base.y - top.y < GRID_SIZE)
    return failure("tower_height", "기초에서 한 칸 이상 위로 주탑을 세우세요.");
  const draft = structuredClone(design);
  const allocate = idGenerator(
    "N",
    draft.nodes.map((n) => n.id),
  );
  const allocateMember = memberIds(draft.members);
  const root = nodeAt(draft, base, allocate);
  if (
    draft.members.some((m) => m.towerBaseId === root.id) ||
    Object.values(nodeRestraints(root)).some(Boolean)
  )
    return failure("tower_base", "이 기초에는 이미 받침이 있어요.");
  root.restraints = { x: true, y: true, rotation: true };
  let from = root;
  while (from.y - top.y > GEOMETRY_EPSILON) {
    const to = nodeAt(draft, { x: base.x, y: Math.max(top.y, from.y - GRID_SIZE) }, allocate);
    const id = allocateMember();
    draft.members.push({
      id,
      type: "tower",
      towerBaseId: root.id,
      startNodeId: from.id,
      endNodeId: to.id,
      sourceMemberId: id,
      unsupportedLength: base.y - top.y,
    });
    from = to;
  }
  return connectIntersections(draft, allocate);
}

export function addCable(design, start, end) {
  if (
    !finitePoint(start) ||
    !finitePoint(end) ||
    memberLength(start, end) > MAX_CABLE_LENGTH + GEOMETRY_EPSILON
  )
    return failure("cable_length", "케이블은 여덟 칸 길이 이내로 연결하세요.");
  const [top, deck] = start.y < end.y ? [start, end] : [end, start];
  const nodes = new Map(design.nodes.map((n) => [n.id, n]));
  const attached = (p, type) =>
    design.members.some((m) => {
      if (m.type !== type) return false;
      const a = nodes.get(m.startNodeId),
        b = nodes.get(m.endNodeId);
      return (
        memberLength(a, p) < GEOMETRY_EPSILON ||
        memberLength(b, p) < GEOMETRY_EPSILON ||
        interiorPosition(a, b, p) !== null
      );
    });
  if (top.y === deck.y || top.x === deck.x || !attached(top, "tower") || !attached(deck, "road"))
    return failure("cable_anchor", "높은 주탑과 낮은 도로를 비스듬히 연결하세요.");
  const draft = structuredClone(design);
  const allocate = idGenerator(
    "N",
    draft.nodes.map((n) => n.id),
  );
  draft.members.push({
    id: memberIds(draft.members)(),
    type: "cable",
    startNodeId: nodeAt(draft, top, allocate).id,
    endNodeId: nodeAt(draft, deck, allocate).id,
  });
  return connectIntersections(draft, allocate);
}

function pierGeometry(top, groundY) {
  return { ground: { x: top.x, y: groundY }, height: groundY - top.y };
}

export function addPier(design, point, options = {}) {
  const settings = { ...DEFAULT_EDIT_SETTINGS, ...options };
  if (!validSettings(settings)) return invalidSettings();
  if (!finitePoint(point)) return failure("invalid_pier", "교각 위치를 확인해 주세요.");
  const top = editPoint(design, point, settings);
  const geometry = pierGeometry(top, settings.groundY);
  if (!(geometry.height > GEOMETRY_EPSILON) || !Number.isFinite(geometry.height)) {
    return failure("pier_height", "교각 상단은 지면보다 높아야 해요.");
  }
  const draft = structuredClone(design);
  const allocateNodeId = idGenerator("N", draft.nodes.map(({ id }) => id));
  const node = nodeAt(draft, top, allocateNodeId);
  if (node.fixed || Object.values(nodeRestraints(node)).some(Boolean) ||
      draft.piers?.some(({ topNodeId }) => topNodeId === node.id)) {
    return failure("support_exists", "이미 지지점이 있는 위치예요.");
  }
  node.restraints = { ...pierRestraints };
  draft.piers ??= [];
  draft.piers.push({ id: nextId(draft.piers, "P"), topNodeId: node.id, ...geometry });
  return connectIntersections(draft, allocateNodeId);
}

export function movePier(design, pierId, point, options = {}) {
  const draft = structuredClone(design);
  const pier = draft.piers?.find(({ id }) => id === pierId);
  if (!pier || !finitePoint(point)) return failure("invalid_pier", "이동할 교각과 위치를 확인해 주세요.");
  const settings = { ...DEFAULT_EDIT_SETTINGS, groundY: pier.ground.y, ...options };
  if (!validSettings(settings)) return invalidSettings();
  const node = draft.nodes.find(({ id }) => id === pier.topNodeId);
  const otherNodes = { nodes: draft.nodes.filter(({ id }) => id !== node.id) };
  const top = editPoint(draft, point, settings);
  const target = closestNode(otherNodes, top, GEOMETRY_EPSILON);
  if (target && (target.fixed || Object.values(nodeRestraints(target)).some(Boolean) ||
      draft.members.some(m => [m.startNodeId, m.endNodeId].includes(node.id) &&
        [m.startNodeId, m.endNodeId].includes(target.id)))) {
    return failure("node_collision", "지지점이 겹치거나 연결된 부재의 길이가 0이 되는 위치예요.");
  }
  const geometry = pierGeometry(top, settings.groundY);
  if (!(geometry.height > GEOMETRY_EPSILON) || !Number.isFinite(geometry.height)) {
    return failure("pier_height", "교각 상단은 지면보다 높아야 해요.");
  }
  Object.assign(node, { x: top.x, y: top.y });
  Object.assign(pier, geometry);

  const nodes = new Map(draft.nodes.map((item) => [item.id, item]));
  const sourceLengths = new Map();
  const changedSources = new Set();
  for (const member of draft.members) {
    const source = member.sourceMemberId ?? member.id;
    const a = nodes.get(member.startNodeId);
    const b = nodes.get(member.endNodeId);
    sourceLengths.set(source, (sourceLengths.get(source) ?? 0) + memberLength(a, b));
    if (a === node || b === node) changedSources.add(source);
  }
  for (const member of draft.members) {
    const source = member.sourceMemberId ?? member.id;
    if (!changedSources.has(source)) continue;
    const length = sourceLengths.get(source);
    const error = validateMember(nodes.get(member.startNodeId), nodes.get(member.endNodeId), memberType(member), length, settings);
    if (error) return error;
    member.sourceMemberId = source;
    member.unsupportedLength = Math.max(member.unsupportedLength ?? 0, length);
  }
  if (target) {
    for (const m of draft.members) {
      if (m.startNodeId === node.id) m.startNodeId = target.id;
      if (m.endNodeId === node.id) m.endNodeId = target.id;
    }
    target.restraints = { ...pierRestraints };
    pier.topNodeId = target.id;
    draft.nodes = otherNodes.nodes;
  }
  return connectIntersections(draft, idGenerator("N", nodes.keys()));
}

export function removePier(design, pierId) {
  const draft = structuredClone(design);
  const pier = draft.piers?.find(({ id }) => id === pierId);
  if (!pier) return failure("invalid_pier", "삭제할 교각을 찾을 수 없어요.");
  draft.piers = draft.piers.filter(({ id }) => id !== pierId);
  delete draft.nodes.find(({ id }) => id === pier.topNodeId).restraints;
  pruneNodes(draft);
  return { ok: true, design: draft };
}

// Store only successful edits. A new edit after undo replaces the redo branch.
export function createEditHistory(initialDesign) {
  const past = [];
  const future = [];
  let current = structuredClone(initialDesign);
  return {
    get design() { return structuredClone(current); },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    apply(edit) {
      const result = edit(structuredClone(current));
      if (result.ok) {
        past.push(current);
        current = structuredClone(result.design);
        future.length = 0;
      }
      return result;
    },
    undo() {
      if (past.length) {
        future.push(current);
        current = past.pop();
      }
      return this.design;
    },
    redo() {
      if (future.length) {
        past.push(current);
        current = future.pop();
      }
      return this.design;
    },
  };
}

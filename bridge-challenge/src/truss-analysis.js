import { GRID_SIZE, connectedNodeIds, isBridgeConnected, memberType, MEMBER_TYPES, nodeRestraints } from "./bridge-model.js";

export const MATERIAL = Object.freeze({
  elasticModulus: 200e9,
  area: 1.0e-3,
  momentOfInertia: 2.0e-6,
  allowableTensileStress: 150e6,
  allowableCompressiveStress: 120e6,
  effectiveLengthFactor: 1,
  bucklingSafetyFactor: 2,
});

const emptyResult = (design, load) => ({
  analysisStatus: "invalid",
  passed: false,
  load,
  nodeCount: design.nodes.length,
  memberCount: design.members.length,
  totalMemberLength: 0,
  memberForces: [],
  memberUtilizations: [],
  maxUtilization: null,
  reactions: {},
  failureReasons: [],
  failureDetails: [],
});

export function findLoadNode(design) {
  const middleX = (design.nodes.find(({ id }) => id === "N1")?.x + design.nodes.find(({ id }) => id === "N2")?.x) / 2;
  if (!Number.isFinite(middleX)) return null;
  const candidates = design.nodes
    .filter(({ id }) => id !== "N1" && id !== "N2")
    .sort((a, b) => Math.abs(a.x - middleX) - Math.abs(b.x - middleX) || a.y - b.y);
  return candidates[0] && Math.abs(candidates[0].x - middleX) <= GRID_SIZE * 2 ? candidates[0] : null;
}

function solve(matrix, vector) {
  const n = vector.length;
  const augmented = matrix.map((row, index) => [...row, vector[index]]);
  const scale = Math.max(1, ...matrix.flat().map(Math.abs));
  for (let column = 0; column < n; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < n; row += 1) {
      if (Math.abs(augmented[row][column]) > Math.abs(augmented[pivot][column])) pivot = row;
    }
    if (Math.abs(augmented[pivot][column]) < scale * 1e-10) throw new Error("singular");
    [augmented[column], augmented[pivot]] = [augmented[pivot], augmented[column]];
    for (let row = column + 1; row < n; row += 1) {
      const ratio = augmented[row][column] / augmented[column][column];
      for (let item = column; item <= n; item += 1) augmented[row][item] -= ratio * augmented[column][item];
    }
  }
  const answer = Array(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    const known = augmented[row].slice(row + 1, n).reduce((sum, value, index) => sum + value * answer[row + 1 + index], 0);
    answer[row] = (augmented[row][n] - known) / augmented[row][row];
    if (!Number.isFinite(answer[row])) throw new Error("numeric");
  }
  return answer;
}

export function analyzeTruss(design, { loadN, loadNodeId, gridSize = GRID_SIZE, material = MATERIAL } = {}) {
  const result = emptyResult(design, loadN);
  const byId = Object.fromEntries(design.nodes.map((node) => [node.id, node]));
  result.totalMemberLength = design.members.reduce((sum, member) => {
    const a = byId[member.startNodeId];
    const b = byId[member.endNodeId];
    return a && b ? sum + Math.hypot(b.x - a.x, b.y - a.y) / gridSize : sum;
  }, 0);
  const fail = (status, code, reason) => ({ ...result, analysisStatus: status, failureReasons: [reason], failureDetails: [{ code }] });
  if (design.piers?.length || design.members.some((member) => memberType(member) !== MEMBER_TYPES.TRUSS)) {
    return fail("invalid", "unsupported_model", "현재 실험에서는 일반 트러스 부재만 해석할 수 있어요.");
  }
  if (!byId.N1 || !byId.N2) return fail("invalid", "support_missing", "시작 또는 도착 지지점이 없습니다.");
  if (!isBridgeConnected(design)) return fail("invalid", "disconnected", "오른쪽 도착 지지점까지 부재를 연결해 주세요.");
  if (connectedNodeIds(design).size !== design.nodes.length) return fail("invalid", "disconnected_structure", "시작 지지점과 연결되지 않은 독립 구조가 있습니다.");
  if (!Number.isFinite(loadN) || loadN <= 0) return fail("invalid", "load_invalid", "0보다 큰 하중을 설정해 주세요.");
  if (!byId[loadNodeId] || loadNodeId === "N1" || loadNodeId === "N2") return fail("invalid", "load_point", "교량 중앙 부근에 하중을 받을 절점을 만들어 주세요.");

  const pairs = new Set();
  for (const member of design.members) {
    const a = byId[member.startNodeId];
    const b = byId[member.endNodeId];
    if (!a || !b) return fail("invalid", "connection_invalid", `부재 ${member.id}의 절점 정보가 올바르지 않습니다.`);
    if (a.x === b.x && a.y === b.y) return fail("invalid", "connection_invalid", `부재 ${member.id}의 길이가 0입니다.`);
    const key = [a.id, b.id].sort().join("|");
    if (pairs.has(key)) return fail("invalid", "connection_invalid", `중복된 부재 ${member.id}가 있습니다.`);
    pairs.add(key);
  }

  const nodeIndex = new Map(design.nodes.map((node, index) => [node.id, index]));
  const dofCount = design.nodes.length * 2;
  const stiffness = Array.from({ length: dofCount }, () => Array(dofCount).fill(0));
  const memberData = [];
  let totalMemberLength = 0;
  for (const member of design.members) {
    const a = byId[member.startNodeId];
    const b = byId[member.endNodeId];
    const dx = (b.x - a.x) / gridSize;
    const dy = (b.y - a.y) / gridSize;
    const length = Math.hypot(dx, dy);
    totalMemberLength += length;
    const c = dx / length;
    const s = dy / length;
    const factor = material.elasticModulus * material.area / length;
    const terms = [
      [c * c, c * s, -c * c, -c * s], [c * s, s * s, -c * s, -s * s],
      [-c * c, -c * s, c * c, c * s], [-c * s, -s * s, c * s, s * s],
    ];
    const dofs = [nodeIndex.get(a.id) * 2, nodeIndex.get(a.id) * 2 + 1, nodeIndex.get(b.id) * 2, nodeIndex.get(b.id) * 2 + 1];
    for (let row = 0; row < 4; row += 1) for (let column = 0; column < 4; column += 1) {
      stiffness[dofs[row]][dofs[column]] += factor * terms[row][column];
    }
    memberData.push({ member, length, c, s, dofs });
  }

  const loads = Array(dofCount).fill(0);
  loads[nodeIndex.get(loadNodeId) * 2 + 1] = loadN;
  const constrained = new Set();
  design.nodes.forEach((node, index) => {
    const { x, y } = nodeRestraints(node);
    if (x) constrained.add(index * 2);
    if (y) constrained.add(index * 2 + 1);
  });
  const free = Array.from({ length: dofCount }, (_, index) => index).filter((index) => !constrained.has(index));
  let freeDisplacements;
  try {
    freeDisplacements = solve(free.map((row) => free.map((column) => stiffness[row][column])), free.map((row) => loads[row]));
  } catch (error) {
    const numericError = error.message === "numeric";
    return {
      ...result,
      analysisStatus: numericError ? "numeric_error" : "unstable",
      totalMemberLength,
      failureReasons: [numericError ? "수치 계산 중 오류가 발생했습니다." : "구조 불안정: 부재만으로 모양을 유지할 수 없습니다."],
      failureDetails: [{ code: numericError ? "numeric_error" : "unstable" }],
    };
  }
  const displacements = Array(dofCount).fill(0);
  free.forEach((dof, index) => { displacements[dof] = freeDisplacements[index]; });

  const memberForces = [];
  const memberUtilizations = [];
  const failureReasons = [];
  const failureDetails = [];
  for (const data of memberData) {
    const localChange = [-data.c, -data.s, data.c, data.s]
      .reduce((sum, coefficient, index) => sum + coefficient * displacements[data.dofs[index]], 0);
    const force = material.elasticModulus * material.area / data.length * localChange;
    const type = Math.abs(force) < 1e-6 ? "zero" : force > 0 ? "tension" : "compression";
    const tensileCapacity = material.allowableTensileStress * material.area;
    const compressiveYieldCapacity = material.allowableCompressiveStress * material.area;
    const unsupportedLength = (data.member.unsupportedLength ?? data.length * gridSize) / gridSize;
    const bucklingCapacity = Math.PI ** 2 * material.elasticModulus * material.momentOfInertia
      / (material.effectiveLengthFactor * unsupportedLength) ** 2 / material.bucklingSafetyFactor;
    const capacity = type === "compression" ? Math.min(compressiveYieldCapacity, bucklingCapacity) : tensileCapacity;
    const utilization = Math.abs(force) / capacity;
    const limitType = type === "compression" && bucklingCapacity < compressiveYieldCapacity ? "buckling" : "strength";
    memberForces.push({ memberId: data.member.id, force, type, length: data.length });
    memberUtilizations.push({ memberId: data.member.id, utilization, capacity, limitType });
    if (utilization > 1) {
      const code = limitType === "buckling" ? "buckling" : type === "tension" ? "tension_strength" : "compression_strength";
      failureReasons.push(code === "buckling"
        ? `${data.member.id}: 긴 압축 부재가 좌굴 허용 기준을 넘었습니다.`
        : `${data.member.id}: ${type === "tension" ? "인장" : "압축"}력이 허용 강도를 넘었습니다.`);
      failureDetails.push({ code, memberId: data.member.id, utilization });
    }
  }

  const reactionsVector = stiffness.map((row, index) => row.reduce((sum, value, column) => sum + value * displacements[column], 0) - loads[index]);
  const reactions = Object.fromEntries(design.nodes.flatMap(({ id }, index) => {
    const xDof = index * 2;
    const yDof = xDof + 1;
    const x = constrained.has(xDof);
    const y = constrained.has(yDof);
    return x || y ? [[id, { x: x ? reactionsVector[xDof] : 0, y: y ? reactionsVector[yDof] : 0 }]] : [];
  }));
  const maxUtilization = Math.max(0, ...memberUtilizations.map(({ utilization }) => utilization));
  return {
    analysisStatus: "completed",
    passed: failureReasons.length === 0,
    load: loadN,
    loadNodeId,
    nodeCount: design.nodes.length,
    memberCount: design.members.length,
    totalMemberLength,
    memberForces,
    memberUtilizations,
    maxUtilization,
    reactions,
    failureReasons,
    failureDetails,
  };
}

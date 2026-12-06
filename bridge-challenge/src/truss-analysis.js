import { GRID_SIZE, connectedNodeIds, memberType, nodeRestraints } from "./bridge-model.js";
import { addRoadLoad, createElement, isFrame, dot, recoverElement } from "./structural-elements.js";

export const MATERIAL = Object.freeze({
  elasticModulus: 200e9,
  area: 1.0e-3,
  momentOfInertia: 2.0e-6,
  allowableTensileStress: 150e6,
  allowableCompressiveStress: 120e6,
  effectiveLengthFactor: 1,
  bucklingSafetyFactor: 2,
});

// Provisional educational properties (Pa, m², m⁴, m³). One grid cell is one metre.
export const ROAD_MATERIAL = Object.freeze({ ...MATERIAL, area: 0.02, momentOfInertia: 2e-4, sectionModulus: 0.001 });

const emptyResult = (design, load) => ({
  analysisStatus: "invalid",
  passed: false,
  load: Number.isFinite(load) ? load : null,
  nodeCount: design?.nodes?.length ?? 0,
  memberCount: design?.members?.length ?? 0,
  totalMemberLength: 0,
  memberForces: [],
  memberUtilizations: [],
  maxUtilization: null,
  reactions: {},
  displacements: {},
  riskMemberIds: [],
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

// Scale and factor once per immutable experiment geometry. Each load case
// gets fresh right-hand-side and element load storage.
function factor(matrix) {
  const n = matrix.length;
  const scales = matrix.map((row, i) => Math.sqrt(row[i]));
  if (scales.some(s => !Number.isFinite(s))) throw new Error("numeric");
  if (scales.includes(0)) throw new Error("singular");
  const lu = matrix.map((row, i) => row.map((v, j) => v / scales[i] / scales[j]));
  const order = Array.from({ length: n }, (_, i) => i);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(lu[row][col]) > Math.abs(lu[pivot][col])) pivot = row;
    }
    if (!lu[pivot][col]) throw new Error("singular");
    if (Math.abs(lu[pivot][col]) <= Number.EPSILON * n * 8) throw new Error("rank");
    [lu[col], lu[pivot]] = [lu[pivot], lu[col]];
    [order[col], order[pivot]] = [order[pivot], order[col]];
    for (let row = col + 1; row < n; row++) {
      lu[row][col] /= lu[col][col];
      for (let j = col + 1; j < n; j++) lu[row][j] -= lu[row][col] * lu[col][j];
    }
  }
  return vector => {
    const x = order.map(i => vector[i] / scales[i]);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < i; j++) x[i] -= lu[i][j] * x[j];
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j < n; j++) x[i] -= lu[i][j] * x[j];
      x[i] /= lu[i][i];
    }
    return x.map((v, i) => v / scales[i]);
  };
}

// A zero-energy motion has zero axial extension. A frame must also rotate
// rigidly: both end rotations equal its transverse chord slope. Check these
// geometric constraints independently of E, A and I when a pivot is doubtful.
function mechanismModes(elements, free) {
  const rows = [];
  for (const { frame, axes, L, dofs } of elements) {
    const modes = frame ? [[-1, 0, 0, 1, 0, 0], [0, 1, L, 0, -1, 0], [0, 0, 1, 0, 0, -1]] : [[-1, 1]];
    for (const mode of modes) {
      const coefficients = new Map(dofs.map((d, i) => [d, dot(axes[i], mode)]));
      rows.push(free.map(d => coefficients.get(d) ?? 0));
    }
  }
  const pivots = [], nullColumns = [];
  for (let col = 0; col < free.length; col++) {
    const rank = pivots.length;
    let pivot = rank;
    for (let i = rank + 1; i < rows.length; i++) {
      if (Math.abs(rows[i][col]) > Math.abs(rows[pivot][col])) pivot = i;
    }
    if (!rows[pivot] || Math.abs(rows[pivot][col]) <= 32 * Number.EPSILON * free.length) {
      nullColumns.push(col);
      continue;
    }
    [rows[pivot], rows[rank]] = [rows[rank], rows[pivot]];
    for (let i = rank + 1; i < rows.length; i++) {
      const factor = rows[i][col] / rows[rank][col];
      for (let j = col; j < free.length; j++) rows[i][j] -= factor * rows[rank][j];
    }
    pivots.push(col);
  }
  return nullColumns.map(col => {
    const mode = Array(free.length).fill(0);
    mode[col] = 1;
    for (let i=pivots.length-1; i>=0; i--) {
      const j=pivots[i];
      mode[j] = -dot(rows[i],mode)/rows[i][j];
    }
    return mode;
  });
}

const positive = v => Number.isFinite(v) && v > 0;
const validId = id => typeof id === "string" && id.length > 0;
const finiteResult = v => typeof v === "number" ? Number.isFinite(v)
  : !v || typeof v !== "object" || Object.values(v).every(finiteResult);

// Each entry represents one physical load. fx, fy are global newtons (+y down).
// Road position is a fraction measured from startNodeId. At 0/1 the load
// follows only the nodal path, shared by every member meeting at that node.
function assembleLoads(entries, nodes, elements, size) {
  const rhs = Array(size).fill(0);
  const byMember = new Map(elements.map(e => [e.member.id, e]));
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") return null;
    const { nodeId, memberId, position, fx = 0, fy = 0 } = entry;
    if (![fx, fy].every(Number.isFinite) || (nodeId === undefined) === (memberId === undefined)) return null;
    let node = nodes.get(nodeId);
    if (memberId !== undefined) {
      const e = byMember.get(memberId);
      if (e?.member.type !== "road" || !Number.isFinite(position) || position < 0 || position > 1) return null;
      if (position > 0 && position < 1) {
        addRoadLoad(e, position, fx, fy);
        continue;
      }
      node = nodes.get(position === 0 ? e.member.startNodeId : e.member.endNodeId);
    }
    if (!node) return null;
    rhs[node.dofs[0]] += fx;
    rhs[node.dofs[1]] += fy;
  }
  for (const e of elements) {
    e.dofs.forEach((d, i) => { rhs[d] += dot(e.axes[i], e.equivalent); });
  }
  return rhs;
}

function recoverNodalResults(nodes, gridSize, K, rhs, displacement) {
  const residual = K.map((row, i) => dot(row, displacement) - rhs[i]);
  const residuals = { force: 0, moment: 0 };
  const balance = { x: 0, y: 0, moment: 0 };
  const scales = { x: 0, y: 0, moment: 0 };
  const reactions = new Map(), displacements = new Map();
  const origin = nodes.values().next().value;
  for (const n of nodes.values()) {
    const [x, y, r] = n.dofs;
    if (!n.restraints.x) residuals.force = Math.max(residuals.force, Math.abs(residual[x]));
    if (!n.restraints.y) residuals.force = Math.max(residuals.force, Math.abs(residual[y]));
    if (r !== undefined && !n.restraints.rotation) residuals.moment = Math.max(residuals.moment, Math.abs(residual[r]));
    const motion = { x: displacement[x], y: displacement[y] };
    if (r !== undefined) motion.rotation = displacement[r];
    displacements.set(n.id, motion);
    const reaction = { x: n.restraints.x ? residual[x] : 0, y: n.restraints.y ? residual[y] : 0 };
    if (r !== undefined) reaction.moment = n.restraints.rotation ? residual[r] : 0;
    if (n.restraints.x || n.restraints.y || (r !== undefined && n.restraints.rotation)) reactions.set(n.id, reaction);
    const dx = (n.x - origin.x) / gridSize, dy = (n.y - origin.y) / gridSize;
    const moment = rhs[r] ?? 0, rm = reaction.moment ?? 0;
    balance.x += rhs[x] + reaction.x;
    balance.y += rhs[y] + reaction.y;
    balance.moment += moment + rm + dx * (rhs[y] + reaction.y) - dy * (rhs[x] + reaction.x);
    const sx = Math.abs(rhs[x]) + Math.abs(reaction.x), sy = Math.abs(rhs[y]) + Math.abs(reaction.y);
    scales.x += sx;
    scales.y += sy;
    scales.moment += Math.abs(moment) + Math.abs(rm) + Math.abs(dx) * sy + Math.abs(dy) * sx;
  }
  const forceScale = Math.max(1, scales.x, scales.y);
  const momentScale = Math.max(1, scales.moment);
  if (residuals.force > 1e-7 * forceScale || residuals.moment > 1e-7 * momentScale ||
      Math.hypot(balance.x, balance.y) > 1e-7 * forceScale ||
      Math.abs(balance.moment) > 1e-7 * momentScale) return null;
  return { reactions: Object.fromEntries(reactions), displacements: Object.fromEntries(displacements), balance, residuals };
}

const CABLE_TOLERANCE_N = 1e-5;

function extension(e, motion) {
  const [ax, ay, bx, by] = e.dofs;
  return e.c * (motion[bx] - motion[ax]) + e.s * (motion[by] - motion[ay]);
}

function prepareEquilibrium(elements, size, free, maxCableIterations) {
  const cables = elements.filter((e) => e.member.type === "cable");
  // Cached factorizations share the original DOF numbering, even for a slack stay.
  const cache = new Map();
  function system(inactive) {
    const key = cables.map((e) => (inactive.has(e) ? "0" : "1")).join("");
    if (cache.has(key)) return cache.get(key);
    const active = elements.filter((e) => !inactive.has(e));
    const K = Array.from({ length: size }, () => Array(size).fill(0));
    for (const e of active) {
      for (const [i, row] of e.dofs.entries()) {
        for (const [j, col] of e.dofs.entries()) K[row][col] += e.stiffness[i][j];
      }
    }
    if (!finiteResult(K)) throw Error("numeric");
    let solve;
    try {
      solve = factor(free.map((r) => free.map((c) => K[r][c])));
    } catch (error) {
      if (error.message !== "numeric") {
        const modes = mechanismModes(active, free);
        if (modes.length) throw Object.assign(Error("mechanism"), { modes });
      }
      throw Error("numeric");
    }
    const value = { K, solve };
    if (cache.size >= 8) cache.delete(cache.keys().next().value);
    cache.set(key, value);
    return value;
  }
  let lastInactive = new Set();
  return function equilibrium(rhs) {
    const inactive = new Set(lastInactive),
      seen = new Set();
    let warmStart = inactive.size > 0;
    let displacement, K;
    for (;;) {
      const mask = cables.map((e) => (inactive.has(e) ? "0" : "1")).join("");
      if (seen.has(mask) || (cables.length && seen.size >= maxCableIterations)) {
        if (!warmStart) return { error: "nonconverged" };
        inactive.clear();
        seen.clear();
        warmStart = false;
        continue;
      }
      seen.add(mask);
      let solve;
      try {
        ({ K, solve } = system(inactive));
      } catch (error) {
        if (error.message !== "mechanism") return { error: "numeric_error" };
        if (warmStart) {
          inactive.clear();
          seen.clear();
          warmStart = false;
          continue;
        }
        if (!inactive.size) return { error: "unstable" };
        // Certify a free motion that does not stretch any inactive stay.
        // Work by the applied load along that motion must be nonnegative.
        for (const mode of error.modes) {
          for (const sign of [-1, 1]) {
            const motion = Array(size).fill(0);
            free.forEach((d, i) => {
              motion[d] = sign * mode[i];
            });
            const stretches = [...inactive].some((e) => extension(e, motion) > 1e-10);
            if (!stretches && dot(rhs, motion) >= 0) return { error: "unstable" };
          }
        }
        return { error: "nonconverged" };
      }
      const solution = solve(free.map((i) => rhs[i]));
      displacement = Array(size).fill(0);
      free.forEach((d, i) => {
        displacement[d] = solution[i];
      });
      if (!solution.every(Number.isFinite)) return { error: "numeric_error" };
      let pivot,
        largest = CABLE_TOLERANCE_N; // N, complementarity tolerance used in 6-1A
      for (const e of cables) {
        const trial = (e.ea / e.L) * extension(e, displacement);
        if (!Number.isFinite(trial)) return { error: "numeric_error" };
        const violation = inactive.has(e) ? trial : -trial;
        if (violation > largest) {
          largest = violation;
          pivot = e;
        }
      }
      if (!pivot) break;
      if (!inactive.delete(pivot)) inactive.add(pivot);
    }
    lastInactive = inactive;
    return { K, displacement, inactive };
  };
}

function prepare(design, { loadN, gridSize = GRID_SIZE,
  material = MATERIAL, roadMaterial = ROAD_MATERIAL, maxCableIterations = 64 } = {}) {
  const result = emptyResult(design, loadN);
  const fail = (code, reason, status = "invalid", memberId) => ({ ...result, analysisStatus: status,
    failureReasons: [reason], failureDetails: [memberId ? { code, memberId } : { code }],
    riskMemberIds: memberId ? [memberId] : [] });
  const numeric = () => fail("numeric_error", "수치 계산을 안정적으로 마치지 못했습니다.", "numeric_error");
  if (!Array.isArray(design?.nodes) || !design.nodes.length || !Array.isArray(design.members) || !design.members.length
      || !positive(gridSize) || !Array.isArray(design.piers ?? [])) return fail("model_invalid", "설계 데이터를 확인해 주세요.");
  for (const [settings, defaults] of [[material, MATERIAL], [roadMaterial, ROAD_MATERIAL]]) {
    if (!Object.keys(defaults).every(k => positive(settings?.[k]))) return fail("material_invalid", "재료 상수를 확인해 주세요.");
  }
  const nodes = new Map();
  for (const n of design.nodes) {
    if (!validId(n?.id) || nodes.has(n.id) || ![n.x, n.y].every(Number.isFinite)) return fail("node_invalid", "절점 정보를 확인해 주세요.");
    const restraints = nodeRestraints(n);
    if (typeof restraints !== "object" || Array.isArray(restraints) ||
        !Object.values(restraints).every(v => typeof v === "boolean")) return fail("support_invalid", "지지 조건을 확인해 주세요.");
    nodes.set(n.id, { ...n, restraints });
  }
  const pierIds = new Set();
  for (const pier of design.piers ?? []) {
    const n = nodes.get(pier?.topNodeId);
    if (!n || !validId(pier.id) || pierIds.has(pier.id)) return fail("pier_invalid", "교각 정보를 확인해 주세요.");
    pierIds.add(pier.id);
    n.restraints = { y: true, ...n.restraints };
  }
  const frameNodes = new Set(), pairs = new Set(), memberIds = new Set();
  for (const m of design.members) {
    const a = nodes.get(m?.startNodeId), b = nodes.get(m?.endNodeId);
    if (!a || !b || !validId(m.id) || memberIds.has(m.id) || !["road", "rib", "truss", "tower", "cable"].includes(memberType(m)) ||
        (a.x === b.x && a.y === b.y) || (m.unsupportedLength !== undefined && !positive(m.unsupportedLength))) {
      return fail("connection_invalid", "부재의 길이와 연결 정보를 확인해 주세요.", "invalid", m?.id);
    }
    const key = JSON.stringify([a.id, b.id].sort());
    if (pairs.has(key)) return fail("connection_invalid", "중복된 부재가 있습니다.", "invalid", m.id);
    pairs.add(key);
    memberIds.add(m.id);
    if (isFrame(m.type)) { frameNodes.add(a.id); frameNodes.add(b.id); }
  }
  const visited = connectedNodeIds(design, nodes.has("N1") ? "N1" : design.nodes[0].id);
  if (nodes.has("N2") && !visited.has("N2")) return fail("disconnected", "오른쪽 지지점까지 연결해 주세요.");
  if (visited.size !== nodes.size) return fail("disconnected_structure", "연결되지 않은 독립 구조가 있습니다.");

  let size = 0;
  const free = [];
  for (const n of nodes.values()) {
    const dirs = frameNodes.has(n.id) ? ["x", "y", "rotation"] : ["x", "y"];
    n.dofs = dirs.map(dir => {
      if (!n.restraints[dir]) free.push(size);
      return size++;
    });
  }
  const elements = design.members.map(m => createElement(m, nodes.get(m.startNodeId), nodes.get(m.endNodeId),
    gridSize, isFrame(m.type) ? roadMaterial : material));
  const total = elements.reduce((sum, e) => sum + e.L, 0);
  if (!Number.isFinite(total) || elements.some(e => ![e.L, e.ea, e.ei, e.unsupported].every(positive))) return numeric();
  result.totalMemberLength = total;
  const equilibrium = prepareEquilibrium(elements,size,free,maxCableIterations);
  return function analyze({ loads, loadN, loadNodeId, profile = false }) {
    for (const element of elements) {
      element.points.length = 0;
      element.equivalent.fill(0);
    }
    if (loads === undefined) {
      if (!positive(loadN)) return fail("load_invalid", "0보다 큰 하중을 설정해 주세요.");
      if (!nodes.has(loadNodeId) || loadNodeId === "N1" || loadNodeId === "N2") return fail("load_point", "교량 중앙 부근에 하중을 받을 절점을 만들어 주세요.");
      loads = [{ nodeId: loadNodeId, fy: loadN }];
    } else if (loadN !== undefined || loadNodeId !== undefined) return fail("load_invalid", "하중 입력 형식을 확인해 주세요.");
    const rhs = Array.isArray(loads) && assembleLoads(loads, nodes, elements, size);
    if (!rhs) return fail("load_invalid", "하중 위치와 크기를 확인해 주세요.");
    if (!finiteResult(rhs)) return numeric();
    const {K, displacement, inactive, error} = equilibrium(rhs);
    if (error === "unstable") return fail("unstable","지지가 부족해 구조가 움직일 수 있어요.",error);
    if (error === "nonconverged") return fail("cable_convergence","케이블의 장력과 이완 상태를 결정하지 못했어요. 주탑과 연결 위치를 살펴보세요.",error);
    if (error) return numeric();
    const diagnostics = recoverNodalResults(nodes, gridSize, K, rhs, displacement);
    if (!diagnostics) return numeric();

    const completed = { ...result, loadNodeId, analysisStatus: "completed", passed: true, maxUtilization: 0,
      ...diagnostics,
      memberForces: [], memberUtilizations: [], failureDetails: [], failureReasons: [], riskMemberIds: [] };
    for (const e of elements) {
      const { forces, utilization } = recoverElement(e, displacement, profile);
      if (e.member.type === "cable") {
        forces.slack = inactive.has(e) || forces.force <= CABLE_TOLERANCE_N;
        if (forces.slack) {
          Object.assign(forces, { force: 0, type: "zero", localEndForces: [0,0] });
          forces.sections.forEach(section => { section.axial = 0; });
          Object.assign(utilization, { utilization: 0, code: "tension_strength", limitType: "strength",
            capacity: e.material.area * e.material.allowableTensileStress });
        }
      }
      completed.memberForces.push(forces);
      completed.memberUtilizations.push(utilization);
      completed.maxUtilization = Math.max(completed.maxUtilization, utilization.utilization);
      if (utilization.utilization > 1) {
        completed.passed = false;
        if (e.member.type === "tower") utilization.memberType = "tower";
        completed.failureDetails.push(utilization);
        completed.riskMemberIds.push(e.member.id);
        const reason = utilization.code === "buckling" ? "좌굴" : "허용 강도";
        completed.failureReasons.push(e.member.id + ": " + reason + " 기준을 넘었습니다.");
      }
    }
    return finiteResult(completed) ? completed : numeric();
  };
}

export function prepareBridgeAnalysis(design, options = {}) {
  const analysis = prepare(design, options);
  return typeof analysis === "function" ? analysis : () => analysis;
}

export function analyzeBridge(design, options = {}) {
  return prepareBridgeAnalysis(design, options)(options);
}

export const analyzeTruss = analyzeBridge;

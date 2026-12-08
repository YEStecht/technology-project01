import {
  createDesign,
  DEFAULT_EDIT_SETTINGS,
  GRID_SIZE,
  memberType,
  MAX_CABLE_LENGTH,
  nodeRestraints,
} from "./bridge-model.js";
import {
  closestSegmentPoint,
  GEOMETRY_EPSILON as EPS,
  memberLength,
  segmentIntersection,
} from "./bridge-geometry.js";
import { memberSegments } from "./editor-geometry.js";

export const PRICES = Object.freeze({ road: 14, rib: 10, truss: 5, tower: 18, cable: 4, foundation: 32, pierHeight: 8 });
export function initialDesign(mission) {
  return mission ? { nodes: structuredClone(mission.supports), members: [], piers: [] } : createDesign();
}
export function groundAt(mission, x) {
  if (!mission) return DEFAULT_EDIT_SETTINGS.groundY;
  const points = mission.terrain.ground;
  const i = points.findIndex(([end], i) => i && x <= end);
  if (i < 1) return points.at(-1)[1];
  const [a, y] = points[i - 1],
    [b, z] = points[i];
  return y + ((z - y) * (x - a)) / (b - a);
}
export function designCost(design, mission) {
  let cost = 0;
  for (const { member, a, b } of memberSegments(design)) {
    cost += (PRICES[memberType(member)] * memberLength(a, b) * (member.archId ? member.curveLengthFactor ?? 1 : 1)) / GRID_SIZE;
  }
  for (const pier of design.piers) {
    const top = design.nodes.find((n) => n.id === pier.topNodeId);
    cost += PRICES.foundation + (PRICES.pierHeight * (groundAt(mission, top.x) - top.y)) / GRID_SIZE;
  }
  return Math.round(cost * 1e6) / 1e6;
}

// Distance from a round-capped stroke to a closed rectangular navigation envelope.
export function touchesZone(a, b, radius, zone) {
  const { left, right, top, bottom } = zone;
  const corners = [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
  const distance = (p) =>
    Math.hypot(Math.max(left - p.x, 0, p.x - right), Math.max(top - p.y, 0, p.y - bottom));
  if (Math.min(distance(a), distance(b)) <= radius) return true;
  return corners.some(
    (p, i) =>
      segmentIntersection(a, b, p, corners[(i + 1) % 4]).point ||
      memberLength(p, closestSegmentPoint(a, b, p)) <= radius
  );
}
export const PIER = Object.freeze({ foot: 14, cap: 12, shaftRadius: 9.5, edgeRadius: 5 });
export function terrainProblem(design, mission) {
  if (!mission) return null;
  const { supports, terrain } = mission;
  const fail = (code, message, location) => ({ ok: false, code, message, location });
  const nodes = new Map(design.nodes.map((n) => [n.id, n]));
  const pierNodes = new Set(design.piers.map((p) => p.topNodeId));
  const towerRoots = new Set();
  if (mission.towerSeats) {
    const towers = design.members.filter(m=>m.type==="tower");
    const cables = design.members.filter(m=>m.type==="cable");
    const limits = mission.designLimits;
    if (nodes.size>limits.nodes || design.members.length>limits.members || cables.length>limits.cables)
      return fail("design_limit",`이 미션은 절점 ${limits.nodes}개, 요소 ${limits.members}개, 케이블 ${limits.cables}개까지 실험할 수 있어요.`);
    for (const baseId of new Set(towers.map(m=>m.towerBaseId))) {
      const base = nodes.get(baseId);
      const column = towers.filter(m=>m.towerBaseId===baseId).sort((a,b)=>nodes.get(b.startNodeId)?.y-nodes.get(a.startNodeId)?.y);
      if (!base || !mission.towerSeats.some(p=>memberLength(p,base)<EPS))
        return fail("tower_base","주탑은 표시된 기초에서 시작해야 해요.",baseId);
      let from = base;
      for (const m of column) {
        const to = nodes.get(m.endNodeId);
        if (m.startNodeId!==from.id || !to || to.x!==base.x || to.y>=from.y)
          return fail("tower_base","기초와 주탑의 연결을 확인하세요.",m.id);
        from = to;
      }
      towerRoots.add(baseId);
    }
    const ends = group=>new Set(group.flatMap(m=>[m.startNodeId,m.endNodeId]));
    const towerNodes = ends(towers), roadNodes = ends(design.members.filter(m=>m.type==="road"));
    for (const m of cables) {
      const a=nodes.get(m.startNodeId), b=nodes.get(m.endNodeId);
      if (!a || !b || !towerNodes.has(a.id) || !roadNodes.has(b.id) || a.y>=b.y || a.x===b.x || memberLength(a,b)>MAX_CABLE_LENGTH+EPS)
        return fail("cable_anchor","케이블 양끝을 높은 주탑과 낮은 도로에 연결하세요.",m.id);
    }
  }
  for (const anchor of supports) {
    const node = nodes.get(anchor.id);
    if (!node || node.x !== anchor.x || node.y !== anchor.y)
      return fail("support_invalid", "양쪽 지지점 위치를 확인하세요.", anchor.id);
  }
  for (const n of nodes.values()) {
    const anchor = supports.find((s) => s.id === n.id);
    const seat = (mission.archSeats ?? mission.legacyArchSeats)?.find(p => memberLength(p,n) < EPS);
    const expected = towerRoots.has(n.id) ? { x:true, y:true, rotation:true } : anchor?.restraints ?? (seat && n.restraints ? (seat.restraints ?? { x: true, y: true }) : { y: pierNodes.has(n.id) });
    if (["x", "y", "rotation"].some((k) => Boolean(nodeRestraints(n)[k]) !== Boolean(expected[k]))) {
      return fail("support_invalid", "교각이 없는 절점은 땅에서 받쳐 줄 수 없어요.", n.id);
    }
    if (
      ![n.x, n.y].every(Number.isFinite) ||
      n.x < supports[0].x ||
      n.x > supports[1].x ||
      n.y < 40 ||
      n.y > groundAt(mission, n.x) + EPS
    )
      return fail("terrain", "양쪽 지지점 사이 지면 위에 설치하세요.", n.id);
  }
  function clearance(a, b, r, id) {
    const zone = terrain.clearances.find((z) => touchesZone(a, b, r, z));
    return zone && fail("clearance", `${id} 구간이 ${zone.name}에 닿아요. 표시된 공간을 비워 주세요.`, id);
  }
  for (const { member, a, b } of memberSegments(design)) {
    const problem = clearance(a, b, memberType(member) === "road" ? 7 : member.type === "rib" ? 4.5 : 3.5, member.id);
    if (problem) return problem;
    // The bed and the member are both linear between consecutive terrain vertices.
    for (const [x, y] of terrain.ground) {
      if (
        x > Math.min(a.x, b.x) &&
        x < Math.max(a.x, b.x) &&
        a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x) > y + EPS
      ) {
        return fail("terrain", "이 구간이 지면 아래로 들어가요.", member.id);
      }
    }
  }
  for (const p of design.piers) {
    const top = nodes.get(p.topNodeId),
      base = p.ground;
    if (
      !top ||
      !base ||
      base.x !== top.x ||
      Math.abs(base.y - groundAt(mission, top.x)) > EPS ||
      !Number.isFinite(base.y) ||
      base.y <= top.y ||
      !terrain.pierZones.some(
        ([l, r]) => top.x - PIER.foot - PIER.edgeRadius >= l && top.x + PIER.foot + PIER.edgeRadius <= r
      )
    ) {
      return fail("pier_zone", "교각의 받침 전체가 교각 설치 가능 구간 안에 있어야 해요.", p.id);
    }
    const bar = (c, w) => clearance({ x: c.x - w, y: c.y }, { x: c.x + w, y: c.y }, PIER.edgeRadius, p.id);
    const problem =
      clearance(top, base, PIER.shaftRadius, p.id) || bar(top, PIER.cap) || bar(base, PIER.foot);
    if (problem) return problem;
  }
  return null;
}

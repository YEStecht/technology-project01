import { DEFAULT_EDIT_SETTINGS, MAX_CABLE_LENGTH, MEMBER_TYPES, memberLength, memberType, snapDesignPoint } from "./bridge-model.js";
import { closestSegmentPoint, GEOMETRY_EPSILON, segmentIntersection } from "./bridge-geometry.js";

export const FIT_VIEW = Object.freeze({ x: 0, y: 0, width: 960, height: 520 });
// Keep both banks visible while giving the initial grid more screen space.
export const BUILD_VIEW = Object.freeze({ x: 96, y: 70, width: 768, height: 416 });
const WORKSPACE = { left: 40, right: 920, top: 40, bottom: DEFAULT_EDIT_SETTINGS.groundY };
const { gridSize, maxRoadSlope, maxRoadLength, maxTrussLength } = DEFAULT_EDIT_SETTINGS;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const inWorkspace = ({ x, y }) =>
  x >= WORKSPACE.left && x <= WORKSPACE.right && y >= WORKSPACE.top && y <= WORKSPACE.bottom;

export const samePoint = (a, b) => memberLength(a, b) <= GEOMETRY_EPSILON;

export function firstRoadStart(design, enabled) {
  if (!enabled || design.members.some((member) => memberType(member) === MEMBER_TYPES.ROAD)) return null;
  return design.nodes.find(({ id }) => id === "N1") ?? null;
}

export function pointerPoint(matrix, { x, y }) {
  const { a, b, c, d, e, f } = matrix;
  const determinant = a * d - b * c;
  return { x: (d * (x - e) - c * (y - f)) / determinant, y: (a * (y - f) - b * (x - e)) / determinant };
}

export const pointerRadius = (matrix, type, picking = false) => {
  const pixels = type === "touch" ? (picking ? 18 : 13) : (picking ? 11 : 9);
  return Math.min(picking ? gridSize * 0.7 : gridSize * 0.48, pixels / Math.hypot(matrix.a, matrix.b));
};

export function memberSegments(design) {
  const nodes = new Map(design.nodes.map((node) => [node.id, node]));
  return design.members.map((member) => ({ member, a: nodes.get(member.startNodeId), b: nodes.get(member.endNodeId) }));
}

export const nodeMagnetRadius = (matrix, type) =>
  (type === "touch" ? 16 : 10) / Math.hypot(matrix.a, matrix.b);

export function editorSnap(design, raw, radius, excludeNodeId, magnet = radius, previousId) {
  const eligible = excludeNodeId ? { nodes: design.nodes.filter(({ id }) => id !== excludeNodeId) } : design;
  const snapped = snapDesignPoint(eligible, raw, { snapDistance: magnet });
  const previous = previousId && eligible.nodes.find(node => node.id === previousId);
  if (previous) {
    const gap = memberLength(previous, raw);
    if (gap <= magnet * 1.15 && (!snapped.id || gap < memberLength(snapped, raw) + magnet * 0.22)) {
      return { point: previous, target: "node" };
    }
  }
  if (snapped.id) return { point: snapped, target: "node" };

  let nearest = null;
  let distance = radius;
  for (const { a, b } of memberSegments(design)) {
    if (a.id === excludeNodeId || b.id === excludeNodeId) continue;
    const candidate = closestSegmentPoint(a, b, raw);
    const gap = memberLength(candidate, raw);
    if (candidate.position > 0 && candidate.position < 1 && gap <= distance) {
      nearest = candidate;
      distance = gap;
    }
  }
  if (nearest) return { point: nearest, target: "segment" };
  return {
    point: { x: clamp(snapped.x, WORKSPACE.left, WORKSPACE.right), y: clamp(snapped.y, WORKSPACE.top, WORKSPACE.bottom) },
    target: null,
  };
}

// Look for an opposite anchorage above/below this point and within cable reach.
// Clipping the segment by height also works for a sloping road.
function reachableAnchor(point, type, anchors) {
  const higher = type === "road" ? -1 : 1;
  return anchors.some(({ member, a, b }) => {
    if (member.type === type) return false;
    const heightA = higher * (a.y - point.y);
    const heightB = higher * (b.y - point.y);
    if (Math.max(heightA, heightB) <= GEOMETRY_EPSILON) return false;
    if (a.x === point.x && b.x === point.x) return false;
    if (Math.min(heightA, heightB) <= 0) {
      const t = heightA / (heightA - heightB);
      const cut = { x: a.x + t * (b.x - a.x), y: point.y };
      if (heightA <= 0) a = cut;
      else b = cut;
    }
    return memberLength(point, closestSegmentPoint(a, b, point)) <= MAX_CABLE_LENGTH + GEOMETRY_EPSILON;
  });
}

// Cable crossings are free. Only an actual deck or tower can be an anchorage.
export function cableSnap(design, pointer, { start, origin = start?.point, previous, unitsPerPixel = 1 } = {}) {
  const segments = memberSegments(design);
  const anchors = segments.filter(s => s.member.type === "tower" || s.member.type === "road");
  const candidates = [];
  let nearestInvalid = Infinity;
  for (const { member, a, b } of anchors) {
    if (start && !start.roles.some(type => type !== member.type)) continue;
    const projected = closestSegmentPoint(a, b, pointer);
    const joint = memberLength(a, projected) <= memberLength(b, projected) ? a : b;
    const point = memberLength(joint, projected) <= 6 * unitsPerPixel ? joint : projected;
    const gap = memberLength(pointer, point);
    let score = gap;
    if (!start && !reachableAnchor(point, member.type, anchors)) continue;
    if (start) {
      const from = start.point;
      const dx = point.x - from.x, dy = point.y - from.y;
      const length = Math.hypot(dx, dy);
      const gx = pointer.x - origin.x, gy = pointer.y - origin.y;
      const cosine = (dx * gx + dy * gy) / (length * Math.hypot(gx, gy));
      const correctHeight = member.type === "road" ? dy > 0 : dy < 0;
      if (!correctHeight || !dx || length > MAX_CABLE_LENGTH + GEOMETRY_EPSILON ||
          !(cosine > 0) || segments.some(s => segmentIntersection(from, point, s.a, s.b).overlap)) {
        nearestInvalid = Math.min(nearestInvalid, memberLength(pointer, projected));
        continue;
      }
      score += (1 - cosine) * Math.min(length, 40 * unitsPerPixel);
    }
    if (member.id === previous?.segmentId) score -= 7 * unitsPerPixel;
    candidates.push({point, member, gap, score});
  }
  candidates.sort((a, b) => a.score - b.score || a.gap - b.gap);
  const best = candidates[0];
  // A direct hit on an invalid anchorage must not install a distant alternative.
  if (!best || (nearestInvalid <= 3 * unitsPerPixel && best.gap > 9 * unitsPerPixel)) return null;
  const roles = anchors.filter(s => memberLength(closestSegmentPoint(s.a, s.b, best.point), best.point) < GEOMETRY_EPSILON)
    .map(s => s.member.type);
  return {point: best.point, roles, target: best.point.id ? "node" : "segment", segmentId: best.member.id};
}

export function memberEnd(start, snap, type) {
  const { point } = snap;
  const road = type === MEMBER_TYPES.ROAD;
  const maxLength = road ? maxRoadLength : maxTrussLength;
  const allowed = (end) => {
    const run = Math.abs(start.x - end.x);
    return !samePoint(start, end) && memberLength(start, end) <= maxLength + GEOMETRY_EPSILON &&
      (!road || (run > GEOMETRY_EPSILON && Math.abs(start.y - end.y) <= run * maxRoadSlope + GEOMETRY_EPSILON));
  };
  if (samePoint(start, point) || allowed(point)) return { ...snap, limited: false };

  let end = start;
  let distance = Infinity;
  for (let x = Math.ceil((start.x - maxLength) / gridSize) * gridSize; x <= start.x + maxLength; x += gridSize) {
    for (let y = Math.ceil((start.y - maxLength) / gridSize) * gridSize; y <= start.y + maxLength; y += gridSize) {
      const candidate = { x, y };
      if (!inWorkspace(candidate) || !allowed(candidate)) continue;
      const gap = memberLength(candidate, point);
      if (gap < distance) {
        end = candidate;
        distance = gap;
      }
    }
  }
  return { point: end, limited: true, target: null };
}

export function hitPier(design, point, radius, topOnly = false) {
  const nodes = new Map(design.nodes.map((node) => [node.id, node]));
  let hit = null;
  let best = radius;
  for (const pier of design.piers ?? []) {
    const top = nodes.get(pier.topNodeId);
    const closest = topOnly ? top : closestSegmentPoint(top, pier.ground, point);
    const distance = memberLength(closest, point);
    if (distance <= best) {
      hit = { kind: "pier", id: pier.id };
      best = distance;
    }
  }
  return hit;
}

export function hitDesign(design, point, radius) {
  const top = hitPier(design, point, radius, true);
  if (top) return top;
  let hit = null;
  let best = radius;
  for (const { member, a, b } of memberSegments(design)) {
    const distance = memberLength(closestSegmentPoint(a, b, point), point);
    // At a shared joint, keep the student-drawn member selectable.
    if (distance <= best && (!member.autoRole || !hit || distance < best - GEOMETRY_EPSILON)) {
      hit = { kind: "member", id: member.id };
      best = distance;
    }
  }
  return hit ?? hitPier(design, point, radius);
}

export function moveView(view, anchor, destination, factor = 1) {
  const width = clamp(view.width / factor, FIT_VIEW.width / 4, FIT_VIEW.width);
  const scale = width / view.width;
  const height = view.height * scale;
  const margin = 80;
  return {
    x: clamp(anchor.x - (destination.x - view.x) * scale, -margin, FIT_VIEW.width + margin - width),
    y: clamp(anchor.y - (destination.y - view.y) * scale, -margin, FIT_VIEW.height + margin - height),
    width,
    height,
  };
}

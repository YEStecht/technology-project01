export const GEOMETRY_EPSILON = 1e-7;

export const memberLength = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

const cross = (a, b) => a.x * b.y - a.y * b.x;
const delta = (a, b) => ({ x: b.x - a.x, y: b.y - a.y });

function projection(a, b, point) {
  const direction = delta(a, b);
  const offset = delta(a, point);
  const length = memberLength(a, b);
  return (direction.x * offset.x + direction.y * offset.y) / length ** 2;
}

export function closestSegmentPoint(a, b, point) {
  const position = a.x === b.x && a.y === b.y ? 0 : Math.max(0, Math.min(1, projection(a, b, point)));
  return { x: a.x + (b.x - a.x) * position, y: a.y + (b.y - a.y) * position, position };
}

export function interiorPosition(a, b, point) {
  const length = memberLength(a, b);
  if (Math.abs(cross(delta(a, b), delta(a, point))) > GEOMETRY_EPSILON * length) return null;
  const t = projection(a, b, point);
  return t * length > GEOMETRY_EPSILON && (1 - t) * length > GEOMETRY_EPSILON ? t : null;
}

export function segmentIntersection(a, b, c, d) {
  const ab = delta(a, b);
  const cd = delta(c, d);
  const ac = delta(a, c);
  const abLength = memberLength(a, b);
  const cdLength = memberLength(c, d);
  const denominator = cross(ab, cd);
  if (Math.abs(denominator) <= GEOMETRY_EPSILON * Math.min(abLength, cdLength)) {
    if (Math.abs(cross(ab, ac)) > GEOMETRY_EPSILON * abLength) return {};
    const start = projection(a, b, c);
    const end = projection(a, b, d);
    const overlap = Math.min(1, Math.max(start, end)) - Math.max(0, Math.min(start, end));
    return { overlap: overlap * abLength > GEOMETRY_EPSILON };
  }
  const t = cross(ac, cd) / denominator;
  const u = cross(ac, ab) / denominator;
  const onSegment = (position, length) =>
    position * length >= -GEOMETRY_EPSILON && (position - 1) * length <= GEOMETRY_EPSILON;
  if (!onSegment(t, abLength) || !onSegment(u, cdLength)) return {};
  return { point: { x: a.x + t * ab.x, y: a.y + t * ab.y } };
}

// A parabola through the two ends and the vertically adjustable midpoint.
// The largest vertical deviation from one inscribed chord is |rise| / n².
export function curvePoints(a, b, middleY, refinement = 1) {
  const rise = middleY - (a.y + b.y) / 2;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const longestTangent = Math.hypot(dx, Math.abs(dy) + 4 * Math.abs(rise));
  const n = 4 * Math.ceil((Math.max(1, Math.sqrt(Math.abs(rise)), longestTangent / 240) * refinement) / 4);
  if (!Number.isInteger(n) || n < 4 || n > 128 || !dx) return [];
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return { x: a.x + dx * t, y: a.y + dy * t + 4 * rise * t * (1 - t) };
  });
}

// Integral of hypot(dx/dt,dy/dt) for the original parabola, in canvas units.
export function curveLength(a, b, middleY) {
  const width = Math.abs(b.x - a.x),
    dy = b.y - a.y,
    k = 4 * (middleY - (a.y + b.y) / 2);
  if (Math.abs(k) < 1e-7 * Math.hypot(width, dy)) return Math.hypot(width, dy);
  const primitive = (v) => (v * Math.hypot(width, v) + width * width * Math.asinh(v / width)) / 2;
  return (primitive(dy + k) - primitive(dy - k)) / (2 * k);
}

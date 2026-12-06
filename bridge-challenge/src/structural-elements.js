// SI units. Local x runs from start to end, local y is a clockwise quarter turn
// on the canvas (global y down). Positive rotation follows local y.
export const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const product = (matrix, vector) => matrix.map(row => dot(row, vector));
const transpose = matrix => matrix[0].map((_, i) => matrix.map(row => row[i]));

export const isFrame = type => ["road", "rib", "tower"].includes(type);

export function createElement(member, a, b, gridSize, material) {
  const dx = (b.x - a.x) / gridSize;
  const dy = (b.y - a.y) / gridSize;
  const L = Math.hypot(dx, dy);
  const c = dx / L, s = dy / L;
  const frame = isFrame(member.type);
  const ea = material.elasticModulus * material.area;
  const ei = material.elasticModulus * material.momentOfInertia;
  const k = ea / L, h = ei / L, g = 6 * h / L, f = 2 * g / L;
  const localK = frame ? [
    [k, 0, 0, -k, 0, 0], [0, f, g, 0, -f, g], [0, g, 4 * h, 0, -g, 2 * h],
    [-k, 0, 0, k, 0, 0], [0, -f, -g, 0, f, -g], [0, g, 2 * h, 0, -g, 4 * h],
  ] : [[k, -k], [-k, k]];
  const T = frame ? [
    [c, s, 0, 0, 0, 0], [-s, c, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0],
    [0, 0, 0, c, s, 0], [0, 0, 0, -s, c, 0], [0, 0, 0, 0, 0, 1],
  ] : [[c, s, 0, 0], [0, 0, c, s]];
  // T maps global nodal motion to local motion. Symmetry gives K = Tᵀ k T.
  const axes = transpose(T);
  const stiffness = axes.map(axis => product(axes, product(localK, axis)));
  const dofs = frame ? [...a.dofs, ...b.dofs] : [...a.dofs.slice(0, 2), ...b.dofs.slice(0, 2)];
  return { member, material, L, c, s, frame, ea, ei, localK, T, axes, stiffness, dofs,
    unsupported: (member.unsupportedLength ?? L * gridSize) / gridSize,
    points: [], equivalent: Array(T.length).fill(0) };
}

// Linear axial and cubic Hermite transverse shape functions evaluated at t.
export function addRoadLoad(e, t, fx, fy) {
  const p = e.c * fx + e.s * fy, q = -e.s * fx + e.c * fy;
  const b = 1 - t;
  const load = [p * b, q * b * b * (1 + 2 * t), q * e.L * t * b * b, p * t, q * t * t * (3 - 2 * t), -q * e.L * t * t * b];
  load.forEach((value, i) => { e.equivalent[i] += value; });
  e.points.push({ t, p, q });
}

export function recoverElement(e, displacement, profile = false) {
  const u = product(e.T, e.dofs.map(i => displacement[i]));
  const ends = product(e.localK, u).map((v, i) => v - e.equivalent[i]);
  // Integrate N/EA and curvature piecewise. Including the load-induced
  // particular solution gives the actual deflection between mesh nodes.
  function section(t, right) {
    const x = t * e.L;
    let axial = -ends[0], shear = e.frame ? -ends[1] : 0;
    let moment = e.frame ? ends[2] + shear * x : 0;
    let along = u[0] + axial * x / e.ea;
    let normal = e.frame ? u[1] + u[2] * x + (-ends[2] * x * x / 2 + ends[1] * x ** 3 / 6) / e.ei : 0;
    let rotation = e.frame ? u[2] + (-ends[2] * x + ends[1] * x * x / 2) / e.ei : 0;
    for (const { t: at, p, q } of e.points) {
      if (at > t || (at === t && !right)) continue;
      const d = (t - at) * e.L;
      axial -= p;
      shear -= q;
      moment -= q * d;
      along -= p * d / e.ea;
      normal += q * d ** 3 / (6 * e.ei);
      rotation += q * d * d / (2 * e.ei);
    }
    const values = { position: t, axial, shear, moment };
    if (e.frame) Object.assign(values, { x: e.c * along - e.s * normal, y: e.s * along + e.c * normal, rotation });
    return values;
  }
  // At an interior load the left limit precedes the right. Between loads N
  // and V are constant and M is linear, so these cuts include all stress extrema.
  const sections = [section(0, true)];
  for (const t of [...new Set(e.points.map(p => p.t))].sort((a, b) => a - b)) {
    sections.push(section(t, false), section(t, true));
  }
  sections.push(section(1, false));
  const max = field => sections.reduce((a, b) => Math.abs(a[field]) >= Math.abs(b[field]) ? a : b)[field];
  const force = max("axial");
  const type = Math.abs(force) < 1e-6 ? "zero" : force > 0 ? "tension" : "compression";
  const forces = { memberId: e.member.id, force, type, length: e.L, shear: max("shear"),
    moment: max("moment"), sections, localEndForces: ends };
  if (profile && e.frame) {
    // Include every load cut and vertical-deflection extremum. Between cuts
    // the slope dy/dx is quadratic and the axial strain is constant.
    const cuts = [...new Set(sections.map(s => s.position))];
    const stations = new Set([...cuts, ...Array.from({ length: 9 }, (_, i) => i / 8)]);
    for (let i = 1; i < cuts.length; i++) {
      const left = cuts[i - 1], right = cuts[i], mid = (left + right) / 2;
      const strain = section(mid, true).axial / e.ea;
      const slope = t => e.s * strain + e.c * section(t, true).rotation;
      const c = slope(left), end = slope(right), middle = slope(mid);
      const a = 2 * (end + c - 2 * middle), b = end - c - a;
      const disc = b * b - 4 * a * c;
      const roots = Math.abs(a) < 1e-14 ? [-c / b] :
        disc >= 0 ? [(-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a)] : [];
      for (const root of roots) if (root > 0 && root < 1) stations.add(left + root * (right - left));
    }
    forces.profile = [...stations].sort((a, b) => a - b).map(t => {
      const { position, x, y } = section(t, true);
      return { position, x, y };
    });
  }
  const m = e.material;
  const tensile = m.allowableTensileStress * m.area, compressive = m.allowableCompressiveStress * m.area;
  const buckling = Math.PI ** 2 * e.ei / (m.effectiveLengthFactor * e.unsupported) ** 2 / m.bucklingSafetyFactor;
  const utilization = { memberId: e.member.id, utilization: -1, limitType: "strength",
    capacity: force < 0 ? Math.min(compressive, buckling) : tensile };
  for (const { axial, moment, position } of sections) {
    const bending = e.frame ? Math.abs(moment) / m.sectionModulus : 0;
    const stress = axial / m.area;
    const checks = [
      [(stress + bending) / m.allowableTensileStress, bending ? "bending_strength" : "tension_strength"],
      [(bending - stress) / m.allowableCompressiveStress, bending ? "bending_strength" : "compression_strength"],
      [-axial / buckling, "buckling"],
    ];
    for (const [ratio, code] of checks) if (ratio > utilization.utilization) {
      Object.assign(utilization, { utilization: ratio, code, position, limitType: code === "buckling" ? "buckling" : "strength" });
    }
  }
  return { forces, utilization };
}

// Resolve concurrent load paths from left to right. The weakest segment bounds
// the force carried by a continuous path; splitting one bar cannot add credit.
export function archMonitor(design, mission) {
  const [left, right] = mission.supports;
  const nodes = new Map(design.nodes.map((n) => [n.id, n]));
  const edges = [];
  for (const member of design.members) {
    if (!["rib", "truss"].includes(member.type)) continue;
    let a = nodes.get(member.startNodeId),
      b = nodes.get(member.endNodeId);
    if (!a || !b) continue; // The solver reports invalid connectivity during preflight.
    if (a.x > b.x) [a, b] = [b, a];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    if (!dx) continue;
    const length = Math.hypot(dx, dy);
    let fraction = dx / length;
    // Both springings must receive an upward component from a rising rib.
    if (member.type === "rib") {
      if (a.id === left.id) fraction = Math.min(fraction, -dy / length);
      if (b.id === right.id) fraction = Math.min(fraction, dy / length);
    }
    if (fraction > 0) edges.push({ member, a, b, fraction });
  }
  edges.sort((u, v) => u.a.x - v.a.x);
  const metrics = { contributionN: 0, ribN: 0, tieN: 0, thrustN: 0, spreadM: 0 };
  return {
    metrics,
    sample(result) {
      const force = new Map(result.memberForces.map((f) => [f.memberId, f.force]));
      const paths = { rib: new Map([[left.id, Infinity]]), truss: new Map([[left.id, Infinity]]) };
      for (const { member, a, b, fraction } of edges) {
        const path = paths[member.type];
        const usable = force.get(member.id) * fraction * (member.type === "rib" ? -1 : 1);
        const carried = Math.min(path.get(a.id) ?? 0, usable);
        if (carried > (path.get(b.id) ?? 0)) path.set(b.id, carried);
      }
      const rib = paths.rib.get(right.id) ?? 0,
        tie = paths.truss.get(right.id) ?? 0;
      const thrust = Math.max(0, Math.min(result.reactions[left.id].x, -result.reactions[right.id].x));
      metrics.contributionN = Math.max(
        metrics.contributionN,
        Math.min(rib, mission.approval.arch === "tie" ? tie : thrust)
      );
      metrics.ribN = Math.max(metrics.ribN, rib);
      metrics.tieN = Math.max(metrics.tieN, tie);
      metrics.thrustN = Math.max(metrics.thrustN, thrust);
      metrics.spreadM = Math.max(
        metrics.spreadM,
        result.displacements[right.id].x - result.displacements[left.id].x
      );
    },
  };
}

import { findRoadPath } from "./bridge-model.js";
import { GEOMETRY_EPSILON as EPS, memberLength } from "./bridge-geometry.js";

const emptyMetrics = () => ({
  contributionN: 0,
  ribN: 0,
  layoutRibN: 0,
  tieN: 0,
  thrustN: 0,
  spreadM: 0,
  layoutPath: false,
});

// Clip the two straight mesh elements to their common x interval. Their
// vertical separation is linear, so its extrema occur at the two clipped ends.
function relativeToRoad(a, b, roads) {
  let min = Infinity,
    max = -Infinity;
  const height = (p, q, x) => p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x);
  for (const [p, q] of roads) {
    const lo = Math.max(a.x, Math.min(p.x, q.x)),
      hi = Math.min(b.x, Math.max(p.x, q.x));
    if (hi - lo <= EPS) continue;
    for (const x of [lo, hi]) {
      const gap = height(p, q, x) - height(a, b, x); // positive when the rib is above traffic
      min = Math.min(min, gap);
      max = Math.max(max, gap);
    }
  }
  return { min, max };
}

export function archMonitor(design, mission) {
  const nodes = new Map(design.nodes.map((n) => [n.id, n]));
  const route = new Set(findRoadPath(design)?.memberIds);
  const roads = design.members
    .filter((m) => route.has(m.id))
    .map((m) => [nodes.get(m.startNodeId), nodes.get(m.endNodeId)]);
  const bearings = mission.supports.map((bank, i) => {
    const seat = (mission.archSeats ?? mission.legacyArchSeats)?.[i];
    const rock = seat && design.nodes.find((n) => n.restraints?.y && memberLength(n, seat) < EPS);
    return [...(mission.approval.rockSeatsOnly ? [] : [bank]), ...(rock ? [rock] : [])];
  });
  const paths = bearings[0].flatMap((a) =>
    bearings[1].map((b) => monitorPath(design, mission, nodes, roads, a, b)),
  );
  const metrics = emptyMetrics();
  const rank = (m) => (!m.layoutPath ? 0 : m.spreadM > (mission.approval.spreadLimitM ?? Infinity) ? 1 : 2);
  return {
    metrics,
    sample(result) {
      const forces = new Map(result.memberForces.map((f) => [f.memberId, f.force]));
      let best;
      for (const path of paths) {
        path.sample(result, forces);
        const m = path.metrics;
        // Select one bearing pair's complete history. Never mix the load path
        // of one arch with the tie or the spread of another.
        if (
          !best ||
          rank(m) > rank(best) ||
          (rank(m) === rank(best) &&
            (m.contributionN > best.contributionN ||
              (m.contributionN === best.contributionN && m.ribN > best.ribN)))
        )
          best = m;
      }
      if (best) Object.assign(metrics, best);
    },
  };
}

// Resolve continuous compression and tension paths for this pair of bearings.
// Each step is limited by its weakest element in the SAME moving-load sample.
function monitorPath(design, mission, nodes, roads, left, right) {
  const edges = [];
  const layout = mission.approval.deckPosition;
  for (const member of design.members) {
    let a = nodes.get(member.startNodeId),
      b = nodes.get(member.endNodeId);
    if (!a || !b) continue;
    if (a.x > b.x) [a, b] = [b, a];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    if (dx <= EPS || a.x < left.x - EPS || b.x > right.x + EPS) continue;
    const deckTie =
      mission.approval.deckTie &&
      member.type === "road" &&
      Math.abs(a.y - left.y) < EPS &&
      Math.abs(b.y - left.y) < EPS;
    if (!deckTie && !["rib", "truss"].includes(member.type)) continue;
    const length = Math.hypot(dx, dy);
    let fraction = dx / length,
      witness = false,
      allowed = true;
    if (member.type === "rib") {
      if (a.id === left.id) fraction = Math.min(fraction, -dy / length);
      if (b.id === right.id) fraction = Math.min(fraction, dy / length);
      const { min, max } = relativeToRoad(a, b, roads);
      allowed = min < Infinity && (layout !== "above" || max <= EPS);
      witness = layout === "above" ? min < -EPS : !layout || max > EPS;
    }
    if (fraction > 0) edges.push({ member, a: a.id, b: b.id, fraction, witness, allowed });
  }
  edges.sort((u, v) => nodes.get(u.a).x - nodes.get(v.a).x);
  function capacity(forces) {
    const rib = new Map([[left.id, Infinity]]),
      eligible = new Map(rib),
      qualified = new Map(),
      tie = new Map([[left.id, Infinity]]);
    function extend(from, to, a, b, limit) {
      const carried = Math.min(from.get(a) ?? 0, limit);
      if (carried > (to.get(b) ?? 0)) to.set(b, carried);
    }
    for (const { member, a, b, fraction, witness, allowed } of edges) {
      const isRib = member.type === "rib";
      const limit = forces ? forces.get(member.id) * fraction * (isRib ? -1 : 1) : Infinity;
      if (isRib) {
        if (allowed) {
          extend(witness ? eligible : qualified, qualified, a, b, limit);
          extend(eligible, eligible, a, b, limit);
        }
        extend(rib, rib, a, b, limit);
      } else extend(tie, tie, a, b, limit);
    }
    return {
      qualifying: qualified.get(right.id) ?? 0,
      rib: rib.get(right.id) ?? 0,
      tie: tie.get(right.id) ?? 0,
    };
  }
  const metrics = emptyMetrics();
  metrics.layoutPath = capacity().qualifying > 0;
  return {
    metrics,
    sample(result, forces) {
      const { rib, tie, qualifying } = capacity(forces);
      const thrust = Math.max(0, Math.min(result.reactions[left.id].x, -result.reactions[right.id].x));
      metrics.contributionN = Math.max(
        metrics.contributionN,
        Math.min(qualifying, mission.approval.arch === "tie" ? tie : thrust),
      );
      metrics.ribN = Math.max(metrics.ribN, rib);
      metrics.layoutRibN = Math.max(metrics.layoutRibN, qualifying);
      metrics.tieN = Math.max(metrics.tieN, tie);
      metrics.thrustN = Math.max(metrics.thrustN, thrust);
      metrics.spreadM = Math.max(
        metrics.spreadM,
        result.displacements[right.id].x - result.displacements[left.id].x,
      );
    },
  };
}

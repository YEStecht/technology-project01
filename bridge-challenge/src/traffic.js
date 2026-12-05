import { findRoadPath, GRID_SIZE, memberLength } from "./bridge-model.js";
import { prepareBridgeAnalysis } from "./truss-analysis.js";

// Representative total moving mass (including rider/cargo), not a design load.
// Speeds, sprite widths and clear gaps are in m/s and metres, respectively.
function type(id, name, massKg, speed, width, gap, graphic) {
  return Object.freeze({ id, name, massKg, forceN: massKg * 9.81, speed, width, gap, graphic });
}
export const TRAFFIC = Object.freeze([
  type("walker", "보행자", 70, 1.4, 1.9, 0.6, "walker"),
  type("bicycle", "자전거", 90, 3, 2.1, 0.8, "bicycle"),
  type("car", "승용차", 1500, 4.5, 3.2, 1.1, "car"),
  type("bus", "버스", 12000, 3.5, 5.4, 1.4, "bus"),
  type("lightTruck", "소형 트럭", 3500, 4, 3.8, 1.2, "lightTruck"),
  type("heavyTruck", "대형 트럭", 25000, 3, 5.8, 1.5, "heavyTruck"),
]);
export const DEFAULT_TRAFFIC = Object.freeze({ walker: 1, bicycle: 1, car: 2 });
export const MAX_COUNT = 10;
export const EXPERIMENT = Object.freeze({ stepM: 0.1, verticalLimitM: 0.06 });
const EPS = 1e-9;

export function trafficRoute(design) {
  const path = findRoadPath(design); // BFS: fewest segments, then member insertion order.
  if (!path) return null;
  const nodes = new Map(design.nodes.map(n => [n.id, n]));
  const members = new Map(design.members.map(m => [m.id, m]));
  let length = 0;
  const segments = path.memberIds.map((id, i) => {
    const a = nodes.get(path.nodeIds[i]), b = nodes.get(path.nodeIds[i + 1]);
    const start = length;
    length += memberLength(a, b) / GRID_SIZE;
    return { id, a, b, start, end: length, forward: members.get(id).startNodeId === a.id };
  });
  return { segments, length };
}

export function trafficSchedule(route, counts) {
  const trips = [];
  // Fast vehicles enter first. A slower follower cannot close its entry gap.
  for (const item of [...TRAFFIC].sort((a, b) => b.speed - a.speed)) {
    const count = counts[item.id] ?? 0;
    if (!Number.isInteger(count) || count < 0 || count > MAX_COUNT) throw new RangeError("통행 수량을 확인해 주세요.");
    for (let i = 0; i < count; i++) {
      const leader = trips.at(-1);
      const separation = leader ? (leader.item.width + item.width) / 2 + Math.max(leader.item.gap, item.gap) : 0;
      const enter = leader ? leader.enter + separation / leader.item.speed : 0;
      trips.push({ id: item.id + "-" + i, item, enter, exit: enter + route.length / item.speed });
    }
  }
  return trips;
}

export function trafficAt(route, trips, time) {
  const active = [];
  for (const { id, item, enter, exit } of trips) {
    if (time < enter - EPS || time > exit + EPS) continue;
    const distance = Math.min(route.length, Math.max(0, (time - enter) * item.speed));
    const s = route.segments.find(s => distance <= s.end + EPS);
    let t = (distance - s.start) / (s.end - s.start);
    if (Math.abs(distance - s.start) < EPS) t = 0;
    if (Math.abs(distance - s.end) < EPS) t = 1;
    active.push({ id, type: item.id, distance, memberId: s.id, position: s.forward ? t : 1 - t,
      x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t,
      angle: Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x) * 180 / Math.PI, fy: item.forceN });
  }
  return active;
}

function sampleTimes(route, trips, stepM) {
  const events = [0];
  for (const trip of trips) {
    for (const segment of route.segments) {
      const length = segment.end - segment.start;
      // Even subdivisions always include the middle and both ends, even on short members.
      const divisions = 2 * Math.max(1, Math.ceil(length / (2 * stepM)));
      for (let i = 0; i <= divisions; i++) {
        events.push(trip.enter + (segment.start + length * i / divisions) / trip.item.speed);
      }
    }
  }
  events.sort((a, b) => a - b);
  return events.filter((t, i) => !i || t - events[i - 1] > EPS);
}

function checkDeflection(result, limit) {
  let peak = 0;
  for (const { y } of Object.values(result.displacements)) peak = Math.max(peak, Math.abs(y));
  const risks = new Map(result.memberUtilizations.map(r => [r.memberId, r]));
  for (const member of result.memberForces) {
    if (!member.profile) continue;
    const extreme = member.profile.reduce((a, b) => Math.abs(a.y) >= Math.abs(b.y) ? a : b);
    const displacement = Math.abs(extreme.y);
    peak = Math.max(peak, displacement);
    const ratio = displacement / limit;
    result.maxUtilization = Math.max(result.maxUtilization, ratio);
    risks.get(member.memberId).deflectionRatio = ratio;
    if (ratio <= 1) continue;
    result.passed = false;
    result.failureDetails.push({ code: "deflection", memberId: member.memberId, utilization: ratio, position: extreme.position });
    if (!result.riskMemberIds.includes(member.memberId)) result.riskMemberIds.push(member.memberId);
  }
  return peak;
}

export function createExperiment(design, counts = DEFAULT_TRAFFIC, { stepM = EXPERIMENT.stepM,
  verticalLimitM = EXPERIMENT.verticalLimitM, onSample } = {}) {
  if (![stepM, verticalLimitM].every(n => Number.isFinite(n) && n > 0)) throw new RangeError("실험 설정을 확인해 주세요.");
  const invalid = (code, cause) => ({ error: { passed: false, analysisStatus: "invalid",
    failureDetails: [{ code }], failureReasons: [cause] } });
  const route = trafficRoute(design);
  if (!route) return invalid("road_disconnected", "도로가 연결되지 않았어요.");
  const trips = trafficSchedule(route, counts);
  if (!trips.length) return invalid("empty_traffic", "통행 대상을 추가해 주세요.");
  const analyze = prepareBridgeAnalysis(design);
  const preflight = analyze({ loads: [] });
  if (!preflight.passed) return { error: preflight };
  const times = sampleTimes(route, trips, stepM);
  const duration = times.at(-1);
  let index = 0, frame, worst, maxDeflection = 0, maxStructuralUse = 0, done = false;
  return {
    duration, total: trips.length,
    // Every playback mode consumes this same ordered sequence and stops at first failure.
    advance(until) {
      while (!done && times[index] <= until + EPS) {
        const time = times[index++];
        const active = trafficAt(route, trips, time);
        const loads = active.map(({ memberId, position, fy }) => ({ memberId, position, fy }));
        const result = analyze({ loads, profile: true });
        maxStructuralUse = Math.max(maxStructuralUse, result.maxUtilization ?? 0);
        const deflection = checkDeflection(result, verticalLimitM);
        frame = { time, active, result, arrived: trips.filter(trip => trip.exit <= time + EPS).length };
        if (result.analysisStatus === "completed") onSample?.(result);
        if (!worst || result.maxUtilization > worst.result.maxUtilization) worst = frame;
        maxDeflection = Math.max(maxDeflection, deflection);
        done = !result.passed || index === times.length;
      }
      return { frame, done, maxDeflection, maxStructuralUse, maxRisk: worst?.result.maxUtilization ?? 0,
        worst: done ? worst : undefined, samples: index, total: trips.length };
    },
  };
}

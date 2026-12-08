import { addArch, addDesignMember, GRID_SIZE, nodeRestraints } from "./bridge-model.js";
import { GEOMETRY_EPSILON as EPS, memberLength, segmentIntersection } from "./bridge-geometry.js";
import { memberSegments } from "./editor-geometry.js";

export const connectionNames = { post: "자동 수직 받침재", hanger: "자동 행어봉", tie: "자동 타이" };

// Only newly drawn arches opt in. Loading an old hand-connected arch is lossless.
export function drawConnectedArch(design, a, b, y) {
  const result = addArch(design, a, b, y);
  if (result.ok) {
    const oldGroups = new Set(design.members.map((m) => m.archId));
    for (const m of result.design.members) {
      if (m.archId && !oldGroups.has(m.archId)) m.autoConnect = true;
    }
  }
  return result;
}

function heightAt({ a, b }, x) {
  if (x < Math.min(a.x, b.x) - EPS || x > Math.max(a.x, b.x) + EPS || a.x === b.x) return undefined;
  return a.y + ((x - a.x) * (b.y - a.y)) / (b.x - a.x);
}

// Existing axial members and girders already occupy their interval. Only fill
// uncovered lengths, including when a horizontal roadway acts as the tie.
function fillLink(design, a, b, role) {
  const length = memberLength(a, b);
  if (length < EPS) return { ok: true, design };
  const project = (p) => ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (length * length);
  const point = (t) => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
  const covered = [];
  for (const s of memberSegments(design)) {
    if (segmentIntersection(a, b, s.a, s.b).overlap) {
      const p = project(s.a),
        q = project(s.b);
      covered.push([Math.max(0, Math.min(p, q)), Math.min(1, Math.max(p, q))]);
    }
  }
  covered.sort((s, t) => s[0] - t[0]);
  let cursor = 0;
  for (const [start, end] of [...covered, [1, 1]]) {
    if ((start - cursor) * length > EPS) {
      const result = addDesignMember(design, point(cursor), point(start), {
        type: "truss",
        autoRole: role,
        snap: false,
        maxTrussLength: Math.max(length, 1),
      });
      if (!result.ok) return result;
      design = result.design;
    }
    cursor = Math.max(cursor, end);
  }
  return { ok: true, design };
}

// Store the editable source alongside its derived mesh. Rebuilding from source
// removes obsolete cuts and links without deleting a student's existing members.
export function editConnectedDesign(current, edit, mission) {
  const result = edit(current.editSource ?? current);
  if (!result.ok) return result;
  const source = result.design;
  const ribs = memberSegments(source).filter((s) => s.member.autoConnect);
  if (!ribs.length) return result;
  let design = structuredClone(source);
  for (const m of design.members) m.editId = m.id;
  const roads = memberSegments(source).filter((s) => s.member.type === "road");
  const groups = new Map();
  for (const s of ribs) {
    if (!groups.has(s.member.archId)) groups.set(s.member.archId, []);
    groups.get(s.member.archId).push(s);
  }
  for (const segments of groups.values()) {
    const points = segments.flatMap((s) => [s.a, s.b]).sort((a, b) => a.x - b.x);
    const left = points[0],
      right = points.at(-1);
    const requiredEnds = mission?.archOnRoadSupports ? mission.supports : mission?.approval.rockSeatsOnly && mission.archSeats;
    if (requiredEnds &&
        !requiredEnds.every((p, i) => memberLength(p, [left, right][i]) < EPS) &&
        !current.members.some(m => m.archId === segments[0].member.archId)) {
      return {ok:false, code:"arch_seats", message:mission.archOnRoadSupports ? "도로 양끝의 받침을 이으세요." : "도로 아래 표시된 두 암반 교대를 이으세요."};
    }
    const bearings = [left, right].map((p) => design.nodes.find((n) => n.id === p.id));
    for (const n of bearings) {
      const seat = (mission?.archSeats ?? mission?.legacyArchSeats)?.find(p => memberLength(p, n) < EPS);
      if (seat) n.restraints = {...(seat.restraints ?? { x: true, y: true })};
    }
    const width = right.x - left.x;
    const intervals = 2 * Math.ceil(width / (4 * GRID_SIZE));
    let meetsRoad = false;
    for (let i = 0; i <= intervals; i++) {
      const x = left.x + (width * i) / intervals;
      const rib = segments.map((s) => heightAt(s, x)).find(Number.isFinite);
      const decks = roads.map((s) => heightAt(s, x)).filter(Number.isFinite);
      if (!decks.length || !Number.isFinite(rib)) continue;
      meetsRoad = true;
      const [deck] = decks.sort((a, b) => Math.abs(a - rib) - Math.abs(b - rib) || a - b);
      const link = fillLink(design, { x, y: rib }, { x, y: deck }, rib < deck ? "hanger" : "post");
      if (!link.ok) return link;
      design = link.design;
    }
    const ends = bearings.map(nodeRestraints);
    const rises = points.some((p) => p.y < heightAt({ a: left, b: right }, p.x) - EPS);
    if (rises && meetsRoad && ends.every((r) => r.y) && ends.some((r) => !r.x)) {
      const tie = fillLink(design, left, right, "tie");
      if (!tie.ok) return tie;
      design = tie.design;
    }
  }
  design.editSource = source;
  return { ok: true, design };
}

import { memberLength, memberType, nodeRestraints } from "./bridge-model.js";
import { displaced, EXAGGERATION } from "./traffic-display.js";
import { GRID_SIZE } from "./bridge-model.js";

export const STRUCTURAL_FRACTURE_CODES = new Set([
  "tension_strength",
  "compression_strength",
  "buckling",
  "bending_strength",
]);

export const DEFORM_TIMING = Object.freeze({
  riskS: 0.35,
  deformS: 0.6,
  bounceS: 0.2,
  settleS: 2.0 / 3,
  get totalS() {
    return this.riskS + this.deformS + this.bounceS + this.settleS;
  },
});

export const COLLAPSE_TIMING = Object.freeze({
  riskS: 0.35,
  fallS: 1.55,
  settleS: 1.85 / 3,
  get totalS() {
    return this.riskS + this.fallS + this.settleS;
  },
});

function deformWithBounce(elapsedS) {
  const t = Math.max(0, elapsedS - DEFORM_TIMING.riskS);
  if (t <= 0) return { phase: "risk", factor: 0, ratio: 0 };
  if (t < DEFORM_TIMING.deformS) {
    const r = t / DEFORM_TIMING.deformS;
    const ease = 1 - Math.pow(1 - r, 3);
    return { phase: "deforming", factor: ease, ratio: r };
  }
  const bt = t - DEFORM_TIMING.deformS;
  if (bt < DEFORM_TIMING.bounceS) {
    const br = bt / DEFORM_TIMING.bounceS;
    const bounce = 1 - 0.08 * Math.sin(Math.PI * br);
    return { phase: "bounce", factor: bounce, ratio: 1 };
  }
  return { phase: "settled", factor: 1, ratio: 1 };
}

export function hasDeflectionOnlyFailure(result) {
  if (!result || result.passed !== false || result.analysisStatus !== "completed") return false;
  if (hasStructuralFailure(result)) return false;
  return (result.failureDetails ?? []).some((d) => d.code === "deflection");
}

const TARGET_DEFLECTION_VISUAL_PX = 24;

function sampleCurvePoint(origA, origB, nodePosA, nodePosB, scaledProfile, pos) {
  const clamped = Math.max(0, Math.min(1, pos));
  if (scaledProfile?.length) {
    let prev = scaledProfile[0];
    let next = scaledProfile[scaledProfile.length - 1];
    for (let i = 0; i < scaledProfile.length - 1; i++) {
      const a = scaledProfile[i], b = scaledProfile[i + 1];
      if ((clamped >= a.position && clamped <= b.position) || (clamped <= a.position && clamped >= b.position)) {
        prev = a;
        next = b;
        break;
      }
    }
    const span = next.position - prev.position;
    const u = Math.abs(span) > 1e-9 ? (clamped - prev.position) / span : 0;
    const mx = (prev.x ?? 0) + ((next.x ?? 0) - (prev.x ?? 0)) * u;
    const my = (prev.y ?? 0) + ((next.y ?? 0) - (prev.y ?? 0)) * u;
    return {
      x: origA.x + (origB.x - origA.x) * clamped + mx * GRID_SIZE * EXAGGERATION,
      y: origA.y + (origB.y - origA.y) * clamped + my * GRID_SIZE * EXAGGERATION,
    };
  }
  return {
    x: nodePosA.x + (nodePosB.x - nodePosA.x) * clamped,
    y: nodePosA.y + (nodePosB.y - nodePosA.y) * clamped,
  };
}

function trafficOnDeformedRoad(v, member, origNodes, nodePositions, scaledProfile, factor) {
  if (!member || factor <= 0) return { ...v, falling: false };
  const origA = origNodes.get(member.startNodeId);
  const origB = origNodes.get(member.endNodeId);
  const nodePosA = nodePositions.get(member.startNodeId);
  const nodePosB = nodePositions.get(member.endNodeId);
  if (!origA || !origB || !nodePosA || !nodePosB) return { ...v, falling: false };

  const pos = v.position ?? 0.5;
  const sample = (p) => sampleCurvePoint(origA, origB, nodePosA, nodePosB, scaledProfile, p);
  let p1 = sample(pos - 0.08);
  let p2 = sample(pos + 0.08);
  if (p2.x < p1.x) [p1, p2] = [p2, p1];
  const slopeRad = Math.atan2(p2.y - p1.y, Math.max(1e-6, p2.x - p1.x));
  const slopeDeg = (slopeRad * 180) / Math.PI;

  if (Math.abs(slopeDeg) < 2.5) {
    const here = sample(pos);
    return { ...v, overrideX: here.x, overrideY: here.y, falling: false };
  }

  const slideDirX = Math.sign(Math.sin(slopeRad));
  const memberDirX = Math.sign(origB.x - origA.x) || 1;
  const maxSlide = v.type === "walker" ? 0.14 : v.type === "bicycle" ? 0.18 : 0.1;
  const slideAmount = Math.min(maxSlide, Math.abs(Math.sin(slopeRad)) * 0.45) * factor;
  const slidPos = Math.max(0.05, Math.min(0.95, pos + slideDirX * memberDirX * slideAmount));
  const slid = sample(slidPos);

  const tiltDeg = v.type === "walker"
    ? slideDirX * 68 * Math.min(1, factor * 1.15)
    : v.type === "bicycle"
      ? slideDirX * 52 * Math.min(1, factor * 1.1)
      : 0;

  return {
    ...v,
    overrideX: slid.x,
    overrideY: slid.y,
    angle: slopeDeg + tiltDeg,
    falling: true,
  };
}

export function computeDeflectionSnapshot(design, result, activeTraffic = [], elapsedS = 0) {
  const { phase, factor } = deformWithBounce(elapsedS);
  const baseMotion = result?.displacements ?? {};
  let peakM = 0;
  for (const m of Object.values(baseMotion)) {
    peakM = Math.max(peakM, Math.hypot(m?.x ?? 0, m?.y ?? 0));
  }
  for (const f of result?.memberForces ?? []) {
    for (const p of f.profile ?? []) {
      peakM = Math.max(peakM, Math.hypot(p?.x ?? 0, p?.y ?? 0));
    }
  }
  const rawPx = peakM * GRID_SIZE * EXAGGERATION;
  const visualBoost = rawPx > 0 ? Math.max(1, Math.min(200, TARGET_DEFLECTION_VISUAL_PX / rawPx)) : 1;
  const scale = GRID_SIZE * EXAGGERATION * visualBoost * factor;
  const origNodes = new Map(design.nodes.map((n) => [n.id, n]));
  const nodePositions = new Map();
  for (const node of design.nodes) {
    const m = baseMotion[node.id];
    nodePositions.set(node.id, {
      x: node.x + (m?.x ?? 0) * scale,
      y: node.y + (m?.y ?? 0) * scale,
    });
  }
  const scaledForces = (result?.memberForces ?? []).map((f) =>
    f.profile
      ? {
          ...f,
          profile: f.profile.map((p) => ({
            ...p,
            x: (p.x ?? 0) * visualBoost * factor,
            y: (p.y ?? 0) * visualBoost * factor,
          })),
        }
      : f
  );
  const membersById = new Map(design.members.map((m) => [m.id, m]));
  const profilesById = new Map(scaledForces.map((f) => [f.memberId, f.profile]));
  const traffic = activeTraffic.map((v) =>
    trafficOnDeformedRoad(v, membersById.get(v.memberId), origNodes, nodePositions, profilesById.get(v.memberId), factor)
  );
  return {
    phase,
    ease: factor,
    visualBoost,
    exaggerated: visualBoost > 1.05,
    nodePositions,
    memberShapes: new Map(),
    scaledForces,
    traffic,
    done: elapsedS >= DEFORM_TIMING.totalS,
  };
}

export function hasUnstableFailure(result) {
  if (!result || result.passed !== false) return false;
  return result.analysisStatus === "unstable" || (result.failureDetails ?? []).some((d) => d.code === "unstable");
}

export function analyzeUnstableState(design, result) {
  if (!hasUnstableFailure(result)) return null;
  const nodes = new Map(design.nodes.map((n) => [n.id, n]));
  const anchorIds = new Set(design.nodes.filter((n) => n.fixed || nodeRestraints(n).y).map((n) => n.id));
  for (const pier of design.piers ?? []) {
    anchorIds.add(pier.topNodeId);
  }
  const adjacency = new Map(design.nodes.map((n) => [n.id, []]));
  for (const member of design.members) {
    adjacency.get(member.startNodeId)?.push(member.endNodeId);
    adjacency.get(member.endNodeId)?.push(member.startNodeId);
  }
  const nodeGroup = new Map();
  const components = [];
  for (const node of design.nodes) {
    if (nodeGroup.has(node.id)) continue;
    const queue = [node.id];
    nodeGroup.set(node.id, components.length);
    const groupNodes = [];
    const groupAnchors = [];
    while (queue.length) {
      const id = queue.shift();
      groupNodes.push(id);
      if (anchorIds.has(id)) groupAnchors.push(id);
      for (const nextId of adjacency.get(id) ?? []) {
        if (nodeGroup.has(nextId)) continue;
        nodeGroup.set(nextId, components.length);
        queue.push(nextId);
      }
    }
    const coords = groupNodes.map((id) => nodes.get(id)).filter(Boolean);
    const avgX = coords.reduce((sum, p) => sum + p.x, 0) / Math.max(1, coords.length);
    const maxY = Math.max(...coords.map((p) => p.y), 0);
    let mode = "sway_sag";
    let pivot = null;
    let targetAngle = 0;
    if (groupAnchors.length === 0) {
      mode = "fall";
    } else if (groupAnchors.length === 1) {
      pivot = nodes.get(groupAnchors[0]);
      const maxSpan = Math.max(...coords.map((p) => Math.hypot(p.x - pivot.x, p.y - pivot.y)), 0);
      if (maxSpan > 1) {
        mode = "hinge";
        targetAngle = (avgX >= pivot.x ? 1 : -1) * 0.28;
      }
    }
    components.push({ index: components.length, mode, nodeIds: groupNodes, anchorIds: groupAnchors, pivot, targetAngle, avgX, maxY });
  }
  return { anchorIds, components };
}

export function computeUnstableSnapshot(unstable, design, elapsedS = 0, waterFloorY = 460) {
  const groundAtX = (x) => (typeof waterFloorY === "function" ? waterFloorY(x) : waterFloorY);
  const nodePositions = new Map();
  for (const node of design.nodes) {
    nodePositions.set(node.id, { x: node.x, y: node.y });
  }
  const { phase, factor, ratio } = deformWithBounce(elapsedS);
  const t = Math.max(0, elapsedS - DEFORM_TIMING.riskS);
  const sway = phase === "deforming" ? Math.sin(ratio * Math.PI * 3) * 14 * (1 - ratio * 0.4) : 0;

  if (t > 0) {
    const nodes = new Map(design.nodes.map((n) => [n.id, n]));
    for (const comp of unstable.components) {
      if (comp.mode === "fall") {
        const maxDrop = Math.max(0, Math.min(...comp.nodeIds.map((id) => { const p = nodes.get(id); return groundAtX(p.x) - 6 - p.y; })));
        const dy = Math.min(maxDrop, 0.5 * GRAVITY_PX * 1.4 * t * t);
        for (const id of comp.nodeIds) {
          const p = nodes.get(id);
          nodePositions.set(id, { x: p.x, y: p.y + dy });
        }
      } else if (comp.mode === "hinge" && comp.pivot) {
        let angle = comp.targetAngle * 1.4 * factor;
        const maxDropAllowed = Math.max(24, groundAtX(comp.avgX) - 6 - comp.maxY);
        const maxProbe = comp.nodeIds.reduce((best, id) => {
          const p = nodes.get(id);
          return Math.max(best, rotatePoint(p, comp.pivot, angle).y - p.y);
        }, 0);
        if (maxProbe > maxDropAllowed && maxProbe > 0) angle *= maxDropAllowed / maxProbe;
        for (const id of comp.nodeIds) {
          nodePositions.set(id, rotatePoint(nodes.get(id), comp.pivot, angle));
        }
      } else {
        const xs = comp.nodeIds.map((id) => nodes.get(id)?.x ?? comp.avgX);
        const minX = Math.min(...xs), span = Math.max(1, Math.max(...xs) - minX);
        for (const id of comp.nodeIds) {
          const p = nodes.get(id);
          if (unstable.anchorIds.has(id)) continue;
          const u = (p.x - minX) / span;
          const archWeight = 0.7 + 0.55 * Math.sin(Math.PI * Math.min(1, Math.max(0, u)));
          const skew = (u - 0.5) * 22;
          const maxDrop = Math.max(0, groundAtX(p.x) - 6 - p.y);
          const sag = Math.min(maxDrop, (84 * archWeight + skew) * factor);
          const lateral = (sway + (u - 0.5) * -14 * factor);
          nodePositions.set(id, { x: p.x + lateral, y: p.y + sag });
        }
      }
    }
  }

  return {
    phase,
    educational: true,
    nodePositions,
    memberShapes: new Map(),
    traffic: [],
    done: elapsedS >= DEFORM_TIMING.totalS,
  };
}

const GRAVITY_PX = 240;

export function hasStructuralFailure(result) {
  if (!result || result.passed !== false || result.analysisStatus !== "completed") return false;
  return (result.failureDetails ?? []).some(
    (detail) => STRUCTURAL_FRACTURE_CODES.has(detail.code) && (detail.utilization ?? 0) > 1
  );
}

function rotatePoint(point, pivot, angleRad) {
  if (!angleRad) return { x: point.x, y: point.y };
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const dx = point.x - pivot.x;
  const dy = point.y - pivot.y;
  return {
    x: pivot.x + dx * cos - dy * sin,
    y: pivot.y + dx * sin + dy * cos,
  };
}

export function analyzeCollapseState(design, result) {
  if (!hasStructuralFailure(result)) return null;

  const brokenMembers = new Map();
  for (const detail of result.failureDetails ?? []) {
    if (!STRUCTURAL_FRACTURE_CODES.has(detail.code) || (detail.utilization ?? 0) <= 1) continue;
    const prev = brokenMembers.get(detail.memberId);
    if (!prev || detail.utilization > prev.utilization) {
      brokenMembers.set(detail.memberId, {
        code: detail.code,
        utilization: detail.utilization,
      });
    }
  }
  if (!brokenMembers.size) return null;

  const nodes = new Map(design.nodes.map((n) => [n.id, n]));
  const anchorIds = new Set(design.nodes.filter((n) => n.fixed || nodeRestraints(n).y).map((n) => n.id));
  for (const pier of design.piers ?? []) {
    anchorIds.add(pier.topNodeId);
  }

  const adjacency = new Map(design.nodes.map((n) => [n.id, []]));
  for (const member of design.members) {
    if (brokenMembers.has(member.id)) continue;
    adjacency.get(member.startNodeId)?.push(member.endNodeId);
    adjacency.get(member.endNodeId)?.push(member.startNodeId);
  }

  const nodeGroup = new Map();
  const components = [];
  for (const node of design.nodes) {
    if (nodeGroup.has(node.id)) continue;
    const queue = [node.id];
    nodeGroup.set(node.id, components.length);
    const groupNodes = [];
    const groupAnchors = [];
    while (queue.length) {
      const id = queue.shift();
      groupNodes.push(id);
      if (anchorIds.has(id)) groupAnchors.push(id);
      for (const nextId of adjacency.get(id) ?? []) {
        if (nodeGroup.has(nextId)) continue;
        nodeGroup.set(nextId, components.length);
        queue.push(nextId);
      }
    }
    let mode = "stable";
    let pivot = null;
    let targetAngle = 0;
    let fallSpin = 0;
    const coords = groupNodes.map((id) => nodes.get(id)).filter(Boolean);
    const avgX = coords.reduce((sum, p) => sum + p.x, 0) / Math.max(1, coords.length);
    const maxY = Math.max(...coords.map((p) => p.y), 0);

    if (groupAnchors.length === 0) {
      mode = "fall";
      // Gentle tilt toward the side of the first broken adjacent member if asymmetric.
      const brokenAdj = design.members.find(
        (m) => brokenMembers.has(m.id) && (groupNodes.includes(m.startNodeId) || groupNodes.includes(m.endNodeId))
      );
      const brokenNode = brokenAdj
        ? nodes.get(groupNodes.includes(brokenAdj.startNodeId) ? brokenAdj.endNodeId : brokenAdj.startNodeId)
        : null;
      const dir = brokenNode ? Math.sign(brokenNode.x - avgX) || 1 : 1;
      fallSpin = dir * 0.18;
    }

    components.push({
      index: components.length,
      mode,
      nodeIds: groupNodes,
      anchorIds: groupAnchors,
      pivot,
      targetAngle,
      fallSpin,
      avgX,
      maxY,
    });
  }

  return {
    brokenMembers,
    nodeGroup,
    components,
  };
}

export function computeCollapseSnapshot(collapse, design, result, activeTraffic = [], elapsedS = 0, ground = () => 460) {
  const groundAtX = typeof ground === "function" ? ground : () => ground;
  const baseMotion = result?.displacements ?? {};
  const nodePositions = new Map();
  const basePositions = new Map();
  for (const node of design.nodes) {
    const base = displaced(node, baseMotion[node.id]);
    basePositions.set(node.id, base);
    nodePositions.set(node.id, { ...base });
  }

  const t = Math.max(0, elapsedS - COLLAPSE_TIMING.riskS);
  const fallProgress = Math.min(1, t / COLLAPSE_TIMING.fallS);
  const fractureProgress = t <= 0 ? 0 : Math.min(1, t / 0.45);
  const hingeEase = 1 - Math.pow(1 - Math.min(1, t / 1.35), 2);

  const componentAngles = new Map();
  for (const comp of collapse.components) {
    if (comp.mode === "stable") {
      componentAngles.set(comp.index, 0);
      continue;
    }
    if (comp.mode === "fall") {
      const maxDrop = Math.max(0, Math.min(...comp.nodeIds.map(id => { const p = basePositions.get(id); return groundAtX(p.x) - p.y; })));
      const rawDy = 0.5 * GRAVITY_PX * t * t;
      const dy = Math.min(maxDrop, rawDy);
      const dropRatio = maxDrop > 0 ? dy / maxDrop : 1;
      const spin = 0;
      const center = { x: comp.avgX, y: comp.maxY - 20 };
      componentAngles.set(comp.index, spin);
      for (const id of comp.nodeIds) {
        const rotated = rotatePoint(basePositions.get(id), center, spin);
        nodePositions.set(id, { x: rotated.x, y: rotated.y + dy });
      }
    }
  }

  const memberShapes = new Map();
  for (const member of design.members) {
    const broken = collapse.brokenMembers.get(member.id);
    if (!broken || t <= 0) continue;
    const a = nodePositions.get(member.startNodeId);
    const b = nodePositions.get(member.endNodeId);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.max(1, memberLength(a, b));
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    const type = memberType(member);

    if (broken.code === "tension_strength") {
      if (type === "cable") {
        // Cable snaps near lower anchor or midspan and drapes slackly downward.
        const split = 0.42 - 0.08 * fractureProgress;
        const drop = 16 + 28 * fractureProgress;
        const p1 = { x: a.x + dx * split, y: a.y + dy * split + drop * 0.6 };
        const p2 = { x: a.x + dx * (1 - split), y: a.y + dy * (1 - split) + drop };
        memberShapes.set(member.id, {
          shape: `M${a.x} ${a.y}Q${(a.x + p1.x) / 2} ${(a.y + p1.y) / 2 + drop * 0.35} ${p1.x} ${p1.y}M${p2.x} ${p2.y}L${b.x} ${b.y}`,
          brokenCode: broken.code,
          recoil: fractureProgress > 0 && fractureProgress < 0.7,
        });
      } else {
        const half = 0.43 - 0.09 * fractureProgress;
        const sag = 6 * fractureProgress;
        memberShapes.set(member.id, {
          shape: `M${a.x} ${a.y}L${a.x + dx * half} ${a.y + dy * half + sag}M${a.x + dx * (1 - half)} ${a.y + dy * (1 - half) + sag}L${b.x} ${b.y}`,
          brokenCode: broken.code,
          recoil: false,
        });
      }
    } else if (broken.code === "compression_strength" || broken.code === "buckling") {
      const bow = 14 + 18 * fractureProgress;
      const nx = -dy / len;
      const ny = dx / len;
      memberShapes.set(member.id, {
        shape: `M${a.x} ${a.y}Q${cx + nx * bow} ${cy + ny * bow} ${b.x} ${b.y}`,
        brokenCode: broken.code,
        recoil: false,
      });
    } else if (broken.code === "bending_strength") {
      const kink = 12 + 20 * fractureProgress;
      memberShapes.set(member.id, {
        shape: `M${a.x} ${a.y}L${cx} ${cy + kink}L${b.x} ${b.y}`,
        brokenCode: broken.code,
        recoil: false,
      });
    }
  }

  // Update traffic positions bound to their supporting road segment.
  const membersById = new Map(design.members.map((m) => [m.id, m]));
  const forcesById = new Map((result?.memberForces ?? []).map((f) => [f.memberId, f]));
  const traffic = activeTraffic.map((v) => {
    const member = membersById.get(v.memberId);
    if (!member) return { ...v, falling: false };
    const gStart = collapse.nodeGroup.get(member.startNodeId);
    const gEnd = collapse.nodeGroup.get(member.endNodeId);
    const cStart = collapse.components[gStart];
    const cEnd = collapse.components[gEnd];
    const brokenRoad = collapse.brokenMembers.has(member.id);
    const unstableSupport =
      brokenRoad ||
      cStart?.mode !== "stable" ||
      cEnd?.mode !== "stable";

    if (!unstableSupport || t <= 0) {
      return { ...v, falling: false };
    }

    const pA = nodePositions.get(member.startNodeId);
    const pB = nodePositions.get(member.endNodeId);
    const bA = basePositions.get(member.startNodeId);
    const bB = basePositions.get(member.endNodeId);
    const pos = v.position ?? 0.5;
    const x = pA.x + (pB.x - pA.x) * pos;
    let y = pA.y + (pB.y - pA.y) * pos;
    const baseX = bA.x + (bB.x - bA.x) * pos;
    const baseY = bA.y + (bB.y - bA.y) * pos;

    // Add local road sag if the road itself fractured in bending/tension.
    const roadBroken = collapse.brokenMembers.get(member.id);
    if (roadBroken?.code === "bending_strength") {
      const kink = (12 + 20 * fractureProgress) * (1 - 2 * Math.abs(pos - 0.5));
      y += kink;
    }

    // Blend elastic profile displacement smoothly into the falling motion.
    const profileMotion = forcesById.get(v.memberId)?.profile?.find((p) => p.position === pos);
    const profileDy = (profileMotion ? (profileMotion.y ?? 0) * GRID_SIZE * EXAGGERATION : 0) * Math.max(0, 1 - t / 0.25);
    const clampedY = Math.min(groundAtX(x), y + profileDy);
    const segAngle = Math.atan2(pB.y - pA.y, pB.x - pA.x) * (180 / Math.PI);
    const baseAngle = Math.atan2(bB.y - bA.y, bB.x - bA.x) * (180 / Math.PI);
    const deltaAngle = segAngle - baseAngle;
    const tiltDir = Math.sign(deltaAngle) || 1;
    const extraTilt = v.type === "walker"
      ? tiltDir * 64 * Math.min(1, fallProgress * 1.4)
      : v.type === "bicycle"
        ? tiltDir * 48 * Math.min(1, fallProgress * 1.4)
        : 0;

    return {
      ...v,
      overrideX: Number.isFinite(x) ? x : baseX,
      overrideY: Number.isFinite(clampedY) ? clampedY : baseY + profileDy,
      angle: v.angle + deltaAngle + extraTilt,
      falling: true,
    };
  });

  return {
    phase: t <= 0 ? "risk" : fallProgress < 1 ? "collapse" : "settled",
    nodePositions,
    memberShapes,
    traffic,
    done: elapsedS >= COLLAPSE_TIMING.totalS,
  };
}

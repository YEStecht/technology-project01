import { rankingPreflight } from './ranking-preflight.js';
import { terrainProblem } from '../src/mission-design.js';
import { MISSIONS } from '../src/missions.js';
// Additional rejection checks, NOT canonical reconstruction of editor operations.
export function rankingGeometry(design, missionId) {
  const mission = MISSIONS.find(m => m.id === missionId && !m.inDevelopment);
  if (!mission || !rankingPreflight(design)) return false;
  const nodes = new Map(design.nodes.map(n => [n.id,n]));
  const pairs = new Set();
  for (const m of design.members) {
    if (!['road','truss','rib','tower','cable'].includes(m.type)) return false;
    const a=nodes.get(m.startNodeId), b=nodes.get(m.endNodeId);
    const length=Math.hypot(a.x-b.x,a.y-b.y);
    if (length<1e-6) return false;
    const pair=[m.type,...[a.id,b.id].sort()].join(':');
    if (pairs.has(pair)) return false;
    pairs.add(pair);
    if (m.unsupportedLength !== undefined && (!Number.isFinite(m.unsupportedLength) || m.unsupportedLength < length-1e-5)) return false;
    if (m.curveLengthFactor !== undefined && (m.type!=='rib' || !m.archId || !Number.isFinite(m.curveLengthFactor) || m.curveLengthFactor<1)) return false;
    if (m.archId !== undefined && m.type!=='rib') return false;
    if (m.towerBaseId !== undefined && (m.type!=='tower' || !nodes.has(m.towerBaseId))) return false;
  }
  const tops=new Set();
  for(const p of design.piers){
    if(tops.has(p.topNodeId) || !Number.isFinite(p.height) || Math.abs(p.height-(p.ground.y-nodes.get(p.topNodeId).y))>1e-5) return false;
    tops.add(p.topNodeId);
  }
  return !terrainProblem(design,mission);
}

import { isDeepStrictEqual } from 'node:util';
import { rankingPreflight } from './ranking-preflight.js';
import { terrainProblem } from '../src/mission-design.js';
import { MISSIONS } from '../src/missions.js';
import { lockedDesignTool } from '../src/construction-tools.js';
import { editConnectedDesign } from '../src/arch-connections.js';
import { curveLength, curvePoints } from '../src/arch-curve.js';
import { GRID_SIZE, MAX_MEMBER_LENGTH, connectedNodeIds } from '../src/bridge-model.js';
import { GEOMETRY_EPSILON as EPS, memberLength, interiorPosition, segmentIntersection } from '../src/bridge-geometry.js';

const only = (obj, fields) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).every(k => fields.includes(k));
const near = (a,b) => Number.isFinite(a) && Math.abs(a-b)<EPS;
const id = value => typeof value==='string' && /^[\w-]{1,80}$/.test(value);

// Recover the original parabola from its endpoints and midpoint. Intersections
// may split chords, but cannot change their path, unbraced length or price.
function validArch(edges, mission) {
  edges.sort((s,t)=>s.a.x-t.a.x);
  const left=edges[0].a, right=edges.at(-1).b;
  if (edges.some(({a,b},i)=>a.x>=b.x || (i && edges[i-1].b!==a))) return false;
  const matches = seats => seats?.every((p,i)=>memberLength(p,[left,right][i])<EPS);
  if (mission.archOnRoadSupports && !matches(mission.supports) && !matches(mission.legacyArchSeats)) return false;
  if (mission.approval.rockSeatsOnly && !matches(mission.archSeats)) return false;
  const middle=edges.find(({a})=>near(a.x,(left.x+right.x)/2))?.a;
  if (!middle || middle.y>=(left.y+right.y)/2-EPS) return false;
  const points=curvePoints(left,right,middle.y);
  const length=curveLength(left,right,middle.y);
  let index=0, chords=0;
  for (const [i,end] of points.slice(1).entries()) {
    const start=points[i];
    chords+=memberLength(start,end);
    while (index<edges.length && interiorPosition(start,end,edges[index].b)!==null) index++;
    if (!edges[index] || memberLength(edges[index++].b,end)>EPS) return false;
  }
  return index===edges.length && edges.every(({m})=>near(m.unsupportedLength,length) && near(m.curveLengthFactor,length/chords));
}

function mesh(design, mission, derived) {
  const {nodes,members,piers}=design;
  if (!only(design,derived ? ['nodes','members','piers','editSource'] : ['nodes','members','piers']) ||
      lockedDesignTool(design,mission.order,mission)) return false;
  const byId=new Map(nodes.map(n=>[n.id,n]));
  for (const n of nodes) {
    if (!only(n,['id','x','y','fixed','restraints']) ||
        n.fixed!==mission.supports.some(s=>s.id===n.id) ||
        nodes.some(p=>p!==n && memberLength(p,n)<EPS)) return false;
    if (n.restraints!==undefined && (!only(n.restraints,['x','y','rotation']) ||
        Object.values(n.restraints).some(v=>typeof v!=='boolean'))) return false;
  }
  const tops=new Set();
  for (const p of piers) {
    if (!only(p,['id','topNodeId','ground','height']) || !only(p.ground,['x','y']) ||
        tops.has(p.topNodeId) || !near(p.height,p.ground.y-byId.get(p.topNodeId).y)) return false;
    tops.add(p.topNodeId);
  }
  const segments=[], arches=new Map(), towers=new Map(), strokes=new Map();
  for (const m of members) {
    const a=byId.get(m.startNodeId), b=byId.get(m.endNodeId);
    const length=memberLength(a,b);
    const fields=['id','startNodeId','endNodeId','type'];
    if (derived) fields.push('editId','autoRole');
    if (m.type!=='cable') {
      fields.push('sourceMemberId','unsupportedLength');
      if (!id(m.sourceMemberId) || !Number.isFinite(m.unsupportedLength) || m.unsupportedLength<length-EPS) return false;
      if (nodes.some(n=>interiorPosition(a,b,n)!==null)) return false;
    }
    if (m.type==='rib') {
      fields.push('archId','curveLengthFactor','autoConnect');
      if (!id(m.archId) || (m.autoConnect!==undefined && m.autoConnect!==true)) return false;
      if (!arches.has(m.archId)) arches.set(m.archId,[]);
      arches.get(m.archId).push(a.x<b.x ? {a,b,m} : {a:b,b:a,m});
    } else if (m.type==='tower') {
      fields.push('towerBaseId');
      if (!mission.towerSeats || !byId.has(m.towerBaseId) || length>GRID_SIZE+EPS) return false;
      if (!towers.has(m.towerBaseId)) towers.set(m.towerBaseId,[]);
      towers.get(m.towerBaseId).push(m);
    } else if (m.type==='cable') {
      if (!mission.towerSeats) return false;
    } else if (m.type==='road' || m.type==='truss') {
      // A crossing splits a stroke, but does not shorten its buckling length.
      const stroke=strokes.get(m.sourceMemberId) ?? {length:0,unsupported:m.unsupportedLength,type:m.type};
      stroke.length+=length;
      if (stroke.type!==m.type || stroke.length>m.unsupportedLength+EPS || stroke.unsupported!==m.unsupportedLength) return false;
      strokes.set(m.sourceMemberId,stroke);
      if (!m.autoRole && m.unsupportedLength>MAX_MEMBER_LENGTH+EPS) return false;
      if (m.type==='road' && Math.abs(b.y-a.y)>Math.abs(b.x-a.x)+EPS) return false;
    } else return false;
    if (!only(m,fields)) return false;
    for (const s of segments) {
      const {overlap,point}=segmentIntersection(a,b,s.a,s.b);
      if (overlap || (point && m.type!=='cable' && s.m.type!=='cable' &&
          a!==s.a && a!==s.b && b!==s.a && b!==s.b)) return false;
    }
    segments.push({a,b,m});
  }
  for (const [base,column] of towers) {
    const height=byId.get(base).y-Math.min(...column.map(m=>byId.get(m.endNodeId).y));
    if (height<GRID_SIZE || column.some(m=>!near(m.unsupportedLength,height))) return false;
  }
  const bearings=new Set();
  for (const edges of arches.values()) {
    if (!validArch(edges,mission)) return false;
    bearings.add(edges[0].a.id);
    bearings.add(edges.at(-1).b.id);
  }
  // A rock seat alone cannot anchor a road or a truss.
  for (const n of nodes) {
    if (!n.fixed && Object.values(n.restraints ?? {}).some(Boolean) &&
        !tops.has(n.id) && !towers.has(n.id) && !bearings.has(n.id)) return false;
  }
  return !terrainProblem(design,mission);
}

export function rankingGeometry(design, missionId) {
  const mission=MISSIONS.find(m=>m.id===missionId && !m.inDevelopment);
  if (!mission || !rankingPreflight(design) || !mesh(design,mission,!!design.editSource) ||
      connectedNodeIds(design).size!==design.nodes.length) return false;
  if (!design.editSource) return !design.members.some(m=>m.autoConnect);
  const source=design.editSource;
  if (!rankingPreflight(source) || !mesh(source,mission,false)) return false;
  const rebuilt=editConnectedDesign(design,d=>({ok:true,design:d}),mission);
  return rebuilt.ok && isDeepStrictEqual(rebuilt.design,design);
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { rankingGeometry } from '../server/ranking-geometry.js';
import { MISSIONS } from '../src/missions.js';
import { buildFixture, CASES } from './mission-designs.js';
test('geometry accepts baseline fixtures',()=>{
 for(const [i,m] of MISSIONS.entries()) for(const c of CASES[i]) assert.equal(rankingGeometry(buildFixture(m,c),m.id),true,`${m.id} ${JSON.stringify(c)}`);
});
test('rejects manipulated lengths, types, duplicate members and restraints',()=>{
 const m=MISSIONS[0]; const d=()=>buildFixture(m,{});
 for(const mutate of [x=>x.members[0].unsupportedLength=0.01,x=>x.members[0].type='unknown',x=>x.members.push({...x.members[0],id:'fake'}),x=>x.members[0].curveLengthFactor=0.01,x=>x.nodes[0].x+=1]){
 const x=d();mutate(x);assert.equal(rankingGeometry(x,m.id),false);
 }
});

test('rejects forged arch cost, bracing, source and derived connections',()=>{
  const m=MISSIONS[4];
  for(const mutate of [
    d=>d.members.find(x=>x.type==='rib').curveLengthFactor=1,
    d=>d.members.find(x=>x.type==='rib').unsupportedLength=100,
    d=>delete d.editSource,
    d=>d.members.find(x=>x.autoRole).autoRole='tie-fake',
    d=>d.editSource.nodes[0].x++,
    d=>d.nodes[2].restraints={x:1},
  ]) {
    const d=buildFixture(m,CASES[4][0]);
    mutate(d);
    assert.equal(rankingGeometry(d,m.id),false);
  }
});

test('rejects locked tools, overlapping materials, missing cuts and fake tower height',()=>{
  const m=MISSIONS[2];
  const d=buildFixture(m,CASES[2][0]);
  const road=d.members.find(x=>x.type==='road');
  assert.equal(rankingGeometry({...d,members:[...d.members,{...road,id:'extra',type:'truss'}]},m.id),false);
  const [a,b]=[road.startNodeId,road.endNodeId].map(id=>d.nodes.find(n=>n.id===id));
  d.nodes.push({id:'cut',fixed:false,x:(a.x+b.x)/2,y:(a.y+b.y)/2});
  assert.equal(rankingGeometry(d,m.id),false);
  const first=buildFixture(MISSIONS[0],{});
  first.members[0].type='truss';
  assert.equal(rankingGeometry(first,MISSIONS[0].id),false);
  const tower=buildFixture(MISSIONS[6],CASES[6][0]);
  tower.members.find(x=>x.type==='tower').unsupportedLength=40;
  assert.equal(rankingGeometry(tower,MISSIONS[6].id),false);
});

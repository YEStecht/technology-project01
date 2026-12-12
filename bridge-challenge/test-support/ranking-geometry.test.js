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

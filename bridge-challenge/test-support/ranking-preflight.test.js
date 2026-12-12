import test from 'node:test';
import assert from 'node:assert/strict';
import {rankingPreflight} from '../server/ranking-preflight.js';
import {MISSIONS} from '../src/missions.js';
import {buildFixture,CASES} from './mission-designs.js';
test('all baseline fixtures pass resource preflight',()=>{
 for(const [i,m] of MISSIONS.entries()) for(const c of CASES[i]) assert.equal(rankingPreflight(buildFixture(m,c)),true,m.id);
});
test('reject malformed and oversized designs',()=>{
 const d=buildFixture(MISSIONS[0],CASES[0][0]);
 assert.equal(rankingPreflight({...d,nodes:[...d.nodes,d.nodes[0]]}),false);
 assert.equal(rankingPreflight({...d,members:Array(241).fill(d.members[0])}),false);
 assert.equal(rankingPreflight({...d,members:[{...d.members[0],endNodeId:'missing'}]}),false);
 assert.equal(rankingPreflight({...d,nodes:d.nodes.map(n=>({...n,x:Infinity}))}),false);
 assert.equal(rankingPreflight({...d,extra:'x'.repeat(257)}),false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { replayScore } from '../server/score-replay.js';
import { MISSIONS } from '../src/missions.js';
import { buildFixture, CASES } from './mission-designs.js';
const expected = [[973,956],[965,909],[900,918],[932,928],[919,925],[994,977],[952,934],[756,657,988,979,946]];
test('server replay matches baseline for all 19 approved fixtures', () => {
  for (const [i,m] of MISSIONS.entries()) for (const [j,options] of CASES[i].entries()) {
    assert.equal(replayScore(buildFixture(m,options),m.id,m.order)?.total,expected[i][j],`${m.id} fixture ${j}`);
  }
});
test('server replay rejects six unsuccessful designs and invalid mission/order', () => {
  for (const [i,m] of MISSIONS.slice(1,4).entries()) for (const options of [{},[{piers:[2]},{sideTriangle:true},{centerPost:1}][i]]) assert.equal(replayScore(buildFixture(m,options),m.id,m.order),null);
  assert.equal(replayScore({},'invalid',8),null);
  assert.equal(replayScore({},MISSIONS[0].id,0),null);
});

test('submission worker matches full client scores for serialized approved works',async()=>{
  const {startSession}=await import('../src/mission-experiment.js');
  const {replayLimited}=await import('../server/ranking-replay-limited.js');
  for (const [i,m] of MISSIONS.entries()) for (const options of CASES[i]) {
    const design=buildFixture(m,options);
    const expected=startSession(design,m.id,undefined,m.order).advance(Infinity).score;
    const actual=await replayLimited(JSON.parse(JSON.stringify(design)),m.id,m.order);
    assert.deepEqual(actual,expected,m.id);
  }
});

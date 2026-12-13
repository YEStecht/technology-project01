import test from 'node:test';
import assert from 'node:assert/strict';
import {createRankingApi} from '../server/ranking-api.js';
const api=createRankingApi({db:{},auth:{}});
test('rejects non-TEST and disabled submission before accessing database',async()=>{
  await assert.rejects(api({action:'highScores',schoolYear:2026}),{status:400});
  await assert.rejects(api({action:'submit',schoolYear:'TEST'}),{status:400});
  await assert.rejects(api({action:'highScores',schoolYear:'TEST'}),{status:401});
});

import {rankingRuntimeEnabled} from '../server/ranking-runtime.js';

test("runtime opt-in is project-specific, server-only and fails closed on emulator leakage",()=>{
  const production={BRIDGE_RANKING_PRODUCTION:"1"};
  const demo={BRIDGE_RANKING_EMULATOR:"1",FIRESTORE_EMULATOR_HOST:"127.0.0.1:18088",FIREBASE_AUTH_EMULATOR_HOST:"127.0.0.1:9099"};
  assert.equal(rankingRuntimeEnabled("bridge-challenge",production),true);
  assert.equal(rankingRuntimeEnabled("demo-bridge-challenge",demo),true);
  for(const env of [{},{VITE_BRIDGE_RANKING_PRODUCTION:"1"},{BRIDGE_RANKING_PRODUCTION:"true"},demo,...Object.keys(demo).map(k=>({...production,[k]:demo[k]}))])
    assert.equal(rankingRuntimeEnabled("bridge-challenge",env),false);
  for(const id of ["other","demo-bridge-challenge"])assert.equal(rankingRuntimeEnabled(id,production),false);
});

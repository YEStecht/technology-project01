import test from 'node:test';
import assert from 'node:assert/strict';
import {createRankingApi} from '../server/ranking-api.js';
const api=createRankingApi({db:{},auth:{}});
test('rejects non-TEST and disabled submission before accessing database',async()=>{
  await assert.rejects(api({action:'highScores',schoolYear:2026}),{status:400});
  await assert.rejects(api({action:'submit',schoolYear:'TEST'}),{status:400});
  await assert.rejects(api({action:'highScores',schoolYear:'TEST'}),{status:401});
});

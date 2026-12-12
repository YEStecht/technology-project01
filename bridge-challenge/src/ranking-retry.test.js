import test from 'node:test';
import assert from 'node:assert/strict';
import {createRankingAttempt} from './ranking-retry.js';
test('retry preserves approved snapshot, coalesces concurrent calls and stops after success',async()=>{
 let calls=0; const design={nodes:[{x:1}]};
 const attempt=createRankingAttempt({submit:async q=>{assert.equal(q.design.nodes[0].x,1);return {status:++calls===1?'error':'ready'};}},'ch1-1',design);
 design.nodes[0].x=99;
 const a=attempt.run(),b=attempt.run();assert.equal(a,b);assert.equal((await a).status,'error');
 assert.equal((await attempt.run()).status,'ready');await attempt.run();assert.equal(calls,2);
});

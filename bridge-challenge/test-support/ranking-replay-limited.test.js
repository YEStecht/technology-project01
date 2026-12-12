import test from 'node:test';
import assert from 'node:assert/strict';
import {replayLimited} from '../server/ranking-replay-limited.js';
import {buildFixture} from './mission-designs.js';
import {MISSIONS} from '../src/missions.js';
test('isolated replay preserves score',async()=>{
 const m=MISSIONS[0]; assert.equal((await replayLimited(buildFixture(m,{}),m.id,m.order)).total,973);
});
test('timeout terminates a CPU-bound worker',async()=>{
 const workerUrl=new URL('data:text/javascript,while(true){}');
 await assert.rejects(replayLimited({},'x',1,{timeoutMs:100,workerUrl}),/ranking-replay-timeout/);
});

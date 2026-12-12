import test from 'node:test';
import assert from 'node:assert/strict';
import {createRankingClient} from './ranking-client.js';
test('authenticated TEST read request and error mapping',async()=>{
 let active=true, calls=0;
 const client=createRankingClient({getToken:async()=> 'token',isActive:()=>active,fetcher:async(url,options)=>{calls++;assert.equal(options.headers.Authorization,'Bearer token');assert.equal(JSON.parse(options.body).query.schoolYear,'TEST');return {ok:false,status:403};}});
 assert.equal((await client.highScores({missionId:'ch1-1',schoolYear:'TEST'})).status,'restricted');
 active=false; assert.equal((await client.highScores({})).status,'restricted');assert.equal(calls,1);
});

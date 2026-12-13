import test from 'node:test';
import assert from 'node:assert/strict';
import {createRankingClient} from './ranking-client.js';
test('authenticated TEST read request and error mapping',async()=>{
 let active=true, calls=0;
 const client=createRankingClient({getToken:async()=> 'token',isActive:()=>active,fetcher:async(url,options)=>{calls++;assert.equal(options.headers.Authorization,'Bearer token');assert.equal(JSON.parse(options.body).query.schoolYear,'TEST');return {ok:false,status:403};}});
 assert.equal((await client.highScores({missionId:'ch1-1',schoolYear:'TEST'})).status,'restricted');
 active=false; assert.equal((await client.highScores({})).status,'restricted');assert.equal(calls,1);
});

test("disabled and suspended sessions avoid further ranking requests", async()=>{
  let calls=0;
  const options={getToken:async()=>"token",isActive:()=>true,submissionEnabled:true,fetcher:async()=>{
    calls++;return Response.json({error:"ranking-disabled"},{status:503});
  }};
  const off=createRankingClient({...options,enabled:false});
  assert.equal(off.submissionEnabled,false);
  assert.equal((await off.highScores({})).status,"preparing");
  assert.equal((await off.submit({})).status,"preparing");
  assert.equal(calls,0);
  const live=createRankingClient(options);
  assert.equal((await live.submit({})).status,"preparing");
  assert.equal(live.submissionEnabled,false);
  await live.hallOfFame({});
  assert.equal(calls,1);
});

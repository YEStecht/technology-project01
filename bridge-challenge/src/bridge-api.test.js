import assert from "node:assert/strict";
import test from "node:test";
import {bridgeRequest,serviceNotice} from "./bridge-api.js";
import {createRankingClient} from "./ranking-client.js";

test("missing Functions, backend configuration and class permission errors stay distinct",async()=>{
  for (const [response,code] of [
    [new Response("",{status:404}),"function-missing"],
    [new Response("<html></html>"),"function-missing"],
    [Response.json({error:"service-not-configured"},{status:503}),"service-not-configured"],
    [Response.json({error:"class-not-found"},{status:404}),"class-not-found"],
  ]) {
    await assert.rejects(bridgeRequest({action:"listClasses"},{fetcher:async()=>response}),{code});
  }
  assert.match(serviceNotice({code:"function-missing"}),/Netlify Functions/);
  assert.match(serviceNotice({code:"service-not-configured"}),/설정/);
});

test("ranking handles unavailable routes, throttling, and disabled submissions",async()=>{
  let calls=0;
  const client=createRankingClient({isActive:()=>true,getToken:async()=>"token",fetcher:async()=>{
    calls++;
    return calls===1?new Response("",{status:404}):new Response("",{status:429});
  }});
  assert.equal((await client.submit({})).status,"preparing");
  assert.equal(calls,0);
  assert.match((await client.highScores({})).notice,/Netlify Functions/);
  assert.equal((await client.hallOfFame({})).status,"rate-limited");
});

test("leaving the screen or exceeding the deadline cancels the pending request",async()=>{
  const fetcher=(_,options)=>new Promise((resolve,reject)=>{
    options.signal.addEventListener("abort",()=>reject(options.signal.reason));
  });
  const controller=new AbortController();
  const pending=bridgeRequest({action:"ranking"},{fetcher,signal:controller.signal});
  controller.abort();
  await assert.rejects(pending,{name:"AbortError"});
  await assert.rejects(bridgeRequest({action:"listClasses"},{fetcher,timeout:5}),{name:"AbortError"});
});

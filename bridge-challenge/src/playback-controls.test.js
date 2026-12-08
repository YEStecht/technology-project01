import assert from "node:assert/strict";
import test from "node:test";
import { playTraffic } from "./traffic-controls.js";
import { wireFullscreen } from "./game-controls.js";

test("portrait pauses an in-flight worker response until explicit resume", t => {
  let worker, tick, terminated = false;
  const sent = [], delivered = [];
  class MockWorker {
    constructor() { worker = this; }
    postMessage(msg) { sent.push(msg); }
    terminate() { terminated = true; }
  }
  const globals = { Worker: MockWorker, requestAnimationFrame: cb => { tick=cb; return 1; }, cancelAnimationFrame: () => { tick=null; } };
  for (const [key,value] of Object.entries(globals)) {
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    globalThis[key]=value;
    t.after(()=>old ? Object.defineProperty(globalThis,key,old) : delete globalThis[key]);
  }
  const player=playTraffic({nodes:[],members:[],piers:[]},{},()=>"1",()=>{},r=>delivered.push(r),assert.fail);
  worker.onmessage({data:{ready:true}});
  tick(1000);
  player.pause();
  worker.onmessage({data:{samples:1}});
  assert.equal(delivered.length,0);
  assert.equal(tick,null);
  player.resume();
  assert.equal(delivered.length,1);
  tick(9000);
  assert.equal(sent.at(-1).until,0);
  player();
  assert.ok(terminated);
});

test("fullscreen follows browser state, including external exit and rejected lock/request", async () => {
  const doc=new EventTarget();
  doc.fullscreenEnabled=true;
  const change=el=>{doc.fullscreenElement=el;doc.dispatchEvent(new Event("fullscreenchange"));};
  doc.documentElement={requestFullscreen:async()=>change(doc.documentElement)};
  doc.exitFullscreen=async()=>change(null);
  const attrs={};
  const button={setAttribute:(key,value)=>{attrs[key]=value;}};
  let attempts=0;
  wireFullscreen(doc,button,{async lock(){attempts++;throw Error("unsupported");}});
  await button.onclick();assert.equal(attrs["aria-pressed"],"true");assert.equal(attempts,1);
  await button.onclick();assert.equal(attrs["aria-pressed"],"false");
  await button.onclick();change(null);assert.equal(attrs["aria-pressed"],"false");
  doc.documentElement.requestFullscreen=async()=>{throw Error("denied");};
  await button.onclick();assert.equal(attrs["aria-pressed"],"false");
  doc.fullscreenEnabled=false;wireFullscreen(doc,button);assert.ok(button.disabled);
});

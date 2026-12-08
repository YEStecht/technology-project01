import test from "node:test";
import assert from "node:assert/strict";
import {createSave} from "./cloud-save.js";
test("edits during save drain in revision order without duplicate writes",async()=>{
  const writes=[];
  let resume;
  const s=createSave({},0,async(r,json)=>{writes.push([r,json]);if(r===0) await new Promise(ok=>resume=ok);},()=>{});
  s.state.x=1;s.changed();const pending=s.flush();s.state.x=2;s.changed();s.flush();resume();await pending;
  await s.flush();assert.deepEqual(writes,[[0,'{"x":1}'],[1,'{"x":2}']]);assert.equal(s.dirty(),false);
});
test("offline or conflicting writes preserve dirty state and original revision",async()=>{
  const s=createSave({x:3},9,async(r)=>{assert.equal(r,2);throw Error("conflict");},()=>{},null,{revision:2,json:'{"x":4}'});
  await assert.rejects(s.flush(),/conflict/);assert.equal(s.state.x,4);assert.ok(s.dirty());
});

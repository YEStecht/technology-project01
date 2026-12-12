import test from "node:test";
import assert from "node:assert/strict";
import {createTabBackup} from "./save-backup.js";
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


function storage() {
  const values=new Map();
  return {
    getItem:key=>values.get(key) ?? null,
    setItem:(key,value)=>values.set(key,value),
    removeItem:key=>values.delete(key),
  };
}

async function fixture(commit=async()=>{}) {
  const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  const local=storage(), tab=storage();
  const open=(slot="chapter1",session=tab)=>createTabBackup(key,"test",slot,local,session);
  const backup=open();
  const save=createSave({x:0},4,commit,()=>{},backup);
  function edit(x) { save.state.x=x; save.changed(); }
  return {save,backup,open,edit};
}
const snapshot=(x,revision=4)=>({revision,json:JSON.stringify({x})});

test("Undo before autosave removes even a still encrypting edit without a write",async()=>{
  let writes=0;
  const {save,edit,backup,open}=await fixture(async()=>{writes++;});
  edit(1); edit(0);
  assert.equal(save.dirty(),false);
  await backup.recover();
  assert.equal(await open().recover(),null);
  assert.equal(writes,0);
});

test("immediate Redo survives queued Undo cleanup",async()=>{
  const {save,edit,backup}=await fixture();
  edit(1); edit(0); edit(1);
  assert.deepEqual(await backup.recover(),snapshot(1));
  await save.flush();
});

test("returning to the initial design after several edits removes the pending copy",async()=>{
  const {edit,backup}=await fixture();
  edit(1); edit(2); edit(3);
  assert.deepEqual(await backup.recover(),snapshot(3));
  edit(0);
  assert.equal(await backup.recover(),null);
});

for (const x of [2,0]) {
  test((x?"editing":"Undo")+" during a write preserves the next revision if the follow-up fails",async()=>{
    const gate=Promise.withResolvers(), writes=[];
    const {save,edit,backup}=await fixture(async(revision,json)=>{
      writes.push({revision,json});
      if (revision===4) return gate.promise;
      throw Error("offline");
    });
    edit(1);
    const writing=save.flush();
    edit(x);
    assert.deepEqual(await backup.recover(),snapshot(x));
    save.flush(); // cancel the debounce timer while sharing the active write
    gate.resolve();
    await assert.rejects(writing,/offline/);
    assert.deepEqual(writes,[snapshot(1),snapshot(x,5)]);
    assert.deepEqual(await backup.recover(),snapshot(x,5));
    assert.ok(save.dirty());
  });
}

test("failed server save can be recovered and retried",async()=>{
  const {save,edit,backup,open}=await fixture(async()=>{throw Error("offline");});
  edit(1);
  await assert.rejects(save.flush(),/offline/);
  const restored=createSave({x:0},4,async(revision,json)=>{
    assert.deepEqual({revision,json},snapshot(1));
  },()=>{},backup,await open().recover());
  assert.equal(restored.state.x,1);
  await restored.flush();
  assert.equal(await backup.recover(),null);
});

test("conflict preserves the recovered design and its original revision",async()=>{
  const {edit,save,backup}=await fixture(async()=>{throw Error("conflict");});
  edit(1);
  await assert.rejects(save.flush(),/conflict/);
  const restored=createSave({x:3},7,async revision=>{
    assert.equal(revision,4);
    throw Error("conflict");
  },()=>{},backup,await backup.recover());
  restored.changed();
  await assert.rejects(restored.flush(),/conflict/);
  assert.deepEqual(await backup.recover(),snapshot(1));
});

test("successful save clears the current backup after encryption completes",async()=>{
  const {save,edit,backup}=await fixture();
  edit(1);
  await save.flush();
  assert.equal(await backup.recover(),null);
  assert.equal(save.dirty(),false);
});

test("Undo leaves a sibling tab and teacher demo slot intact",async()=>{
  const {edit,open,backup}=await fixture();
  const demo=open("teacher-demo"), sibling=open("chapter1",storage());
  await demo.store(4,snapshot(2).json);
  await sibling.store(4,snapshot(3).json);
  edit(1); edit(0);
  assert.equal(await backup.recover(),null);
  assert.deepEqual(await demo.recover(),snapshot(2));
  assert.deepEqual(await sibling.recover(),snapshot(3));
});

test("returning a recovered conflict to the server state restores its current revision",async()=>{
  const {backup}=await fixture();
  const writes=[];
  const save=createSave({x:3},7,async(revision,json)=>writes.push({revision,json}),()=>{},backup,snapshot(1));
  save.state.x=3;
  save.changed();
  save.state.x=2;
  save.changed();
  await save.flush();
  assert.deepEqual(writes,[snapshot(2,7)]);
});

import assert from "node:assert/strict";
import test from "node:test";
import { createRankingApi } from "../server/ranking-api.js";
import { MISSIONS } from "../src/missions.js";
import { buildFixture } from "./mission-designs.js";

// Serialized in-memory transactions. Only this fixture enables submission.
function fixture() {
  const docs = new Map([["config/access",{rulesVersion:2,rankingEnabled:true}]]);
  for (const uid of ["alice","bob"]) {
    docs.set("users/"+uid,{nickname:uid.toUpperCase(),teacherTrial:false,groupId:null});
  }
  const snapshot=path=>({exists:docs.has(path),data:()=>structuredClone(docs.get(path))});
  const doc=path=>({path,id:path.split("/").at(-1),get:async()=>snapshot(path)});
  let queue=Promise.resolve();
  const db={
    doc,
    collection:path=>({
      doc:id=>doc(path+"/"+id),
      select(){return this;},limit:n=>({get:async()=>({docs:[...docs.keys()].filter(k=>k.startsWith(path+"/")).slice(0,n).map(snapshot)})})
    }),
    runTransaction(fn) {
      const result=queue.then(()=>fn({
        get:ref=>ref.get(),
        set:(ref,value)=>docs.set(ref.path,structuredClone(value)),
        update:(ref,patch)=>docs.set(ref.path,{...docs.get(ref.path),...patch})
      }));
      queue=result.catch(()=>{});
      return result;
    }
  };
  const auth={verifyIdToken:async uid=>({uid,firebase:{sign_in_provider:"google.com"}})};
  const api=createRankingApi({db,auth,enableSubmission:true});
  const call=(uid,action,fields={})=>api({schoolYear:"TEST",missionId:"ch1-1",action,...fields},"Bearer "+uid);
  const submit=uid=>call(uid,"submit",{score:1000,design:{...buildFixture(MISSIONS[0],{}),note:"private"}});
  return {docs,auth,call,submit};
}

test("replay, duplicate submission, approval gate, publication and withdrawal",async()=>{
  const {call,submit}=fixture();
  const pair=await Promise.all([submit("alice"),submit("alice")]);
  assert.deepEqual(pair.map(r=>r.updated).sort(),[false,true]);
  assert.ok(pair.every(r=>r.score.total===973));
  const {ownRecord}=await call("alice","highScores");
  const art={artworkId:ownRecord.artworkId};
  const consent={expectedScore:973,consent:true};
  await assert.rejects(call("bob","consent",{...consent,uid:"alice"}),{status:409});
  await call("alice","consent",consent);
  assert.equal((await call("bob","artwork",art)).status,"restricted");
  assert.equal((await call("bob","hallOfFame")).works[0].artworkId,null);
  assert.equal((await call("bob","hallOfFame")).viewerApproved,false);
  await submit("bob");
  const hall=await call("bob","hallOfFame");
  assert.equal(hall.viewerApproved,true);
  assert.equal(hall.works[0].nickname,"ALICE");
  assert.equal(hall.works[0].artworkId,art.artworkId);
  const result=await call("bob","artwork",art);
  assert.equal(result.artwork.score.total,973);
  assert.doesNotMatch(JSON.stringify([result,hall]),/private|attendanceNumber|classId|"uid"/);
  await call("alice","consent",{consent:false});
  assert.equal((await call("bob","artwork",art)).status,"restricted");
  assert.equal((await call("bob","hallOfFame")).status,"empty");
});

test("a role change during submission or consent prevents the write",async()=>{
  for (const action of ["submit","consent"]) {
    const {docs,auth,submit,call}=fixture();
    if (action==="consent") await submit("alice");
    const verify=auth.verifyIdToken;
    let checks=0;
    auth.verifyIdToken=uid=>{
      if (++checks===2) docs.set("teachers/"+uid,{});
      return verify(uid);
    };
    await assert.rejects(action==="submit" ? submit("alice") :
      call("alice","consent",{consent:true,expectedScore:973}),{status:403});
    const records=[...docs.entries()].filter(([path])=>path.startsWith("bridgeRankings/"));
    assert.equal(records.length,action==="submit"?0:1);
    assert.ok(records.every(([,r])=>r.consent===false));
  }
});

test("live switch must be boolean true and is checked again before saving",async()=>{
  const {docs,auth,call,submit}=fixture();
  const config=docs.get("config/access");
  for (const value of [false,undefined,"true",1]){
    config.rankingEnabled=value;
    await assert.rejects(submit("alice"),{message:"ranking-disabled"});
    await assert.rejects(call("alice","highScores",{rankingEnabled:true}),{message:"ranking-disabled"});
  }
  config.rankingEnabled=true;
  const verify=auth.verifyIdToken;
  let checks=0;
  auth.verifyIdToken=async uid=>{
    if(++checks===2) config.rankingEnabled=false;
    return verify(uid);
  };
  await assert.rejects(submit("alice"),{message:"ranking-disabled"});
  assert.ok(![...docs.keys()].some(key=>key.startsWith("bridgeRankings/")));
});

test("over-capacity boards cannot return a partial ranking",async()=>{
  const {docs,call}=fixture();
  for(let i=0;i<501;i++)docs.set("bridgeRankings/TEST/missions/ch1-1/records/"+i,{});
  await assert.rejects(call("alice","highScores"),{status:503,message:"ranking-capacity"});
});

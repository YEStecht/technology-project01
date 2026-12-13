// Run separately against the local demo project only. No production credentials.
import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync, randomBytes, randomUUID} from "node:crypto";
import {initializeApp,deleteApp} from "firebase/app";
import {initializeAuth,connectAuthEmulator,GoogleAuthProvider,signInWithCredential,
  signInWithCustomToken,inMemoryPersistence} from "firebase/auth";
import {getApp,deleteApp as deleteAdmin} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";
import {getFirestore} from "firebase-admin/firestore";
import handler from "../netlify/functions/bridge-auth.mjs";
import {buildFixture} from "./mission-designs.js";
import {MISSIONS} from "../src/missions.js";

test("demo-only ranking through the function, Auth and Firestore",async t=>{
  const projectId="demo-bridge-challenge";
  assert.equal(process.env.GCLOUD_PROJECT,projectId);
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,"127.0.0.1:9099");
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,"127.0.0.1:18088");
  const {privateKey}=generateKeyPairSync("rsa",{modulusLength:2048,
    privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}});
  process.env.FIREBASE_SERVICE_ACCOUNT=JSON.stringify({project_id:projectId,private_key:privateKey,
    client_email:"test@demo-bridge-challenge.iam.gserviceaccount.com"});
  process.env.BRIDGE_PIN_PEPPER=randomBytes(32).toString("hex");
  process.env.BRIDGE_RANKING_EMULATOR="1";
  const app=initializeApp({projectId,apiKey:"test-only"});
  const auth=initializeAuth(app,{persistence:inMemoryPersistence});
  connectAuthEmulator(auth,"http://127.0.0.1:9099",{disableWarnings:true});
  const best=buildFixture(MISSIONS[0],{}), lower=buildFixture(MISSIONS[0],{crest:true});
  async function call(token,action,fields={},status=200) {
    const query={action,missionId:"ch1-1",schoolYear:"TEST",...fields};
    const res=await handler(new Request("http://127.0.0.1/",{method:"POST",
      headers:{"Content-Type":"application/json",authorization:"Bearer "+token},
      body:JSON.stringify({action:"ranking",query})}));
    assert.equal(res.status,status,action+" returned "+res.status);
    return res.json();
  }
  await call("","submit",{},401);
  const db=getFirestore();
  t.after(async()=>{await deleteApp(app);await deleteAdmin(getApp());});
  await db.doc("config/access").set({rulesVersion:2,rankingEnabled:true});
  async function participant(role) {
    const id=randomUUID();
    const student=["student","regular"].includes(role);
    const {user}=student ?
      await signInWithCustomToken(auth,await getAuth().createCustomToken(id,{bridgeStudentVersion:1})) :
      await signInWithCredential(auth,GoogleAuthProvider.credential(JSON.stringify({sub:id,email:id+"@example.invalid",email_verified:true})));
    const uid=user.uid;
    const profile={nickname:"Demo",teacherTrial:role==="demo",groupId:null};
    if(student) {
      const classId=randomUUID();
      Object.assign(profile,{accountType:"student",groupId:classId});
      await db.doc("bridgeStudentAccess/"+uid).set({classId,version:1});
      await db.doc("bridgeClasses/"+classId).set({schoolYear:role==="regular"?2026:"TEST"});
      await db.doc("bridgeClassAccess/"+classId).set({active:true,chapters:{chapter1:true}});
    }
    if(["admin","teacher"].includes(role)) await db.doc(role+"s/"+uid).set({});
    await db.doc("users/"+uid).set(profile);
    return user.getIdToken();
  }
  await t.test("roles and non-TEST membership cannot be forged",async()=>{
    for(const role of ["teacher","admin","demo","regular"]) {
      const token=await participant(role);
      await call(token,"submit",{design:best,role:"student",teacherTrial:false,approved:true},403);
      await call(token,"highScores",{},403);
    }
  });
  const a=await participant("student"), b=await participant("student"), g=await participant("google");
  await t.test("two offices and personal Google share one board and one best per UID",async()=>{
    const submit=design=>call(a,"submit",{design,score:1000,approved:true});
    const results=await Promise.all([submit(best),submit(best)]);
    assert.deepEqual(results.map(r=>r.updated).sort(),[false,true]);
    assert.equal((await submit(lower)).updated,false);
    const own=async token=>(await call(token,"highScores")).ownRecord;
    const first=await own(a);
    assert.equal(first.score,973);
    await call(a,"consent",{expectedScore:973,consent:true});
    const art={artworkId:first.artworkId};
    assert.equal((await call(g,"artwork",art)).status,"restricted");
    await call(g,"submit",{missionId:"ch1-2",design:best},403);
    await call(g,"submit",{design:lower});
    await call(b,"submit",{design:best});
    for (const token of [g,b]) {
      assert.equal((await call(token,"artwork",art)).status,"ready");
      assert.equal((await call(token,"artwork",{...art,missionId:"ch1-2"})).status,"restricted");
    }
    assert.equal((await own(b)).rank,first.rank);
    assert.ok((await own(g)).rank>first.rank);
    const hall=await call(b,"hallOfFame");
    assert.equal(hall.viewerApproved,true);
    assert.ok(hall.works.some(w=>w.artworkId===art.artworkId));
    const before=(await call(b,"highScores")).entries;
    const index=before.findIndex(e=>e.artworkId===art.artworkId);
    assert.ok(index>=0);
    await call(a,"consent",{consent:false});
    const after=(await call(b,"highScores")).entries;
    assert.deepEqual(after,before.map((e,i)=>i===index ?
      {...e,nickname:"",artworkAvailable:false,artworkId:null} : e));
    assert.deepEqual(await own(a),first);
    assert.ok(!(await call(b,"hallOfFame")).works.some(w=>w.artworkId===art.artworkId));
    assert.equal((await call(a,"artwork",art)).status,"ready");
    assert.equal((await call(b,"artwork",art)).status,"restricted");
  });
  await t.test("failed bridge cannot unlock next mission, new best resets consent",async()=>{
    await call(g,"submit",{missionId:"ch1-2",design:buildFixture(MISSIONS[1],{}),approved:true,score:1000},400);
    await call(g,"submit",{missionId:"ch1-3",design:buildFixture(MISSIONS[2],{panels:4})},403);
    await call(g,"consent",{expectedScore:956,consent:true});
    await call(g,"submit",{design:best});
    assert.equal((await call(g,"highScores")).ownRecord.consent,false);
    await call(g,"consent",{expectedScore:956,consent:true},409);
    await call(g,"submit",{missionId:"ch1-2",design:buildFixture(MISSIONS[1],{piers:[5]})});
    await call(g,"submit",{design:best},429);
  });
  await t.test("existing approvals must replay, TOP10 includes a separate lower own record and only three public designs",async()=>{
    const low=await participant("student");
    await call(low,"submit",{design:{...best,nodes:[]},score:1000,approved:true},400);
    await call(low,"submit",{design:lower,score:1000,approved:true});
    for(let i=0;i<8;i++){
      const owner=await participant("google");
      const result=await call(owner,"submit",{design:best});
      assert.equal(result.score.total,973);
      if(i<4)await call(owner,"consent",{expectedScore:973,consent:true});
    }
    const board=await call(low,"highScores");
    assert.equal(board.entries.length,10);
    assert.ok(!board.entries.some(r=>r.isOwn));
    assert.ok(board.ownRecord.rank>10);
    assert.equal(board.ownRecord.score,956);
    assert.equal((await call(low,"hallOfFame")).works.length,3);
  });
  await t.test("live stop blocks forged enablement without erasing records",async()=>{
    const config=db.doc("config/access");
    await config.update({rankingEnabled:false});
    const fields={rankingEnabled:true,enableSubmission:true,design:best};
    for(const action of ["submit","highScores","hallOfFame","artwork","consent"])
      assert.equal((await call(a,action,fields,503)).error,"ranking-disabled");
    await config.update({rankingEnabled:true});
    assert.equal((await call(a,"highScores")).ownRecord.score,973);
  });
});

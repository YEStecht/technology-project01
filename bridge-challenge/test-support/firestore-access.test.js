// Run through firebase emulators:exec --only firestore --project demo-bridge-challenge.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {before,after,test} from "node:test";
import {initializeTestEnvironment,assertSucceeds,assertFails} from "@firebase/rules-unit-testing";
import {doc,setDoc,getDoc,updateDoc,getDocs,collection} from "firebase/firestore";

let env;
const db=(uid,provider="custom",version=1)=>env.authenticatedContext(uid,{
  firebase:{sign_in_provider:provider}, bridgeStudentVersion:version
}).firestore();
const profile=(groupId=null,teacherTrial=false)=>({nickname:"설계사",groupId,joinCode:null,teacherTrial});
const status=(active=true,chapter1=true)=>({active,chapters:{chapter1},freeDesign:true});
const save={revision:1,json:"{}"};
const chapter="users/a/saves/chapter1";
async function seed(values) {
  await env.withSecurityRulesDisabled(context=>Promise.all(Object.entries(values)
    .map(([path,value])=>setDoc(doc(context.firestore(),path),value))));
}
before(async()=>{
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw Error("Firestore emulator required");
  env=await initializeTestEnvironment({projectId:"demo-bridge-challenge",firestore:{rules:await readFile(new URL("../firestore.rules",import.meta.url),"utf8")}});
  await seed({
    "teachers/t1":{}, "teachers/t2":{},
    "bridgeClasses/alpha":{teacherUid:"t1"}, "bridgeClasses/beta":{teacherUid:"t2"},
    "bridgeClassAccess/alpha":status(), "bridgeClassAccess/beta":status(),
    "bridgeClassCodes/LESSON01":{classId:"alpha"},
    "bridgeStudentAccess/a":{classId:"alpha",version:1},
    "bridgeStudentAccess/b":{classId:"alpha",version:1},
    "bridgeStudentAccess/c":{classId:"beta",version:1},
    "bridgeStudentSecrets/a":{pin:{hash:"private"}},
    "bridgeAttempts/fixture":{counters:[]},
    "users/a":{...profile("alpha"),accountType:"student"},
    "users/a/saves/chapter1":save, "users/a/private/backupKey":{key:"a".repeat(64)},
    "users/legacy":{...profile("alpha"),joinCode:"LESSON01"},
    "users/legacy/saves/chapter1":save,
    "users/demoted":profile(null,true), "users/demoted/saves/teacher-demo":save
  });
});
after(()=>env?.cleanup());

test("student services and teacher authorization cannot be forged with client writes",async()=>{
  const client=db("b"), impersonator=db("b","google.com");
  await assertFails(setDoc(doc(client,"users/b"),profile("alpha")));
  await assertFails(setDoc(doc(db("d","anonymous"),"users/d"),profile("alpha")));
  await assertFails(setDoc(doc(impersonator,"users/b"),profile("alpha")));
  await assertFails(setDoc(doc(impersonator,"users/b"),profile(null,true)));
  await assertFails(setDoc(doc(impersonator,"teachers/b"),{}));
  await assertFails(setDoc(doc(client,"bridgeStudentAccess/b"),{classId:"beta",version:1}));
  await assertFails(updateDoc(doc(db("t1","google.com"),"bridgeClassAccess/alpha"),{active:false}));
  for(const reader of [db("a"),db("t1","google.com")]){
    await assertFails(getDoc(doc(reader,"bridgeStudentSecrets/a")));
    await assertFails(getDoc(doc(reader,"bridgeAttempts/fixture")));
    await assertFails(getDoc(doc(reader,"bridgeClassCodes/LESSON01")));
    await assertFails(getDocs(collection(reader,"bridgeClassCodes")));
    await assertFails(getDocs(collection(reader,"users")));
  }
});
test("a save is UID scoped, while authorized teachers may only read their own class's student saves",async()=>{
  for(const reader of [env.unauthenticatedContext().firestore(),db("b"),db("c"),db("t1"),db("t2","google.com")]){
    await assertFails(getDoc(doc(reader,chapter)));
    await assertFails(setDoc(doc(reader,chapter),{...save,revision:2}));
  }
  await assertFails(getDoc(doc(db("a"),"bridgeClassAccess/beta")));
  await assertSucceeds(getDoc(doc(db("a"),"bridgeClassAccess/alpha")));
  await assertSucceeds(getDoc(doc(db("t1","google.com"),chapter)));
  await assertFails(getDoc(doc(db("t1","google.com"),"users/a/private/backupKey")));
  await assertFails(updateDoc(doc(db("t1","google.com"),chapter),{revision:2}));
  await assertSucceeds(getDoc(doc(db("a"),chapter)));
  await assertFails(updateDoc(doc(db("a"),chapter),{revision:5}));
  await assertSucceeds(updateDoc(doc(db("a"),chapter),{revision:2}));
});
test("disabled class, closed chapter, and revoked PIN version retain records and block access as applicable",async()=>{
  await seed({"bridgeClassAccess/alpha":status(false)});
  await assertFails(getDoc(doc(db("a"),chapter)));
  await assertFails(getDoc(doc(db("a","google.com"),chapter)));
  await assertFails(getDoc(doc(db("a"),"users/a/private/backupKey")));
  await assertSucceeds(getDoc(doc(db("t1","google.com"),chapter)));
  await seed({"bridgeClassAccess/alpha":status(true,false)});
  assert.equal((await assertSucceeds(getDoc(doc(db("a"),chapter)))).data().revision,2);
  await assertFails(updateDoc(doc(db("a"),chapter),{revision:3}));
  await seed({"bridgeClassAccess/alpha":status(),"bridgeStudentAccess/a":{classId:"alpha",version:2}});
  await assertFails(getDoc(doc(db("a"),chapter)));
  await assertSucceeds(getDoc(doc(db("a"),"bridgeStudentAccess/a")));
  assert.equal((await assertSucceeds(getDoc(doc(db("a","custom",2),chapter)))).data().revision,2);
});
test("existing Google UID retains its save and only authorized teachers have a separate demo slot",async()=>{
  const solo=db("solo","google.com"), teacher=db("t1","google.com");
  await assertSucceeds(setDoc(doc(solo,"users/solo"),profile()));
  await assertSucceeds(setDoc(doc(solo,"users/solo/saves/chapter1"),save));
  await assertSucceeds(getDoc(doc(solo,"users/solo/saves/chapter1")));
  await assertFails(setDoc(doc(solo,"users/solo/saves/teacher-demo"),save));
  await assertFails(getDoc(doc(db("demoted","google.com"),"users/demoted/saves/teacher-demo")));
  await assertFails(getDoc(doc(db("legacy","anonymous"),"users/legacy/saves/chapter1")));
  await assertSucceeds(getDoc(doc(db("legacy","google.com"),"users/legacy/saves/chapter1")));
  await assertSucceeds(setDoc(doc(teacher,"users/t1"),profile(null,true)));
  await assertSucceeds(setDoc(doc(teacher,"users/t1/saves/teacher-demo"),save));
  await assertFails(getDoc(doc(db("t2","google.com"),"users/t1/saves/teacher-demo")));
  await assertFails(setDoc(doc(db("a","custom",2),"users/a/saves/teacher-demo"),save));
});

test("rankings and rate counters are server-only, even for teachers and owners",async()=>{
  for (const client of [db("a","custom",2),db("t1","google.com"),env.unauthenticatedContext().firestore()]) {
    for (const path of ["bridgeRankings/TEST/missions/ch1-1/records/a",
      "bridgeRankings/2026/missions/ch1-1/records/a","bridgeRankingLimits/a","bridgeClasses/alpha/attendance/1"]) {
      await assertFails(getDoc(doc(client,path)));
      await assertFails(setDoc(doc(client,path),{verified:true}));
    }
  }
});
test("a stale profile never authorizes teacher reads for a student of another class",async()=>{
  await seed({"users/moved":{...profile("alpha"),accountType:"student"},
    "bridgeStudentAccess/moved":{classId:"beta",version:1},"users/moved/saves/chapter1":save});
  await assertFails(getDoc(doc(db("t1","google.com"),"users/moved/saves/chapter1")));
});

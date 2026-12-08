// Run through firebase emulators:exec --only firestore --project demo-bridge-challenge.
import {readFile} from "node:fs/promises";
import {before,after,test} from "node:test";
import {initializeTestEnvironment,assertSucceeds,assertFails} from "@firebase/rules-unit-testing";
import {doc,setDoc,getDoc,updateDoc,getDocs,collection} from "firebase/firestore";
let env;
const db=(uid,provider="anonymous")=>env.authenticatedContext(uid,{firebase:{sign_in_provider:provider}}).firestore();
const profile=(code="LESSON01",group="alpha",teacherTrial=false)=>({nickname:"설계사",groupId:group,joinCode:code,teacherTrial});
before(async()=>{
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw Error("Firestore emulator required");
  env=await initializeTestEnvironment({projectId:"demo-bridge-challenge",firestore:{rules:await readFile(new URL("../firestore.rules",import.meta.url),"utf8")}});
  await env.withSecurityRulesDisabled(async context=>{
    const admin=context.firestore();
    for(const [path,value] of Object.entries({
      "teachers/t1":{},"teachers/t2":{},"groups/alpha":{teacherUid:"t1"},"groups/beta":{teacherUid:"t2"},
      "codes/LESSON01":{active:true,groupId:"alpha"},"codes/CLOSED01":{active:false,groupId:"alpha"},
      "users/a":profile(),"users/a/saves/chapter1":{revision:1,json:"{}"},
      "users/a/private/backupKey":{key:"a".repeat(64)}
    })) await setDoc(doc(admin,path),value);
  });
});
after(()=>env?.cleanup());
test("enrollment requires active code bound to the immutable group",async()=>{
  const client=db("b"),p=doc(client,"users/b");
  await assertFails(getDocs(collection(client,"codes")));
  await assertFails(setDoc(p,profile("MISSING1")));
  await assertFails(setDoc(p,profile("CLOSED01")));
  await assertFails(setDoc(p,profile("LESSON01","beta")));
  await assertFails(setDoc(p,profile(null,null)));
  await assertFails(setDoc(p,profile("LESSON01","alpha",true)));
  await assertSucceeds(setDoc(p,profile()));
  await assertFails(updateDoc(p,{groupId:"beta"}));
  await assertSucceeds(setDoc(doc(db("solo","google.com"),"users/solo"),profile(null,null)));
});
test("student, teacher, unauthenticated and cross-group access",async()=>{
  const path="users/a/saves/chapter1";
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),path)));
  await assertFails(getDoc(doc(db("b"),path)));
  await assertFails(setDoc(doc(db("b"),path),{revision:2,json:"{}"}));
  await assertFails(setDoc(doc(db("b","google.com"),"teachers/b"),{}));
  await assertFails(getDoc(doc(db("t1"),path)));
  await assertFails(getDoc(doc(db("t2","google.com"),path)));
  await assertSucceeds(getDoc(doc(db("t1","google.com"),path)));
  await assertFails(getDoc(doc(db("t1","google.com"),"users/a/private/backupKey")));
  await assertSucceeds(getDoc(doc(db("a"),path)));
  await assertFails(updateDoc(doc(db("a"),path),{revision:5}));
  await assertSucceeds(updateDoc(doc(db("a"),path),{revision:2}));
});

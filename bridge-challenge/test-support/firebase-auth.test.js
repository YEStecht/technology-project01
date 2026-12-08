import {test} from "node:test";
import assert from "node:assert/strict";
import {initializeApp,deleteApp} from "firebase/app";
import {initializeAuth,connectAuthEmulator,signInAnonymously,signOut,GoogleAuthProvider,signInWithCredential,linkWithCredential,inMemoryPersistence} from "firebase/auth";
test("Google return, anonymous UID isolation, linking and conflicts in the Auth emulator",async t=>{
  const host=process.env.FIREBASE_AUTH_EMULATOR_HOST;
  assert.match(host??"",/^127\.0\.0\.1:\d+$/);
  const app=initializeApp({projectId:"demo-bridge-challenge",apiKey:"test-only"});
  t.after(()=>deleteApp(app));
  const auth=initializeAuth(app,{persistence:inMemoryPersistence});
  connectAuthEmulator(auth,"http://"+host,{disableWarnings:true});
  const token={sub:"synthetic-fixture",email:"fixture@example.invalid",email_verified:true};
  const credential=GoogleAuthProvider.credential(JSON.stringify(token));
  const first=(await signInAnonymously(auth)).user.uid;
  assert.equal((await linkWithCredential(auth.currentUser,credential)).user.uid,first);
  await signOut(auth);
  assert.equal((await signInWithCredential(auth,credential)).user.uid,first);
  await signOut(auth);
  const second=(await signInAnonymously(auth)).user.uid;
  assert.notEqual(second,first);
  await assert.rejects(linkWithCredential(auth.currentUser,credential),e=>e.code==="auth/credential-already-in-use" || e.code==="auth/email-already-in-use");
  assert.equal(auth.currentUser.uid,second);
});

test("the pinned Auth SDK restores a class UID from encrypted persistence after session teardown",async t=>{
  const {openVault}=await import("../src/account-vault.js");
  const values={};
  const storage=new Proxy(values,{get:(o,k)=>k==="setItem" ? (key,v)=>o[key]=v :
    k==="getItem" ? key=>o[key]??null : k==="removeItem" ? key=>delete o[key] : o[k]});
  const rawId=new Uint8Array([3,4]);
  const first=crypto.getRandomValues(new Uint8Array(32));
  const credentials={create:async()=>({rawId}),get:async()=>({rawId,getClientExtensionResults:()=>({prf:{results:{first}}})})};
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:storage});
  Object.defineProperty(navigator,"credentials",{configurable:true,value:credentials});
  t.after(()=>{delete globalThis.localStorage;delete navigator.credentials;});
  async function open(create) {
    const app=initializeApp({projectId:"demo-bridge-challenge",apiKey:"test-only"},"class");
    const auth=initializeAuth(app,{persistence:await openVault(create,false)});
    connectAuthEmulator(auth,"http://"+process.env.FIREBASE_AUTH_EMULATOR_HOST,{disableWarnings:true});
    await auth.authStateReady();return {app,auth};
  }
  const session=await open(true);
  const uid=(await signInAnonymously(session.auth)).user.uid;
  assert.ok(!JSON.stringify(values).includes(uid));
  await deleteApp(session.app);
  const restored=await open(false);
  assert.equal(restored.auth.currentUser?.uid,uid);
  await deleteApp(restored.app);
});

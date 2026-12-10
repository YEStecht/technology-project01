import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import {initializeApp as initializeAdmin,cert,deleteApp as deleteAdmin} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";
import {initializeApp,deleteApp} from "firebase/app";
import {
  initializeAuth,connectAuthEmulator,signOut,GoogleAuthProvider,signInWithCredential,
  signInWithCustomToken,inMemoryPersistence
} from "firebase/auth";

const projectId="demo-bridge-challenge";
test("Auth Emulator restores a Google UID and issues student sessions with the verified UID and credential version",async t=>{
  const host=process.env.FIREBASE_AUTH_EMULATOR_HOST;
  assert.match(host??"",/^127\.0\.0\.1:\d+$/);
  const app=initializeApp({projectId,apiKey:"test-only"});
  t.after(()=>deleteApp(app));
  const auth=initializeAuth(app,{persistence:inMemoryPersistence});
  connectAuthEmulator(auth,"http://"+host,{disableWarnings:true});
  const claims={sub:"synthetic-fixture",email:"fixture@example.invalid",email_verified:true};
  const credential=GoogleAuthProvider.credential(JSON.stringify(claims));
  const first=(await signInWithCredential(auth,credential)).user.uid;
  await signOut(auth);
  assert.equal((await signInWithCredential(auth,credential)).user.uid,first);
  assert.equal((await auth.currentUser.getIdTokenResult()).signInProvider,"google.com");
  await signOut(auth);

  const {privateKey}=generateKeyPairSync("rsa",{modulusLength:2048,privateKeyEncoding:{type:"pkcs8",format:"pem"},
    publicKeyEncoding:{type:"spki",format:"pem"}});
  const admin=initializeAdmin({credential:cert({projectId,clientEmail:"test@demo-bridge-challenge.iam.gserviceaccount.com",privateKey})});
  t.after(()=>deleteAdmin(admin));
  const adminAuth=getAuth(admin);
  for (const version of [1,2]) {
    const token=await adminAuth.createCustomToken("student-test",{bridgeStudentVersion:version});
    const user=(await signInWithCustomToken(auth,token)).user;
    const result=await user.getIdTokenResult(true);
    assert.equal(user.uid,"student-test");
    assert.equal(result.signInProvider,"custom");
    assert.equal(result.claims.bridgeStudentVersion,version);
    assert.equal((await adminAuth.verifyIdToken(result.token,true)).uid,user.uid);
    await signOut(auth);
  }
});

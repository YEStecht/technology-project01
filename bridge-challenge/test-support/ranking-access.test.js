import test from 'node:test';
import assert from 'node:assert/strict';
import { createRankingApi } from '../server/ranking-api.js';
import { rankingIdentity } from '../server/ranking-access.js';
function setup(provider='google.com') {
 const docs={'config/access':{rulesVersion:2,rankingEnabled:true},'users/u':{nickname:'designer',teacherTrial:false,groupId:null}};
 const claims={uid:'u',firebase:{sign_in_provider:provider}};
 const db={doc:path=>({get:async()=>({exists:Object.hasOwn(docs,path),data:()=>docs[path]})})};
 const auth={verifyIdToken:async(token,revoked)=>{assert.equal(revoked,true);return claims;}};
 return {docs,claims,api:createRankingApi({db,auth}),run:()=>rankingIdentity({db,auth},'Bearer token')};
}
test('Google participant allowed; teacher and forged provider denied',async()=>{
 const s=setup(); assert.equal((await s.run()).schoolYear,'TEST');
 s.docs['teachers/u']={}; await assert.rejects(s.run(),{status:403});
 delete s.docs['teachers/u']; s.claims.firebase.sign_in_provider='password'; await assert.rejects(s.run(),{status:403});
});
test('custom participant must have current version and active chapter',async()=>{
 const s=setup('custom'); Object.assign(s.docs['users/u'],{accountType:'student',groupId:'c'});
 s.docs['bridgeStudentAccess/u']={classId:'c',version:2}; s.claims.bridgeStudentVersion=2;
 s.docs['bridgeClasses/c']={schoolYear:'TEST'};
 s.docs['bridgeClassAccess/c']={active:true,chapters:{chapter1:true}};
 assert.equal((await s.run()).uid,'u'); s.claims.bridgeStudentVersion=1; await assert.rejects(s.run(),{status:403});
 s.claims.bridgeStudentVersion=2; s.docs['bridgeClassAccess/c'].active=false; await assert.rejects(s.run(),{status:403});
 s.docs['bridgeClassAccess/c'].active=true; s.docs['bridgeClassAccess/c'].chapters.chapter1=false; await assert.rejects(s.run(),{status:403});
});

test('admin, teacher and real-year identities cannot join TEST',async()=>{
  for(const claim of [{admin:true},{teacher:true},{role:'admin'}]){
    const s=setup();Object.assign(s.claims,claim);
    await assert.rejects(s.run(),{status:403});
  }
  const s=setup();
  s.docs['admins/u']={};await assert.rejects(s.run(),{status:403});
  delete s.docs['admins/u'];s.docs['users/u'].schoolYear=2026;
  await assert.rejects(s.run(),{status:403});
});

test("TEST eligibility comes from the actual class, membership and profile, never request fields",async()=>{
  const s=setup("custom");
  Object.assign(s.claims,{bridgeStudentVersion:1,schoolYear:"TEST",classId:"other"});
  Object.assign(s.docs["users/u"],{accountType:"student",groupId:"c",schoolYear:"TEST"});
  s.docs["bridgeStudentAccess/u"]={classId:"c",version:1};
  s.docs["bridgeClassAccess/c"]={active:true,chapters:{chapter1:true}};
  for(const schoolYear of [null,2026]){
    s.docs["bridgeClasses/c"]={schoolYear};
    await assert.rejects(s.run(),{status:403});
  }
  s.docs["bridgeClasses/c"].schoolYear="TEST";
  assert.equal((await s.run()).classId,"c");
  s.docs["users/u"].teacherTrial=true;
  await assert.rejects(s.run(),{status:403});
  s.docs["users/u"].teacherTrial=false;
  delete s.docs["bridgeStudentAccess/u"];
  await assert.rejects(s.run(),{status:403});
});

test("a ranking request cannot override the authenticated operator or turn on submission",async()=>{
  const s=setup();
  s.docs["admins/u"]={};
  const input={schoolYear:"TEST",missionId:"ch1-1",uid:"participant",role:"student",
    classId:"test",teacherTrial:false,enableSubmission:true};
  await assert.rejects(s.api({...input,action:"highScores"},"Bearer fixture"),{status:403});
  await assert.rejects(s.api({...input,action:"submit"},"Bearer fixture"),{status:400,message:"invalid-action"});
});

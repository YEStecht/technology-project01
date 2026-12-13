import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {initializeApp,deleteApp} from "firebase-admin/app";
import {getFirestore} from "firebase-admin/firestore";
import {createClassAccounts} from "../server/class-accounts.js";
import handler from "../netlify/functions/bridge-auth.mjs";

// An in-memory implementation for the default test run. FIRESTORE_EMULATOR_HOST
// switches to real Firestore transactions without using an external project.
function memoryStore() {
  let data=new Map(), queue=Promise.resolve();
  const snapshot=(source,path)=>({id:path.split("/").at(-1),exists:source.has(path),data:()=>structuredClone(source.get(path))});
  const evaluate=(source,ref)=>ref.path
    ? snapshot(source,ref.path)
    : {docs:[...source.keys()].filter(path=>path.split("/")[0]===ref.name && path.split("/").length===2)
        .filter(path=>source.get(path)[ref.field]===ref.value).map(path=>snapshot(source,path))};
  function runTransaction(callback) {
    const run=queue.then(async()=>{
      const next=new Map(data);
      const result=await callback({
        get:async ref=>evaluate(data,ref),
        create(ref,value){assert.ok(!next.has(ref.path));next.set(ref.path,structuredClone(value));},
        set(ref,value){next.set(ref.path,structuredClone(value));},
        update(ref,value){assert.ok(next.has(ref.path));next.set(ref.path,{...next.get(ref.path),...value});},
        delete(ref){next.delete(ref.path);}
      });
      data=next;
      return result;
    });
    queue=run.catch(()=>{});
    return run;
  }
  return {
    runTransaction,
    doc(path) {
      const ref={path,get:async()=>snapshot(data,path),set:value=>runTransaction(tx=>tx.set(ref,value))};
      return ref;
    },
    collection(name) {
      return {where(field,operator,value){
        assert.equal(operator,"==");
        const ref={name,field,value,get:async()=>evaluate(data,ref)};
        return ref;
      }};
    }
  };
}

const isError=(status,code)=>error=>error.status===status && error.message===code;
const signInError=isError(401,"invalid-credentials");
const rateError=isError(429,"rate-limit");

async function fixture(t) {
  let db, clock=Date.now();
  const suffix=randomUUID();
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const app=initializeApp({projectId:"demo-bridge-challenge"},suffix);
    db=getFirestore(app);
    t.after(async()=>{await db.terminate();await deleteApp(app);});
  } else db=memoryStore();
  const teacher="t-"+suffix, other="o-"+suffix;
  const auth={
    createCustomToken:async (uid,claims)=>JSON.stringify({uid,...claims}),
    verifyIdToken:async token=>{
      const google=token!=="custom";
      return {uid:token==="other"?other:teacher,firebase:{sign_in_provider:google?"google.com":"custom"}};
    },
    getUser:async()=>({providerData:[]})
  };
  await db.doc("config/access").set({rulesVersion:2});
  await db.doc(`teachers/${teacher}`).set({});
  await db.doc(`teachers/${other}`).set({});
  const pepper="ab".repeat(32);
  const service=createClassAccounts({db,auth,pepper,now:()=>clock});
  const manage=(action,input={},who="teacher")=>service.teacher(action,input,"Bearer "+who);
  const a=(await manage("createClass",{name:"1반"})).class;
  const b=(await manage("createClass",{name:"2반"},"other")).class;
  const network="2001:db8:"+suffix.slice(0,4)+":"+suffix.slice(4,8)+"::";
  const values={code:a.code,nickname:"교량 A",attendanceNumber:"1",pin:"001234",confirm:"001234"};
  const student=(action,input={},ip=network+"1")=>service.student(action,{...values,...input},ip);
  const register=async(input,ip)=>JSON.parse((await student("register",input,ip)).customToken);
  return {db,auth,pepper,teacher,other,a,b,network,manage,student,register,advance:ms=>{clock+=ms;}};
}

test("registration normalizes nicknames, protects the PIN and restores the same UID on a different network",async t=>{
  const {db,a,b,student,register}=await fixture(t);
  assert.match(a.code,/^[0-9]{6}$/);
  assert.notEqual(a.code,b.code);
  await assert.rejects(student("register",{confirm:"001235"}),isError(400,"pin-mismatch"));
  await db.doc("config/access").set({rulesVersion:1});
  await assert.rejects(student("register"),isError(503,"unavailable"));
  await db.doc("config/access").set({rulesVersion:2});
  const result=await register({nickname:"교량 Ａ"});
  const credentials=(await db.doc(`bridgeStudentSecrets/${result.uid}`).get()).data();
  assert.match(credentials.pin.salt,/^[a-f0-9]{32}$/);
  assert.match(credentials.pin.hash,/^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(credentials).includes("001234"));
  const saved=(await db.doc(`users/${result.uid}`).get()).data();
  assert.deepEqual(saved,{nickname:"교량 A",groupId:a.id,teacherTrial:false,accountType:"student",attendanceNumber:1,schoolYear:"TEST"});
  const second=await register({code:b.code,nickname:"교량 a"});
  assert.notEqual(second.uid,result.uid);
  await assert.rejects(student("login",{pin:"001235"}),signInError);
  const login=await student("login",{nickname:" 교량   a "},"203.0.113.15");
  assert.deepEqual(JSON.parse(login.customToken),result);
});
test("concurrent duplicates cannot overwrite a student account",async t=>{
  const {register}=await fixture(t);
  const results=await Promise.allSettled([register({nickname:"Alpha"}),register({nickname:"ａｌｐｈａ"})]);
  assert.equal(results.filter(result=>result.status==="fulfilled").length,1);
  assert.ok(isError(409,"nickname-taken")(results.find(result=>result.status==="rejected").reason));
});
test("per-student limits survive changing IPs and IP throttling includes unknown codes",async t=>{
  const {register,student,advance,network}=await fixture(t);
  await register();
  for (let i=1;i<=6;i++) await assert.rejects(student("login",{pin:"111111"},`198.51.100.${i}`),signInError);
  await assert.rejects(student("login",{},"198.51.100.7"),rateError);
  advance(15*60_000);
  assert.ok((await student("login",{},"198.51.100.7")).customToken);
  for (let i=0;i<180;i++) await assert.rejects(student("login",{code:"000000"},network+"2"),signInError);
  await assert.rejects(student("login",{code:"000000"},network+"3"),rateError);
});
test("class settings and roster are scoped to approved Google teachers and exclude demos",async t=>{
  const {a,b,db,teacher,manage,register,student}=await fixture(t);
  const {uid}=await register();
  await db.doc(`users/${teacher}`).set({nickname:"교사",groupId:a.id,accountType:"student",teacherTrial:true});
  await db.doc("users/legacy-google").set({nickname:"Google",groupId:a.id,teacherTrial:false});
  await db.doc(`users/${uid}/saves/chapter1`).set({revision:7,json:"{}"});
  assert.deepEqual((await manage("listClasses")).classes.map(room=>room.id),[a.id]);
  assert.deepEqual((await manage("listClasses",{},"other")).classes.map(room=>room.id),[b.id]);
  assert.deepEqual(await manage("listStudents",{classId:a.id}),{students:[{uid,nickname:"교량 A",attendanceNumber:1}]});
  await assert.rejects(manage("listStudents",{classId:a.id},"custom"),isError(403,"teacher-required"));
  for(const action of ["listStudents","updateClass","issuePinReset","copyLegacySave"]) {
    await assert.rejects(manage(action,{classId:a.id,studentUid:uid,legacyUid:"old"},"other"),isError(404,"class-not-found"));
  }
  await assert.rejects(manage("issuePinReset",{classId:b.id,studentUid:uid},"other"),isError(404,"student-not-found"));
  const updated=(await manage("updateClass",{classId:a.id,name:"봄 학기",active:false,chapters:{chapter1:false,chapter2:true},freeDesign:false})).class;
  assert.equal(updated.name,"봄 학기");
  assert.deepEqual((await db.doc(`bridgeClassAccess/${a.id}`).get()).data(),
    {active:false,chapters:{chapter1:false,chapter2:true,chapter3:false},freeDesign:false});
  await assert.rejects(student("login"),signInError);
  await assert.rejects(student("register",{nickname:"새 학생"}),signInError);
  assert.equal((await db.doc(`users/${uid}/saves/chapter1`).get()).data().revision,7);
  await manage("updateClass",{classId:a.id,active:true});
  assert.equal(JSON.parse((await student("login")).customToken).uid,uid);
});
test("PIN reset invalidates the old PIN, expires, and only one competing redemption can succeed",async t=>{
  const {a,db,manage,register,student,advance}=await fixture(t);
  const enrolled=await register(), uid=enrolled.uid;
  const saved={revision:2,json:'{"drafts":{"ch1-1":{}}}'};
  await db.doc(`users/${uid}/saves/chapter1`).set(saved);
  const reset=()=>manage("issuePinReset",{classId:a.id,studentUid:uid});
  const old=await reset();
  assert.match(old.resetCode,/^[A-F0-9]{24}$/);
  assert.equal((await db.doc(`bridgeStudentAccess/${uid}`).get()).data().version,2);
  assert.ok(!JSON.stringify((await db.doc(`bridgeStudentSecrets/${uid}`).get()).data()).includes(old.resetCode));
  await assert.rejects(student("login"),signInError);
  const redeem=resetCode=>student("redeemPinReset",{pin:"654321",resetCode});
  advance(15*60_000);
  await assert.rejects(redeem(old.resetCode),isError(401,"invalid-reset"));
  const {resetCode}=await reset();
  const results=await Promise.allSettled([redeem(resetCode),redeem(resetCode)]);
  const success=results.filter(result=>result.status==="fulfilled");
  assert.equal(success.length,1);
  assert.deepEqual(JSON.parse(success[0].value.customToken),{uid,bridgeStudentVersion:4});
  await assert.rejects(redeem(resetCode),isError(401,"invalid-reset"));
  await assert.rejects(student("login"),signInError);
  assert.equal(JSON.parse((await student("login",{pin:"654321"})).customToken).uid,uid);
  assert.deepEqual((await db.doc(`users/${uid}/saves/chapter1`).get()).data(),saved);
});
test("a teacher can copy an owned 8-A server save once without overwriting an existing save",async t=>{
  const {a,db,teacher,other,manage,register}=await fixture(t);
  const {uid}=await register();
  const legacyUid="old-"+uid, groupId="old-"+a.id;
  const legacyProfile={nickname:"이전 학생",joinCode:"LESSON01",groupId,teacherTrial:false};
  const source={revision:6,json:'{"progress":{"approved":["ch1-1"]}}'};
  await db.doc(`users/${legacyUid}`).set(legacyProfile);
  await db.doc(`users/${legacyUid}/saves/chapter1`).set(source);
  const request={classId:a.id,studentUid:uid,legacyUid};
  await db.doc(`groups/${groupId}`).set({teacherUid:other});
  await assert.rejects(manage("copyLegacySave",request),isError(404,"legacy-save-not-found"));
  await db.doc(`groups/${groupId}`).set({teacherUid:teacher});
  await db.doc(`users/${uid}/saves/chapter1`).set({revision:2,json:"{}"});
  await assert.rejects(manage("copyLegacySave",request),isError(409,"save-already-exists"));
  const {uid:emptyUid}=await register({nickname:"새 별명",attendanceNumber:"2"});
  const empty={...request,studentUid:emptyUid};
  assert.deepEqual(await manage("copyLegacySave",empty),{copied:true});
  assert.deepEqual(await manage("copyLegacySave",empty),{copied:true});
  assert.deepEqual((await db.doc(`users/${emptyUid}/saves/chapter1`).get()).data(),{revision:1,json:source.json});
  assert.deepEqual((await db.doc(`users/${legacyUid}/saves/chapter1`).get()).data(),source);
});
test("the Netlify handler rejects malformed requests and prevents response caching",async()=>{
  const url="https://test.invalid/.netlify/functions/bridge-auth";
  assert.equal((await handler(new Request(url),{})).status,405);
  const post=body=>handler(new Request(url,{method:"POST",headers:{"Content-Type":"application/json"},body}),{});
  assert.equal((await post("[" )).status,400);
  assert.equal((await post('{"action":"unknown"}')).status,400);
  const oversized=await post(" ".repeat(4100));
  assert.equal(oversized.status,413);
  assert.equal(oversized.headers.get("cache-control"),"no-store");
});

test("attendance numbers are unique within a class and required for login",async t=>{
 const {register,student,b}=await fixture(t);
 await register();
 await assert.rejects(register({nickname:"Other"}),isError(409,"attendance-taken"));
 await assert.rejects(student("login",{attendanceNumber:"2"}),signInError);
 await assert.rejects(register({attendanceNumber:"0"}),isError(400,"invalid-attendance-number"));
 await register({code:b.code,nickname:"Other"});
});

test("a student access document prevents mixed-role teacher access",async t=>{
  const {db,teacher,manage,a}=await fixture(t);
  await db.doc(`bridgeStudentAccess/${teacher}`).set({classId:a.id,version:1});
  await assert.rejects(manage("listClasses"),isError(403,"teacher-required"));
  await assert.rejects(manage("listStudents",{classId:a.id}),isError(403,"teacher-required"));
});

test("simultaneous attendance claims have one owner and inherit the class year",async t=>{
  const {db,a,register}=await fixture(t);
  await db.doc(`bridgeClasses/${a.id}`).set({...a,schoolYear:2026});
  const results=await Promise.allSettled(["A","B"].map(nickname=>register({nickname})));
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(results.find(r=>r.status==="rejected").reason.message,"attendance-taken");
  const {uid}=results.find(r=>r.status==="fulfilled").value;
  assert.equal((await db.doc(`users/${uid}`).get()).data().schoolYear,2026);
});

test("handler rejects non-JSON, over-limit and malformed requests without credentials",async()=>{
  const post=(body,type="application/json")=>handler(new Request("https://test.invalid/",{
    method:"POST",headers:{"Content-Type":type},body}),{});
  assert.equal((await post("{}","text/plain")).status,415);
  assert.equal((await post(new Uint8Array([0xff]))).status,400);
  assert.equal((await post(JSON.stringify({action:"listClasses",extra:"x".repeat(4096)}))).status,413);
  assert.equal((await post(JSON.stringify({action:"ranking",query:{action:"submit",data:"x".repeat(124000)}}))).status,413);
});

test("stale group membership does not reveal a moved student's roster entry",async t=>{
  const {a,b,db,register,manage}=await fixture(t);
  const {uid}=await register();
  await db.doc(`bridgeStudentAccess/${uid}`).set({classId:b.id,version:2});
  assert.deepEqual((await manage("listStudents",{classId:a.id})).students,[]);
});

test("successful logins keep the same UID without using either PIN failure budget",async t=>{
  const {db,register,student}=await fixture(t);
  const account=await register();
  for (let i=0;i<21;i++) {
    assert.deepEqual(JSON.parse((await student("login")).customToken),account);
  }
  const record=(await db.doc(`bridgeAttempts/pin-${account.uid}`).get()).data();
  assert.deepEqual(record.counters.map(c=>c.count),[0,0]);
});

test("a success refunds only itself alongside concurrent failures and wrong attendance",async t=>{
  const {db,student,register}=await fixture(t);
  const {uid}=await register();
  await assert.rejects(student("login",{attendanceNumber:"2"}),signInError);
  const bad=()=>student("login",{pin:"0".repeat(6)});
  await Promise.all([student("login"),assert.rejects(bad(),signInError),assert.rejects(bad(),signInError)]);
  const record=(await db.doc(`bridgeAttempts/pin-${uid}`).get()).data();
  assert.deepEqual(record.counters.map(c=>c.count),[3,3]);
  for(let i=0;i<3;i++) await assert.rejects(bad(),signInError);
  await assert.rejects(student("login"),rateError);
});

test("only one concurrent attempt can reserve the final PIN slot",async t=>{
  const {register,student}=await fixture(t);
  await register();
  const bad=()=>student("login",{pin:"0".repeat(6)});
  for(let i=0;i<5;i++) await assert.rejects(bad(),signInError);
  const results=await Promise.allSettled([bad(),bad(),bad()]);
  assert.deepEqual(results.map(r=>r.reason?.status).sort(),[401,429,429]);
  await assert.rejects(student("login"),rateError);
});

test("daily PIN failures survive short window rollover and successful login",async t=>{
  const {db,student,register,advance}=await fixture(t);
  const {uid}=await register();
  // Start with an existing pre-upgrade counter, with one daily slot left.
  const until=Date.now()+86400000;
  await db.doc(`bridgeAttempts/pin-${uid}`).set({counters:[{until:0,count:6},{until,count:19}]});
  await student("login");
  await assert.rejects(student("login",{pin:"0".repeat(6)}),signInError);
  advance(16*60000);
  await assert.rejects(student("login"),rateError);
  advance(86400000);
  assert.equal(JSON.parse((await student("login")).customToken).uid,uid);
});

test("unknown login nicknames get the same failure and throttle responses",async t=>{
  const {student}=await fixture(t);
  const unknown=()=>student("login",{nickname:"Unregistered"});
  for(let i=0;i<6;i++) await assert.rejects(unknown(),signInError);
  await assert.rejects(unknown(),rateError);
});

test("TEST scope filters owned offices and rejects cross-year or foreign class operations",async t=>{
  const {db,teacher,manage,a,b}=await fixture(t);
  const scope={schoolYear:"TEST"};
  const legacy={teacherUid:teacher,name:"Legacy",schoolYear:2025,active:true};
  const old=db.doc("bridgeClasses/old-"+teacher);
  await old.set(legacy);
  const created=(await manage("createClass",{...scope,name:"Demo",teacherUid:"other"})).class;
  assert.equal(created.schoolYear,"TEST");
  assert.equal(created.teacherUid,teacher);
  assert.deepEqual((await manage("listClasses",scope)).classes.map(c=>c.id).sort(),[a.id,created.id].sort());
  assert.equal((await manage("listClasses")).classes.length,3);
  for(const classId of ["old-"+teacher,b.id]) {
    for(const action of ["listStudents","updateClass","issuePinReset"]) {
      await assert.rejects(manage(action,{...scope,classId,studentUid:"dummy",active:false}),isError(404,"class-not-found"));
    }
  }
  assert.deepEqual((await old.get()).data(),legacy);
});

test("TEST roster keeps two participants distinct and rejects a conflicting profile year",async t=>{
  const {db,a,manage,register,student}=await fixture(t);
  const scope={schoolYear:"TEST",classId:a.id};
  const first=await register({schoolYear:2026});
  const second=await register({nickname:"Second",attendanceNumber:"2"});
  assert.notEqual(first.uid,second.uid);
  await assert.rejects(register({nickname:"Third"}),isError(409,"attendance-taken"));
  const roster=async()=> (await manage("listStudents",scope)).students.map(s=>s.uid).sort();
  assert.deepEqual(await roster(),[first.uid,second.uid].sort());
  const ref=db.doc("users/"+second.uid);
  await ref.set({...((await ref.get()).data()),schoolYear:2026});
  assert.deepEqual(await roster(),[first.uid]);
  await assert.rejects(manage("issuePinReset",{...scope,studentUid:second.uid}),isError(404,"student-not-found"));
  assert.equal(JSON.parse((await student("login")).customToken).uid,first.uid);
});

test("admin status alone cannot manage classes and a dual-role teacher still needs ownership",async t=>{
  const {db,teacher,manage,b}=await fixture(t);
  await db.doc("admins/"+teacher).set({});
  await assert.rejects(manage("listStudents",{classId:b.id}),isError(404,"class-not-found"));
  await db.runTransaction(async tx=>tx.delete(db.doc("teachers/"+teacher)));
  await assert.rejects(manage("listClasses",{schoolYear:"TEST"}),isError(403,"teacher-required"));
  await assert.rejects(manage("createClass",{name:"Demo"}),isError(403,"teacher-required"));
});

test("simultaneous code collisions retry without replacing a class, including leading zeroes", async t=>{
  const {db,auth,pepper,student,register,manage} = await fixture(t);
  const codes=[];
  for(let i=1;codes.length<2;i++){
    if(!(await db.doc("bridgeClassCodes/"+String(i).padStart(6,"0")).get()).exists) codes.push(i);
  }
  let draws=0;
  const service=createClassAccounts({db,auth,pepper,drawInt:limit=>{
    assert.equal(limit,1_000_000);
    return codes[draws++<2?0:1];
  }});
  const create=()=>service.teacher("createClass",{name:"코드 검증"},"Bearer teacher");
  const rooms=(await Promise.all([create(),create()])).map(r=>r.class);
  assert.equal(draws,3);
  assert.equal(new Set(rooms.map(r=>r.code)).size,2);
  for(const {code,id} of rooms){
    assert.match(code,/^0[0-9]{5}$/);
    assert.equal((await db.doc("bridgeClassCodes/"+code).get()).data().classId,id);
    const {uid}=await register({code});
    assert.equal(JSON.parse((await student("login",{code})).customToken).uid,uid);
    assert.ok((await manage("listClasses")).classes.some(c=>c.id===id && c.code===code));
  }
  await assert.rejects(create(),isError(503,"unavailable"));
});

test("legacy 16-character class codes retain the same login and roster",async t=>{
  const {db,a,student,register,manage}=await fixture(t);
  const code=randomUUID().replaceAll("-","").slice(0,16).toUpperCase();
  await db.doc("bridgeClassCodes/"+code).set({classId:a.id});
  await db.doc("bridgeClasses/"+a.id).set({...a,code});
  const {uid}=await register({code});
  assert.equal(JSON.parse((await student("login",{code:code.toLowerCase()})).customToken).uid,uid);
  assert.ok((await manage("listClasses")).classes.some(c=>c.id===a.id && c.code===code));
  for(const invalid of [123456,"12345","1234567","AB1234"])
    await assert.rejects(student("login",{code:invalid}),isError(400,"invalid-input"));
});

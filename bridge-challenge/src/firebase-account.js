import "./style.css";
import "./office.css";
import "./workbench.css";
import "./game-hud.css";
import "./account.css";
import {openBackup} from "./save-backup.js";
import {useSession} from "./session.js";
import { initializeApp } from "firebase/app";
import { initializeAuth, browserSessionPersistence, browserPopupRedirectResolver, GoogleAuthProvider,
  signInWithPopup, linkWithPopup, signOut, onAuthStateChanged } from "firebase/auth";
import { getFirestore, doc, getDocFromServer, setDoc, runTransaction } from "firebase/firestore";
import { createSave } from "./cloud-save.js";

const config={apiKey:"AIzaSyDL77_U96Ib_3iZYplJOlg4dwVx4NWLAtI",authDomain:"bridge-challenge.firebaseapp.com",
  projectId:"bridge-challenge",storageBucket:"bridge-challenge.firebasestorage.app",messagingSenderId:"395153969436",appId:"1:395153969436:web:22d87ca425a8619d2f6ad9"};
const $=s=>document.querySelector(s);
const dialog=$("#account"), status=$("#account-status");
const provider=new GoogleAuthProvider();
provider.setCustomParameters({prompt:"select_account"});
let ready=false;
let app, auth, db, save, backup, unlocking=false, active=false, leaving=false;
const locks=typeof BroadcastChannel==="function" ? new BroadcastChannel("bridge-challenge.lock") : null;
if (locks) locks.onmessage=e=>{if(active && e.data===auth.currentUser?.uid) leave(true,false);};
const activityKey="bridge-challenge.lastActive";
const idle=45*60000;
const tell=text=>{ $("#restore-server").hidden=!text.includes("다른 기기");status.textContent=text;$("#save-status").textContent=text;$("#account-tools").title=text;$("#account-tools").dataset.dirty=String(Boolean(save?.dirty()));};
function gate() { if (!dialog.open) dialog.showModal(); }
dialog.oncancel=e=>e.preventDefault();
async function connect(mode) {
  if (auth) return;
  if (mode!=="google") throw Error("학생 PIN 인증 서버 연결이 필요합니다.");
  const persistence=browserSessionPersistence;
  app=initializeApp(config,mode==="google"?"google":"class");
  auth=initializeAuth(app,{persistence,popupRedirectResolver:browserPopupRedirectResolver});
  db=getFirestore(app);
  await auth.authStateReady();
}
async function enter(mode, restoring=false) {
  if (!restoring && !ready) throw Error("관리자의 수업 준비 확인이 필요합니다.");
  await connect(mode);
  if (mode==="google" && !restoring) await signInWithPopup(auth,provider);
  if (mode!=="google") throw Error("학생 PIN 인증 서버 연결이 필요합니다.");
  const user=auth.currentUser;
  if (!user) throw Error("기존 인증 정보를 찾을 수 없습니다.");
  const read=(...parts)=>getDocFromServer(doc(db,...parts));
  if ((await read("config","access")).data()?.rulesVersion!==1) throw Error("관리자가 보안 규칙을 확인한 뒤 입장할 수 있습니다.");
  const profile=doc(db,"users",user.uid);
  let p=(await getDocFromServer(profile)).data();
  if (!p) {
    $("#account-choice").hidden=true;
    $("#account-class").hidden=true;
    $("#class-choice").hidden=true;
    $("#google-profile").hidden=false;
    tell("처음 방문한 설계사님, 닉네임을 등록하세요.");
    const nickname=await new Promise(resolve=>{
      $("#google-profile").onsubmit=e=>{e.preventDefault();const value=$("#nickname").value.trim();if(value) resolve(value);};
      $("#nickname").focus();
    });
    p={nickname,joinCode:null,groupId:null,teacherTrial:(await read("teachers",user.uid)).exists()};
    await setDoc(profile,p);
  }
  const slot=doc(db,"users",user.uid,"saves","chapter1");
  const snapshot=(await getDocFromServer(slot)).data();
  const state=snapshot ? JSON.parse(snapshot.json) : {schema:1,drafts:{},works:{},stats:{},settings:{}};
  backup=await openBackup(db,user.uid);
  const pending=await backup.recover();
  save=createSave(state,snapshot?.revision??0,(revision,json)=>runTransaction(db,async tx=>{
    if (auth.currentUser?.uid!==user.uid) throw Error("사용자가 변경되었습니다.");
    const previous=await tx.get(slot);
    if(previous.data()?.revision===revision+1 && previous.data()?.json===json) return;
    if ((previous.data()?.revision??0)!==revision) throw Error("다른 기기의 저장본이 있습니다. 이 화면의 변경을 확인하세요.");
    tx.set(slot,{revision:revision+1,json});
  }),tell,backup,pending);
  if (pending) save.changed();
  const legacy=localStorage.getItem("bridge-challenge.chapter1.v1");
  const importButton=$("#import-progress");
  importButton.hidden=!legacy || Boolean(state.progress) || Boolean(snapshot) || Boolean(pending) || !navigator.locks;
  importButton.onclick=async()=>{
    if (!confirm("이 브라우저의 v17 진행 기록이 본인 것인가요? 공용 기기에서 다른 학생의 기록을 가져오면 안 됩니다.")) return;
    try {
      await navigator.locks.request("bridge-challenge.import",async()=>{
        const owner=localStorage.getItem("bridge-challenge.importOwner");
        if(owner && owner!==user.uid) throw Error("이미 다른 계정에 연결된 기록입니다.");
        if (save.state.progress || save.state.drafts && Object.keys(save.state.drafts).length) throw Error("빈 계정에만 가져올 수 있습니다.");
        const data=JSON.parse(legacy);
        if (!Array.isArray(data.approved)) throw Error("기존 진행 기록 형식을 확인하세요.");
        localStorage.setItem("bridge-challenge.importOwner",user.uid);
        save.state.progress=data;
        save.changed();await save.flush();
        location.reload();
      });
    } catch(e){tell(e.message);}
  };
  active=true;
  sessionStorage.setItem("bridge-challenge.mode",app.name);
  onAuthStateChanged(auth,next=>{if (active && next?.uid!==user.uid) location.reload();});
  sessionStorage.setItem(activityKey,String(Date.now()));
  $("#account-name").textContent=p.nickname;
  $("#link-google").hidden=!user.isAnonymous;
  $("#account-tools").hidden=false;
  dialog.close();
  useSession(save);
  await import("./main.js");
  tell(save.dirty()?"저장 대기":"저장됨");
}
for(const b of dialog.querySelectorAll("[data-login]")) b.onclick=async()=>{
  if (unlocking) return;
  unlocking=true;
  try {
    if (auth && app.name!==(b.dataset.login==="google"?"google":"class")) {location.reload();return;}
    await enter(b.dataset.login);
  } catch(e){if (["auth/popup-closed-by-user","auth/cancelled-popup-request"].includes(e.code)) tell(""); else if(e.code==="auth/network-request-failed") tell("인터넷 연결을 확인해 주세요."); else tell("입장하지 못했습니다. 다시 시도해 주세요.");}
  finally {unlocking=false;}
};
$("#link-google").onclick=async()=>{
  try {await linkWithPopup(auth.currentUser,provider);$("#link-google").hidden=true;tell("Google 계정 연결 완료");}
  catch(e){tell("연결 실패 · 기존 기록을 보존했습니다. "+(e.code??""));}
};
async function leave(forced,broadcast=true) {
  if (!active || leaving) return;
  leaving=true;
  if (forced) { document.dispatchEvent(new Event("session-lock")); document.body.inert=true; document.body.style.visibility="hidden"; }
  try { await Promise.race([save.flush(),new Promise((_,reject)=>setTimeout(()=>reject(Error("저장 시간 초과")),4000))]); }
  catch(e){
    if (!forced){leaving=false;tell(e.message);return;}
    sessionStorage.setItem("bridge-challenge.notice","자동 잠금 전 서버 저장이 완료되지 않았습니다. 같은 탭에서 다시 로그인해 임시 저장본을 확인하세요.");
  }
  if (broadcast) locks?.postMessage(auth.currentUser?.uid);
  active=false;
  sessionStorage.removeItem(activityKey);
  if (app.name==="google") await signOut(auth);
  location.reload();
}
$("#logout").onclick=()=>leave(false);
function check() {
  const elapsed=Date.now()-Number(sessionStorage.getItem(activityKey));
  if (active && elapsed>=idle) {leave(true);return false;}
  if (active && elapsed>=idle-60000) tell("1분 후 세션이 잠깁니다. 조작하면 연장됩니다.");
  return true;
}
for(const name of ["pointerdown","keydown"]) document.addEventListener(name,()=>{
  if(active && check()) sessionStorage.setItem(activityKey,String(Date.now()));
},true);
setInterval(check,15000);
window.addEventListener("online",()=>save?.flush().catch(()=>{}));
document.addEventListener("visibilitychange",()=>{if(active && check() && document.hidden) save.flush().catch(()=>{});});
window.addEventListener("beforeunload",e=>{if(active && save.dirty()){e.preventDefault();e.returnValue="";}});
$("#account-tools").onclick=()=>$("#account-options").showModal();
let classRegister=false;
function classMode(register) {
  classRegister=register;
  $("#account-class > p").textContent=register?"실명 대신 닉네임을 사용하세요.":"PIN을 잊었다면 선생님께 문의하세요.";
  $("#class-heading").textContent=register?"처음 참여":"다시 입장";
  $("#class-choice").hidden=true;
  $("#account-class").hidden=false;
  tell("학생 PIN 인증 연결 준비 중입니다.");
  $("#pin-confirm-row").hidden=!register;
  $("#class-pin-confirm").required=register;
  $("#class-pin").value=$("#class-pin-confirm").value="";
  $("#class-submit").textContent=register?"설계사 등록":"사무소 입장";
}
function showClassChoice() {
  $("#class-form").reset();
  $("#account-choice").hidden=true;
  $("#account-class").hidden=true;
  $("#class-choice").hidden=false;
  tell("");
  $("#class-register").focus();
}
$("#choose-class").onclick=()=>{if(!unlocking)showClassChoice();};
$("#class-login").onclick=()=>{classMode(false);$("#join-code").focus();};
$("#class-register").onclick=()=>{classMode(true);$("#join-code").focus();};
$("#class-back").onclick=showClassChoice;
$("#class-choice-back").onclick=()=>{$("#class-choice").hidden=true;$("#account-choice").hidden=false;tell("");$("#choose-class").focus();};
$("#class-form").onsubmit=e=>{e.preventDefault();if(classRegister && $("#class-pin").value!==$("#class-pin-confirm").value){tell("PIN 번호가 일치하지 않습니다.");return;}$("#class-pin").value=$("#class-pin-confirm").value="";tell("학생 PIN 인증 서버 연결 전에는 입장할 수 없습니다.");};
const readinessDB=getFirestore(initializeApp(config,"readiness"));
$("#open-account").onclick=async()=>{
  gate();
  ready=false;
  const buttons=[...dialog.querySelectorAll("[data-login]")];
  buttons.forEach(button=>button.disabled=true);
  tell("수업 서버 연결 확인 중");
  try {
    const marker=await getDocFromServer(doc(readinessDB,"config","access"));
    if (marker.data()?.rulesVersion!==1) throw Error();
    ready=true;
    buttons.forEach(button=>button.disabled=false);
    tell("");
  } catch {tell("수업 입장 준비 중 · 보안 규칙과 네트워크 연결을 확인하세요.");}
};
async function restoreGoogle() {
if (sessionStorage.getItem(activityKey) && sessionStorage.getItem("bridge-challenge.mode")==="google") {
  await connect("google");
  if (auth.currentUser && Date.now()-Number(sessionStorage.getItem(activityKey))<idle) {
    gate();try {await enter("google",true);} catch(e){tell(e.message);}
  } else {
    if(auth.currentUser) await signOut(auth);
    location.replace(location.pathname+location.search);
    sessionStorage.removeItem(activityKey);
  }
}
}
restoreGoogle().catch(()=>{gate();tell("인증 상태 복원 실패");});
const notice=sessionStorage.getItem("bridge-challenge.notice");
if (notice) {gate();tell(notice);sessionStorage.removeItem("bridge-challenge.notice");}
$("#export-save").onclick=async()=>{
  try {
    const json=JSON.stringify({current:save.state,pending:await backup.copies()});
    const url=URL.createObjectURL(new Blob([json],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="bridge-designs.json";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  } catch {tell("임시 저장본 읽기 실패");}
};
window.addEventListener("pageshow",e=>{if(e.persisted) location.reload();});
$("#restore-server").onclick=async()=>{
  if (!confirm("현재 탭의 변경을 암호화 백업에 보존하고 서버 저장본으로 다시 열까요?")) return;
  leaving=true;active=false;
  document.dispatchEvent(new Event("session-lock"));
  await backup.keepCopyAndRestart();
  location.reload();
};

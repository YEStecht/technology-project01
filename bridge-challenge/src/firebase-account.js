import "./style.css";
import "./office.css";
import "./workbench.css";
import "./game-hud.css";
import "./account.css";
import {openBackup} from "./save-backup.js";
import {useSession} from "./session.js";
import { initializeApp } from "firebase/app";
import { initializeAuth, browserSessionPersistence, browserPopupRedirectResolver, GoogleAuthProvider,
  signInWithPopup, linkWithPopup, signInAnonymously, signOut, onAuthStateChanged } from "firebase/auth";
import { getFirestore, doc, getDocFromServer, setDoc, runTransaction } from "firebase/firestore";
import { openVault } from "./account-vault.js";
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
  const persistence=mode==="google" ? browserSessionPersistence : await openVault(mode==="join",$("#personal-device").checked);
  app=initializeApp(config,mode==="google"?"google":"class");
  auth=initializeAuth(app,{persistence,popupRedirectResolver:browserPopupRedirectResolver});
  db=getFirestore(app);
  await auth.authStateReady();
}
async function enter(mode, restoring=false) {
  if (!restoring && !ready) throw Error("관리자의 수업 준비 확인이 필요합니다.");
  await connect(mode);
  if (mode==="google" && !restoring) await signInWithPopup(auth,provider);
  if (mode==="join" && !auth.currentUser) await signInAnonymously(auth);
  const user=auth.currentUser;
  if (!user) throw Error("기존 인증 정보를 찾을 수 없습니다.");
  const read=(...parts)=>getDocFromServer(doc(db,...parts));
  if ((await read("config","access")).data()?.rulesVersion!==1) throw Error("관리자가 보안 규칙을 확인한 뒤 입장할 수 있습니다.");
  const profile=doc(db,"users",user.uid);
  let p=(await getDocFromServer(profile)).data();
  if (!p) {
    const nickname=$("#nickname").value.trim(), joinCode=$("#join-code").value.trim().toUpperCase();
    if (!nickname || (user.isAnonymous && !joinCode)) throw Error("닉네임과 수업 참여에 필요한 코드를 입력하세요.");
    const group=joinCode ? (await read("codes",joinCode)).data() : null;
    if (joinCode && !group?.active) throw Error("참여 코드를 확인하세요.");
    p={nickname,joinCode:joinCode||null,groupId:group?.groupId??null,teacherTrial:!user.isAnonymous && (await read("teachers",user.uid)).exists()};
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
  tell("사무소 입장");
}
for(const b of dialog.querySelectorAll("[data-login]")) b.onclick=async()=>{
  if (unlocking) return;
  unlocking=true;
  try {
    if (auth && app.name!==(b.dataset.login==="google"?"google":"class")) {location.reload();return;}
    await enter(b.dataset.login);
  } catch(e){tell(e.code ? "입장 실패 · "+e.code : e.message);}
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
    tell("접속 방식을 선택하세요.");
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

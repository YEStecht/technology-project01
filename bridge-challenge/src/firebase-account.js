import {bridgeRequest, serviceNotice} from "./bridge-api.js";
import "./style.css";
import "./office.css";
import "./workbench.css";
import "./game-hud.css";
import "./account.css";
import {openBackup} from "./save-backup.js";
import {createRankingClient} from "./ranking-client.js";
import {useSession} from "./session.js";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, initializeAuth, browserSessionPersistence, inMemoryPersistence, browserPopupRedirectResolver, GoogleAuthProvider,
  signInWithPopup, signInWithCustomToken, signOut, onAuthStateChanged } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, doc, getDocFromServer, setDoc, runTransaction, onSnapshot } from "firebase/firestore";
import { createSave } from "./cloud-save.js";
import { wireFullscreen } from "./game-controls.js";

const config={apiKey:"AIzaSyDL77_U96Ib_3iZYplJOlg4dwVx4NWLAtI",authDomain:"bridge-challenge.firebaseapp.com",
  projectId:"bridge-challenge",storageBucket:"bridge-challenge.firebasestorage.app",messagingSenderId:"395153969436",appId:"1:395153969436:web:22d87ca425a8619d2f6ad9"};
const localRanking = import.meta.env.DEV && import.meta.env.VITE_BRIDGE_RANKING_EMULATOR === "1" &&
  location.hostname === "127.0.0.1";
const appConfig=localRanking ? {projectId:"demo-bridge-challenge",apiKey:"test-only"} : config;
const $=s=>document.querySelector(s);
wireFullscreen(document, $("#fullscreen"), screen.orientation);
const dialog=$("#account"), status=$("#account-status");
const provider=new GoogleAuthProvider();
provider.setCustomParameters({prompt:"select_account"});
let rulesVersion;
let app, auth, db, save, backup, unlocking=false, active=false, leaving=false;
const connections=new Map();
const stopWatching=[];
const locks=typeof BroadcastChannel==="function" ? new BroadcastChannel("bridge-challenge.lock") : null;
if (locks) locks.onmessage=e=>{if(active && e.data===auth.currentUser?.uid) leave("다른 탭에서 세션이 잠겼습니다.",false);};
const activityKey="bridge-challenge.lastActive";
const idle=45*60000;
const tell=text=>{ $("#restore-server").hidden=!text.includes("다른 기기");status.textContent=text;$("#save-status").textContent=text;$("#account-tools").title=text;$("#account-tools").dataset.dirty=String(Boolean(save?.dirty()));};
function gate() { if (!dialog.open) dialog.showModal(); }
dialog.oncancel=e=>e.preventDefault();
async function connect(mode) {
  if (!connections.has(mode)) {
    const modeApp=initializeApp(appConfig,mode);
    const modeAuth=initializeAuth(modeApp,{
      persistence:mode==="class"?inMemoryPersistence:browserSessionPersistence, popupRedirectResolver:browserPopupRedirectResolver
    });
    const modeDb=getFirestore(modeApp);
    if (localRanking) {
      connectAuthEmulator(modeAuth,"http://127.0.0.1:9099",{disableWarnings:true});
      connectFirestoreEmulator(modeDb,"127.0.0.1",18088);
    }
    connections.set(mode,{app:modeApp,auth:modeAuth,db:modeDb});
  }
  ({app,auth,db}=connections.get(mode));
  await auth.authStateReady();
}

async function enter(mode, {restoring=false, customToken}={}) {
  await connect(mode);
  if (!restoring) {
    if (mode==="google") await signInWithPopup(auth,provider);
    else await signInWithCustomToken(auth,customToken);
  }
  const user=auth.currentUser;
  if (!user) throw Error("기존 인증 정보를 찾을 수 없습니다.");
  const read=(...parts)=>getDocFromServer(doc(db,...parts));
  const configAccess=(await read("config","access")).data();
  rulesVersion=configAccess?.rulesVersion;
  if (rulesVersion!==2 && (mode!=="google" || rulesVersion!==1)) {
    throw Error("관리자가 보안 규칙을 확인한 뒤 입장할 수 있습니다.");
  }
  const access={teacherDemo:false,chapterOpen:true,freeDesign:true};
  let classRef, studentRef, version;
  if (mode==="class") {
    version=(await user.getIdTokenResult()).claims.bridgeStudentVersion;
    studentRef=doc(db,"bridgeStudentAccess",user.uid);
    const student=(await getDocFromServer(studentRef)).data();
    if (!student || student.version!==version) throw Error("PIN으로 다시 입장해 주세요.");
    classRef=doc(db,"bridgeClassAccess",student.classId);
    const policy=(await getDocFromServer(classRef)).data();
    if (!policy?.active) throw Error("현재 입장할 수 없는 수업입니다.");
    access.chapterOpen=policy.chapters.chapter1===true;
    access.freeDesign=policy.freeDesign===true;
  }
  const teacher=mode==="google" && (await read("teachers",user.uid)).exists();
  const teacherTools=teacher && rulesVersion===2;
  const playModeKey="bridge-challenge.teacher-play."+user.uid;
  access.teacherDemo=teacherTools && sessionStorage.getItem(playModeKey)!=="personal";
  const profile=doc(db,"users",user.uid);
  let p=(await getDocFromServer(profile)).data();
  if (!p && mode==="google") {
    $("#account-choice").hidden=true;
    $("#account-class").hidden=true;
    $("#class-choice").hidden=true;
    $("#google-profile").hidden=false;
    tell("처음 방문한 설계사님, 닉네임을 등록하세요.");
    const nickname=await new Promise(resolve=>{
      $("#google-profile").onsubmit=e=>{e.preventDefault();const value=$("#nickname").value.trim();if(value) resolve(value);};
      $("#nickname").focus();
    });
    p={nickname,joinCode:null,groupId:null,teacherTrial:teacher};
    try { await setDoc(profile,p); }
    catch(error) {
      p=(await getDocFromServer(profile)).data();
      if (!p) throw error;
    }
  }
  if (!p) throw Error("설계사 프로필을 찾을 수 없습니다.");
  const saveSlot=access.teacherDemo?"teacher-demo":"chapter1";
  const slot=doc(db,"users",user.uid,"saves",saveSlot);
  const snapshot=(await getDocFromServer(slot)).data();
  const state=snapshot ? JSON.parse(snapshot.json) : {schema:1,drafts:{},works:{},stats:{},settings:{}};
  backup=await openBackup(db,user.uid,saveSlot);
  const pending=await backup.recover();
  save=createSave(state,snapshot?.revision??0,(revision,json)=>runTransaction(db,async tx=>{
    if (auth.currentUser?.uid!==user.uid) throw Error("사용자가 변경되었습니다.");
    const previous=await tx.get(slot);
    if(previous.data()?.revision===revision+1 && previous.data()?.json===json) return;
    if ((previous.data()?.revision??0)!==revision) throw Error("다른 기기의 저장본이 있습니다. 이 화면의 변경을 확인하세요.");
    tx.set(slot,{revision:revision+1,json});
  }),tell,backup,pending);
  if (pending && access.chapterOpen) save.changed();
  const legacy=localStorage.getItem("bridge-challenge.chapter1.v1");
  const importButton=$("#import-progress");
  importButton.hidden=access.teacherDemo || !access.chapterOpen || !legacy || Boolean(state.progress) || Boolean(snapshot) || Boolean(pending) || !navigator.locks;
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
  if (mode==="google") sessionStorage.setItem("bridge-challenge.mode",mode);
  else sessionStorage.removeItem("bridge-challenge.mode");
  stopWatching.push(onAuthStateChanged(auth,next=>{if (active && next?.uid!==user.uid) leave();}));
  if (classRef) {
    const lock=()=>leave("수업 상태가 변경되었습니다. PIN으로 다시 입장해 주세요.");
    stopWatching.push(onSnapshot(studentRef,{includeMetadataChanges:true},snapshot=>{
      if (!snapshot.metadata.fromCache && snapshot.data()?.version!==version) lock();
    },lock));
    stopWatching.push(onSnapshot(classRef,{includeMetadataChanges:true},snapshot=>{
      if (snapshot.metadata.fromCache || !active || leaving) return;
      const policy=snapshot.data();
      if (!policy?.active) return lock();
      const chapterOpen=policy.chapters.chapter1===true, freeDesign=policy.freeDesign===true;
      if (chapterOpen===access.chapterOpen && freeDesign===access.freeDesign) return;
      Object.assign(access,{chapterOpen,freeDesign});
      document.dispatchEvent(new Event("session-policy"));
      if (chapterOpen && save.dirty()) save.flush().catch(()=>{});
    },lock));
  } else if (rulesVersion===2) {
    stopWatching.push(onSnapshot(doc(db,"teachers",user.uid),{includeMetadataChanges:true},snapshot=>{
      if (!snapshot.metadata.fromCache && snapshot.exists()!==teacher) leave("계정 권한이 변경되었습니다. 다시 로그인해 주세요.");
    }));
  }
  if (!restoring) sessionStorage.setItem(activityKey,String(Date.now()));
  $("#account-name").textContent=p.nickname;
  $("#account-tools").hidden=false;
  const dashboardButton=$("#teacher-dashboard-open"), playButton=$("#teacher-play-switch");
  const rotationTools=$("#rotation-teacher-tools");
  const officeButton=$("#teacher-office-open"), entry=$("#teacher-entry");
  officeButton.hidden=!teacherTools;
  dashboardButton.hidden=playButton.hidden=rotationTools.hidden=!teacherTools;
  rotationTools.onclick=teacherTools?()=>$("#account-options").showModal():null;
  if (teacherTools) {
    const isActive=()=>active && !leaving && auth.currentUser?.uid===user.uid;
    const openDashboard=async()=>{
      if (!isActive() || dashboardButton.disabled) return;
      dashboardButton.disabled=officeButton.disabled=$("#teacher-entry-dashboard").disabled=$("#teacher-entry-game").disabled=true;
      try {
        await save.flush();
        if (!isActive()) return;
        const {openTeacherDashboard}=await import("./teacher-dashboard.js");
        if (!isActive()) return;
        openTeacherDashboard({
          isActive,
          request:async(action,fields={})=>{
            if (!isActive()) throw Error("교사 세션이 만료되었습니다.");
            const token=await user.getIdToken();
            if (!isActive()) throw Error("교사 세션이 만료되었습니다.");
            return bridgeRequest({...fields,action},{token});
          },
          readSave:async uid=>{
            if (!isActive()) throw Error("교사 세션이 만료되었습니다.");
            const snapshot=await read("users",uid,"saves","chapter1");
            if (!snapshot.exists()) return null;
            const state=JSON.parse(snapshot.data().json);
            if (!state || typeof state!=="object" || Array.isArray(state)) throw Error("학생 저장 형식을 확인할 수 없습니다.");
            return state;
          }
        });
        if (entry.open) entry.close();
        if ($("#account-options").open) $("#account-options").close();
      } catch {
        if (isActive()) {
          const message="저장 또는 대시보드 열기에 실패했습니다. 다시 시도해 주세요.";
          tell(message);
          $("#teacher-entry-status").textContent=message;
          if (!entry.open && !$("#account-options").open) $("#account-options").showModal();
        }
      } finally {dashboardButton.disabled=officeButton.disabled=$("#teacher-entry-dashboard").disabled=$("#teacher-entry-game").disabled=false;}
    };
    dashboardButton.onclick=officeButton.onclick=$("#teacher-entry-dashboard").onclick=openDashboard;
    $("#teacher-entry-game").onclick=()=>{if (isActive()) entry.close();};
    entry.oncancel=e=>e.preventDefault();
    playButton.textContent=access.teacherDemo?"개인 플레이로 전환":"교사 시연으로 전환";
    playButton.onclick=async()=>{
      if (!isActive() || playButton.disabled) return;
      playButton.disabled=true;
      try {
        await save.flush();
        if (!isActive()) return;
        sessionStorage.setItem(playModeKey,access.teacherDemo?"personal":"demo");
        location.reload();
      } catch {
        tell("저장에 실패했습니다. 잠시 후 다시 전환해 주세요.");
      } finally {playButton.disabled=false;}
    };
  }
  dialog.close();
  const rankingProvider = createRankingClient({
    enabled:rulesVersion===2 && configAccess.rankingEnabled===true,
    submissionEnabled:!teacherTools && !p.teacherTrial && (p.schoolYear==null || p.schoolYear==="TEST"),
    getToken:()=>user.getIdToken(),
    isActive:()=>active && !leaving && auth.currentUser?.uid===user.uid
  });
  useSession({...save,access,rankingProvider});
  await import("./main.js");
  tell(save.dirty()?"저장 대기":"저장됨");
  if (teacherTools && !restoring && active && !leaving) entry.showModal();
}
for(const b of dialog.querySelectorAll("[data-login]")) b.onclick=async()=>{
  if (unlocking) return;
  unlocking=true;
  try {
    if (![1,2].includes(rulesVersion)) throw Error("관리자의 준비 확인이 필요합니다.");
    await enter("google");
  } catch(e){
    if (["auth/popup-closed-by-user","auth/cancelled-popup-request"].includes(e.code)) tell("");
    else if(e.code==="auth/network-request-failed") tell("인터넷 연결을 확인해 주세요.");
    else tell("입장하지 못했습니다. 다시 시도해 주세요.");
    if (!active) {
      $("#google-profile").hidden=true;
      $("#account-choice").hidden=false;
    }
  }
  finally {unlocking=false;}
};

async function leave(notice="",broadcast=true) {
  if (!active || leaving) return;
  leaving=true;
  const uid=auth.currentUser?.uid;
  document.dispatchEvent(new Event("session-lock"));
  document.body.inert=true;
  document.body.style.visibility="hidden";
  try {
    await Promise.race([save.flush(),new Promise((_,reject)=>setTimeout(()=>reject(Error("저장 시간 초과")),4000))]);
  } catch {
    notice += " 서버 저장이 완료되지 않았습니다. 같은 탭에서 다시 로그인해 임시 저장본을 확인하세요.";
  }
  if (notice) sessionStorage.setItem("bridge-challenge.notice",notice.trim());
  if (broadcast && uid) locks?.postMessage(uid);
  active=false;
  stopWatching.splice(0).forEach(stop=>stop());
  sessionStorage.removeItem(activityKey);
  sessionStorage.removeItem("bridge-challenge.mode");
  try { await signOut(auth); }
  finally { location.reload(); }
}
$("#logout").onclick=()=>leave();
function check() {
  const elapsed=Date.now()-Number(sessionStorage.getItem(activityKey));
  if (active && elapsed>=idle) {leave("45분 동안 조작이 없어 세션이 잠겼습니다.");return false;}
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
let classAction="login";
function classMode(action) {
  if (unlocking) return;
  classAction=action;
  const register=action==="register", reset=action==="redeemPinReset";
  $("#account-class > p").hidden=reset;
  $("#account-class > p").textContent=register?"실명 대신 닉네임을 사용하세요.":"PIN을 잊었다면 선생님께 재설정 코드를 받으세요.";
  $("#class-heading").textContent=reset?"PIN 재설정":register?"처음 참여":"다시 입장";
  $("#class-choice").hidden=true;
  $("#account-class").hidden=false;
  $("#start-pin-reset").hidden=action!=="login";
  $("#reset-code-row").hidden=!reset;
  $("#class-reset-code").required=reset;
  $("#class-reset-code").value="";
  $("#pin-confirm-row").hidden=action==="login";
  $("#class-pin-confirm").required=action!=="login";
  $("#class-pin").value=$("#class-pin-confirm").value="";
  $("#class-submit").textContent=reset?"새 PIN 저장 및 입장":register?"설계사 등록":"사무소 입장";
  tell("");
  $(reset?"#class-reset-code":"#join-code").focus();
}
function showClassChoice() {
  if (unlocking) return;
  $("#class-form").reset();
  $("#account-choice").hidden=true;
  $("#account-class").hidden=true;
  $("#class-choice").hidden=false;
  tell("");
  $("#class-register").focus();
}
$("#choose-class").onclick=showClassChoice;
$("#class-login").onclick=()=>classMode("login");
$("#class-register").onclick=()=>classMode("register");
$("#start-pin-reset").onclick=()=>classMode("redeemPinReset");
$("#class-back").onclick=()=>{
  if (classAction==="redeemPinReset") classMode("login");
  else showClassChoice();
};
$("#class-choice-back").onclick=()=>{$("#class-choice").hidden=true;$("#account-choice").hidden=false;tell("");$("#choose-class").focus();};
const studentErrors={
  "invalid-input":"수업코드와 숫자 6자리 PIN을 확인해 주세요.",
  "invalid-nickname":"닉네임은 한글·영문 등 문자, 숫자, 공백, 밑줄, 붙임표로 1~20자를 입력해 주세요.",
  "invalid-credentials":"수업코드, 닉네임, PIN 또는 수업 개방 여부를 확인해 주세요.",
  "invalid-attendance-number":"출석번호는 1~99 사이의 숫자로 입력해 주세요.",
  "attendance-taken":"이미 등록된 출석번호입니다. 선생님께 문의하세요.",
  "nickname-taken":"이 수업에서 이미 사용 중인 닉네임입니다.",
  "pin-mismatch":"PIN 번호가 일치하지 않습니다.",
  "invalid-reset":"재설정 코드가 만료되었거나 이미 사용되었습니다. 선생님께 새 코드를 받으세요.",
  "rate-limit":"입장 시도가 너무 많습니다. 잠시 후 다시 시도하거나 선생님께 문의해 주세요."
};
$("#class-form").onsubmit=async e=>{
  e.preventDefault();
  if (unlocking) return;
  if (rulesVersion!==2) {tell("학생 입장 준비 중입니다. 선생님께 문의해 주세요.");return;}
  const pin=$("#class-pin").value, confirm=$("#class-pin-confirm").value;
  if (classAction!=="login" && pin!==confirm) {tell(studentErrors["pin-mismatch"]);return;}
  const input={action:classAction,code:$("#join-code").value,nickname:$("#class-nickname").value,attendanceNumber:$("#class-attendance").value,pin};
  if (classAction==="register") input.confirm=confirm;
  if (classAction==="redeemPinReset") input.resetCode=$("#class-reset-code").value;
  $("#class-pin").value=$("#class-pin-confirm").value="";
  $("#class-reset-code").value="";
  unlocking=true;
  $("#class-submit").disabled=true;
  tell("입장 확인 중");
  try {
    const result=await bridgeRequest(input);
    await enter("class",{customToken:result.customToken});
  } catch (error) {
    if (app?.name==="class" && !active) await signOut(auth).catch(()=>{});
    tell(studentErrors[error.code] || serviceNotice(error) || "입장하지 못했습니다. 수업 상태와 인터넷 연결을 확인해 주세요.");
  } finally {
    unlocking=false;
    $("#class-submit").disabled=false;
  }
};
const readinessDB=getFirestore(initializeApp(appConfig,"readiness"));
if (localRanking) connectFirestoreEmulator(readinessDB,"127.0.0.1",18088);
async function prepareEntry(notice="") {
  gate();
  rulesVersion=undefined;
  const buttons=[$("#choose-class"),...dialog.querySelectorAll("[data-login]")];
  buttons.forEach(button=>button.disabled=true);
  tell(notice || "수업 서버 연결 확인 중");
  try {
    const marker=await getDocFromServer(doc(readinessDB,"config","access"));
    rulesVersion=marker.data()?.rulesVersion;
    if (![1,2].includes(rulesVersion)) throw Error();
    tell(notice);
    buttons.forEach(button=>button.disabled=false);
  } catch {
    // Permit navigating the class forms even while the readiness marker is unavailable.
    $("#choose-class").disabled=false;
    tell("수업 입장 준비 중 · 보안 규칙과 네트워크 연결을 확인하세요.");
  }
}
$("#open-account").onclick=()=>prepareEntry();

// Reuse existing account actions, including the teacher session and save guards.
const manageToggle = $("#manage-toggle"), manageItems = $("#manage-items");
function showManagement(open) {
  manageToggle.setAttribute("aria-expanded", String(open));
  manageItems.hidden = !open;
  if (!open) return;
  const signedIn = !$("#account-tools").hidden;
  for (const button of manageItems.children) {
    const id = button.dataset.control;
    const control = document.getElementById(id);
    button.hidden = id === "open-account" ? signedIn : !signedIn || control.hidden;
    button.disabled = control?.disabled ?? false;
  }
}
manageToggle.onclick = () => showManagement(manageItems.hidden);
manageItems.onclick = event => {
  const id = event.target.dataset.control;
  if (!id) return;
  showManagement(false);
  manageToggle.focus();
  document.getElementById(id)?.click();
};
document.addEventListener("click", event => {
  if (!manageItems.hidden && !event.target.closest("#management")) showManagement(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !manageItems.hidden) {
    showManagement(false);
    manageToggle.focus();
  }
});

async function restoreSession() {
  const notice=sessionStorage.getItem("bridge-challenge.notice");
  if (notice) sessionStorage.removeItem("bridge-challenge.notice");
  if (sessionStorage.getItem("bridge-challenge.mode")!=="google") {
    sessionStorage.removeItem(activityKey);
    if (notice) await prepareEntry(notice);
    return;
  }

  unlocking=true;
  let message="세션이 잠겼습니다. 다시 로그인해 주세요.";
  try {
    await connect("google");
    const last=Number(sessionStorage.getItem(activityKey));
    if (auth.currentUser && last>0 && Date.now()-last<idle) {
      gate();
      await enter("google",{restoring:true});
      return;
    }
    if (auth.currentUser) await signOut(auth);
  } catch {
    if (!active && auth?.currentUser) await signOut(auth).catch(()=>{});
    message="인증 상태를 복원하지 못했습니다. 다시 로그인해 주세요.";
  } finally {
    unlocking=false;
  }
  if (!active) {
    sessionStorage.removeItem(activityKey);
    sessionStorage.removeItem("bridge-challenge.mode");
    $("#google-profile").hidden=true;
    $("#account-choice").hidden=false;
    await prepareEntry(message);
  }
}
restoreSession();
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
  const prompt="현재 탭의 변경을 암호화 백업에 보존하고 서버 저장본으로 다시 열까요?";
  if (!confirm(app.name==="class"?prompt+" PIN으로 다시 입장해 주세요.":prompt)) return;
  leaving=true;active=false;
  document.dispatchEvent(new Event("session-lock"));
  await backup.keepCopyAndRestart();
  location.reload();
};

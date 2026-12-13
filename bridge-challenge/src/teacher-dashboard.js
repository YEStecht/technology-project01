import { serviceNotice } from "./bridge-api.js";
import { suggestClassName } from "./class-name.js";
import { MISSIONS } from "./missions.js";
import { bridgePreview, scoreGraph } from "./growth-visuals.js";
import { classRecord, findStudents, studentRecord } from "./teacher-stats.js";
import { failureLabel } from "./failure-statistics.js";
import "./teacher-dashboard.css";

const escape = value => String(value ?? "").replace(/[&<>"']/g,char=>({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
})[char]);
const sections = {"overview":"수업 현황", "missions":"미션 분석", "students":"학생 관리", "settings":"수업 설정"};
const button = (action,label,value="",kind="") =>
  `<button type="button" data-action="${action}" data-value="${escape(value)}" class="${kind}">${label}</button>`;
const metric = (label,value,detail="") =>
  `<div><dt>${label}</dt><dd>${value}</dd>${detail ? `<small>${detail}</small>` : ""}</div>`;
const percent = (value,total) => total ? (value/total).toLocaleString("ko-KR",{style:"percent",maximumFractionDigits:1}) : "—";
const empty = message => `<p class="teacher-empty">${message}</p>`;
const missionOptions = selected => MISSIONS.map((m,i)=>
  `<option value="${i}" ${i===selected?"selected":""}>${m.order}. ${escape(m.title)}</option>`).join("");
const metrics = row => metric("도전",row.total)+
  metric("승인",row.success,percent(row.success,row.total))+metric("보류",row.failure,percent(row.failure,row.total));

function attemptChart(rows,{students=false,selected=-1}={}) {
  if (!rows.some(row=>row.total || row.completed)) return empty("기록된 미션 활동이 없습니다.");
  const max=Math.max(1,...rows.map(row=>row.total));
  return `<div class="teacher-legend"><span>승인</span><span>보류</span></div>
    <div class="teacher-attempts">${rows.map((row,i)=>{
      const completion=students?`${row.completed}명 완료`:row.completed?"완료":"미완료";
      return `<div class="teacher-attempt" ${selected===i?'data-selected="true"':''}>
        ${button(students?"class-mission":"student-mission",`${row.mission.order}. ${escape(row.mission.title)}`,i,"teacher-link")}
        <span class="teacher-completed">${completion}</span>
        <div class="teacher-track" role="img" aria-label="승인 ${row.success}회, 보류 ${row.failure}회">
          <span class="teacher-pass" style="width:${100*row.success/max}%"></span>
          <span class="teacher-hold" style="width:${100*row.failure/max}%"></span>
        </div><small>${row.success} 승인 · ${row.failure} 보류</small></div>`;
    }).join("")}</div>`;
}

function reasonChart(reasons) {
  const entries=[...reasons].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0]));
  if (!entries.length) return empty("기록된 원인이 없습니다.");
  return `<ul class="teacher-reasons">${entries.map(([code,n])=>`<li><span>${escape(failureLabel(code))}</span>
    <meter min="0" max="${entries[0][1]}" value="${n}" aria-label="${n}회"></meter><b>${n}회</b></li>`).join("")}</ul>`;
}

function statusError(error,fallback) {
  return error?.status===401 || error?.status===403 || error?.code==="permission-denied"
    ? "교사 또는 수업 접근 권한을 확인할 수 없습니다."
    : serviceNotice(error) || fallback;
}

export function openTeacherDashboard({request:send, readSave, isActive}) {
  if (!isActive() || document.querySelector("#teacher-dashboard")) return;
  const panel = document.createElement("dialog");
  panel.id = "teacher-dashboard";
  panel.className = "teacher-dialog teacher-page";
  panel.setAttribute("aria-labelledby","teacher-title");
  panel.innerHTML = `<header class="teacher-header"><h1 id="teacher-title">교사 대시보드</h1>
    ${button("close","게임으로 이동")}</header>
    <div class="teacher-toolbar"></div><nav class="teacher-nav" aria-label="대시보드 메뉴"></nav>
    <output class="teacher-status" aria-live="polite"></output>
    <div class="teacher-content"></div>`;
  const reset = document.createElement("dialog");
  reset.className = "teacher-dialog teacher-reset";
  reset.setAttribute("aria-labelledby","teacher-reset-title");
  document.body.append(panel,reset);
  const toolbar=panel.querySelector(".teacher-toolbar"), nav=panel.querySelector(".teacher-nav");
  const status=panel.querySelector(".teacher-status"), content=panel.querySelector(".teacher-content");
  let testOnly=false;
  const request=(action,fields={})=>send(action,testOnly?{...fields,schoolYear:"TEST"}:fields);
  let classes=[], classId="", section="overview", studentUid="", missionIndex=0, studentMission=0;
  let roster=[], classroom=null, generation=0, rosterState="idle", recordsState="idle";
  let listState="loading", problem="", busy=false, query="", order="progress";
  const valid = () => panel.open && isActive();
  function stillCurrent(version) { return valid() && version===generation; }
  const currentClass = () => classes.find(room=>room.id===classId);

  function close() {
    generation++;
    if (reset.open) reset.close();
    reset.remove();
    panel.remove();
    document.removeEventListener("session-lock",close);
    if (isActive()) document.dispatchEvent(new Event("teacher-dashboard-closed"));
  }
  panel.addEventListener("close",close);
  document.addEventListener("session-lock",close);
  reset.addEventListener("close",()=>{reset.replaceChildren();});
  panel.showModal();

  function render() {
    if (!valid()) return;
    const room=currentClass();
    const loading=listState==="loading";
    toolbar.innerHTML=`<button type="button" data-action="test-only" aria-pressed="${testOnly}" ${busy||loading?"disabled":""}>${testOnly?"✓ ":""}TEST 사무소만</button>
      <label>수업 <select data-field="class" ${busy||loading||!classes.length?"disabled":""}>
      ${classes.length?classes.map(item=>`<option value="${escape(item.id)}" ${item.id===classId?"selected":""}>${item.schoolYear==="TEST"?"[TEST] ":""}${escape(item.name)}</option>`).join("")
        :`<option>${loading?"불러오는 중":"수업 없음"}</option>`}</select></label>
      ${room?`<span class="teacher-code"><code>${escape(room.code)}</code>${button("copy-class","수업코드 복사")}</span>`:""}
      ${button("refresh","새로고침")}`;
    nav.innerHTML=Object.entries(sections).map(([id,label])=>`<button type="button" data-action="section" data-value="${id}"
      ${section===id?'aria-current="page"':''} ${busy?"disabled":""}>${label}</button>`).join("");
    toolbar.querySelector('[data-action="refresh"]').disabled=busy||loading;
    if (loading) {content.innerHTML=empty("수업 목록을 불러오는 중입니다.");return;}
    if (listState==="error") {content.innerHTML=`<p role="alert">${escape(problem)}</p>`;return;}
    if (section==="settings") {renderSettings(room);return;}
    if (!room) {
      content.innerHTML=`<h2>${sections[section]}</h2>${empty("등록된 수업이 없습니다.")}${button("section","수업 만들기","settings","teacher-primary")}`;
      return;
    }
    if (rosterState==="error" || recordsState==="error") {
      content.innerHTML=`<h2>${sections[section]}</h2><p role="alert">${escape(problem)}</p>`;
      return;
    }
    if (recordsState!=="ready") {
      content.innerHTML=`<h2>${sections[section]}</h2>${empty("학생 기록을 불러오는 중입니다.")}`;
      return;
    }
    if (section==="overview") renderOverview(room);
    else if (section==="missions") renderMission();
    else if (studentUid) renderStudent();
    else {
      content.innerHTML=`<h2 tabindex="-1">학생 관리</h2>${searchControls(true)}<div class="teacher-roster"></div>`;
      renderRoster();
    }
  }

  function renderOverview(room) {
    content.innerHTML=`<div class="teacher-heading"><h2>${escape(room.name)} · 수업 현황</h2>
      <span>${room.active?"활성":"비활성"}</span></div>
      <dl class="teacher-metrics">${metric("등록 학생",`${classroom.registered}명`)}${metrics(classroom)}</dl>
      <h3>미션별 완료 및 승인·보류</h3>${attemptChart(classroom.missions,{students:true})}`;
  }

  function renderMission() {
    const row=classroom.missions[missionIndex];
    content.innerHTML=`<div class="teacher-heading"><h2>미션 분석</h2>
      <label>미션 <select data-field="mission">${missionOptions(missionIndex)}</select></label></div>
      <dl class="teacher-metrics">${metrics(row)}${metric("완료",`${row.completed} / ${classroom.registered}명`)}</dl>
      <h3>보류 원인</h3>${reasonChart(row.reasons)}
      ${row.reasons.size?'<p class="teacher-note">원인 집계가 시작된 뒤의 기록입니다. 한 번의 보류에 여러 원인이 포함될 수 있습니다.</p>':""}
      ${row.latest.size?`<h3>이전 저장본의 최근 원인</h3><p class="teacher-note">학생별로 남아 있는 최근 원인을 한 번씩 집계했습니다.</p>${reasonChart(row.latest)}`:""}`;
  }

  function searchControls(sort) {
    return `<div class="teacher-search"><label>닉네임 검색 <input type="search" data-field="search" value="${escape(query)}"></label>
      ${sort?`<label>정렬 <select data-field="sort"><option value="progress" ${order==="progress"?"selected":""}>진행률</option>
        <option value="attempts" ${order==="attempts"?"selected":""}>도전 횟수</option></select></label>`:""}</div>`;
  }

  function renderRoster() {
    const target=content.querySelector(".teacher-roster");
    if (!target) return;
    const settings=section==="settings";
    if (rosterState==="loading") {target.innerHTML=empty("학생 목록을 불러오는 중입니다.");return;}
    if (rosterState==="error") {target.innerHTML=`<p role="alert">${escape(problem)}</p>`;return;}
    if (!roster.length) {target.innerHTML=empty("등록된 학생이 없습니다.");return;}
    const matches=findStudents(roster,query,settings?"nickname":order);
    if (!matches.length) {target.innerHTML=empty("검색 결과가 없습니다.");return;}
    target.innerHTML=`<table><thead><tr><th scope="col">닉네임</th>
      ${settings?'<th scope="col">관리</th>':'<th scope="col">완료 미션</th><th scope="col">도전</th><th scope="col">승인</th><th scope="col">보류</th>'}
      </tr></thead><tbody>${matches.map(student=>settings
      ? `<tr><th scope="row">${escape((student.attendanceNumber == null ? "" : `${student.attendanceNumber}번 · `)+student.nickname)}</th><td>${button("reset","PIN 재설정",student.uid)}</td></tr>`
      : `<tr><th scope="row">${button("student",escape((student.attendanceNumber == null ? "" : `${student.attendanceNumber}번 · `)+student.nickname),student.uid,"teacher-link")}</th>
        <td>${student.completed}/${MISSIONS.length}</td><td>${student.total}</td><td>${student.success}</td><td>${student.failure}</td></tr>`).join("")}</tbody></table>`;
  }

  function renderStudent() {
    const student=roster.find(row=>row.uid===studentUid);
    if (!student) {studentUid="";render();return;}
    const row=student.missions[studentMission];
    const graph=scoreGraph(row.history,row.best);
    content.innerHTML=`<div class="teacher-heading"><div>${button("student-back","← 학생 목록","","teacher-link")}
      <h2 tabindex="-1">${escape((student.attendanceNumber == null ? "" : `${student.attendanceNumber}번 · `)+student.nickname)} · 성장 기록</h2></div>${button("reset","PIN 재설정",student.uid)}</div>
      <dl class="teacher-metrics">${metric("미션 완료",`${student.completed} / ${MISSIONS.length}`)}${metrics(student)}</dl>
      <h3>미션별 도전</h3>${attemptChart(student.missions,{selected:studentMission})}
      <section class="teacher-detail"><div class="teacher-heading"><h3>승인 기록 및 교량</h3>
        <label>미션 <select data-field="student-mission">${missionOptions(studentMission)}</select></label></div>
        <p>도전 ${row.total}회 · 승인 ${row.success}회 · 보류 ${row.failure}회</p>
        <div class="teacher-work"><section><b>최고 승인 점수 ${row.best===null?"—":`${row.best}점`}</b>
          ${graph||empty("저장된 승인 점수 변화가 없습니다.")}</section>
          <section><b>저장된 최고 승인 교량</b><div class="gallery-large">
          ${row.work?.design?bridgePreview(row.mission,row.work.design):empty("저장된 설계가 없습니다.")}</div>
          ${row.work?.design?`<small>${row.work.score.total}점 · 열람 전용</small>`:""}</section></div>
      </section>`;
  }

  function renderSettings(room) {
    content.innerHTML=`<h2>수업 설정</h2><form data-form="create" class="teacher-form teacher-create">
      <label>새 TEST 사무소 이름 <input name="name" maxlength="80" value="${escape(suggestClassName(classes.map(room=>room.name)))}" required></label>${button("suggest-name","이름 추천")}<button class="teacher-primary">TEST 사무소 생성</button></form>
      ${room?`<form data-form="update" class="teacher-form">
        <h3>수업 정보</h3><label>수업 이름 <input name="name" value="${escape(room.name)}" maxlength="80" required></label>
        <fieldset><legend>이용 설정</legend>
        <label><input name="active" type="checkbox" ${room.active?"checked":""}> 수업 활성화</label>
        <label><input name="chapter1" type="checkbox" ${room.chapters?.chapter1?"checked":""}> 챕터 1 이용 허용</label>
        <label><input name="chapter2" type="checkbox" ${room.chapters?.chapter2?"checked":""}> 챕터 2 · 준비 중</label>
        <label><input name="chapter3" type="checkbox" ${room.chapters?.chapter3?"checked":""}> 챕터 3 · 준비 중</label>
        <p class="teacher-note">챕터 2·3 설정은 저장되며 현재 플레이할 수 없습니다.</p>
        <label><input name="freeDesign" type="checkbox" ${room.freeDesign?"checked":""}> 자유 설계 허용</label>
        </fieldset><button class="teacher-primary">변경 저장</button></form>
        <h3>학생 PIN 관리</h3>${searchControls(false)}<div class="teacher-roster"></div>`:""}`;
    renderRoster();
  }

  async function loadClasses(preferred=classId) {
    const version=++generation;
    listState="loading";
    classes=[];
    classId="";
    roster=[];
    classroom=null;
    render();
    try {
      const result=await request("listClasses");
      if (!stillCurrent(version)) return;
      if (!Array.isArray(result.classes)) throw Error("Invalid class list");
      classes=testOnly?result.classes.filter(room=>room.schoolYear==="TEST"):result.classes;
      listState="ready";
      await selectClass(classes.find(room=>room.id===preferred)?.id ?? classes[0]?.id ?? "");
    } catch(error) {
      if (!stillCurrent(version)) return;
      listState="error";
      problem=statusError(error,"수업 목록을 불러오지 못했습니다. 새로고침해 주세요.");
      render();
    }
  }

  async function selectClass(id) {
    const version=++generation;
    classId=id;
    studentUid="";
    studentMission=0;
    query="";
    roster=[];
    classroom=null;
    rosterState=id?"loading":"idle";
    recordsState="idle";
    status.textContent="";
    render();
    if (!id) return;
    try {
      const result=await request("listStudents",{classId:id});
      if (!stillCurrent(version)) return;
      if (!Array.isArray(result.students)) throw Error("Invalid student list");
      roster=result.students;
      rosterState="ready";
      if (section==="settings") renderRoster();
      else render();
      if (section!=="settings") await loadRecords();
    } catch(error) {
      if (!stillCurrent(version)) return;
      rosterState="error";
      problem=statusError(error,"학생 목록을 불러오지 못했습니다. 새로고침해 주세요.");
      if (section==="settings") renderRoster();
      else render();
    }
  }

  async function loadRecords() {
    if (rosterState!=="ready" || recordsState!=="idle") return;
    const version=generation;
    recordsState="loading";
    render();
    try {
      const records=[];
      for (let start=0; start<roster.length && stillCurrent(version); start+=8) {
        records.push(...await Promise.all(roster.slice(start,start+8).map(async student=>
          studentRecord(student,await readSave(student.uid)))));
      }
      if (!stillCurrent(version)) return;
      roster=records;
      classroom=classRecord(records);
      recordsState="ready";
      if (section!=="settings") render();
    } catch(error) {
      if (!stillCurrent(version)) return;
      recordsState="error";
      problem=statusError(error,"학생 기록을 불러오지 못했습니다. 새로고침해 주세요.");
      if (section!=="settings") render();
    }
  }

  async function saveSettings(form) {
    if (busy || !valid()) return;
    const data=new FormData(form);
    const name=data.get("name").trim();
    if (!name) {status.textContent="수업 이름을 입력해 주세요.";return;}
    const creating=form.dataset.form==="create";
    const version=generation;
    busy=true;
    let saved=false;
    const fields=[...form.querySelectorAll("input:enabled, button:enabled")];
    for (const field of fields) field.disabled=true;
    toolbar.querySelector("select").disabled=true;
    status.textContent="저장 중입니다.";
    try {
      const result=creating
        ? await request("createClass",{name})
        : await request("updateClass",{classId,name,active:data.has("active"),
          chapters:{chapter1:data.has("chapter1"),chapter2:data.has("chapter2"),chapter3:data.has("chapter3")},
          freeDesign:data.has("freeDesign")});
      if (!stillCurrent(version)) return;
      if (creating) {
        classes=[...classes,result.class];
        await selectClass(result.class.id);
      } else {
        classes=classes.map(room=>room.id===classId?result.class:room);
      }
      saved=true;
      if (valid()) status.textContent=creating?"TEST 사무소를 만들었습니다.":"수업 설정을 저장했습니다.";
    } catch(error) {
      if (stillCurrent(version)) status.textContent=statusError(error,"저장하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      busy=false;
      if (valid() && saved) render();
      else if (stillCurrent(version)) {
        for (const field of fields) field.disabled=false;
        toolbar.querySelector("select").disabled=!classes.length;
      }
    }
  }

  async function clipboard(text,target) {
    try {
      await navigator.clipboard.writeText(text);
      if (valid() && target.isConnected) target.textContent="복사했습니다.";
    } catch {
      if (valid() && target.isConnected) target.textContent="자동 복사에 실패했습니다. 화면에서 코드를 선택해 복사해 주세요.";
    }
  }

  function showReset(uid) {
    const student=roster.find(row=>row.uid===uid);
    if (!student || reset.open) return;
    const version=generation, id=classId;
    reset.innerHTML=`<h2 id="teacher-reset-title">PIN 재설정</h2><p><b>${escape((student.attendanceNumber == null ? "" : `${student.attendanceNumber}번 · `)+student.nickname)}</b> 학생의 코드를 발급할까요?</p>
      <p>발급 즉시 기존 PIN과 학생 세션이 무효화됩니다. 학습 기록은 유지됩니다.</p>
      <div class="teacher-reset-result"></div><output aria-live="polite"></output>
      <div class="teacher-reset-actions">${button("issue","재설정 코드 발급","","teacher-primary")}${button("reset-close","닫기")}</div>`;
    reset.showModal();
    const issue=reset.querySelector('[data-action="issue"]'), closeButton=reset.querySelector('[data-action="reset-close"]');
    closeButton.onclick=()=>reset.close();
    const message=reset.querySelector("output");
    issue.onclick=async()=>{
      if (!stillCurrent(version) || issue.disabled) return;
      issue.disabled=true;
      closeButton.disabled=true;
      reset.oncancel=event=>event.preventDefault();
      message.textContent="발급 중입니다.";
      try {
        const {resetCode,expiresAt}=await request("issuePinReset",{classId:id,studentUid:uid});
        if (!stillCurrent(version) || !reset.open) return;
        const time=new Date(expiresAt).toLocaleTimeString("ko-KR",{hour:"2-digit",minute:"2-digit"});
        reset.querySelector(".teacher-reset-result").innerHTML=`<p><code>${escape(resetCode)}</code></p>
          <p>1회 사용 · 15분 유효 · 만료 ${escape(time)}</p>${button("copy-reset","재설정 코드 복사")}`;
        reset.querySelector('[data-action="copy-reset"]').onclick=()=>clipboard(resetCode,message);
        issue.hidden=true;
        message.textContent="코드를 발급했습니다.";
      } catch(error) {
        if (stillCurrent(version) && reset.open) message.textContent=statusError(error,"코드를 발급하지 못했습니다.");
        issue.disabled=false;
      } finally {
        closeButton.disabled=false;
        reset.oncancel=null;
        if (reset.open && issue.hidden) reset.querySelector('[data-action="copy-reset"]').focus();
      }
    };
  }

  panel.addEventListener("click",event=>{
    const control=event.target.closest("[data-action]");
    if (!control || !valid()) return;
    const {action,value}=control.dataset;
    if (action==="close") {panel.close();return;}
    if (busy) return;
    if (action==="suggest-name") {
      const input=content.querySelector('[data-form="create"] input[name="name"]');
      if (input) {input.value=suggestClassName([...classes.map(room=>room.name),input.value]);input.focus();}
      return;
    }
    if (action==="test-only") {
      testOnly=!testOnly;
      status.textContent="";
      loadClasses();
    }
    else if (action==="refresh") loadClasses();
    else if (action==="copy-class" && currentClass()) clipboard(currentClass().code,status);
    else if (action==="reset") showReset(value);
    else {
      if (action==="section" && Object.hasOwn(sections,value)) {section=value;studentUid="";query="";}
      if (action==="class-mission") {section="missions";missionIndex=Number(value);}
      if (action==="student") {studentUid=value;studentMission=0;}
      if (action==="student-back") studentUid="";
      if (action==="student-mission") studentMission=Number(value);
      status.textContent="";
      render();
      if (section!=="settings") loadRecords();
      if (action==="student" || action==="student-back") content.querySelector("h2")?.focus();
      if (action==="section") nav.querySelector('[aria-current="page"]')?.focus();
    }
  });
  panel.addEventListener("change",event=>{
    const {field}=event.target.dataset, value=event.target.value;
    if (field==="class" && !busy) selectClass(value);
    if (field==="sort") {order=value;renderRoster();}
    if (field==="mission" || field==="student-mission") {
      if (field==="mission") missionIndex=Number(value);
      else studentMission=Number(value);
      render();
      content.querySelector(`[data-field="${field}"]`)?.focus();
    }
  });
  panel.addEventListener("input",event=>{
    if (event.target.dataset.field==="search") {query=event.target.value;renderRoster();}
  });
  panel.addEventListener("submit",event=>{
    event.preventDefault();
    saveSettings(event.target);
  });
  loadClasses();
}

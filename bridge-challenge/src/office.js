import { approvalHistory, bridgePreview, count, scoreGraph } from "./growth-visuals.js";
import { learningCard } from "./workbench.js";
import { missionArtUrl } from "./mission-art.js";
import { CHAPTER, FREE, MISSIONS, missionById } from "./missions.js";
import { TOOLS } from "./construction-tools.js";
import { TRAFFIC } from "./traffic.js";
import { createRankingProvider, rankingFixtureMode } from "./ranking-data.js";
import "./office.css";
import "./ranking.css";
import {sound} from "./game-controls.js";

const asset = path => import.meta.env.BASE_URL + "assets/" + path;
const senders = ["통학길 주민 대표", "자전거길 안내원", "마을 농부", "구조대원", "협곡 조사원", "현장 기사", "항구 선장", "도시 시장"];
const english = {road:"Road deck", erase:"Eraser", pier:"Pier", truss:"Truss", rib:"Arch rib", tower:"Tower", cable:"Stay cable"};
const stroke = {road:"M10 38H90", erase:"M10 38H90", pier:"M50 48V16", truss:"M8 40L50 10L92 40", rib:"M8 40Q50 -12 92 40", tower:"M50 47V6", cable:"M25 8L82 42"};
const button = (action, label) => `<button type="button" data-action="${action}">${label}</button>`;
const escapeText = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
export const toolDiagram = id => `<svg viewBox="0 0 100 52" aria-hidden="true" class="demo ${id}"><path d="${stroke[id]}"/></svg>`;
// Small enamel-style pictograms share their ink and accent colours with the controls.
const symbols = {
  list:'<path fill="var(--enamel)" d="M5 4h14v17H5z"/><path d="M9 3h6v3H9zM8 15l3-4 5 5M8 18h8"/>',
  book:'<path fill="var(--enamel)" d="M2 5q5-2 10 1 5-3 10-1v14q-5-2-10 1-5-3-10-1z"/><path d="M12 6v14"/>',
  cup:'<path d="M6 5H2q0 7 6 7m10-7h4q0 7-6 7"/><path fill="var(--enamel)" d="M6 3h12l-1 8q-1 5-5 5t-5-5z"/><path d="M12 16v4m-5 1h10"/>',
  free:'<path fill="var(--enamel)" d="m3 20 2-7L16 2l5 5L10 18z"/><path d="m6 13 4 4M14 5l5 5"/>',
  lock:'<path d="M8 11V8a4 4 0 0 1 8 0v3"/><rect x="5" y="10" width="14" height="11" rx="3" fill="var(--enamel)"/><path d="M12 14v3"/>',
  span:'<path d="M2 17h20M4 17V8m16 9V8M4 9q8 11 16 0M9 14v3m6-3v3"/>',
  traffic:'<path fill="var(--enamel)" d="M2 7h12v10H2zm12 3h4l4 4v3h-8z"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  limit:'<path d="M2 7q10 6 20 0M12 12v8m-4-4 4 4 4-4"/>',
};
const icon = name => `<svg class="office-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${symbols[name]}</svg>`;

function guideProfileKey() {
  const name = typeof document === "undefined" ? "" : document.querySelector("#account-name")?.textContent?.trim() || "";
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) { hash ^= name.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return "bridge-challenge.guide-seen." + (name ? (hash >>> 0).toString(36) : "guest");
}
const guideCursor = cls => `<span class="g-cursor ${cls}" aria-hidden="true"><svg viewBox="0 0 28 32"><path d="M4 2.5v24l6.4-5.2 4.2 8.2 4.2-2.1-4.1-8.1H24z"/></svg><i></i></span>`;
function guideTool(id) {
  if (typeof document !== "undefined") {
    const svg = document.querySelector(`.game-shell button[data-tool="${id}"] svg`);
    if (svg) return svg.outerHTML;
  }
  return toolDiagram(id);
}
const guideDefs = id => `<defs>
  <pattern id="${id}-grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#789086" stroke-width=".8" opacity=".55"/></pattern>
  <marker id="${id}-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3.4" markerHeight="3.4" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#1870da"/></marker>
  <marker id="${id}-red-start" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3.4" markerHeight="3.4" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#cd443c"/></marker>
  <marker id="${id}-red-end" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3.4" markerHeight="3.4" orient="auto"><path d="M10 0L0 5L10 10Z" fill="#cd443c"/></marker>
  <marker id="${id}-gray" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3.4" markerHeight="3.4" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#737777"/></marker>
</defs>`;
const guideCanvasBase = id => `<rect width="960" height="520" fill="#d5e5eb"/>
  <path d="M0 310H220L260 350H320L360 520H600L640 350H700L740 310H960V520H0Z" fill="#cddcba"/>
  <path d="M320 350H640V520H320Z" fill="#a9d3dd"/>
  <rect width="960" height="520" fill="url(#${id}-grid)"/>
  <path d="M0 310H230M730 310H960" stroke="#344e62" stroke-width="14"/>
  <path d="M212 310H248L240 342H220Z" fill="#87949b"/>
  <path d="M712 310H748L740 342H720Z" fill="#87949b"/>
  <path d="M212 310H248M712 310H748" stroke="#65747c" stroke-width="4"/>`;
const guideNodePoints = [[230, 310], [292.5, 210], [355, 310], [417.5, 210], [480, 310], [542.5, 210], [605, 310], [667.5, 210], [730, 310]];
const guideNodes = (built = false) => `<g class="g-nodes${built ? " is-built" : ""}">${guideNodePoints.map(([x, y], i) => `<circle class="${i === 0 || i === guideNodePoints.length - 1 ? "is-fixed" : ""}" cx="${x}" cy="${y}" r="7"/>`).join("")}</g>`;
const guideCompleteBridge = `<g class="g-complete">
  <path class="g-road-line" pathLength="1" d="M230 310H730"/>
  <path class="g-top-line" pathLength="1" d="M292.5 210H667.5"/>
  <path class="g-d1" pathLength="1" d="M230 310L292.5 210"/><path class="g-d2" pathLength="1" d="M292.5 210L355 310"/>
  <path class="g-d3" pathLength="1" d="M355 310L417.5 210"/><path class="g-d4" pathLength="1" d="M417.5 210L480 310"/>
  <path class="g-d5" pathLength="1" d="M480 310L542.5 210"/><path class="g-d6" pathLength="1" d="M542.5 210L605 310"/>
  <path class="g-d7" pathLength="1" d="M605 310L667.5 210"/><path class="g-d8" pathLength="1" d="M667.5 210L730 310"/>
  <path class="g-pier-line" pathLength="1" d="M480 310V470"/><path class="g-pier-cap" d="M450 310H510"/></g>`;

const guideScene1 = () => `<div class="guide-stage g-scene s1" style="background-image:url('${asset("backgrounds/office.webp")}')" aria-hidden="true">
  <img class="s1-closed" src="${asset("letters/letter-closed.png")}" alt="">
  <img class="s1-open" src="${asset("letters/letter-open.png")}" alt="">
  <article class="s1-card"><header class="s1-who"><img src="${asset("npc/mission-01/talk.png")}" alt=""><span><b>통학길 주민 대표</b><small>새 의뢰</small></span></header>
    <strong>걸어서 학교로</strong>
    <span>현장 조건 · 작은 개울</span><span>지정 통행 · 보행자</span>
    <em>의뢰 수락 ▸</em><b class="s1-stamp">수락 완료</b></article>
  ${guideCursor("c1")}
</div>`;

const guideScene2 = () => {
  const id = "g2";
  return `<div class="guide-stage g-scene s2" aria-hidden="true">
    <div class="g-board"><svg viewBox="0 0 960 520" preserveAspectRatio="xMidYMid slice">${guideDefs(id)}${guideCanvasBase(id)}
      <path class="g-road-line" pathLength="1" d="M230 310H730"/>
      <path class="g-top-line" pathLength="1" d="M292.5 210H667.5"/>
      <path class="g-d1" pathLength="1" d="M230 310L292.5 210"/><path class="g-d2" pathLength="1" d="M292.5 210L355 310"/>
      <path class="g-d3" pathLength="1" d="M355 310L417.5 210"/><path class="g-d4" pathLength="1" d="M417.5 210L480 310"/>
      <path class="g-d5" pathLength="1" d="M480 310L542.5 210"/><path class="g-d6" pathLength="1" d="M542.5 210L605 310"/>
      <path class="g-d7" pathLength="1" d="M605 310L667.5 210"/><path class="g-d8" pathLength="1" d="M667.5 210L730 310"/>
      <path class="g-pier-line" pathLength="1" d="M480 310V470"/><path class="g-pier-cap" d="M450 310H510"/>
      ${guideNodes()}
    </svg></div>
    <div class="g-tools"><span class="g-tool gt-road">${guideTool("road")}<b>도로</b></span><span class="g-tool gt-truss">${guideTool("truss")}<b>부재</b></span><span class="g-tool gt-pier">${guideTool("pier")}<b>교각</b></span></div>
    ${guideCursor("c2")}
  </div>`;
};

const guideScene3 = () => {
  const id = "g3";
  return `<div class="guide-stage g-scene s3" aria-hidden="true">
    <div class="g-board"><div class="g-view3"><svg viewBox="0 0 960 520" preserveAspectRatio="xMidYMid slice">${guideDefs(id)}${guideCanvasBase(id)}
      ${guideCompleteBridge}
      <path class="g-bad" pathLength="1" d="M480 310L542.5 210"/>
      <path class="g-fix" pathLength="1" d="M480 310L542.5 210"/>
      ${guideNodes(true)}
    </svg></div></div>
    <div class="g-tools"><span class="g-tool gt-erase">${guideTool("erase")}<b>지우개</b></span><span class="g-tool gt-truss3">${guideTool("truss")}<b>부재</b></span></div>
    <div class="g-camera"><span class="g-cam gt-pan"><svg viewBox="0 0 48 48"><path d="M24 4v40M4 24h40M24 4l-4 6M24 4l4 6M24 44l-4-6M24 44l4-6M4 24l6-4M4 24l6 4M44 24l-6-4M44 24l-6 4" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg></span><span class="g-cam gt-zoomout">−</span><span class="g-cam gt-zoomin">＋</span></div>
    ${guideCursor("c3")}
  </div>`;
};

const guideForceScene = () => {
  const id = "gf";
  return `<div class="guide-stage g-scene s-force" aria-hidden="true">
    <div class="g-forceboard"><svg viewBox="0 0 960 520" preserveAspectRatio="xMidYMid meet">${guideDefs(id)}
      <path class="gf-divider" d="M120 260H840"/>
      <path class="gf-bar gf-bar-t" pathLength="1" d="M300 160H660"/>
      <path class="gf-arrow gf-out-l" pathLength="1" d="M300 160H225" marker-end="url(#${id}-blue)"/>
      <path class="gf-arrow gf-out-r" pathLength="1" d="M660 160H735" marker-end="url(#${id}-blue)"/>
      <path class="gf-bar gf-bar-c" pathLength="1" d="M300 360H660"/>
      <path class="gf-arrow gf-in-l" pathLength="1" d="M225 360H300" marker-end="url(#${id}-red-start)"/>
      <path class="gf-arrow gf-in-r" pathLength="1" d="M735 360H660" marker-end="url(#${id}-red-start)"/>
    </svg>
    <span class="g-flabel gf-label-t"><b>인장</b><small>당기는 힘</small></span>
    <span class="g-flabel gf-label-c"><b>압축</b><small>누르는 힘</small></span>
    <span class="gf-note">당기면 <b>인장</b>, 누르면 <b>압축</b>이에요.</span></div>
  </div>`;
};

const guideTrafficScene = () => {
  const id = "g4";
  return `<div class="guide-stage g-scene s4" aria-hidden="true">
    <div class="s4-zoom">
      <div class="g-board"><svg viewBox="0 0 960 520" preserveAspectRatio="xMidYMid slice">${guideDefs(id)}${guideCanvasBase(id)}
        ${guideCompleteBridge}
        <g class="g-fcolors">
          <path class="g-fc-red" d="M292.5 210H667.5"/>
          <path class="g-fc-red" d="M417.5 210L480 310"/>
          <path class="g-fc-red" d="M480 310L542.5 210"/>
          <path class="g-fc-blue" d="M230 310L292.5 210"/>
          <path class="g-fc-blue" d="M355 310L417.5 210"/>
          <path class="g-fc-blue" d="M542.5 210L605 310"/>
          <path class="g-fc-blue" d="M667.5 210L730 310"/>
          <path class="g-fc-gray" d="M292.5 210L355 310"/>
          <path class="g-fc-gray" d="M605 310L667.5 210"/>
        </g>
        ${guideNodes(true)}
        <image class="g-car" x="230" y="267" width="64" height="36" preserveAspectRatio="xMidYMax meet" href="${asset("traffic/car-01.png")}"/>
      </svg></div>
      <span class="g-run">▶ 통행 실험</span>
    </div>
    <div class="g-legend"><span class="t">인장</span><span class="c">압축</span><span class="z">힘 없음</span></div>
    ${guideCursor("c4")}
  </div>`;
};

const guideFailureScene = () => {
  const id = "g5";
  return `<div class="guide-stage g-scene s5" aria-hidden="true">
    <div class="g-board"><svg viewBox="0 0 960 520" preserveAspectRatio="xMidYMid slice">${guideDefs(id)}${guideCanvasBase(id)}
      ${guideCompleteBridge}<path class="g-risk" pathLength="1" d="M480 310L542.5 210"/>
      <path class="g-reinforce" pathLength="1" d="M480 210V310"/>
      ${guideNodes(true)}
    </svg></div>
    <article class="g-result g-cause"><small>실험 결과</small><strong>보류</strong><span>가운데 부재가 약해요</span></article>
    <article class="g-result g-pass"><small>재실험 결과</small><strong>승인</strong>
      <div class="g-metrics"><span>경제성 <b>250</b><i style="--v:83%"></i></span><span>강도 <b>330</b><i style="--v:82%"></i></span><span>안정성 <b>240</b><i style="--v:80%"></i></span><span class="g-total">총점 <b>820</b></span></div>
      <small class="g-example">예시 점수 · 실제 기록 아님</small></article>
    <span class="g-run g-run5">▶ 다시 실험</span>
    <div class="g-legend g-legend5"><span class="risk">위험 부재</span></div>
    ${guideCursor("c5")}
  </div>`;
};

const guideRecordScene = () => {
  const heights = [32, 45, 28, 60, 38, 72, 52, 86];
  return `<div class="guide-stage g-scene s6" style="background-image:url('${asset("backgrounds/office.webp")}')" aria-hidden="true">
    <div class="s6-wrap">
      <article class="s6-panel s6-gallery"><small>나의 작품집 · 01</small>
        <svg class="s6-art" viewBox="0 0 200 110" preserveAspectRatio="xMidYMid meet"><rect width="200" height="110" fill="#e9dfc6"/><path d="M0 78H70V110H0ZM130 78H200V110H130Z" fill="#cddcba"/><path d="M70 78H130V110H70Z" fill="#b7dde6"/><path d="M25 78H175" stroke="#344e62" stroke-width="7"/><path d="M25 78L50 52L75 78L100 52L125 78L150 52L175 78" fill="none" stroke="#277eb0" stroke-width="4"/></svg>
        <strong>첫 다리</strong><span>최고 승인 860점</span><b class="s6-example">예시</b></article>
      <article class="s6-panel s6-growth"><header><strong>나의 성장 기록</strong><span>성장 기록</span></header>
        <div class="s6-bars">${heights.map(h => `<i style="--h:${h}%"></i>`).join("")}</div>
        <svg class="s6-line" viewBox="0 0 220 64" preserveAspectRatio="none"><polyline pathLength="1" points="8,54 42,48 74,50 108,36 140,30 174,20 206,12"/></svg>
        <small class="s6-fake">예시 그래프 · 실제 기록 아님</small>
        <span class="s6-secret">📖 설계의 비밀 열기</span></article>
    </div>
    <div class="s6-menu"><span>건설 의뢰</span><span class="hot">작품집</span><span class="off">명예의 전당 <small>준비 중</small></span><span>자유 설계</span></div>
    ${guideCursor("c6")}
  </div>`;
};

const guideScenes = [
  { title: "건설 의뢰 받기", caption: "의뢰를 확인하고 다리 설계를 시작하세요.", html: guideScene1 },
  { title: "다리 설계하기", caption: "도로와 부재를 연결해 튼튼한 다리를 만드세요.", html: guideScene2 },
  { title: "설계 수정하기", caption: "잘못 그려도 괜찮아요. 다시 고칠 수 있어요.", html: guideScene3 },
  { title: "인장과 압축", caption: "파란 부재는 당기는 인장, 빨간 부재는 누르는 압축이에요.", html: guideForceScene },
  { title: "통행 실험하기", caption: "차량을 통행시켜 부재에 걸리는 힘을 색으로 확인하세요.", html: guideTrafficScene },
  { title: "실패하고 개선하기", caption: "실패 원인을 확인하고 더 튼튼하게 보강하세요.", html: guideFailureScene },
  { title: "나의 설계 기록", caption: "완성한 다리와 성장 기록을 확인해 보세요.", html: guideRecordScene },
];

export function createOffice(progress, enter, getState, options = {}) {
  const root = document.querySelector("#office-flow");
  const editor = document.querySelector(".game-shell");
  let timer;
  let activeId, tutorialBack, letterBack;
  const fixtureMode = options.rankingProvider?.submissionEnabled ? null : rankingFixtureMode();
  const rankingProvider = fixtureMode ? createRankingProvider({fixtureMode}) : options.rankingProvider ?? createRankingProvider();
  let rankingState = null;
  let rankingSerial = 0;
  let rankingAbort = null;
  let artworkSerial = 0;
  let artworkAbort = null;
  let artworkLast = null;
  const visited = new Set();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const seenKey = guideProfileKey();
  // UI-only per-student flag: a short hash of the displayed nickname, never sent
  // anywhere and never mixed with mission progress, works, stats or scores.
  const guideSeen = () => { try { return localStorage.getItem(seenKey)==="1"; } catch { return false; } };
  const markGuideSeen = () => { try { localStorage.setItem(seenKey,"1"); } catch {} };
  let guideAutoPending = !guideSeen();
  const frameBox=root.parentElement;
  function fitPage(){
    if(root.hidden || !root.offsetHeight) return;
    root.style.setProperty("--page-fit", ["gallery", "work", "growth", "secret", "ranking", "artwork"].includes(root.dataset.screen) ? "1" : String(Math.min(1,(frameBox.clientHeight-2)/root.offsetHeight)));
  }
  const sizeObserver=new ResizeObserver(fitPage);
  sizeObserver.observe(frameBox);sizeObserver.observe(root);
  function page(name, html, actions) {
    clearInterval(timer);
    if (name !== "ranking") rankingAbort?.abort();
    if (name !== "artwork") artworkAbort?.abort();
    editor.hidden = true;
    frameBox.hidden=false;
    root.hidden = false;
    document.body.classList.toggle("guide-open", name === "tutorial");
    root.dataset.screen = name;
    document.querySelector("#back-office").hidden=name==="title";
    root.innerHTML = html;
    frameBox.scrollTop = 0;
    root.scrollTop = 0;
    fitPage();
    root.onclick = event => {
      const target = event.target.closest("[data-action]");
      if (!target) return;
      actions[target.dataset.action]?.(target, event);
    };
    root.focus({preventScroll:true});
    window.scrollTo(0, 0);
  }
  root.style.setProperty("--office-art", `url("${asset("backgrounds/office.webp")}")`);
  const creatorCredit = root.querySelector(".creator-credit");
  function scene(name, controls, actions) {
    page(name, `<div class="office-scene">${controls}</div>`, actions);
    if (creatorCredit) root.querySelector(".office-scene").prepend(creatorCredit);
  }
  function startEditor(id) {
    if (!progress.canEnter(id)) return;
    clearInterval(timer);
    root.hidden = true;
    frameBox.hidden=true;
    editor.hidden = false;
    enter(id);
    document.querySelector("#back-office").focus();
  }
  function home() {
    const complete = progress.chapterComplete;
    const free = progress.canEnter(FREE);
    const souvenir = (action, file, label) => button(action, `<img src="${asset(file)}" alt="${label}">`);
    scene("office", (complete ? souvenir("reward","rewards/rosette-01.png","첫 로제트 확인") +
      souvenir("letter","letters/letter-closed.png","시장의 축하 편지 열기") : "") +
      `<nav class="office-menu" aria-label="사무소 메뉴">${button("list",icon("list")+"건설 의뢰")}
      ${button("gallery",icon("book")+"작품집")}
      ${button("ranking",icon("cup")+"명예의 전당")}
      <button data-action="free" ${free ? "" : "disabled"}>${icon("free")}<span>자유 설계${free ? "" : "<small>"+icon("lock")+" 잠김</small>"}</span></button></nav>
      <div class="desk-help">${button("tutorial","이용 안내")}</div>`,
      {list, gallery, ranking:enterRanking, tutorial:()=>{tutorialBack=home;tutorial();}, free:()=>startEditor(FREE), letter:()=>{letterBack=home;letter();}, reward:()=>reward()});
    if (guideAutoPending) { guideAutoPending=false; tutorial(); }
  }
  function tabs(){return `<nav class="gallery-tabs">${button('gallery','나의 작품집')}${button('growth','나의 성장 기록')}</nav>`;}
  function gallery() {
    const state=getState(), actions={home,growth,gallery};
    const cards=MISSIONS.map(m=>{
      const best=progress.best(m.id), done=progress.approved(m.id), saved=state.works?.[m.id]?.best;
      const work=saved && (!best || saved.score?.total===best.total)?saved:null;
      actions[m.id]=()=>workDetail(m);
      const locked=!progress.canEnter(m.id)&&!done;
      return `<button class="gallery-card" data-action="${m.id}" aria-label="미션 ${m.order}: ${m.title}" ${!done?'disabled':''}><span class="gallery-art">${work?.design?bridgePreview(m,work.design):locked?icon('lock'):done?'이미지 없음':icon('free')}<small>${String(m.order).padStart(2,'0')}</small></span><span class="gallery-card-copy"><strong>${best?best.total+'점':locked?'잠김':done?'승인 완료':'미완료'}</strong></span></button>`;
    }).join('');
    page('gallery',`<section class="desk-paper wide gallery-paper">${tabs()}<div class="gallery-grid">${cards}</div></section>`,actions);
  }
  function statTiles(items) {
    return `<div class="gallery-stats" style="--stat-count:${items.length}">${items.map(([label,value])=>`<div><strong>${value}</strong><span>${label}</span></div>`).join('')}</div>`;
  }
  function radar(score){
    const values=[count(score.economy),count(score.strength),count(score.service)], max=[300,400,300], center=[120,88], axes=[[0,-55],[47.63,27.5],[-47.63,27.5]];
    const points=r=>axes.map(([x,y],i)=>[center[0]+x*r[i],center[1]+y*r[i]]);
    const polygon=p=>p.map(v=>v.join(',')).join(' ');
    const p=points(values.map((v,i)=>Math.min(1,v/max[i])**3)), colors=['#d6a12e','#518fce','#39a18a'];
    const grids=[.25,.5,.75,1].map(v=>`<polygon points="${polygon(points([v,v,v]))}" fill="none" stroke="#cbbda2"/>`).join('');
    const edges=p.map((a,i)=>{const b=p[(i+1)%3];return `<linearGradient id="radar-edge-${i}" gradientUnits="userSpaceOnUse" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"><stop stop-color="${colors[i]}"/><stop offset="1" stop-color="${colors[(i+1)%3]}"/></linearGradient><line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="url(#radar-edge-${i})" stroke-width="3" stroke-linecap="round"/>`;}).join('');
    const labels=[[120,12],[191,132],[49,132]].map(([x,y],i)=>`<text x="${x}" y="${y}" text-anchor="middle" font-size="12" fill="#493924">${['경제성','강도','안정성'][i]}</text><text x="${x}" y="${y+19}" text-anchor="middle" font-size="19" font-weight="bold" fill="${['#91631b','#356c9c','#287c68'][i]}">${values[i]}<tspan font-size="10">/${max[i]}</tspan></text>`).join('');
    return `<svg class="gallery-radar" viewBox="0 0 240 158" role="img" aria-label="경제성 ${values[0]}, 강도 ${values[1]}, 안정성 ${values[2]}">${grids}${points([1,1,1]).map(a=>`<line x1="120" y1="88" x2="${a[0]}" y2="${a[1]}" stroke="#cbbda2"/>`).join('')}<g class="radar-motion"><polygon points="${polygon(p)}" fill="#8caeb2" fill-opacity=".16"/>${edges}${p.map((a,i)=>`<circle cx="${a[0]}" cy="${a[1]}" r="3" fill="${colors[i]}"/>`).join('')}</g>${labels}</svg>`;
  }
  function workDetail(m) {
    const state=getState(), best=progress.best(m.id), saved=state.works?.[m.id]?.best;
    const work=saved && (!best || saved.score?.total===best.total)?saved:null, score=work?.score;
    page('work',`<section class="desk-paper wide gallery-paper"><header class="gallery-head"><h1>${String(m.order).padStart(2,'0')}. ${m.title}</h1>${button('gallery','‹ 작품집')}</header><div class="gallery-detail"><figure><div class="gallery-large">${work?.design?bridgePreview(m,work.design):'<p>저장된 최고 승인 작품이 없어요.</p>'}</div><figcaption>최고 승인 작품</figcaption>${progress.approved(m.id)?button('secret','📖 설계의 비밀'):''}</figure><div class="gallery-info"><span class="gallery-score-label">최고 승인 점수</span><div class="gallery-score"><strong>${best?.total??score?.total??'—'}</strong><span>/ 1000점</span></div>${score?radar(score):''}</div></div></section>`,{gallery,secret:()=>secret(m)});
  }
  function secret(m){page('secret',`<section class="desk-paper wide gallery-paper"><header class="gallery-head"><h1>설계의 비밀 ${String(m.order).padStart(2,'0')}</h1>${button('back','‹ 작품')}</header><article class="secret-note">${learningCard(m)}</article></section>`,{back:()=>workDetail(m)});}
  function growth(selected=MISSIONS[0].id){
    const state=getState(), rows=MISSIONS.map(m=>[count(state.stats?.[m.id]?.success),count(state.stats?.[m.id]?.failure)]), sums=rows.reduce((a,b)=>[a[0]+b[0],a[1]+b[1]],[0,0]);
    const max=Math.max(1,...rows.map(r=>r[0]+r[1]));
    const bars=rows.map(([s,f],i)=>`<button type="button" class="growth-bar" data-mission="${i}" aria-pressed="false" aria-label="미션 ${i+1}, 승인 ${s}회, 보류 ${f}회"><b data-count="${s+f}">${s+f}</b><span class="growth-stack" style="--delay:${i*45}ms"><i style="height:${100*f/max}%" class="growth-hold"></i><i style="height:${100*s/max}%" class="growth-pass"></i></span><span>${i+1}</span></button>`).join('');
    page('growth',`<section class="desk-paper wide gallery-paper">${tabs()}${statTiles([['미션 완료',`${MISSIONS.filter(m=>progress.approved(m.id)).length}/8`],['도전',sums[0]+sums[1]],['승인',sums[0]],['보류',sums[1]]])}<div class="growth-charts"><article><strong>미션별 도전 기록</strong><div class="growth-legend"><span>승인</span><span>보류</span></div><div class="growth-bars">${bars}</div><small>미션 번호 또는 막대를 눌러보세요.</small></article><article id="growth-detail" aria-live="polite"></article></div></section>`,{gallery,growth});
    function animateNumber(el, value, suffix=''){
      if(!el || reduced.matches || !Number.isFinite(value)) return;
      const start=performance.now();
      function tick(now){if(!el.isConnected)return;const t=Math.min(1,(now-start)/950);el.textContent=Math.round(value*(1-(1-t)**3))+suffix;if(t<1)requestAnimationFrame(tick);}
      requestAnimationFrame(tick);
    }
    function choose(i){
      const m=MISSIONS[i]; if(!m)return;
      root.querySelectorAll('.growth-bar').forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
      const history=approvalHistory(state.stats?.[m.id]);
      const best=progress.best(m.id)?.total??(history.length?Math.max(...history):null);
      const graph=scoreGraph(history,best)||'<p class="growth-empty">새 승인 기록부터 점수 변화가 표시돼요.</p>';
      const detail=root.querySelector('#growth-detail');
      detail.innerHTML=`<strong>미션 ${String(m.order).padStart(2,'0')} · 점수 변화</strong><div class="growth-best"><span>최고 승인 점수</span><b>${best??'—'}</b></div>${graph}<small>★ 최고 기록 · 최근 최대 100회 승인</small>`;
      animateNumber(detail.querySelector('.growth-best b'),best);
    }
    root.querySelectorAll('.growth-bar').forEach((b,i)=>{b.onclick=()=>choose(i);animateNumber(b.querySelector('b'),rows[i][0]+rows[i][1]);});
    root.querySelectorAll('.gallery-stats strong').forEach(el=>{const [v,suffix]=el.textContent.split('/');animateNumber(el,Number(v),suffix?'/'+suffix:'');});
    choose(Math.max(0,MISSIONS.findIndex(m=>m.id===selected)));
  }

  // --- Ranking / Hall of Fame ------------------------------------------------
  // The data provider lives in ranking-data.js. This section only renders
  // provider results and keeps one request token per screen so a late response
  // from a previous mission or school year can never replace the current list.
  function rankScore(value) {
    return typeof value === "number" && Number.isFinite(value)
      ? Math.max(0, Math.min(1000, Math.round(value)))
      : null;
  }
  function rankNumber(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= 1
      ? Math.trunc(value)
      : null;
  }
  function rankNickname(value) {
    return escapeText(typeof value === "string" && value.trim() ? value.trim().slice(0,32) : "설계자");
  }
  function normalizeRankEntry(entry) {
    return {
      rank: rankNumber(entry?.rank),
      nickname: entry?.nickname === "" ? "익명" : rankNickname(entry?.nickname),
      score: rankScore(entry?.score),
      artworkAvailable: entry?.artworkAvailable === true,
      artworkId: typeof entry?.artworkId === "string" && entry.artworkId ? entry.artworkId : null,
      isOwn: entry?.isOwn === true,
    };
  }
  function rankStateMarkup({ icon = "·", title, text = "", button = "" }) {
    return `<div class="rank-state" role="status"><span class="rank-state-icon" aria-hidden="true">${icon}</span><b>${title}</b>${text ? `<span>${text}</span>` : ""}${button}</div>`;
  }
  function rankLoadingMarkup(label) {
    return `<div class="rank-state" role="status"><div class="rank-skeleton" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div><span>${label}</span></div>`;
  }
  function rankRowMarkup(entry, index, mission, approved) {
    const canView = approved && entry.artworkAvailable && !!entry.artworkId;
    const medal = entry.rank && entry.rank <= 3 ? ` data-rank="${entry.rank}"` : "";
    // Until the student has one approval for this mission, the board exposes
    // only the server rank and score (plus the gate notice above the list).
    const gated = !approved;
    const art = !approved
      ? ""
      : entry.artworkAvailable && entry.artworkId
        ? `<span class="rank-art is-open">${canView ? "감상 ›" : "감상"}</span>`
        : '<span class="rank-art is-none">비공개</span>';
    const score = entry.score == null
      ? '<span class="rank-score">—</span>'
      : `<span class="rank-score"><span data-score="${entry.score}">0</span><small>점</small></span>`;
    const label = gated
      ? `${entry.rank == null ? "순위 없음" : entry.rank + "위"}, ${entry.score == null ? "점수 없음" : entry.score + "점"}, 작품 감상은 승인 후 가능`
      : `${entry.rank == null ? "순위 없음" : entry.rank + "위"}, ${entry.nickname}, ${entry.score == null ? "점수 없음" : entry.score + "점"}${canView ? ", 작품 감상" : ""}`;
    return `<li><button type="button" class="rank-row${entry.isOwn ? " is-own" : ""}${gated ? " is-gated" : ""}" data-action="art" data-id="${escapeText(entry.artworkId ?? "")}"${medal} style="--i:${index}" ${canView ? "" : "disabled"} aria-label="${label}">
      <span class="rank-num">${entry.rank ?? "—"}</span>
      ${gated ? "" : `<span class="rank-name">${entry.nickname}</span>`}
      ${score}
      ${art}
    </button></li>`;
  }
  function ownRecordMarkup(result) {
    if (result?.status === "preparing") {
      return '<div class="rank-own-copy"><small>나의 기록</small><span>순위 서비스 준비 중이에요.</span></div>';
    }
    if (["rate-limited","error"].includes(result?.status)) {
      return '<div class="rank-own-copy"><small>나의 기록</small><span>내 기록을 불러오지 못했어요.</span></div>';
    }
    const own = result?.ownRecord ? normalizeRankEntry(result.ownRecord) : null;
    if (!own) {
      return `<div class="rank-own-copy"><small>나의 기록</small><span class="rank-own-empty">이 미션의 내 기록이 없어요.</span></div>
        <div class="rank-own-values"><small>서버에 등록된 최고 기록이 표시돼요.</small></div>`;
    }
    const rank = own.rank == null ? "순위 —" : `${own.rank}위`;
    const score = own.score == null
      ? '<strong class="rank-own-score">—</strong>'
      : `<strong class="rank-own-score" data-score="${own.score}">0</strong><small>/ 1000</small>`;
    return `<div class="rank-own-copy"><small>나의 기록</small><span>이번 학년도 최고 승인 점수</span></div>
      <div class="rank-own-values"><span class="rank-own-rank">${rank}</span><span class="rank-own-name">${own.nickname}</span>${score}</div>`;
  }
  function animateRankScores() {
    const scores = root.querySelectorAll("[data-score]");
    scores.forEach(el => {
      const value = Number(el.dataset.score);
      if (!Number.isFinite(value)) return;
      if (reduced.matches) { el.textContent = value; return; }
      const start = performance.now();
      function tick(now) {
        if (!el.isConnected) return;
        const t = Math.min(1, (now - start) / 700);
        el.textContent = Math.round(value * (1 - (1 - t) ** 3));
        if (t < 1) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  }
  function renderHighScores(result) {
    const body = root.querySelector("#rank-body");
    if (!body) return;
    const own = root.querySelector("#rank-own");
    if (own) {
      own.hidden = result?.status === "restricted";
      own.innerHTML = ownRecordMarkup(result);
      const missionId = rankingState.missionId;
      const saved = getState().works?.[missionId]?.best;
      if (rankingProvider.submissionEnabled && ["empty","ready"].includes(result?.status) &&
          saved?.design && progress.approved(missionId) &&
          (!result.ownRecord || saved.score?.total > result.ownRecord.score)) {
        const register = document.createElement("button");
        register.type = "button";
        register.textContent = "승인작 순위 등록";
        register.onclick = async () => {
          register.disabled = true;
          const response = await rankingProvider.submit({missionId,schoolYear:rankingState.year,design:saved.design});
          if (!register.isConnected) return;
          if (response.status === "ready") loadRanking();
          else {
            register.disabled = false;
            register.textContent = response.status === "restricted" ? "참가 자격·이전 미션 등록 확인" :
              response.status === "rate-limited" ? "잠시 후 다시 시도" : "등록 실패 · 다시 시도";
          }
        };
        own.append(register);
      }
      if (result?.ownRecord && typeof result.ownRecord.consent === "boolean" && rankingProvider.consent) {
        const button = document.createElement("button");
        button.type = "button";
        const record = result.ownRecord;
        let shared = record.consent;
        function showConsent() {
          button.disabled = false;
          button.textContent = shared ? "작품 공개 철회" : "작품 공개 동의";
          own.querySelector(".rank-own-copy span").textContent = shared
            ? "작품 공개 중 · 철회해도 순위 유지" : "작품 비공개 · 순위 유지";
        }
        showConsent();
        button.onclick = async () => {
          if (!shared && !confirm("최고 기록의 닉네임과 설계를 공개할까요? 동의하지 않아도 불이익은 없어요.")) return;
          const query = {missionId:rankingState.missionId,schoolYear:rankingState.year,expectedScore:record.score,consent:!shared};
          button.disabled = true;
          const response = await rankingProvider.consent(query);
          if (!button.isConnected) {
            // Switching tabs during a write can leave a pre-write exhibition on screen.
            if (response.status === "ready" && root.dataset.screen === "ranking" &&
                rankingState.missionId === query.missionId && rankingState.year === query.schoolYear) loadRanking();
            return;
          }
          if (response.status === "ready") {
            // Sharing changes neither the owner's access nor the official score.
            shared = query.consent;
            showConsent();
          }
          else { button.disabled = false; button.textContent = "처리 실패 · 다시 시도"; }
        };
        own.append(button);
      }
    }
    if (result?.status === "restricted") {
      body.innerHTML = rankStateMarkup({icon:"🔒",title:"순위 참여가 제한된 계정이에요."});
      return;
    }
    if (result?.status === "preparing") {
      body.innerHTML = rankStateMarkup({
        icon: "…", title: "순위 서비스 준비 중이에요.",
        text: "선생님이 순위 서비스를 열면 학년도별 최고 기록을 볼 수 있어요.",
      });
      return;
    }
    if (["rate-limited","error"].includes(result?.status)) {
      body.innerHTML = rankStateMarkup({
        icon: "!", title: "순위를 불러오지 못했어요.", text: escapeText(result.notice || "잠시 후 다시 시도해 주세요."),
        button: '<button type="button" data-action="retry">다시 시도</button>',
      });
      return;
    }
    const entries = Array.isArray(result?.entries) ? result.entries.slice(0, 10).map(normalizeRankEntry) : [];
    const mission = missionById(rankingState.missionId);
    if (!entries.length || !mission) {
      body.innerHTML = rankStateMarkup({
        icon: "—", title: "아직 이 미션의 승인 기록이 없어요.",
        text: "서버에 등록된 승인 기록만 표시돼요.",
      });
      return;
    }
    const approved = progress.approved(mission.id);
    body.innerHTML = `<ol class="rank-list" aria-label="${escapeText(mission.title)} 상위 10명">${entries.map((entry, index) => rankRowMarkup(entry, index, mission, approved)).join("")}</ol>`;
    animateRankScores();
  }
  function renderHallOfFame(result) {
    const body = root.querySelector("#rank-body");
    if (!body) return;
    const own = root.querySelector("#rank-own");
    if (own) { own.hidden = true; own.innerHTML = ""; }
    if (result?.status === "restricted") {
      body.innerHTML = rankStateMarkup({icon:"🔒",title:"순위 참여가 제한된 계정이에요."});
      return;
    }
    if (result?.status === "preparing") {
      body.innerHTML = rankStateMarkup({
        icon: "…", title: "명예의 전당 준비 중이에요.",
        text: "선생님이 전당 서비스를 열면 학년도별 우수 작품을 볼 수 있어요.",
      });
      return;
    }
    if (["rate-limited","error"].includes(result?.status)) {
      body.innerHTML = rankStateMarkup({
        icon: "!", title: "전당 작품을 불러오지 못했어요.", text: escapeText(result.notice || "잠시 후 다시 시도해 주세요."),
        button: '<button type="button" data-action="retry">다시 시도</button>',
      });
      return;
    }
    const works = Array.isArray(result?.works) ? result.works.slice(0, 3).map(normalizeRankEntry) : [];
    const mission = missionById(rankingState.missionId);
    if (!works.length || !mission) {
      body.innerHTML = rankStateMarkup({
        icon: "—", title: "아직 전시된 작품이 없어요.",
        text: "순위 경쟁에서 공개에 동의한 작품 중 미션별 상위 3개를 전시해요.",
      });
      return;
    }
    const approved = progress.approved(mission.id);
    if (approved && result.viewerApproved === false) {
      body.innerHTML = rankStateMarkup({
        icon: "🔒", title: "이 미션의 승인작을 먼저 순위에 등록해 주세요.",
        text: "내 작품을 공개하지 않아도 전시 작품을 감상할 수 있어요.",
        button: '<button type="button" data-action="tab-high">순위 경쟁으로</button>',
      });
      return;
    }
    body.innerHTML = `<ol class="rank-list" aria-label="${escapeText(mission.title)} 명예의 전당 작품">${works.map((entry, index) => rankRowMarkup(entry, index, mission, approved)).join("")}</ol>`;
    animateRankScores();
  }
  function updateRankingChrome() {
    if (!rankingState) return;
    const mission = missionById(rankingState.missionId);
    if (!mission) return;
    const missionIndex = MISSIONS.findIndex(item => item.id === mission.id);
    const number = root.querySelector("#rank-mission-num");
    const title = root.querySelector("#rank-mission-title");
    if (number) number.textContent = String(mission.order).padStart(2, "0");
    if (title) title.textContent = mission.title;
    const prev = root.querySelector('[data-action="mission-prev"]');
    const next = root.querySelector('[data-action="mission-next"]');
    if (prev) prev.disabled = missionIndex <= 0;
    if (next) next.disabled = missionIndex >= MISSIONS.length - 1;
    const yearLabel = root.querySelector("#rank-year-label");
    if (yearLabel) yearLabel.textContent = String(rankingState.year);
    const years = rankingProvider.years;
    const yearIndex = years.indexOf(rankingState.year);
    const older = root.querySelector('[data-action="year-prev"]');
    const newer = root.querySelector('[data-action="year-next"]');
    if (older) older.disabled = yearIndex < 0 || yearIndex >= years.length - 1;
    if (newer) newer.disabled = yearIndex <= 0;
    const gate = root.querySelector("#rank-gate");
    if (gate) gate.hidden = progress.approved(mission.id);
  }
  function rankingShellMarkup() {
    const { tab, missionId, year } = rankingState;
    const isHall = tab === "hallOfFame";
    const mission = missionById(missionId) ?? MISSIONS[0];
    const missionIndex = MISSIONS.findIndex(item => item.id === mission.id);
    const years = rankingProvider.years;
    const yearIndex = years.indexOf(year);
    const yearControl = isHall
      ? `<div class="rank-year"><small>학년도</small><button type="button" data-action="year-prev" aria-label="이전 학년도" ${yearIndex >= years.length - 1 ? "disabled" : ""}>‹</button><b id="rank-year-label">${year}</b><button type="button" data-action="year-next" aria-label="다음 학년도" ${yearIndex <= 0 ? "disabled" : ""}>›</button></div>`
      : `<div class="rank-year"><small>학년도</small><b id="rank-year-label">${year}</b></div>`;
    const devBadge = rankingProvider.isFixture
      ? '<span class="rank-dev-badge">개발용 예시 데이터</span>'
      : "";
    return `<section class="rank-shell${isHall ? " is-hall" : ""}" aria-labelledby="rank-title">
      <header class="rank-head">
        <div><small>BRIDGE CHALLENGE · SCHOOL RECORDS</small><h1 id="rank-title">${isHall ? "명예의 전당" : "순위 경쟁"}</h1></div>
        ${devBadge ? `<div class="rank-head-actions">${devBadge}</div>` : ""}
      </header>
      <nav class="rank-tabs" role="tablist" aria-label="기록 화면 선택">
        <button type="button" role="tab" data-action="tab-high" aria-selected="${!isHall}" aria-controls="rank-body">순위 경쟁</button>
        <button type="button" role="tab" data-action="tab-hall" aria-selected="${isHall}" aria-controls="rank-body">명예의 전당</button>
      </nav>
      <div class="rank-selectbar">
        <div class="rank-stepper rank-mission"><small>미션</small>
          <button type="button" data-action="mission-prev" aria-label="이전 미션" ${missionIndex <= 0 ? "disabled" : ""}>‹</button>
          <span class="rank-mission-label"><b id="rank-mission-num">${String(mission.order).padStart(2, "0")}</b><span id="rank-mission-title">${escapeText(mission.title)}</span></span>
          <button type="button" data-action="mission-next" aria-label="다음 미션" ${missionIndex >= MISSIONS.length - 1 ? "disabled" : ""}>›</button>
        </div>
        ${yearControl}
      </div>
      <p class="rank-gate" id="rank-gate" ${progress.approved(mission.id) ? "hidden" : ""}>이 작품을 볼 수 없어요. 미션 승인과 작품 공개 상태를 확인해 주세요.</p>
      <div class="rank-body" id="rank-body" aria-live="polite"></div>
      <footer class="rank-own" id="rank-own" ${isHall ? "hidden" : ""}></footer>
    </section>`;
  }
  function renderRankingScreen() {
    const actions = {
      home,
      "tab-high": () => switchRankingTab("highScores"),
      "tab-hall": () => switchRankingTab("hallOfFame"),
      "mission-prev": () => stepRankingMission(-1),
      "mission-next": () => stepRankingMission(1),
      "year-prev": () => stepRankingYear(1),
      "year-next": () => stepRankingYear(-1),
      retry: () => loadRanking(),
      art: target => openArtwork(target?.dataset?.id),
    };
    page("ranking", rankingShellMarkup(), actions);
    loadRanking();
  }
  function enterRanking() {
    rankingState = {
      tab: "highScores",
      missionId: MISSIONS[0].id,
      year: rankingProvider.currentSchoolYear,
    };
    renderRankingScreen();
  }
  function openRanking(patch = {}) {
    if (!rankingState) return enterRanking();
    rankingState = { ...rankingState, ...patch };
    if (rankingState.tab === "highScores") rankingState.year = rankingProvider.currentSchoolYear;
    if (!MISSIONS.some(item => item.id === rankingState.missionId)) rankingState.missionId = MISSIONS[0].id;
    if (!rankingProvider.years.includes(rankingState.year)) rankingState.year = rankingProvider.currentSchoolYear;
    renderRankingScreen();
  }
  function switchRankingTab(tab) {
    if (rankingState?.tab === tab) return;
    openRanking({ tab });
  }
  function stepRankingMission(delta) {
    if (!rankingState) return;
    const index = MISSIONS.findIndex(item => item.id === rankingState.missionId);
    const mission = MISSIONS[index + delta];
    if (!mission) return;
    rankingState = { ...rankingState, missionId: mission.id };
    updateRankingChrome();
    loadRanking();
  }
  function stepRankingYear(delta) {
    if (!rankingState) return;
    const years = rankingProvider.years;
    const index = years.indexOf(rankingState.year);
    const year = years[index + delta];
    if (year == null) return;
    rankingState = { ...rankingState, year };
    updateRankingChrome();
    loadRanking();
  }
  async function loadRanking() {
    if (!rankingState) return;
    const serial = ++rankingSerial;
    rankingAbort?.abort();
    const controller = new AbortController();
    rankingAbort = controller;
    const body = root.querySelector("#rank-body");
    if (!body) return;
    const { tab, missionId, year } = rankingState;
    body.classList.add("is-loading");
    body.setAttribute("aria-busy", "true");
    // Let the previous list fade for one frame before replacing it with the
    // skeleton. A very fast provider can resolve first, so the frame callback
    // only swaps when this request is still the busy one.
    requestAnimationFrame(() => {
      if (serial !== rankingSerial || !body.hasAttribute("aria-busy")) return;
      body.innerHTML = rankLoadingMarkup(tab === "hallOfFame" ? "전당 작품을 불러오는 중…" : "순위를 불러오는 중…");
      body.classList.remove("is-loading");
    });
    const own = root.querySelector("#rank-own");
    if (own && !own.hidden) {
      own.innerHTML = '<div class="rank-own-copy"><small>나의 기록</small><span>내 기록을 불러오는 중…</span></div>';
    }
    try {
      const result = tab === "hallOfFame"
        ? await rankingProvider.hallOfFame({ missionId, schoolYear: year, signal: controller.signal })
        : await rankingProvider.highScores({ missionId, schoolYear: year, signal: controller.signal });
      if (serial !== rankingSerial || controller.signal.aborted) return;
      if (tab === "hallOfFame") renderHallOfFame(result);
      else renderHighScores(result);
    } catch (error) {
      if (serial !== rankingSerial || controller.signal.aborted || error?.name === "AbortError") return;
      if (tab === "hallOfFame") renderHallOfFame({ status: "error" });
      else renderHighScores({ status: "error" });
    } finally {
      if (serial === rankingSerial) {
        body.classList.remove("is-loading");
        body.removeAttribute("aria-busy");
      }
    }
  }
  function artworkShellMarkup(mission) {
    return `<section class="rank-shell rank-art-shell" aria-labelledby="art-title">
      <header class="rank-head">
        <div><small>ARTWORK VIEW · 미션 ${String(mission.order).padStart(2, "0")}</small><h1 id="art-title">작품 감상</h1></div>
        <div class="rank-head-actions">${rankingProvider.isFixture ? '<span class="rank-dev-badge">개발용 예시 데이터</span>' : ""}<button type="button" class="rank-close" data-action="back">‹ 순위로</button></div>
      </header>
      <div class="rank-art-body" id="art-body" aria-live="polite">${rankLoadingMarkup("작품을 불러오는 중…")}</div>
    </section>`;
  }
  function openArtwork(artworkId) {
    if (!rankingState || typeof artworkId !== "string" || !artworkId) return;
    const mission = missionById(rankingState.missionId);
    if (!mission || !progress.approved(mission.id)) return;
    const schoolYear = rankingState.year;
    page("artwork", artworkShellMarkup(mission), {
      back: () => openRanking(),
      retry: () => artworkLast && loadArtwork(artworkLast),
    });
    loadArtwork({ missionId: mission.id, schoolYear, artworkId });
  }
  async function loadArtwork(query) {
    const serial = ++artworkSerial;
    artworkAbort?.abort();
    const controller = new AbortController();
    artworkAbort = controller;
    artworkLast = { ...query };
    const body = root.querySelector("#art-body");
    if (!body) return;
    body.innerHTML = rankLoadingMarkup("작품을 불러오는 중…");
    try {
      const result = await rankingProvider.artwork({ ...query, signal: controller.signal });
      if (serial !== artworkSerial || controller.signal.aborted) return;
      renderArtwork(result, query);
    } catch (error) {
      if (serial !== artworkSerial || controller.signal.aborted || error?.name === "AbortError") return;
      renderArtwork({ status: "error" }, query);
    }
  }
  function renderArtwork(result, query) {
    const body = root.querySelector("#art-body");
    if (!body) return;
    if (result?.status === "preparing") {
      body.innerHTML = rankStateMarkup({
        icon: "…", title: "작품 서비스 준비 중이에요.",
        text: "선생님이 작품 열람을 열면 이곳에서 감상할 수 있어요.",
        button: '<button type="button" data-action="back">‹ 순위로</button>',
      });
      return;
    }
    if (result?.status === "restricted") {
      body.innerHTML = rankStateMarkup({
        icon: "🔒", title: "이 작품을 볼 수 없어요. 미션 승인과 작품 공개 상태를 확인해 주세요.",
        button: '<button type="button" data-action="back">‹ 순위로</button>',
      });
      return;
    }
    if (["rate-limited","error"].includes(result?.status)) {
      body.innerHTML = rankStateMarkup({
        icon: "!", title: "작품을 불러오지 못했어요.", text: escapeText(result.notice || "잠시 후 다시 시도해 주세요."),
        button: '<button type="button" data-action="retry">다시 시도</button><button type="button" data-action="back">‹ 순위로</button>',
      });
      return;
    }
    const artwork = result?.status === "ready" ? result.artwork : null;
    const mission = missionById(query.missionId);
    if (!artwork || !mission || (artwork.missionId && artwork.missionId !== query.missionId)
      || (artwork.schoolYear != null && String(artwork.schoolYear) !== String(query.schoolYear))) {
      body.innerHTML = rankStateMarkup({
        icon: "—", title: "작품 정보를 찾을 수 없어요.",
        button: '<button type="button" data-action="back">‹ 순위로</button>',
      });
      return;
    }
    const metric = (value, max) => typeof value === "number" && Number.isFinite(value)
      ? Math.max(0, Math.min(max, Math.round(value)))
      : null;
    const score = artwork.score && typeof artwork.score === "object" ? artwork.score : null;
    const economy = metric(score?.economy, 300);
    const strength = metric(score?.strength, 400);
    const service = metric(score?.service, 300);
    const radarScore = [economy, strength, service].every(value => value !== null)
      ? { economy, strength, service }
      : null;
    const total = typeof artwork.score === "number"
      ? rankScore(artwork.score)
      : rankScore(score?.total) ?? (radarScore ? economy + strength + service : null);
    const nickname = rankNickname(artwork.nickname);
    const design = artwork.design && typeof artwork.design === "object" ? artwork.design : null;
    const preview = design
      ? bridgePreview(mission, design)
      : '<p>승인된 설계 미리보기가 없어요.</p>';
    body.innerHTML = `<figure class="rank-art-figure"><div class="rank-art-preview">${preview}</div><figcaption>실제 승인 교량 미리보기 · 전체 구조가 잘리지 않게 맞춰 표시해요.</figcaption></figure>
      <div class="rank-art-info">
        <small>미션 ${String(mission.order).padStart(2, "0")} · ${query.schoolYear}학년도</small>
        <strong class="rank-art-name">${nickname}</strong>
        <div class="rank-art-meta"><span>${escapeText(mission.title)}</span></div>
        <div class="rank-art-score"><strong>${total ?? "—"}</strong><span>/ 1000점</span></div>
        ${radarScore ? `<div class="rank-art-radar">${radar(radarScore)}</div>` : ""}
        <p class="rank-art-note">감상 전용 화면이에요. 설계를 편집기로 복사하거나 불러올 수 없어요.</p>
        <div class="rank-art-actions"><button type="button" data-action="back">‹ 순위로</button></div>
      </div>`;
  }

  function tutorial(index = 0) {
    tutorialBack = home;
    const safe = Math.max(0, Math.min(guideScenes.length - 1, Math.trunc(Number(index)) || 0));
    const current = guideScenes[safe];
    const last = safe === guideScenes.length - 1;
    const actions = {
      replay: () => tutorial(safe),
      skip: () => { markGuideSeen(); home(); },
      finish: () => { markGuideSeen(); home(); },
    };
    if (safe > 0) actions.prev = () => tutorial(safe - 1);
    if (!last) actions.next = () => tutorial(safe + 1);
    page("tutorial", `<section class="guide-onboard" aria-labelledby="guide-title">
      <div class="guide-body">
        <div class="guide-stagewrap">${current.html()}</div>
        <div class="guide-copy">
          <div class="guide-skiprow"><button type="button" class="guide-skip" data-action="skip">건너뛰기</button></div>
          <div class="guide-copytext">
            <small class="guide-step">${safe + 1} / ${guideScenes.length} · 사무소 이용 안내</small>
            <h2 id="guide-title" tabindex="-1" aria-describedby="guide-caption">${current.title}</h2>
            <p class="guide-caption" id="guide-caption" aria-live="polite">${current.caption}</p>
          </div>
          <div class="guide-copyfoot">
            <button type="button" class="guide-arrow" data-action="prev" aria-label="이전 장면" ${safe > 0 ? "" : "disabled"}>‹</button>
            <button type="button" class="guide-replay" data-action="replay">↻ 다시 보기</button>
            <span class="guide-navspace" aria-hidden="true"></span>
            ${last
              ? '<button type="button" class="guide-finish" data-action="finish">설계 시작!</button>'
              : '<button type="button" class="guide-arrow guide-arrow-next" data-action="next" aria-label="다음 장면">›</button>'}
          </div>
        </div>
      </div>
      <ol class="guide-dots" aria-label="안내 장면 ${safe + 1} / ${guideScenes.length}">${guideScenes.map((_, i) => `<li${i === safe ? ' aria-current="step"' : ""}></li>`).join("")}</ol>
    </section>`, actions);
    root.querySelector("#guide-title")?.focus({preventScroll:true});
  }
  function list() {
    const actions = {home};
    const approvedCount = MISSIONS.filter(m=>progress.approved(m.id)).length;
    const cards = MISSIONS.map(m => {
      const done = progress.approved(m.id);
      const open = progress.canEnter(m.id);
      actions[m.id] = () => commission(m.id);
      const number = String(m.order).padStart(2,"0");
      return `<button class="request-card ${done ? "complete" : open ? "available" : "locked"}" data-action="${m.id}" ${open ? "" : "disabled"}>
        <span class="card-art">${open ? `<img loading="lazy" src="${missionArtUrl(m.order)}" alt="">` : icon("lock")}<small>№ ${number}</small></span>
        <strong>${m.title}</strong><span class="card-status">${done ? (open ? "✓ 승인 완료 · 재도전" : "✓ 승인 완료 · 잠김") : open ? "접수 가능 ▸" : "잠김"}</span></button>`;
    }).join("");
    page("list", `<section class="desk-paper wide"><header class="board-head"><div><small>건설 의뢰 · 챕터 1</small><h1>${CHAPTER}</h1></div>
      <label>승인 <b>${approvedCount} / 8</b><progress max="8" value="${approvedCount}"></progress></label></header>
      ${progress.chapterOpen ? "" : "<p>선생님이 이 챕터를 열면 의뢰에 참여할 수 있어요.</p>"}
      ${progress.storageError ? "<p>이 기기에 기록을 저장할 수 없어요.</p>" : ""}<div class="requests">${cards}</div>
      <footer>챕터 2 · 3 준비 중</footer></section>`, actions);
  }
  function commission(id) {
    if (!progress.canEnter(id)) return;
    if (id === FREE) return startEditor(id);
    const m = missionById(id);
    activeId=id;
    if(!visited.has(id)) sound("arrival");
    const key = "mission-" + String(m.order).padStart(2,"0");
    const sender = senders[m.order-1];
    const frame = name => asset(`npc/${key}/${name}.png`);
    // Source-pixel offsets relative to the idle face on the shared 480 × 640 canvas.
    const [talk,blink,happy] = [
      [[9,0],[6,0],[6,-6]], [[14,1],[6,0],[15,6]], [[13,0],[8,0],[18,-3]],
      [[10,0],[4,0],[5,-1]], [[26,1],[12,1],[17,10]], [[15,0],[0,0],[9,15]],
      [[71,0],[12,0],[12,27]], [[2,-1],[-2,-1],[9,25]],
    ][m.order-1];
    const offsets = {idle:[0,0],talk,blink,happy};
    // Reuse only the missing edges from the aligned idle pose. Keep the
    // moving arms and the expression from the active frame.
    const edge = [3,5,7,8].includes(m.order) ? `<img class="pose-edge" src="${frame("idle")}" alt="">` : "";
    // Only the mayor has an opaque pale fringe. Keep dark pixels and the
    // interior, suppressing light pixels on the outermost edge at display time.
    const trim = m.order === 8 ? `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
      <filter id="mayor-edge" primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB">
        <feMorphology in="SourceAlpha" operator="erode" radius=".010 .0075" result="inside"/>
        <feColorMatrix in="SourceGraphic" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -2 -2 -2 3 0" result="dark"/>
        <feComposite in="dark" in2="inside" operator="over" result="keep"/>
        <feMorphology in="inside" operator="dilate" radius=".005 .00375" result="connected"/>
        <feComposite in="keep" in2="connected" operator="in" result="outline"/>
        <feComposite in="SourceGraphic" in2="outline" operator="in"/>
      </filter></svg>` : "";
    const frames = {};
    function showPose(pose) {
      const portrait = root.querySelector(".portrait");
      if (portrait.dataset.pose === pose) return;
      const [x,y] = offsets[pose];
      portrait.style.setProperty("--pose-x", x/480*100+"%");
      portrait.style.setProperty("--pose-y", y/640*100+"%");
      portrait.src = frames[pose].src;
      portrait.dataset.pose = pose;
    }
    for (const pose of Object.keys(offsets)) {
      frames[pose] = new Image();
      frames[pose].src = frame(pose);
    }
    const traffic = TRAFFIC.filter(t=>m.traffic[t.id]).map(t=>`<span class="vehicle-count">${t.name} × ${m.traffic[t.id]}</span>`).join(" · ");
    let count = reduced.matches || visited.has(id) || progress.approved(id) ? m.background.length : 0;
    let tick = 0;
    const actions = {list, skip:()=>{ count = m.background.length; animate(); }, accept:()=>{
      clearInterval(timer);
      visited.add(id);
      showPose("happy");
      root.querySelector(".speech span").textContent = "고마워요. 현장에서 만나요!";
      const accept = root.querySelector('[data-action="accept"]');
      accept.disabled = true;
      root.querySelector(".speech").disabled = true;
      accept.textContent = "수락 완료 ✓";
      root.querySelector(".accept-stamp").hidden = false;
      timer = setTimeout(()=>tools(m),450);
    }};
    page("commission", `<div class="commission"><aside><button class="speech" data-full="${m.background}" data-action="skip" aria-label="${m.background} · 대화 바로 보기"><span></span></button>
      <span class="portrait-frame" data-npc="${m.order}">${trim}<img class="portrait" width="480" height="640" src="${frame("idle")}" alt="${sender}">${edge}</span><strong>${sender}</strong></aside>
      <article class="desk-paper contract"><header><small>건설 의뢰서 <b>№ ${key.slice(-2)}</b></small><h1>${m.title}</h1>
      <div class="address">발신　${sender}　·　수신　교량 설계 사무소</div></header>
      <p class="request-text">${m.request}</p>
      <div class="specs"><figure><img class="site-photo" width="1672" height="941" src="${missionArtUrl(m.order)}" alt="${m.title} 현장 전경"><figcaption>현장 기록 · ${key.slice(-2)}</figcaption></figure>
      <div><ol class="terms"><li>${icon("span")}<span>경간 <b>${m.spanM} m</b></span></li>
      <li>${icon("traffic")}<span>지정 통행 <b>${traffic}</b></span></li>
      ${m.approval.verticalLimitM ? `<li>${icon("limit")}<span>허용 처짐 <b>${(m.approval.verticalLimitM*1000).toLocaleString("ko-KR")} mm 이내</b></span></li>` : ""}</ol>
      <div class="budget">권장 예산 <strong>${m.budget}</strong> 단위</div></div></div>
      <strong class="accept-stamp" role="status" hidden>수락 완료</strong>
      <footer><div class="signature">${sender} 서명 <span aria-hidden="true">직인</span></div>${button("accept","의뢰 수락 ▸")}</footer></article></div>`, actions);
    function animate() {
      const speaking = count < m.background.length;
      if (speaking) count++;
      if(speaking && count%6===1) sound("talk");
      root.querySelector(".speech span").textContent = m.background.slice(0,count);
      const pose = speaking && tick % 6 < 3 ? "talk" : !reduced.matches && tick % 72 < 2 ? "blink" : "idle";
      showPose(pose);
      tick++;
    }
    animate();
    if (!reduced.matches) timer = setInterval(animate,55);
  }
  function tools(m) {
    const fresh = m.allowedTools.filter(id=>TOOLS[id].order === m.order && !progress.seen(id));
    if (!fresh.length) return site(m.id);
    const items = fresh.map(id=>`<li>${toolDiagram(id)}
      <div><strong>${TOOLS[id].name}</strong> <small lang="en">${english[id]}</small><p>${TOOLS[id].role} ${TOOLS[id].use}</p></div></li>`).join("");
    page("tools", `<article class="desk-paper parchment"><small>현장 안내서</small><h1>새로 열린 도구</h1><ul>${items}</ul>
      ${button("use","사용해 보기 →")}</article>`, {use:()=>{progress.acknowledge(fresh); site(m.id);}});
  }
  function site(id) {
    if(id===FREE) return home();
    const m=missionById(id);
    activeId=id;
    page("site",`<section class="site-view" style="background-image:url('${missionArtUrl(m.order)}')">
      <div><small>건설 현장 · 의뢰 ${m.order}</small><h1>${m.title}</h1><p>${m.spanM} m · ${m.request}</p>${button("build","✎ 설계 시작")}</div></section>`,
      {build:()=>startEditor(id)});
  }
  function letter() {
    sound("arrival");
    page("letter", `<article class="desk-paper"><img class="envelope" src="${asset("letters/letter-open.png")}" alt="열린 봉투">
      ${button("read","편지 꺼내기")}</article>`, {read:()=>page("paper", `<article class="letter-sheet" style="background-image:url('${asset("letters/letter-paper.png")}')">
      <div class="letter-copy"><h1>설계사님께</h1><p>여덟 개의 다리로 우리 도시의 길을 이어 주셔서 감사합니다. 시민들의 마음을 담아 첫 로제트를 보냅니다.</p><p>도시 시장 드림</p></div></article>
      ${button("home","사무소로")}`, {home})});
  }
  function reward(score,m) {
    page("reward", `<article class="desk-paper reward"><img src="${asset("rewards/rosette-01.png")}" alt="첫 로제트">
      <small>CHAPTER CLEAR · 8/8</small><h1>새로운 길을 열다</h1><p>여덟 의뢰를 승인받아 자유 설계가 열렸어요.</p>
      ${score ? `<p>총 ${score.total}점 · 경제성 ${score.economy} · 강도 ${score.strength} · 안정성 ${score.service}</p><p>설계의 비밀 · ${m.knowledge}</p>` : ""}
      ${button("letter","시장의 축하 편지")}</article>`, {letter:()=>{letterBack=()=>reward(score,m);letter();}});
  }
  function back(){
    if(root.dataset.screen === "tutorial") markGuideSeen();
    const routes={office:home,list:home,gallery:home,work:gallery,growth:gallery,secret:gallery,ranking:home,artwork:()=>openRanking(),commission:list,tools:()=>commission(activeId),site:()=>commission(activeId),
      tutorial:tutorialBack,letter:letterBack,paper:letter,reward:home};
    routes[root.dataset.screen]?.();
  }
  return {home, commission, site, back, celebrate:reward};
}

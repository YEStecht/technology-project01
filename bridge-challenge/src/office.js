import { missionArtUrl } from "./mission-art.js";
import { CHAPTER, FREE, MISSIONS, missionById } from "./missions.js";
import { TOOLS } from "./construction-tools.js";
import { TRAFFIC } from "./traffic.js";
import "./office.css";
import {sound} from "./game-controls.js";

const asset = path => import.meta.env.BASE_URL + "assets/" + path;
const senders = ["통학길 주민 대표", "자전거길 안내원", "마을 농부", "구조대원", "협곡 조사원", "현장 기사", "항구 선장", "도시 시장"];
const english = {road:"Road deck", erase:"Eraser", pier:"Pier", truss:"Truss", rib:"Arch rib", tower:"Tower", cable:"Stay cable"};
const stroke = {road:"M10 38H90", erase:"M10 38H90", pier:"M50 48V16", truss:"M8 40L50 10L92 40", rib:"M8 40Q50 -12 92 40", tower:"M50 47V6", cable:"M25 8L82 42"};
const button = (action, label) => `<button type="button" data-action="${action}">${label}</button>`;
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

export function createOffice(progress, enter) {
  const root = document.querySelector("#office-flow");
  const editor = document.querySelector(".game-shell");
  let timer;
  let activeId, tutorialBack, letterBack;
  const visited = new Set();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const frameBox=root.parentElement;
  function fitPage(){
    if(root.hidden || !root.offsetHeight) return;
    root.style.setProperty("--page-fit",String(Math.min(1,(frameBox.clientHeight-2)/root.offsetHeight)));
  }
  const sizeObserver=new ResizeObserver(fitPage);
  sizeObserver.observe(frameBox);sizeObserver.observe(root);
  function page(name, html, actions) {
    clearInterval(timer);
    editor.hidden = true;
    frameBox.hidden=false;
    root.hidden = false;
    root.dataset.screen = name;
    document.querySelector("#back-office").hidden=name==="title";
    root.innerHTML = html;
    fitPage();
    root.onclick = event => actions[event.target.closest("[data-action]")?.dataset.action]?.();
    root.focus({preventScroll:true});
    window.scrollTo(0, 0);
  }
  root.style.setProperty("--office-art", `url("${asset("backgrounds/office.webp")}")`);
  function scene(name, controls, actions) {
    page(name, `<div class="office-scene">${controls}</div>`, actions);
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
    const souvenir = (action, file, label) => button(action, `<img src="${asset(file)}" alt="${label}">`);
    scene("office", (complete ? souvenir("reward","rewards/rosette-01.png","첫 로제트 확인") +
      souvenir("letter","letters/letter-closed.png","시장의 축하 편지 열기") : "") +
      `<nav class="office-menu" aria-label="사무소 메뉴">${button("list",icon("list")+"건설 의뢰")}
      <button disabled>${icon("book")}<span>작품집<small>준비 중</small></span></button>
      <button disabled>${icon("cup")}<span>명예의 전당<small>준비 중</small></span></button>
      <button data-action="free" ${complete ? "" : "disabled"}>${icon("free")}<span>자유 설계${complete ? "" : "<small>"+icon("lock")+" 잠김</small>"}</span></button></nav>
      <div class="desk-help">${button("tutorial","이용 안내")}</div>`,
      {list, tutorial:()=>{tutorialBack=home;tutorial();}, free:()=>startEditor(FREE), letter:()=>{letterBack=home;letter();}, reward:()=>reward()});
  }
  function tutorial() {
    page("tutorial", `<article class="desk-paper"><small>사무소 이용 안내</small><h1>첫 다리를 놓는 법</h1>
      <ol><li>건설 의뢰에서 주민의 사연과 현장 조건을 읽고 의뢰를 수락하세요.</li>
      <li>도로를 골라 왼쪽 받침에서 오른쪽 받침까지 끌어 연결하세요. 잘못 그렸다면 실행 취소를 누르세요.</li>
      <li>통행 실험을 시작하세요. 승인되면 다음 의뢰가 열리고, 언제든 다시 도전할 수 있어요.</li></ol>
      ${button("go","사무소로")}</article>`, {go:home});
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
        <strong>${m.title}</strong><span class="card-status">${done ? "✓ 승인 완료 · 재도전" : open ? "접수 가능 ▸" : "잠김"}</span></button>`;
    }).join("");
    page("list", `<section class="desk-paper wide"><header class="board-head"><div><small>건설 의뢰 · 챕터 1</small><h1>${CHAPTER}</h1></div>
      <label>승인 <b>${approvedCount} / 8</b><progress max="8" value="${approvedCount}"></progress></label></header>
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
    const traffic = TRAFFIC.filter(t=>m.traffic[t.id]).map(t=>`<span class="vehicle-count">${t.name} × ${m.traffic[t.id]}</span>`).join(" · ");
    let count = reduced.matches || visited.has(id) || progress.approved(id) ? m.background.length : 0;
    let tick = 0;
    const actions = {list, skip:()=>{ count = m.background.length; animate(); }, accept:()=>{
      clearInterval(timer);
      visited.add(id);
      root.querySelector(".portrait").src = frame("happy");
      root.querySelector(".speech").textContent = "고마워요. 현장에서 만나요!";
      const accept = root.querySelector('[data-action="accept"]');
      accept.disabled = true;
      root.querySelector(".speech").disabled = true;
      accept.textContent = "수락 완료 ✓";
      root.querySelector(".accept-stamp").hidden = false;
      timer = setTimeout(()=>tools(m),450);
    }};
    page("commission", `<div class="commission"><aside><button class="speech" data-action="skip" aria-label="${m.background} · 대화 바로 보기"></button>
      <img class="portrait" src="${frame("idle")}" alt="${sender}"><strong>${sender}</strong></aside>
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
      root.querySelector(".speech").textContent = m.background.slice(0,count);
      const pose = speaking && tick % 6 < 3 ? "talk" : !reduced.matches && tick % 72 < 2 ? "blink" : "idle";
      const portrait = root.querySelector(".portrait");
      if (portrait.dataset.pose !== pose) { portrait.src = frame(pose); portrait.dataset.pose = pose; }
      tick++;
    }
    animate();
    if (!reduced.matches) timer = setInterval(animate,55);
  }
  function tools(m) {
    const fresh = m.allowedTools.filter(id=>!progress.seen(id));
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
  function title(){scene("title", `<div class="title-start">${button("start","게임 시작 ▸")}</div>`, {start:demo});}
  function demo(){page("demo",
    `<article class="desk-paper"><small>교량 설계 사무소 · DEV v17</small><h1>로컬 데모</h1><p>이 브라우저에 승인 기록을 저장합니다. 로그인과 닉네임·학급 연결은 준비 중입니다.</p>
    ${progress.seen("road") || progress.approved(MISSIONS[0].id)
      ? button("home","사무소 입장") : button("tutorial","처음 이용 안내") + " " + button("home","건너뛰고 입장")}</article>`, {home,tutorial:()=>{tutorialBack=demo;tutorial();}});}
  title();
  function back(){
    const routes={demo:title,office:demo,list:home,commission:list,tools:()=>commission(activeId),site:()=>commission(activeId),
      tutorial:tutorialBack,letter:letterBack,paper:letter,reward:home};
    routes[root.dataset.screen]?.();
  }
  return {home, commission, site, back, celebrate:reward};
}

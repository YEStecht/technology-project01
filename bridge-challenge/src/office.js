import { learningCard } from "./workbench.js";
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

export function createOffice(progress, enter, getState) {
  const root = document.querySelector("#office-flow");
  const editor = document.querySelector(".game-shell");
  let timer;
  let activeId, tutorialBack, letterBack;
  const visited = new Set();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const frameBox=root.parentElement;
  function fitPage(){
    if(root.hidden || !root.offsetHeight) return;
    root.style.setProperty("--page-fit", ["gallery", "work", "growth", "secret"].includes(root.dataset.screen) ? "1" : String(Math.min(1,(frameBox.clientHeight-2)/root.offsetHeight)));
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
    frameBox.scrollTop = 0;
    root.scrollTop = 0;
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
    const free = progress.canEnter(FREE);
    const souvenir = (action, file, label) => button(action, `<img src="${asset(file)}" alt="${label}">`);
    scene("office", (complete ? souvenir("reward","rewards/rosette-01.png","첫 로제트 확인") +
      souvenir("letter","letters/letter-closed.png","시장의 축하 편지 열기") : "") +
      `<nav class="office-menu" aria-label="사무소 메뉴">${button("list",icon("list")+"건설 의뢰")}
      ${button("gallery",icon("book")+"작품집")}
      <button disabled>${icon("cup")}<span>명예의 전당<small>준비 중</small></span></button>
      <button data-action="free" ${free ? "" : "disabled"}>${icon("free")}<span>자유 설계${free ? "" : "<small>"+icon("lock")+" 잠김</small>"}</span></button></nav>
      <div class="desk-help">${button("tutorial","이용 안내")}</div>`,
      {list, gallery, tutorial:()=>{tutorialBack=home;tutorial();}, free:()=>startEditor(FREE), letter:()=>{letterBack=home;letter();}, reward:()=>reward()});
  }
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
  function preview(m, design) {
    const nodes = new Map((Array.isArray(design?.nodes) ? design.nodes : []).map(n=>[n.id,n]));
    const point = n => n && Number.isFinite(n.x) && Number.isFinite(n.y);
    const line = (a,b,type) => point(a)&&point(b) ? `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${({road:'#4b5663',truss:'#d09040',rib:'#c85d44',tower:'#a5afb7',cable:'#9bb0bc',pier:'#9ca5aa'})[type] ?? '#d09040'}" stroke-width="${type==='road'?12:type==='pier'?15:7}" stroke-linecap="round"/>` : '';
    const piers=(Array.isArray(design?.piers)?design.piers:[]).map(p=>line(nodes.get(p.topNodeId),p.ground,'pier')).join('');
    const members=(Array.isArray(design?.members)?design.members:[]).map(p=>line(nodes.get(p.startNodeId),nodes.get(p.endNodeId),p.type??'truss')).join('');
    const pts=[...nodes.values(),...(design.piers??[]).map(p=>p.ground),...m.supports].filter(point);
    const left=Math.max(0,Math.min(...pts.map(p=>p.x))-45), right=Math.min(960,Math.max(...pts.map(p=>p.x))+45);
    const ground=m.terrain.ground;
    const top=Math.min(320,...pts.map(p=>p.y))-30, bottom=Math.max(...ground.map(p=>p[1]),...pts.map(p=>p.y))+15;
    const terrain=`<path d="M${ground.map(p=>p.join(',')).join('L')}L960,${bottom}L0,${bottom}Z" fill="#b5a184" stroke="#897456" stroke-width="3"/>`;
    const water=m.order===5?'':`<rect x="0" y="${m.terrain.waterY}" width="960" height="${bottom-m.terrain.waterY}" fill="#a6cbd3"/>`;
    const supports=[...m.supports,...(m.archSeats??[])].map(p=>`<path d="M${p.x},${p.y}l-10,12h20Z" fill="#626b68"/>`).join('');
    return `<svg viewBox="${left} ${top} ${right-left} ${bottom-top}" role="img" aria-label="저장된 교량 설계"><rect x="0" y="${top}" width="960" height="${bottom-top}" fill="#f5eedc"/>${water}${terrain}${supports}${piers}${members}</svg>`;
  }
  function tabs(){return `<nav class="gallery-tabs">${button('gallery','나의 작품집')}${button('growth','나의 성장 기록')}</nav>`;}
  function gallery() {
    const state=getState(), actions={home,growth,gallery};
    const cards=MISSIONS.map(m=>{
      const best=progress.best(m.id), done=progress.approved(m.id), saved=state.works?.[m.id]?.best;
      const work=saved && (!best || saved.score?.total===best.total)?saved:null;
      actions[m.id]=()=>workDetail(m);
      const locked=!progress.canEnter(m.id)&&!done;
      return `<button class="gallery-card" data-action="${m.id}" aria-label="미션 ${m.order}: ${m.title}" ${!done?'disabled':''}><span class="gallery-art">${work?.design?preview(m,work.design):locked?icon('lock'):done?'이미지 없음':icon('free')}<small>${String(m.order).padStart(2,'0')}</small></span><span class="gallery-card-copy"><strong>${best?best.total+'점':locked?'잠김':done?'승인 완료':'미완료'}</strong></span></button>`;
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
    page('work',`<section class="desk-paper wide gallery-paper"><header class="gallery-head"><h1>${String(m.order).padStart(2,'0')}. ${m.title}</h1>${button('gallery','‹ 작품집')}</header><div class="gallery-detail"><figure><div class="gallery-large">${work?.design?preview(m,work.design):'<p>저장된 최고 승인 작품이 없어요.</p>'}</div><figcaption>최고 승인 작품</figcaption>${progress.approved(m.id)?button('secret','📖 설계의 비밀'):''}</figure><div class="gallery-info"><span class="gallery-score-label">최고 승인 점수</span><div class="gallery-score"><strong>${best?.total??score?.total??'—'}</strong><span>/ 1000점</span></div>${score?radar(score):''}</div></div></section>`,{gallery,secret:()=>secret(m)});
  }
  function secret(m){page('secret',`<section class="desk-paper wide gallery-paper"><header class="gallery-head"><h1>설계의 비밀 ${String(m.order).padStart(2,'0')}</h1>${button('back','‹ 작품')}</header><article class="secret-note">${learningCard(m)}<p class="secret-sign">— 선배 설계사</p></article></section>`,{back:()=>workDetail(m)});}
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
      const history=(state.stats?.[m.id]?.scoreHistory??[]).filter(v=>Number.isFinite(v)&&v>=0&&v<=1000).slice(-100);
      const best=progress.best(m.id)?.total??(history.length?Math.max(...history):null);
      const points=history.map((v,j)=>[history.length===1?185:38+j*300/Math.max(1,history.length-1),108-v*.08]);
      const peak=history.indexOf(best);
      const graph=history.length?`<svg viewBox="0 0 360 140" role="img" aria-label="최근 승인 점수 변화">${[0,250,500,750,1000].map(v=>`<line x1="32" x2="342" y1="${108-v*.08}" y2="${108-v*.08}" stroke="#d4c7ab" stroke-dasharray="3 3"/><text x="29" y="${112-v*.08}" text-anchor="end" font-size="10">${v}</text>`).join('')}<polyline class="growth-line" pathLength="1" points="${points.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#507c59" stroke-width="2.5"/>${points.map(([x,y],j)=>`<g class="growth-point" style="--delay:${j*900/Math.max(1,history.length-1)}ms"><title>${history[j]}점</title>${j===peak?`<path transform="translate(${x} ${y}) scale(1.8)" d="M0 -5L1.5 -1.5L5 -1.5L2.5 1L3 4.5L0 2.5L-3 4.5L-2.5 1L-5 -1.5L-1.5 -1.5Z" fill="#e9b43e" stroke="#91651c" stroke-width=".65"/>`:`<circle cx="${x}" cy="${y}" r="3" fill="#507c59"/>`}${history.length<=8?`<text x="${x}" y="${y-(j===peak?14:9)}" text-anchor="middle" font-size="11" fill="#315b43">${history[j]}</text>`:''}</g>${history.length<=8||j===0||j===history.length-1?`<text x="${x}" y="126" text-anchor="middle" font-size="10">${j+1}회</text>`:''}`).join('')}</svg>`:'<p class="growth-empty">새 승인 기록부터 점수 변화가 표시돼요.</p>';
      const detail=root.querySelector('#growth-detail');
      detail.innerHTML=`<strong>미션 ${String(m.order).padStart(2,'0')} · 점수 변화</strong><div class="growth-best"><span>최고 승인 점수</span><b>${best??'—'}</b></div>${graph}<small>★ 최고 기록 · 최근 최대 100회 승인</small>`;
      animateNumber(detail.querySelector('.growth-best b'),best);
    }
    root.querySelectorAll('.growth-bar').forEach((b,i)=>{b.onclick=()=>choose(i);animateNumber(b.querySelector('b'),rows[i][0]+rows[i][1]);});
    root.querySelectorAll('.gallery-stats strong').forEach(el=>{const [v,suffix]=el.textContent.split('/');animateNumber(el,Number(v),suffix?'/'+suffix:'');});
    choose(Math.max(0,MISSIONS.findIndex(m=>m.id===selected)));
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
  function back(){
    const routes={office:home,list:home,gallery:home,work:gallery,growth:gallery,secret:gallery,commission:list,tools:()=>commission(activeId),site:()=>commission(activeId),
      tutorial:tutorialBack,letter:letterBack,paper:letter,reward:home};
    routes[root.dataset.screen]?.();
  }
  return {home, commission, site, back, celebrate:reward};
}

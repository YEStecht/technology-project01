import { FREE_TOWER_SEATS } from "./bridge-model.js";
import { CHAPTER, FREE, MISSIONS } from "./missions.js";
import { TRAFFIC } from "./traffic.js";
import { designCost, groundAt } from "./mission-design.js";

const $ = (selector) => document.querySelector(selector);
const fmt = (n) => n.toLocaleString("ko-KR", { maximumFractionDigits: 1 });
export function showChoices(progress, id) {
  const select = $("#mission-select");
  select.replaceChildren();
  for (const m of MISSIONS) {
    const best = progress.best(m.id);
    const state = best ? ` · 최고 ${best.total}점` : progress.approved(m.id) ? " · 이전 승인" : progress.unlocked(m.id) ? "" : " · 잠김";
    const title = m.inDevelopment ? (progress.canEnter(m.id) ? `${m.title} · 이전 의뢰` : `${m.inDevelopment} · 개발 중`) : m.title;
    const option = new Option(`${m.order}. ${title}${state}`, m.id);
    option.disabled = !progress.canEnter(m.id);
    select.add(option);
  }
  for (const [key, title, locked] of [
    [FREE, "자유 설계", !progress.unlocked(FREE)],
    ["ch2", "챕터 2 · 공사 중", true],
    ["ch3", "챕터 3 · 공사 중", true],
  ]) {
    const option = new Option(title + (key === FREE && locked ? " · 잠김" : ""), key);
    option.disabled = locked;
    select.add(option);
  }
  select.value = id;
  const complete = MISSIONS.filter((m) => progress.approved(m.id)).length;
  $("#mission-progress").textContent =
    `챕터 1 · ${CHAPTER} · 승인 ${complete}/8` +
    (progress.chapterComplete ? (progress.canEnter(FREE) ? " · 챕터 완료 · 자유 설계 열림" : " · 챕터 완료") : "") +
    (progress.storageError ? " · 이 기기에서 저장할 수 없어요." : "");
}
const originalLand = $("#landscape").innerHTML,
  originalSigns = $("#bank-signs").innerHTML;
export function showBrief(m, progress) {
  $("#design-title").textContent = m ? `${m.order}. ${m.title} · ${"★".repeat(m.difficulty)}` : "자유 설계";
  $("#mission-request").textContent = m
    ? `${m.background} ${m.request}`
    : "차량 편성을 고르고 자유롭게 실험하세요.";
  const traffic =
    m &&
    TRAFFIC.filter((t) => m.traffic[t.id])
      .map((t) => `${t.name} × ${m.traffic[t.id]}`)
      .join(", ");
  $("#hud-traffic").textContent=m?`${m.spanM} m · ${traffic}`:"자유 편성 · 노트에서 차량 선택";
  $("#dimension").textContent=m?`├────  경간 ${m.spanM} m  ────┤`:"격자 1칸 = 1 m";
  $("#mission-advice").textContent = m
    ? `경간 ${m.spanM} m · 지정 통행 ${traffic} · 추천 도구 ${m.tools.join(", ")}. ${m.hint} ` +
      (m.terrain.pierZones.length && (!m.allowedTools || m.allowedTools.includes("pier"))
        ? "노란 점선 위에 교각 받침 전체를 놓으세요."
        : "이 미션에서는 교각을 설치할 수 없어요.")
    : "자유 설계 실험은 미션 점수에 기록되지 않아요.";
  if (m?.approval.loadTool) {
    const { loadTool, minForceN, verticalLimitM } = m.approval;
    const force = loadTool === "pier" ? "교각 한 곳이 받치는 힘" : loadTool === "cable" ? "케이블 한 줄이 도로를 위로 당기는 힘" : "트러스 부재 한 개가 당겨지거나 눌리는 힘";
    $("#mission-advice").textContent += ` 의뢰 기준은 최대 처짐 ${(verticalLimitM * 1000).toLocaleString("ko-KR")} mm 이내, 통행 중 ${force} ${minForceN / 1000} kN 이상이에요.`;
  }
  if (m?.approval.loadTool === "cable") {
    const term = document.createElement("strong");
    term.textContent = "케이블의 인장력";
    $("#mission-request").append(" ",term,"은 팽팽한 줄이 양끝을 당기는 힘이에요.");
  }
  if (m?.approval.arch) {
    const term = document.createElement("strong");
    term.textContent = m.approval.arch === "tie" ? "타이" : "교대";
    $("#mission-request").append(" ",term,m.approval.arch === "tie"
      ? "는 아치 양끝을 잡아 줘요. 같은 자리에 수평 도로가 있으면 거더가 그 역할을 해요." : "는 아치가 옆으로 미는 힘을 받는 받침이에요.");
    $("#mission-advice").append(` 처짐 한도 ${m.approval.verticalLimitM*1000} mm · 압축 경로와 ${m.approval.arch === "tie" ? "타이 인장력" : "교대 수평 반력"} 각각 ${m.approval.minForceN/1000} kN 이상.`);
    if (m.approval.spreadLimitM) $("#mission-advice").append(` 양끝 벌어짐 한도는 ${m.approval.spreadLimitM*1000} mm예요.`);
  }
  if (m?.approval.verticalLimitM && !m.approval.arch && !m.approval.loadTool)
    $("#mission-advice").append(` 처짐 한도는 ${fmt(m.approval.verticalLimitM * 1000)} mm예요.`);
  const past = m ? progress.previous(m.id) : [];
  $("#previous-scores").hidden = !past.length;
  $("#previous-scores").textContent = past.map(s => `이전 평가 최고 ${s.total}점 (${s.version})`).join(" · ");
  const secret = $("#mission-knowledge");
  secret.hidden = !m || !progress.approved(m.id);
  secret.textContent = secret.hidden ? "" : `설계의 비밀 · ${m.knowledge}`;
  if (!m) {
    $("#landscape").innerHTML = originalLand;
    $("#bank-signs").innerHTML = originalSigns;
  } else {
    const { ground, pierZones, clearances } = m.terrain;
    const bed = ground.map((p) => p.join(",")).join(" ");
    $("#landscape").innerHTML =
      `<polyline class="terrain-edge" points="${bed}" fill="none"/>` +
      (m.allowedTools && !m.allowedTools.includes("pier") ? [] : pierZones)
        .map(([l, r]) => {
          const strip = [[l, groundAt(m, l)], ...ground.filter(([x]) => l < x && x < r), [r, groundAt(m, r)]];
          const points = strip.map(p => p.join(",")).join(" ");
          return `<g class="pier-site" fill="none" stroke-dasharray="12 11" stroke-linejoin="round" pointer-events="none">
            <polyline points="${points}" stroke="#343414" stroke-width="8" stroke-linecap="round"/>
            <polyline points="${points}" stroke="#f5ff00" stroke-width="5" stroke-linecap="round"/>
          </g>`;
        })
        .join("") +
      clearances
        .map(
          (z) =>
            `<rect x="${z.left}" y="${z.top}" width="${z.right - z.left}" height="${z.bottom - z.top}" fill="#fff1aa" fill-opacity=".18" stroke="#876d32" stroke-dasharray="8 4"/><text x="${(z.left + z.right) / 2}" y="${z.top + 28}" text-anchor="middle">${z.name}</text>`
        )
        .join("");
    $("#bank-signs").innerHTML = m.supports
      .map(
        (n, i) =>
          `<g transform="translate(${n.x} ${n.y})"><g class="supports"><path d="M-12 6h24v5h-3v6h-18v-6h-3z"/>${!n.restraints.x ? '<circle cx="-6" cy="20" r="3"/><circle cx="6" cy="20" r="3"/>' : ""}</g><text text-anchor="middle" y="-18">${i ? "도착" : "시작"}</text></g>`
      )
      .join("") + (m.archSeats ?? []).map(s =>
        `<g transform="translate(${s.x} ${s.y})"><path d="M0 0 l-12 15 h24z" fill="#677269"/><circle r="5" fill="#25775d"/><text y="33" text-anchor="middle">${s.restraints?.x === false ? "이동 교대" : "아치 교대"}</text></g>`
      ).join("");
  }
  const seats = m ? m.towerSeats ?? [] : FREE_TOWER_SEATS;
  $("#bank-signs").insertAdjacentHTML("beforeend",seats.map(p=>
    `<g transform="translate(${p.x} ${p.y})"><rect x="-17" width="34" height="9" rx="2" fill="#655c50"/><circle r="12" fill="#fff6cf" fill-opacity=".75" stroke="#247354" stroke-width="2" stroke-dasharray="3 2"/><circle r="5" fill="#247354"/><text y="28" text-anchor="middle" paint-order="stroke" stroke="#fff6cf" stroke-width="4" fill="#234d39">주탑 기초</text></g>`
  ).join(""));
  const end = m?.supports[1] ?? { x: 840, y: 360 };
  $(".goal-ring").setAttribute("cx", end.x);
  $(".goal-ring").setAttribute("cy", end.y);
}
export function showCost(design, m) {
  const cost = designCost(design, m);
  $("#cost-label").textContent = `설계 비용 ${fmt(cost)} 단위`;
  const meter = $("#budget-meter");
  meter.hidden = !m;
  $("#budget-label").textContent = m ? `권장 ${fmt(m.budget)}` : "";
  $(".budget-strip").classList.toggle("over-budget",Boolean(m && cost>m.budget));
  if(m && cost>m.budget) $("#budget-label").textContent+=" ⚠ 초과";
  if (m) meter.value = Math.min(100, (100 * cost) / m.budget);
}
export function showScore(score, first, m, progress) {
  const label = $("#mission-score");
  label.hidden = !score;
  label.textContent = score
    ? `총 ${score.total} / 1000점 · 경제성 ${score.economy}/300 · 강도 ${score.strength}/400 · 안정성 ${score.service}/300 · 안전 여유 ${fmt(score.safetyMargin * 100)}%`
    : "";
  $("#next-mission").hidden = !score;
  const upcoming = m && !progress.canEnter(MISSIONS[m.order]?.id) && MISSIONS[m.order]?.inDevelopment;
  $("#next-mission").disabled = Boolean(upcoming);
  if (score) $("#next-mission").textContent = upcoming ? `다음 미션 · ${upcoming} 개발 중`
    : m.order === MISSIONS.length ? "자유 설계 시작" : "다음 미션으로";
}

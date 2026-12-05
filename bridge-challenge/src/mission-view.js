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
    const title = m.inDevelopment ? `${m.inDevelopment} · 개발 중` : m.title;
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
  $("#mission-advice").textContent = m
    ? `경간 ${m.spanM} m · 지정 통행 ${traffic} · 추천 도구 ${m.tools.join(", ")}. ${m.hint} ` +
      (m.terrain.pierZones.length && (!m.allowedTools || m.allowedTools.includes("pier"))
        ? "초록색 지면에 교각 받침 전체를 놓으세요."
        : "이 미션에서는 교각을 설치할 수 없어요.")
    : "자유 설계 실험은 미션 점수에 기록되지 않아요.";
  if (m?.approval.loadTool) {
    const { loadTool, minForceN, verticalLimitM } = m.approval;
    const force = loadTool === "pier" ? "교각 한 곳이 받치는 힘" : "트러스 부재 한 개가 당겨지거나 눌리는 힘";
    $("#mission-advice").textContent += ` 의뢰 기준은 최대 처짐 ${(verticalLimitM * 1000).toLocaleString("ko-KR")} mm 이내, 통행 중 ${force} ${minForceN / 1000} kN 이상이에요.`;
  }
  if (m?.approval.arch) {
    const term = document.createElement("strong");
    term.textContent = m.approval.arch === "tie" ? "타이" : "교대";
    $("#mission-request").append(" ",term,m.approval.arch === "tie"
      ? "는 양끝을 잡아당기는 연결 부재예요." : "는 아치가 옆으로 미는 힘을 받는 받침이에요.");
    $("#mission-advice").append(` 리브를 따라 양끝까지 힘이 이어져야 해요. 처짐 한도는 ${m.approval.verticalLimitM*1000} mm예요. 같은 순간에 압축 경로와 ${m.approval.arch === "tie" ? "타이 인장 경로" : "수평 반력"}가 각각 ${m.approval.minForceN/1000} kN 이상이어야 해요.`);
    if (m.approval.spreadLimitM) $("#mission-advice").append(` 양끝 벌어짐 한도는 ${m.approval.spreadLimitM*1000} mm예요.`);
  }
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
    const { ground, pierZones, clearances, waterY } = m.terrain;
    const bed = ground.map((p) => p.join(",")).join(" ");
    const [a, b] = m.supports;
    $("#landscape").innerHTML =
      `<rect x="${a.x}" y="${waterY}" width="${b.x - a.x}" height="${520 - waterY}" fill="#8acddc"/>
      <polygon points="${bed} 960,520 0,520" fill="#c6d8b6"/><polyline points="${bed}" fill="none" stroke="#778569" stroke-width="3"/>` +
      (m.allowedTools && !m.allowedTools.includes("pier") ? [] : pierZones)
        .map(
          ([l, r]) =>
            `<line x1="${l}" x2="${r}" y1="${groundAt(m, l)}" y2="${groundAt(m, r)}" stroke="#247354" stroke-width="8"/>`
        )
        .join("") +
      clearances
        .map(
          (z) =>
            `<rect x="${z.left}" y="${z.top}" width="${z.right - z.left}" height="${z.bottom - z.top}" fill="#fff1aa" fill-opacity=".65" stroke="#876d32" stroke-dasharray="8 4"/><text x="${(z.left + z.right) / 2}" y="${z.top + 28}" text-anchor="middle">${z.name}</text>`
        )
        .join("");
    $("#bank-signs").innerHTML = m.supports
      .map(
        (n, i) =>
          `<g transform="translate(${n.x} ${n.y})"><g class="supports"><path d="M0 8 l-18 20 h36z"/>${!n.restraints.x ? '<circle cx="-10" cy="33" r="4"/><circle cx="10" cy="33" r="4"/>' : ""}</g><text text-anchor="middle" y="-18">${i ? "도착" : "시작"}</text></g>`
      )
      .join("");
  }
  const end = m?.supports[1] ?? { x: 840, y: 360 };
  $(".goal-ring").setAttribute("cx", end.x);
  $(".goal-ring").setAttribute("cy", end.y);
}
export function showCost(design, m) {
  const cost = designCost(design, m);
  $("#cost-label").textContent = `설계 비용 ${fmt(cost)} 단위`;
  const meter = $("#budget-meter");
  meter.hidden = !m;
  $("#budget-label").textContent = m ? `권장 ${fmt(m.budget)} · ${fmt((100 * cost) / m.budget)}% 사용` : "";
  if (m) meter.value = Math.min(100, (100 * cost) / m.budget);
}
export function showScore(score, first, m) {
  const label = $("#mission-score");
  label.hidden = !score;
  label.textContent = score
    ? `총 ${score.total} / 1000점 · 경제성 ${score.economy}/300 · 튼튼함 ${score.strength}/400 · 통행 안정성 ${score.service}/300 · 안전 여유 ${fmt(score.safetyMargin * 100)}%` +
      (first ? ` · 설계의 비밀 · ${m.knowledge}` : "")
    : "";
  $("#next-mission").hidden = !score;
  const upcoming = m && MISSIONS[m.order]?.inDevelopment;
  $("#next-mission").disabled = Boolean(upcoming);
  if (score) $("#next-mission").textContent = upcoming ? `다음 미션 · ${upcoming} 개발 중`
    : m.order === MISSIONS.length ? "자유 설계 시작" : "다음 미션 시작";
}

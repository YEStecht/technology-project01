import {createRankingAttempt} from "./ranking-retry.js";
import { recordFailureDetails } from "./failure-statistics.js";
import {session} from "./session.js";
import { missionArtUrl } from "./mission-art.js";
import { drawConnectedArch, editConnectedDesign, connectionNames } from "./arch-connections.js";
import { curvePoints } from "./arch-curve.js";
import "./style.css";
import { createOffice, toolDiagram } from "./office.js";
import {installControls, sound} from "./game-controls.js";
import {setupWorkbench, learningCard, axialColor, cleanPointerRoundoff} from "./workbench.js";
import "./workbench.css";
import "./game-hud.css";
import {
  addDesignMember, addPier, addTower, addCable, createEditHistory, FREE_TOWER_SEATS,
  findRoadPath, GRID_SIZE, memberLength, memberType, MEMBER_TYPES, movePier, removeMember, removePier, totalLength,
} from "./bridge-model.js";
import {
  cableSnap, editorSnap, firstRoadStart, FIT_VIEW, hitDesign, hitPier, memberEnd, memberSegments, moveView, pointerPoint, pointerRadius, nodeMagnetRadius, samePoint,
} from "./editor-geometry.js";
import { createPointerInteraction, eraserTap, pinchGeometry } from "./editor-pointers.js";
import { DEFAULT_TRAFFIC, EXPERIMENT, TRAFFIC } from "./traffic.js";
import { roadsideTraffic, createTrafficDisplay, displaced, EXAGGERATION, roadPoints } from "./traffic-display.js";
import {
  analyzeCollapseState, analyzeUnstableState, computeCollapseSnapshot, computeDeflectionSnapshot,
  computeUnstableSnapshot, hasDeflectionOnlyFailure, hasUnstableFailure, COLLAPSE_TIMING, DEFORM_TIMING,
} from "./collapse-animation.js";
import { playTraffic, trafficInventory } from "./traffic-controls.js";
import { selectFailureHints, selectMemberHint } from "./failure-hints.js";
import { createHintVisibility } from "./hint-visibility.js";

import { availableTools, toolState, TOOLS } from "./construction-tools.js";
import { FREE, MISSIONS, missionById } from "./missions.js";
import { groundAt, initialDesign, PIER, terrainProblem } from "./mission-design.js";
import { createProgress } from "./mission-progress.js";
import { showBrief, showChoices, showCost, showScore } from "./mission-view.js";

const $ = (selector) => document.querySelector(selector);
const svg = $("#bridge-editor");
const previewLayer = $("#preview-layer");
const effectLayer = svgElement("g", { id: "effect-layer", "aria-hidden": "true" });
previewLayer.before(effectLayer);
const confettiLayer = document.createElement("div");
confettiLayer.id = "confetti-layer";
confettiLayer.className = "confetti-layer";
confettiLayer.setAttribute("aria-hidden", "true");
$(".design-zone")?.append(confettiLayer);
const message = $("#design-message");
const progress = createProgress({
  load:()=>session.state.progress,
  save:value=>{session.state.progress=value;session.changed();}
},session.access);
let mission = MISSIONS.find(m => progress.canEnter(m.id) && !progress.approved(m.id))
  ?? MISSIONS.findLast(m => progress.canEnter(m.id));
let history;
const drafts = new Map();
let showForces = true;
let freeCounts = { ...(session.state.settings.freeCounts ?? DEFAULT_TRAFFIC) };
const alreadySnapped = { snap: false };
let design;
let tool = "road";
let selected = null;
let drag = null;
let archDraft = null;
let hoverCable = null;
let view = FIT_VIEW;
let allowFirstRoad = true;
const trafficNames = new Map(TRAFFIC.map(item => [item.id, item.name]));
let experiment = null;
let secretTimer = null;
const drawTraffic = createTrafficDisplay(svg, $("#traffic-layer"));
const inventory = trafficInventory($("#traffic-items"), $("#traffic-count"), () => {
  if (!mission) {session.state.settings.freeCounts={...inventory.counts};session.changed();}
  invalidateAnalysis();
  render();
});
$("#deformation-key").textContent = `변형 ${EXAGGERATION}배 확대 표시`;
const suggestedRoadStart = () => firstRoadStart(design, allowFirstRoad);
let analysisResult = null;
let hintFadeTimer;
let wasRunReady = false;
let runReadyBubbleTimer = null;
const missionParity = new Map();

function syncRunReadyState(canRunDesign) {
  const button = $("#run-analysis");
  const bubble = $("#run-ready-bubble");
  if (!canRunDesign) {
    wasRunReady = false;
    button.classList.remove("is-ready-sparkle");
    if (bubble) bubble.hidden = true;
    clearTimeout(runReadyBubbleTimer);
    runReadyBubbleTimer = null;
    return;
  }
  button.classList.add("is-ready-sparkle");
  if (!wasRunReady) {
    wasRunReady = true;
    if (bubble) {
      bubble.hidden = false;
      clearTimeout(runReadyBubbleTimer);
      runReadyBubbleTimer = setTimeout(() => {
        bubble.hidden = true;
        runReadyBubbleTimer = null;
      }, 5000);
    }
  }
}

const hintVisibility = createHintVisibility({
  showCard() {
    clearTimeout(hintFadeTimer);
    const card = $("#design-hints");
    card.hidden = false;
    $("#show-hint").hidden = true;
    requestAnimationFrame(() => { if (!card.hidden) card.classList.add("is-visible"); });
  },
  hideCard(available) {
    clearTimeout(hintFadeTimer);
    const card = $("#design-hints");
    card.classList.remove("is-visible");
    $("#show-hint").hidden = !available;
    if (available) hintFadeTimer = setTimeout(() => { card.hidden = true; }, 240);
    else card.hidden = true;
  },
});

const nodeById = (id) => design.nodes.find((node) => node.id === id);
const number = (value, digits = 1) => Number(value.toFixed(digits)).toString();
const clientPoint = (event) => ({ x: event.clientX, y: event.clientY });
const worldPoint = point => {
  const {x,y}=pointerPoint(svg.getScreenCTM(),point);
  return {x:cleanPointerRoundoff(x),y:cleanPointerRoundoff(y)};
};
const pickRadius = (pointer) => pointerRadius(svg.getScreenCTM(), pointer.type, true);
const towerSeats = () => mission ? mission.towerSeats ?? [] : FREE_TOWER_SEATS;
const staySnap = (p, options) => cableSnap(design,worldPoint(p),{
  unitsPerPixel: 1 / Math.hypot(svg.getScreenCTM().a,svg.getScreenCTM().b), ...options
});
const snapPoint = (pointer, point = worldPoint(pointer), excludeNodeId) =>
  editorSnap(design, point, pointerRadius(svg.getScreenCTM(), pointer.type), excludeNodeId,
    nodeMagnetRadius(svg.getScreenCTM(), pointer.type), drag?.magnetId);

function svgElement(name, attributes, label) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (label) element.textContent = label;
  return element;
}

const line = (a, b, className, attributes = {}) =>
  svgElement("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: className, ...attributes });
const circle = (point, radius, className) => svgElement("circle", { cx: point.x, cy: point.y, r: radius, class: className });
const listItem = (label) => Object.assign(document.createElement("li"), { textContent: label });
const isSelected = (kind, id) => selected?.kind === kind && selected.id === id;
const guide = (text, warning = false) => {
  message.textContent = text;
  message.classList.toggle("is-warning", warning);
};

function pierArt(top, ground, className, id) {
  const group = svgElement("g", { class: className, ...(id && { "data-pier-id": id }) });
  group.append(
    line(top, ground, "pier-shaft-casing"),
    line({ x: ground.x - PIER.foot, y: ground.y }, { x: ground.x + PIER.foot, y: ground.y }, "pier-foot-casing"),
    line({ x: top.x - PIER.cap, y: top.y }, { x: top.x + PIER.cap, y: top.y }, "pier-cap-casing"),
    line(top, ground, "pier-shaft"),
    line(top, ground, "pier-shaft-detail"),
    line({ x: ground.x - PIER.foot, y: ground.y }, { x: ground.x + PIER.foot, y: ground.y }, "pier-foot"),
    line({ x: top.x - PIER.cap, y: top.y }, { x: top.x + PIER.cap, y: top.y }, "pier-cap"),
  );
  return group;
}

function nodeArt(node, point, className) {
  const group = svgElement("g", { class: className, transform: `translate(${point.x} ${point.y})` });
  group.dataset.nodeId = node.id;
  if (node.fixed) {
    const roller = node.restraints?.x === false;
    group.append(
      svgElement("path", { d: "M-9 11h18l-4-9h-10z", class: "bearing-shoe" }),
      svgElement("path", { d: "M-13 13h26", class: "bearing-plate" }),
      ...(roller ? [
        svgElement("circle", { cx: -5, cy: 16, r: 2.5, class: "bearing-roller" }),
        svgElement("circle", { cx: 5, cy: 16, r: 2.5, class: "bearing-roller" }),
      ] : []),
      svgElement("circle", { cx: 0, cy: 0, r: 5.5, class: "node-core" }),
      svgElement("circle", { cx: 0, cy: 0, r: 2, class: "node-bolt" }),
    );
  } else {
    group.append(
      svgElement("circle", { cx: 0, cy: 0, r: 5.8, class: "node-core" }),
      svgElement("circle", { cx: 0, cy: 0, r: 2, class: "node-bolt" }),
    );
  }
  return group;
}

function renderHintText() {
  const memberHint = selected?.kind === "member" && selectMemberHint(analysisResult, selected.id);
  const hints = memberHint ? [memberHint] : selectFailureHints(analysisResult);
  if (!hints.length) return;
  const location = hints[0].memberIds?.join(", ") || (experiment?.record ? "통행 중인 구간" : "교량 전체");
  const cause = hints[0].code === "unknown" ? analysisResult.failureReasons?.[0] : hints[0].cause;
  $("#hint-cause").textContent = `위치 · ${location} / ${cause ?? hints[0].cause}`;
  $("#hint-text").textContent = `바꿔 볼 점 · ${hints[0].hint}`;
  $("#additional-hints").replaceChildren(...hints.slice(1).map(({ cause, hint }) => listItem(`${cause} ${hint}`)));
}

function renderAnalysis() {
  const result = analysisResult;
  const panel = $("#analysis-result");
  const quick = $("#quick-result");
  const completed = experiment?.phase === "finished";
  const failed = completed && !result?.passed;
  const state = failed ? "failure" : completed ? "success" : "idle";
  let status = "통행 실험을 마치면 최대 위험도와 변형을 확인할 수 있어요.";
  if (completed) status = failed
    ? result.failureReasons?.[0] ?? selectFailureHints(result)[0]?.cause
    : "설계 승인 · 모두 안전하게 도착했어요!";
  else if (experiment) status = experiment.phase === "checking" ? "교량 안정성 확인 중…" : experiment.phase === "collapsing" ? "파손 상태 관찰 중 · 연출 화면" : "통행 중";
  quick.hidden = !experiment;
  quick.dataset.state = panel.dataset.state = state;
  quick.textContent = status;
  const record = experiment?.record;
  const hasAnalysis = record?.frame.result.analysisStatus==="completed";
  $("#result-summary").textContent = completed && hasAnalysis
    ? `${status} 최대 위험도 ${number(record.maxRisk * 100)}% · 최대 수직 변형 ${number(record.maxDeflection * 1000, 2)} mm`
    : status;
  if (completed && Number.isFinite(record?.peakToolForceN)) {
    const label = mission.approval.loadTool === "pier" ? "최대 교각 반력" : mission.approval.loadTool === "cable" ? "케이블 한 줄이 도로를 든 힘" : "최대 트러스 축력 크기";
    $("#result-summary").textContent += ` · ${label} ${number(record.peakToolForceN / 1000, 2)} kN`;
  }
  if (completed && record?.arch) {
    const a = record.arch;
    $("#result-summary").textContent += ` · 리브 압축 경로 ${number(a.ribN/1000,2)} kN · 최대 수평 반력 ${number(a.thrustN/1000,2)} kN · 양끝 벌어짐 ${number(a.spreadM*1000,3)} mm`;
    if (mission.approval.arch === "tie") $("#result-summary").textContent += ` · 타이 경로 수평 인장력 ${number(a.tieN/1000,2)} kN`;
  }
  $("#failure-reasons").replaceChildren();
  if (failed && record?.frame.active.length) {
    const sites = record.frame.active.map(v => `${trafficNames.get(v.type)} ${number(v.distance, 2)} m (${v.memberId})`);
    $("#failure-reasons").append(listItem(`중단 ${number(record.frame.time,2)}초 · ${sites.join(" / ")}`));
  }
  if (failed) renderHintText();
  if(failed && experiment.inspect) {
    const hints=selectFailureHints(result);
    $("#failure-reasons").append(listItem(hints[0]?.hint ?? "지지점과 통행 경로를 확인하세요."));
    if(hasAnalysis) {
      const limit=mission?.approval.verticalLimitM??EXPERIMENT.verticalLimitM;
      $("#failure-reasons").append(listItem(`최대 처짐 ${number(record.maxDeflection*1000,3)} mm / 허용 ${number(limit*1000,3)} mm`));
      for(const d of result.failureDetails??[]) if(Number.isFinite(d.utilization)) {
        $("#failure-reasons").append(listItem(`${d.memberId} · ${number(d.utilization*100,1)}% / 허용 100%`));
      }
      if(mission?.approval.minForceN) $("#failure-reasons").append(listItem(`요구 전달력 ${mission.approval.minForceN/1000} kN 이상`));
    }
  }
}

function memberInfo(forces, utilization) {
  const info = $("#member-info");
  if (selected?.kind === "pier") {
    const pier = design.piers.find(({ id }) => id === selected.id);
    info.textContent = `교각 ${pier.id} · 높이 ${number(pier.height / GRID_SIZE, 2)} m · 수직 지지`;
    return;
  }
  const member = selected && design.members.find(({ id }) => id === selected.id);
  if (!member) {
    info.textContent = "화면 이동·관찰 도구로 구간을 누르면 길이를, 실험 후에는 힘을 볼 수 있어요.";
    return;
  }
  const road = memberType(member) === MEMBER_TYPES.ROAD;
  const a = nodeById(member.startNodeId);
  const b = nodeById(member.endNodeId);
  const detail = forces.get(member.id);
  const ratio = utilization.get(member.id);
  const parts = [`${connectionNames[member.autoRole] ?? TOOLS[memberType(member)].name} 구간 ${member.id}`, `${number(memberLength(a, b) / GRID_SIZE, 2)} m`];
  if (detail && ratio) {
    const forceLabel = { tension: "인장", compression: "압축", zero: "축력 거의 없음" };
    parts.push(`${forceLabel[detail.type]} ${number(Math.abs(detail.force) / 1000, 2)} kN`);
    if (detail.slack) parts.push("이완");
    if (road || member.type === "rib" || member.type === "tower") {
      parts.push(`휨 ${number(Math.abs(detail.moment) / 1000, 2)} kN·m`, `전단 ${number(Math.abs(detail.shear) / 1000, 2)} kN`);
    }
    parts.push(`위험도 ${number(Math.max(ratio.utilization, ratio.deflectionRatio ?? 0) * 100)}%`);
  }
  info.textContent = parts.join(" · ");
}

function renderStructure() {
  const motion = analysisResult?.displacements ?? {};
  const snapshot = experiment?.inspect ? null : experiment?.collapseSnapshot;
  const position = node => snapshot?.nodePositions.get(node.id) ?? displaced(node, motion[node.id]);
  const hotNodes = new Set();
  const forces = new Map((snapshot?.scaledForces ?? analysisResult?.memberForces)?.map((force) => [force.memberId, force]));
  const utilization = new Map(analysisResult?.memberUtilizations?.map((item) => [item.memberId, item]));
  const risks = new Set(analysisResult?.riskMemberIds);
  const pierTops = new Set(design.piers.map(({ topNodeId }) => topNodeId));
  const members = [];
  let roadCount = 0;
  for (const { member, a: from, b: to } of memberSegments(design)) {
    const a = position(from), b = position(to);
    const road = memberType(member) === MEMBER_TYPES.ROAD;
    if (road) roadCount += 1;
    const force = forces.get(member.id);
    const ratio = utilization.get(member.id);
    const classes = ["member", memberType(member)];
    if (force && showForces) classes.push(`is-${force.type}`);
    if (risks.has(member.id)) classes.push("is-failed");
    if (ratio?.code === "bending_strength" && ratio.utilization > 1) classes.push("is-bending-failed");
    if (isSelected("member", member.id)) members.push(line(a, b, `selection-outline ${road ? "road" : "truss"}`));
    const failed = risks.has(member.id);
    const points = (!snapshot || snapshot.scaledForces) && force?.profile ? roadPoints(from, to, force.profile) : [a, b];
    const path = points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ");
    const center = displaced({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
      force?.profile?.find(p => p.position === 0.5) ?? { x: ((motion[from.id]?.x ?? 0) + (motion[to.id]?.x ?? 0)) / 2,
        y: ((motion[from.id]?.y ?? 0) + (motion[to.id]?.y ?? 0)) / 2 });
    let shape = path;
    if (force?.slack) {
      const sag = Math.min(6, memberLength(a,b)*0.025);
      shape = `M${a.x} ${a.y}Q${center.x} ${center.y+sag} ${b.x} ${b.y}`;
      classes.push("is-slack");
    }
    const broken = !snapshot && failed && !experiment?.inspect && ratio?.utilization>1;
    if (broken && ["compression_strength","buckling"].includes(ratio.code)) {
      const length = memberLength(a, b);
      shape = `M${a.x} ${a.y}Q${center.x - 14 * (b.y - a.y) / length} ${center.y + 14 * (b.x - a.x) / length} ${b.x} ${b.y}`;
    } else if (broken && ratio.code === "tension_strength") {
      const dx = b.x - a.x, dy = b.y - a.y;
      shape = `M${a.x} ${a.y}l${dx * 0.43} ${dy * 0.43}M${a.x + dx * 0.57} ${a.y + dy * 0.57}L${b.x} ${b.y}`;
      if(member.type==="cable") classes.push("recoil");
    }
    if (snapshot?.memberShapes.has(member.id)) shape = snapshot.memberShapes.get(member.id).shape;
    if (failed || Math.max(ratio?.utilization ?? 0, ratio?.deflectionRatio ?? 0) >= 0.8) {
      hotNodes.add(from.id);
      hotNodes.add(to.id);
      members.push(svgElement("path", { d: shape, class: "risk-outline" }));
    }
    const type = memberType(member);
    members.push(
      svgElement("path", { d: shape, class: `member-casing ${type}` }),
      svgElement("path", { d: shape, class: classes.join(" "), ...(force && showForces && {style:`stroke:${axialColor(force)}`}),
        "data-member-id": member.id, ...(ratio && { "data-utilization": ratio.utilization }) }),
      svgElement("path", { d: shape, class: `member-detail ${type}` }),
    );
  }
  $("#members-layer").replaceChildren(...members);
  $("#hint-layer").replaceChildren();
  $("#piers-layer").replaceChildren(...design.piers.map((pier) => pierArt(
    displaced(nodeById(pier.topNodeId), motion[pier.topNodeId]), pier.ground, isSelected("pier", pier.id) ? "pier is-selected" : "pier", pier.id,
  )));
  $("#nodes-layer").replaceChildren(...design.nodes.map((node) => {
    const className = node.fixed ? "node fixed" : pierTops.has(node.id) ? "node pier-node" : "node";
    return nodeArt(node, position(node), className + (hotNodes.has(node.id) ? " risk-node" : ""));
  }));
  $("#road-count").textContent = roadCount;
  const ribs = design.members.filter(m => m.type === "rib").length;
  $("#rib-count").textContent = new Set(design.members.filter(m=>m.type==="rib").map(m=>m.archId ?? m.id)).size;
  $("#member-count").textContent = design.members.length - roadCount - ribs;
  $("#pier-count").textContent = design.piers.length;
  $("#total-length").textContent = number(totalLength(design) / GRID_SIZE);
  memberInfo(forces, utilization);
}

function render() {
  renderStructure();
  const roadConnected = Boolean(findRoadPath(design));
  const locked = Boolean(experiment);
  const roadGuide = $("#road-guide");
  roadGuide.hidden = locked;
  roadGuide.textContent = roadConnected
    ? "도로가 연결됐어요. 통행 실험을 시작할 수 있어요."
    : suggestedRoadStart()
      ? "첫 도로는 왼쪽 시작점에서 출발해요. 끝점을 누르거나 드래그해 설치하세요."
      : "초록색 도착점까지 도로를 이어 보세요. 도로가 연결되면 하중을 전달할 수 있어요.";
  svg.classList.toggle("road-connected", roadConnected);
  const badge = $("#connection-status");
  badge.textContent = locked ? "통행 실험" : roadConnected ? "도로 연결" : "설계 중";
  badge.classList.toggle("is-ready", roadConnected);
  const finished = experiment?.phase === "finished";
  const phase=!experiment?"design":!finished?"test":experiment.inspect?"inspect":"result";
  $(".game-shell").dataset.phase=phase;
  $("#result-stack").hidden = $("#analysis-result").hidden=!finished || !!experiment?.stamping;
  $("#result-title").textContent=experiment?.inspect?"실패 순간 · 원인 분석":analysisResult?.passed ? "설계 결과":"설계 결과";
  $("#inspect-failure").hidden=!finished || !!analysisResult?.passed || !!experiment?.inspect;
  $("#analysis-note").hidden=!experiment?.inspect;
  const canRun = roadConnected && Object.values(inventory.counts).some(Boolean);
  if (!locked) {
    if (canRun && animateTraffic()) {
      const waiting = roadsideTraffic(design, inventory.counts);
      const missionId = mission?.id ?? FREE;
      drawTraffic(waiting.at(-waiting.lead), [], {moving:false, missionId,
        attemptParity:missionParity.get(missionId) ?? 0, counts:inventory.counts});
    } else drawTraffic();
  }
  $("#run-analysis").disabled = !canRun || (locked && !finished);
  $("#run-analysis").title=roadConnected?"지정 통행 실험":"양쪽 받침 사이에 도로를 먼저 연결하세요.";
  $("#run-analysis").textContent = finished ? "▶ 다시 실험" : "▶ 통행 실험";
  syncRunReadyState(!locked && canRun);
  $("#exit-test").hidden = !locked;
  $("#exit-test").textContent = finished ? "설계 복귀" : "실험 정지";
  $("#exit-test").title = $("#exit-test").textContent;
  $("#experiment-strip").hidden = !locked;
  $("#peak-state").hidden = !(finished && experiment.record?.frame.result.passed);
  $("#undo-design").disabled = locked || !history.canUndo;
  $("#redo-design").disabled = locked || !history.canRedo;
  $("#reset-design").disabled = locked || (!design.members.length && !design.piers.length);
  document.querySelectorAll("button[data-tool]").forEach(button => {
    const id = button.dataset.tool;
    const state = toolState(id, progress.toolOrder, mission);
    button.dataset.access = state;
    button.disabled = locked || state !== "available";
    button.classList.toggle("is-new", state === "available" && TOOLS[id].order > 1 && !progress.seen(id));
    const reason = state === "locked" ? " · 아직 잠겨 있어요" : state === "restricted" ? " · 이 미션에서는 사용할 수 없어요" : "";
    button.title = TOOLS[id].name + reason;
    button.setAttribute("aria-label", button.title);
  });
  inventory.lock(locked || Boolean(mission));
  showCost(design, mission);
  showScore(experiment?.record?.score, experiment?.first, mission, progress);
  if(experiment?.firstChapterCompletion) $("#next-mission").textContent="챕터 완료 · 편지 보기";
  renderAnalysis();
  if (finished) renderResultOverview();
}

function invalidateAnalysis() {
  analysisResult = null;
  hintVisibility.reset();
}

function updateDesign(next, label) {
  if (drag?.tool === "cable") cancelDrag();
  hoverCable = null;
  design = next;
  session.state.drafts[mission?.id ?? FREE]=next;
  session.changed();
  selected = null;
  invalidateAnalysis();
  guide(label);
  render();
}

function prepareEdit(current, perform) {
  const next = editConnectedDesign(current, perform, mission);
  return next.ok ? terrainProblem(next.design, mission) ?? next : next;
}

function edit(perform, label) {
  return commitEdit(current => prepareEdit(current, perform), label);
}

function spawnBuildEffect(prev, next, activeTool) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const prevNodes = new Map(prev.nodes.map((n) => [n.id, n]));
  const nextNodes = new Map(next.nodes.map((n) => [n.id, n]));
  const prevMemberIds = new Set(prev.members.map((m) => m.id));
  const nextMemberIds = new Set(next.members.map((m) => m.id));
  const prevPiers = new Map(prev.piers.map((p) => [p.id, p]));
  const nextPiers = new Map(next.piers.map((p) => [p.id, p]));
  const nodes = [];

  for (const m of next.members) {
    if (prevMemberIds.has(m.id)) continue;
    const a = nextNodes.get(m.startNodeId), b = nextNodes.get(m.endNodeId);
    if (!a || !b) continue;
    nodes.push(line(a, b, `build-effect-member ${memberType(m)}`));
    nodes.push(circle(a, 10, "build-effect-joint"), circle(b, 10, "build-effect-joint"));
  }
  for (const p of next.piers) {
    const old = prevPiers.get(p.id);
    if (old && old.topNodeId === p.topNodeId) continue;
    nodes.push(
      svgElement("ellipse", { cx: p.ground.x, cy: p.ground.y, rx: 16, ry: 5, class: "build-effect-pier-ring" }),
      circle({ x: p.ground.x - 10, y: p.ground.y - 3 }, 3, "build-effect-dust left"),
      circle({ x: p.ground.x + 10, y: p.ground.y - 3 }, 3, "build-effect-dust right"),
    );
  }
  if (activeTool === "erase") {
    for (const m of prev.members) {
      if (nextMemberIds.has(m.id)) continue;
      const a = prevNodes.get(m.startNodeId), b = prevNodes.get(m.endNodeId);
      if (a && b) nodes.push(line(a, b, "build-effect-erase"));
    }
    for (const p of prev.piers) {
      if (nextPiers.has(p.id)) continue;
      const top = prevNodes.get(p.topNodeId);
      if (top) nodes.push(line(top, p.ground, "build-effect-erase"));
    }
  }
  if (!nodes.length) return;
  const burst = svgElement("g", { class: "build-effect-burst" });
  burst.append(...nodes);
  effectLayer.append(burst);
  setTimeout(() => burst.remove(), 300);
}

function commitEdit(operation, label) {
  if (experiment) return;
  const prev = design;
  const result = history.apply(operation);
  if (result.ok) {
    updateDesign(result.design, label);
    spawnBuildEffect(prev, result.design, tool);
    sound(tool==="erase"?"erase":tool==="pier"?"pier":"place");
  }
  else guide(result.message, true);
  return result.ok;
}

function showView(next) {
  view = next;
  svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.width} ${view.height}`);
  $("#zoom-value").value = `${Math.round(FIT_VIEW.width / view.width * 100)}%`;
  $("#zoom-out").disabled = view.width >= FIT_VIEW.width;
  $("#zoom-in").disabled = view.width <= FIT_VIEW.width / 4;
}

function selectTarget(target, warning = false) {
  selected = target;
  if (target) {
    const label = target.kind === "pier" ? "교각" : "강조된 절점 사이 구간";
    guide(`${label} ${target.id}${warning ? "의 실패 원인을 확인하세요." : "을 선택했어요."}`);
  } else guide("부재 구간이나 교각을 눌러 선택하세요.");
  render();
  if (warning) hintVisibility.reopen();
  if(target && (!experiment || experiment.inspect)) guide($("#member-info").textContent);
}

function renderSnap(snap) {
  previewLayer.replaceChildren(...(snap?.target ? [circle(snap.point, 12, snap.target === "node" ? "snap-marker attached" : "snap-marker")] : []));
}

function archSnap(pointer) {
  if (mission?.archOnRoadSupports) {
    const raw = worldPoint(pointer);
    const radius = Math.min(GRID_SIZE / 2, nodeMagnetRadius(svg.getScreenCTM(),pointer.type));
    return { point:mission.supports.find(p => memberLength(p,raw) <= radius) };
  }
  return editorSnap({nodes:[...design.nodes,...(mission?.archSeats ?? [])],members:[]}, worldPoint(pointer), 0, undefined,
    nodeMagnetRadius(svg.getScreenCTM(),pointer.type),drag?.magnetId);
}

function archPreview(candidate) {
  const first = archDraft?.start, end = archDraft?.end;
  const shapes = [];
  if (end) {
    const points = curvePoints(first,end,archDraft.y);
    shapes.push(svgElement("polyline",{points:points.map(p=>[p.x,p.y].join(",")).join(" "),class:"preview rib"}));
    shapes.push(circle({x:(first.x+end.x)/2,y:archDraft.y},11,"arch-handle"));
  } else if (first && candidate) shapes.push(line(first,candidate,"preview rib"));
  for (const p of [first,end,end ? null : candidate]) if (p) shapes.push(circle(p,9,"snap-marker attached"));
  previewLayer.replaceChildren(...shapes);
  $("#arch-actions").hidden = !first;
}

function clearArch() {
  archDraft = null;
  $("#arch-actions").hidden = true;
  cancelDrag();
}

function moveArch(pointer) {
  if (!archDraft?.end) {
    drag.snap = archSnap(pointer).point;
    drag.magnetId = drag.snap?.id;
    archPreview(drag.snap);
  } else if (drag.adjust) {
    if (Math.abs(pointer.y-drag.from.y) >= 3) drag.adjusted = true;
    archDraft.y = cleanPointerRoundoff(Math.max(40,Math.min((archDraft.start.y + archDraft.end.y) / 2, worldPoint(pointer).y + drag.offsetY)));
    archPreview();
  }
}

function finishArch(pointer) {
  moveArch(pointer);
  if (!archDraft?.end && !drag.snap) {
    drag = null;
    return guide("도로 양끝의 받침을 누르세요.", true);
  }
  if (!archDraft) {
    if (mission?.approval.rockSeatsOnly && !mission.archSeats.some(p => samePoint(p, drag.snap))) {
      drag = null;
      return guide("도로 아래 표시된 암반 교대에서 시작하세요.");
    }
    archDraft = {start:drag.snap};
    guide("끝점을 누르세요.");
  } else if (!archDraft.end) {
    if (Math.abs(archDraft.start.x-drag.snap.x)<1) guide("시작점과 가로 위치가 다른 끝점을 누르세요.",true);
    else if (mission?.approval.rockSeatsOnly && !mission.archSeats.some(p => samePoint(p, drag.snap)))
      guide("반대쪽 암반 교대를 누르세요.");
    else {
      archDraft.end = drag.snap;
      archDraft.y = Math.max(40,(archDraft.start.y+drag.snap.y)/2-Math.abs(archDraft.start.x-drag.snap.x)/4);
      guide("가운데 점을 끌어 아치 높이를 정하고 놓으세요.");
    }
  } else if (drag.adjusted && canUse("rib") && !experiment) {
    const {start,end,y} = archDraft;
    if (edit(d=>drawConnectedArch(d,start,end,y),"아치를 설치했어요. 도로와 만나는 연결재는 자동으로 생겨요.")) return clearArch();
  }
  drag = null;
  archPreview();
}

$("#cancel-arch").onclick = () => { pointers.reset(); guide("시작점을 누르세요."); };
function beginDrag(pointer) {
  const point = worldPoint(pointer);
  if (!experiment && !canUse(tool)) return;
  if (experiment && (experiment.phase !== "finished" || experiment.stamping)) return;
  drag = { tool: experiment ? "inspect" : tool, from: pointer, previous: pointer };
  if (drag.tool === "pan" || drag.tool === "inspect") return;
  if (drag.tool === "rib") {
    if (archDraft?.end) {
      const h={x:(archDraft.start.x+archDraft.end.x)/2,y:archDraft.y};
      drag.adjust = memberLength(h,point) <= Math.max(12,pickRadius(pointer));
      drag.offsetY = h.y-point.y;
    }
    moveArch(pointer);
    return;
  }
  if (tool === "tower" || tool === "cable") {
    if (tool === "tower") {
      drag.start = towerSeats().find(p=>memberLength(p,point)<=nodeMagnetRadius(svg.getScreenCTM(),pointer.type));
    } else {
      const snap = staySnap(pointer,{previous:pointer.type === "mouse" ? hoverCable : null});
      drag.anchor = snap;
      drag.start = snap?.point;
    }
    previewDrag(pointer);
    return;
  }
  if (tool === "erase" || pointer.warning) {
    drag.target = pointer.warning ? { kind: "member", id: pointer.warning } : hitDesign(design, point, pickRadius(pointer));
    if (tool === "erase") drag.tap = eraserTap(pointer, drag.target);
    if (drag.target?.kind === "member") {
      const segment = memberSegments(design).find(({ member }) => member.id === drag.target.id);
      const group = segment.member.archId ?? segment.member.towerBaseId;
      const targets = group ? memberSegments(design).filter(s=>(s.member.archId ?? s.member.towerBaseId)===group) : [segment];
      previewLayer.replaceChildren(...targets.map(s=>line(s.a,s.b,"selection-outline")));
    } else if (drag.target?.kind === "pier") {
      const pier = design.piers.find(({ id }) => id === drag.target.id);
      previewLayer.replaceChildren(pierArt(nodeById(pier.topNodeId), pier.ground, "pier is-selected"));
    }
    return;
  }
  if (tool === "pier") {
    drag.pier = hitPier(design, point, pickRadius(pointer), true);
    if (drag.pier) {
      const { topNodeId } = design.piers.find(({ id }) => id === drag.pier.id);
      const top = nodeById(topNodeId);
      drag.nodeId = topNodeId;
      drag.offset = { x: top.x - point.x, y: top.y - point.y };
    }
  } else drag.start = (tool === "road" && suggestedRoadStart()) || snapPoint(pointer, point).point;
  previewDrag(pointer);
}

function dragPoint(pointer) {
  const point = worldPoint(pointer);
  if (drag.offset) {
    point.x += drag.offset.x;
    point.y += drag.offset.y;
  }
  return snapPoint(pointer, point, drag.nodeId);
}

function previewDrag(pointer) {
  if (!drag) return;
  if (drag.tool === "rib") return moveArch(pointer);
  if (drag.tool === "cable") {
    if (!drag.anchor) return previewLayer.replaceChildren();
    const distant = memberLength(drag.from,pointer) >= (pointer.type==="touch" ? 9 : 4);
    const candidate = distant && staySnap(pointer,{start:drag.anchor,origin:worldPoint(drag.from),previous:drag.previewSnap});
    const changed = candidate && (!drag.previewSnap || !samePoint(candidate.point,drag.previewSnap.point));
    if (changed) drag.proposal = prepareEdit(design,d=>addCable(d,drag.start,candidate.point));
    if (!candidate) drag.proposal = null;
    drag.previewSnap = candidate;
    const parts = [circle(drag.start,8,"snap-marker attached")];
    if (candidate && drag.proposal?.ok) {
      parts.unshift(line(drag.start,candidate.point,"preview cable attached"));
      parts.push(circle(candidate.point,9,"snap-marker attached"));
    }
    previewLayer.replaceChildren(...parts);
    return;
  }
  if (drag.tool === "tower") {
    if (!drag.start) return previewLayer.replaceChildren();
    const end = {x:drag.start.x,y:Math.max(GRID_SIZE,Math.round(worldPoint(pointer).y/GRID_SIZE)*GRID_SIZE)};
    drag.previewSnap = {point:end};
    previewLayer.replaceChildren(line(drag.start,end,`preview tower${end.y>=drag.start.y ? " invalid" : ""}`),
      circle(drag.start,8,"snap-marker attached"),circle(end,9,"snap-marker"));
    return;
  }
  if (drag.tool === "inspect") return;
  if (drag.tool === "pan") {
    showView(moveView(view, worldPoint(drag.previous), worldPoint(pointer)));
    drag.previous = pointer;
    return;
  }
  if (drag.tap) {
    if (!drag.tap.track(pointer)) previewLayer.replaceChildren();
    return;
  }
  if (drag.from.warning) return;
  const snap = dragPoint(pointer);
  drag.magnetId = snap.point.id;
  drag.previewSnap = snap;
  if (drag.tool === "pier") {
    const { point } = snap;
    const ground = { x: point.x, y: groundAt(mission, point.x) };
    const parts = [pierArt(point, ground, "pier pier-preview")];
    if (drag.nodeId) {
      for (const { a, b } of memberSegments(design)) {
        if (a.id === drag.nodeId) parts.push(line(point, b, "preview"));
        if (b.id === drag.nodeId) parts.push(line(a, point, "preview"));
      }
    }
    parts.push(circle(point, 11, snap.target === "node" ? "snap-marker attached" : "snap-marker"));
    previewLayer.replaceChildren(...parts);
    return;
  }
  previewMember(drag.start, snap, drag.tool);
}

const isVerticalRoad = (start, snap, type) => type === "road" && !samePoint(start, snap.point) && Math.abs(start.x - snap.point.x) < 1e-7;

function previewMember(start, snap, type) {
  const end = memberEnd(start, snap, type);
  if (isVerticalRoad(start, snap, type)) {
    previewLayer.replaceChildren(circle(start, 7, start.id ? "snap-marker attached" : "snap-marker"));
    return;
  }
  const parts = [
    line(start, end.point, `preview ${type}`),
    ...(type === "road" ? [line(start, end.point, "preview-road-line")] : []),
    circle(start, 7, start.id ? "snap-marker attached" : "snap-marker"),
    circle(end.point, 11, end.target === "node" ? "snap-marker attached" : "snap-marker"),
  ];
  if (end.limited) {
    parts.push(svgElement("text", {
      x: end.point.x, y: end.point.y - 14, class: "max-length-label", "text-anchor": "middle",
    }, type === "road" ? "길이·경사 제한" : "길이 제한"));
  }
  previewLayer.replaceChildren(...parts);
}

function cancelDrag() {
  drag = null;
  previewLayer.replaceChildren();
}

function finishDrag(pointer) {
  const action = drag;
  if (!action) return;
  if (action.tool === "rib") return finishArch(pointer);
  const moved = memberLength(action.from, pointer) >= 4;
  if (action.tool === "pan" || action.tool === "inspect") {
    previewDrag(pointer);
    cancelDrag();
    if (!moved && !experiment) selectTarget(hitDesign(design, worldPoint(pointer), pickRadius(pointer)));
    if (!moved && experiment?.phase === "finished" && action.from.member) {
      selected = { kind: "member", id: action.from.member };
      renderStructure();
      guide($("#member-info").textContent);
      if (action.from.warning) { renderHintText(); hintVisibility.reopen(); }
    }
    return;
  }
  if (action.tap) {
    const hit = hitDesign(design, worldPoint(pointer), pickRadius(pointer));
    const group = action.target?.kind === "member" && design.members.find(m=>m.id===action.target.id)?.archId;
    const sameArch = group && hit?.kind === "member" && design.members.some(m=>m.id===hit.id && m.archId===group);
    const target = action.tap.released(pointer, sameArch ? action.target : hit);
    cancelDrag();
    if (target) erase(target);
    return;
  }
  if (action.tool === "cable") {
    cancelDrag();
    if (!canUse("cable")) return;
    if (!action.proposal?.ok || memberLength(action.from,pointer)<(pointer.type==="touch" ? 9 : 4))
      return guide(action.proposal?.message ?? TOOLS.cable.use,true);
    return commitEdit(()=>action.proposal,"케이블을 연결했어요.");
  }
  if (action.tool === "tower") {
    previewDrag(pointer);
    cancelDrag();
    if (!canUse("tower") || !moved || !action.start) return guide(TOOLS.tower.use,true);
    return edit(d=>addTower(d,action.start,action.previewSnap.point,towerSeats()),"주탑을 세웠어요.");
  }
  const snapped = action.previewSnap;
  cancelDrag();
  if (action.from.warning) {
    if (!moved) selectTarget(action.target, Boolean(action.from.warning));
    return;
  }
  if (action.tool === "pier") {
    const options = { ...alreadySnapped, groundY: groundAt(mission, snapped.point.x) };
    if (!action.pier) edit((current) => addPier(current, snapped.point, options), "교각을 설치했어요.");
    else if (moved && !samePoint(nodeById(action.nodeId), snapped.point)) {
      edit((current) => movePier(current, action.pier.id, snapped.point, options), "연결된 부재와 함께 교각을 옮겼어요.");
    }
    return;
  }
  const end = memberEnd(action.start, snapped, action.tool);
  const road = action.tool === MEMBER_TYPES.ROAD;
  if (isVerticalRoad(action.start, snapped, action.tool)) {
    guide("도로는 가로 방향으로도 길이가 있어야 해요.", true);
    return;
  }
  edit((current) => addDesignMember(current, action.start, end.point, { ...alreadySnapped, type: action.tool }),
    end.limited ? "허용 범위까지 그렸어요." : road ? "도로를 추가했어요." : `${TOOLS[action.tool].name} 구간을 추가했어요.`);
}

const pointers = createPointerInteraction({
  begin: beginDrag,
  update: previewDrag,
  finish: finishDrag,
  cancel() { clearArch(); if (tool === "rib" && !experiment) guide("시작점을 누르세요."); },
  navigate(before, after) {
    if (experiment || tool !== "pan") return;
    const previous = pinchGeometry(before);
    const next = pinchGeometry(after);
    showView(moveView(view, worldPoint(previous.center), worldPoint(next.center), next.distance / previous.distance));
  },
});
const readPointer = (event) => ({
  ...clientPoint(event), id: event.pointerId, type: event.pointerType,
  warning: event.target.closest("[data-hint-member-id]")?.dataset.hintMemberId,
  member: event.target.closest("[data-hint-member-id]")?.dataset.hintMemberId ??
    event.target.closest("[data-member-id]")?.dataset.memberId,
});
svg.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  const pointer = readPointer(event);
  svg.setPointerCapture(event.pointerId);
  pointers.down(pointer);
});
svg.addEventListener("pointermove", (event) => {
  const pointer = readPointer(event);
  if (pointers.active) pointers.move(pointer);
  else if (!experiment && pointer.type === "mouse" && tool === "cable" && canUse(tool)) {
    const anchor = staySnap(pointer,{previous:hoverCable});
    hoverCable = anchor;
    previewLayer.replaceChildren(...(anchor ? [circle(anchor.point,9,"snap-marker attached")] : []));
  }
  else if (!experiment && pointer.type === "mouse" && ["road", "truss", "rib", "pier"].includes(tool)) {
    const start = tool === "road" && suggestedRoadStart();
    if (tool === "rib") archPreview(archSnap(pointer).point);
    else if (start) previewMember(start, snapPoint(pointer), tool);
    else renderSnap(snapPoint(pointer));
  }
});
svg.addEventListener("pointerleave", () => { if (!pointers.active) { hoverCable = null; if (archDraft) archPreview(); else cancelDrag(); } });
svg.addEventListener("pointerup", (event) => pointers.end(readPointer(event)));
svg.addEventListener("pointercancel", (event) => pointers.end(readPointer(event), true));
svg.addEventListener("lostpointercapture", (event) => pointers.end(readPointer(event), true));
window.addEventListener("resize", () => pointers.reset());
screen.orientation?.addEventListener("change", () => pointers.reset());
function canUse(id) {
  return toolState(id, progress.toolOrder, mission) === "available";
}

function setTool(next) {
  if (experiment || !canUse(next)) return;
  if (TOOLS[next]?.order > 1 && !progress.seen(next)) progress.acknowledge([next]);
  pointers.reset();
  selected = null;
  hoverCable = null;
  tool = next;
  message.dataset.toolLabel=TOOLS[next].name.split(" · ")[0];
  svg.dataset.activeTool = next;
  document.querySelectorAll("button[data-tool]").forEach((button) => {
    const active = button.dataset.tool === next;
    button.classList.toggle("is-selected", active);
    button.setAttribute("aria-pressed", active);
  });
  showItem(next);
  guide(next === "road" && suggestedRoadStart() ? "첫 도로의 끝점을 눌러 설치하세요." : TOOLS[next].use);
  render();
}

function showItem(name) {
  $("#inventory-name").textContent = TOOLS[name].name;
  $("#inventory-description").textContent = canUse(name) ? TOOLS[name].role : toolState(name, progress.toolOrder, mission) === "restricted" ? "이 미션에서는 사용할 수 없어요." : `미션 ${TOOLS[name].order}에서 열려요.`;
}

function ribIcon() {
  const icon = document.querySelector('[data-tool="rib"] svg').cloneNode(true);
  icon.setAttribute("class","help-rib-icon");
  return icon;
}
$("#arch-help").prepend(ribIcon());

function showTools() {
  const ids = availableTools(progress.toolOrder).filter(id => TOOLS[id].order > 0);
  const entries = ids => ids.map(id => {
    const { name, role, use } = TOOLS[id];
    const li = listItem("");
    li.insertAdjacentHTML("afterbegin",toolDiagram(id));
    const term = document.createElement("strong");
    term.textContent = name;
    li.append(term, ` · ${role} ${use}`);
    return li;
  });
  $("#tool-library").replaceChildren(...entries(ids));
}
document.querySelectorAll("button[data-tool]").forEach((button) => {
  const { tool: name } = button.dataset;
  button.addEventListener("click", () => setTool(name));
  button.addEventListener("focus", () => showItem(name));
  button.addEventListener("blur", () => showItem(tool));
  button.addEventListener("pointerenter", (event) => { if (event.pointerType === "mouse") showItem(name); });
  button.addEventListener("pointerleave", () => showItem(tool));
});
function erase(target) {
  if (experiment) return;
  pointers.reset();
  if (target.kind === "pier") edit((current) => removePier(current, target.id), "선택한 교각을 삭제했어요.");
  else {
    const member = design.members.find(m => m.id === target.id);
    if (member?.autoRole) return guide("자동 연결재는 도로나 아치를 지우면 함께 갱신돼요.");
    edit(current => ({ ok: true, design: removeMember(current, member?.editId ?? target.id) }), "강조된 구간을 삭제했어요.");
  }
}
$("#undo-design").addEventListener("click", () => {
  pointers.reset();
  updateDesign(history.undo(), "이전 설계로 돌아갔어요.");
});
$("#redo-design").addEventListener("click", () => {
  pointers.reset();
  updateDesign(history.redo(), "취소한 편집을 다시 적용했어요.");
});
$("#reset-design").addEventListener("click", () => {
  if (!window.confirm("설치한 구조물을 모두 지울까요?")) return;
  allowFirstRoad = true;
  edit(() => ({ ok: true, design: initialDesign(mission) }), "설계를 초기화했어요.");
  showView(defaultCamera());
  setTool("road");
});
$("#toggle-grid").addEventListener("click", (event) => {
  const grid = svg.querySelector(".grid");
  const visible = grid.classList.toggle("is-hidden") === false;
  session.state.settings.grid=visible;session.changed();
  event.currentTarget.setAttribute("aria-pressed", visible);
  event.currentTarget.title = visible ? "격자 숨기기" : "격자 표시";
});

function defaultCamera() {
  if (!mission) return FIT_VIEW;
  if (!matchMedia("(orientation:landscape) and (max-height:540px)").matches) return FIT_VIEW;
  const aspect = window.innerWidth && window.innerHeight ? window.innerWidth / window.innerHeight : 960 / 352;
  const height = Math.max(352, Math.min(FIT_VIEW.height, Math.round(FIT_VIEW.width / aspect)));
  return { x: 0, y: Math.max(0, FIT_VIEW.height - height), width: FIT_VIEW.width, height };
}

function zoomFromCenter(factor) {
  if (experiment) return;
  pointers.reset();
  const center = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  showView(moveView(view, center, center, factor));
}

$("#zoom-out").addEventListener("click", () => zoomFromCenter(0.8));
$("#zoom-in").addEventListener("click", () => zoomFromCenter(1.25));
$("#fit-view").addEventListener("click", () => { if (!experiment) { pointers.reset(); showView(defaultCamera()); } });
function leaveExperiment() {
  $("#ranking-submit-status").hidden = true;
  if (secretTimer) { clearTimeout(secretTimer); secretTimer = null; }
  closeSecretModal();
  if (!experiment) return;
  cancelAnimationFrame(experiment.collapseHandle);
  cancelAnimationFrame(experiment.celebrateHandle);
  cancelAnimationFrame(experiment.stampHandle);
  $("#result-stamp").hidden = true;
  confettiLayer.replaceChildren();
  experiment.playback?.();
  pointers.reset();
  selected = experiment.selection;
  experiment = null;
  analysisResult = null;
  svg.classList.remove("in-transit", "approved", "unstable");
  hintVisibility.reset();
  drawTraffic();
  $("#deformation-key").textContent = `변형 ${EXAGGERATION}배 확대 표시`;
  guide(TOOLS[tool].use);
  render();
}

$("#peak-state").onclick = () => {
  const record = experiment.record;
  experiment.showPeak = !experiment.showPeak;
  const frame = experiment.showPeak ? record.worst : record.frame;
  analysisResult = frame.result;
  drawTraffic(frame.active, frame.result.memberForces, {
    moving: false, missionId: mission?.id ?? FREE, attemptParity: experiment.attemptParity, counts: inventory.counts,
  });
  renderStructure();
  $("#arrival-count").textContent = experiment.showPeak ? `최대 위험 · ${number(frame.time, 2)}초` : `도착 ${frame.arrived} / ${record.total}`;
  $("#peak-state").textContent = experiment.showPeak ? "도착 순간" : "최대 위험 순간";
};
$("#exit-test").onclick = leaveExperiment;
$("#redesign").onclick=leaveExperiment;
$("#forces").onchange=()=>{
  showForces=$("#forces").checked;
  renderStructure();
};
$("#inspect-failure").onclick=()=>{
  experiment.inspect=true;
  const frame = experiment.record?.frame;
  if (frame) drawTraffic(frame.active, frame.result.memberForces, {moving:false, missionId:mission?.id ?? FREE, attemptParity:experiment.attemptParity, counts:inventory.counts});
  render();
  hintVisibility.reopen();
};
function spawnConfetti() {
  confettiLayer.replaceChildren();
  const colors = ["#ffd34e", "#5ec492", "#59b2f5", "#f07268", "#fff6df", "#ffa94d"];
  const sizes = [[12, 12], [16, 10], [10, 16], [11, 11]];
  const zoneRect = confettiLayer.getBoundingClientRect?.();
  const artRect = ($("#scene-art")?.getAttribute("href") ? $("#scene-art") : svg)?.getBoundingClientRect?.();
  const useArt = zoneRect?.width > 0 && artRect?.width > 0;
  const bgLeft = useArt ? Math.max(0, artRect.left - zoneRect.left) : 0;
  const bgWidth = useArt ? Math.min(zoneRect.width - bgLeft, artRect.width) : 0;
  const bgTop = useArt ? Math.max(0, artRect.top - zoneRect.top) : 0;
  const bgHeight = useArt ? Math.min(zoneRect.height - bgTop, artRect.height) : 0;

  for (const side of ["left", "right"]) {
    const group = document.createElement("div");
    group.className = `confetti-burst is-${side}`;
    if (useArt) {
      group.style.left = `${bgLeft + bgWidth * (side === "left" ? 0.08 : 0.92)}px`;
      group.style.top = `${bgTop + bgHeight * 0.84}px`;
      group.style.bottom = "auto";
      group.style.right = "auto";
    }
    const maxRise = useArt ? Math.max(190, bgHeight * 0.72) : 280;
    const maxSpread = useArt ? Math.max(140, bgWidth * 0.36) : 230;
    for (let i = 0; i < 48; i++) {
       const wave = Math.floor(i / 24);
       const j = i % 24;
      const piece = document.createElement("span");
      piece.className = "confetti-piece";
      const [w, h] = sizes[i % sizes.length];
      piece.style.width = `${w}px`;
      piece.style.height = `${h}px`;
      // Fan out in varied radial directions rather than converging toward center.
      const frac = j / 23;
      const deg = side === "left" ? (-165 + frac * 150) : (-15 - frac * 150);
      const rad = (deg * Math.PI) / 180;
      const speedScale = 0.52 + ((i * 19) % 48) / 100;
      const vx1 = Math.cos(rad) * maxSpread * speedScale * 0.78;
      const vy1 = Math.sin(rad) * maxRise * speedScale;
      const vx2 = vx1 * 1.18;
      const vy2 = vy1 * 1.05;
      piece.style.setProperty("--vx1", `${Math.round(vx1)}px`);
      piece.style.setProperty("--vy1", `${Math.round(vy1)}px`);
      piece.style.setProperty("--vx2", `${Math.round(vx2)}px`);
      piece.style.setProperty("--vy2", `${Math.round(vy2)}px`);
      piece.style.setProperty("--rot", `${(i % 2 ? 1 : -1) * (200 + (i * 29) % 240)}deg`);
      piece.style.setProperty("--delay", `${wave * 650 + (j % 4) * 12}ms`);
      piece.style.background = colors[i % colors.length];
      group.append(piece);
    }
    confettiLayer.append(group);
  }
}

function renderResultOverview() {
  const passed = !!analysisResult?.passed;
  const score = experiment?.record?.score;
  const total = $("#result-total"), metrics = $("#result-metrics"), cause = $("#result-cause");
  total.hidden = !passed || !Number.isFinite(score?.total);
  total.textContent = total.hidden ? "" : `${score.total}점 / 1000점`;
  metrics.replaceChildren();
  const scoreText = $("#mission-score").textContent;
  const items = [["경제성",300],["강도",400],["안정성",300]].map(([label,max]) => {
    const match = scoreText.match(new RegExp(label + "\\s*[:：]?\\s*(\\d+(?:\\.\\d+)?)\\s*/\\s*" + max));
    return {label,max,value:match ? Number(match[1]) : null};
  }).filter(item => item.value !== null);
  metrics.hidden = !passed || !items.length;
  if (passed) for (const item of items) {
    const el = document.createElement("div");
    const label = document.createElement("span"), value = document.createElement("strong");
    label.textContent = item.label; value.textContent = `${item.value}/${item.max}`;
    el.append(label,value); metrics.append(el);
  }
  cause.hidden = passed;
  cause.textContent = passed ? "" : analysisResult?.failureReasons?.[0] ?? "설계 조건을 확인해 보세요.";
  const ranked = [...items].sort((a,b) => b.value/b.max-a.value/a.max);
  const good = ranked[0], weak = ranked.at(-1);
  const hints = passed ? [] : selectFailureHints(analysisResult);
  $("#result-good").textContent = passed
    ? good ? `${good.label} ${good.value}/${good.max}점 · 안전하게 통과했어요.` : "모두 안전하게 도착했어요."
    : "출발점과 도착점을 도로로 연결했어요.";
  $("#result-improve").textContent = passed
    ? weak && weak.value < weak.max ? ({경제성:"안전성을 유지하며 부재나 비용을 줄여 보세요.",강도:"힘이 집중되는 부재를 보강해 보세요.",안정성:"지지 구조와 처짐을 확인해 보세요."}[weak.label]) : items.length === 3 ? "모든 평가 항목이 만점이에요!" : "상세 분석에서 설계 결과를 확인할 수 있어요."
    : hints[0]?.hint ?? "지지점과 통행 경로를 확인해 보세요.";
}

// Approval reward card. The dialog is static in index.html so it is only
// created and wired once; opening it never changes result, score or progress.
function closeSecretModal() {
  const dialog = $("#secret-modal");
  if (dialog?.open) dialog.close();
}

function openSecretModal({ auto = false } = {}) {
  const dialog = $("#secret-modal");
  const card = $("#secret-card");
  const art = $("#secret-art");
  if (!dialog || !card || !art || !mission || !progress.approved(mission.id)) return;
  if (secretTimer) { clearTimeout(secretTimer); secretTimer = null; }
  if (experiment) experiment.secretShown = true;
  if (dialog.open) return;
  card.classList.remove("secret-reveal");
  art.classList.remove("secret-reveal");
  card.innerHTML = learningCard(mission);
  const svg = card.querySelector("svg");
  art.replaceChildren();
  if (svg) art.append(svg);
  void card.offsetWidth;
  card.classList.add("secret-reveal");
  art.classList.add("secret-reveal");
  dialog.showModal();
  $("#secret-modal-close")?.focus({ preventScroll: true });
  if (auto) sound("sketch");
}

function scheduleSecretCard() {
  if (!experiment || experiment.secretShown || experiment.stamping || secretTimer) return;
  if (!mission || !progress.approved(mission.id)) return;
  if (!experiment.record?.score) return;
  secretTimer = setTimeout(() => {
    secretTimer = null;
    if (!experiment || experiment.secretShown || experiment.stamping) return;
    openSecretModal({ auto: true });
  }, 600);
}

$("#secret-modal-close").onclick = closeSecretModal;
$("#secret-modal").addEventListener("cancel", event => event.preventDefault());

function presentResultStamp() {
  const current = experiment;
  const stamp = $("#result-stamp");
  $("#result-details").open = false;
  if ($("#traffic-speed").value === "instant" || matchMedia("(prefers-reduced-motion: reduce)").matches) { render(); scheduleSecretCard(); return; }
  current.stamping = true;
  stamp.dataset.state = analysisResult?.passed ? "success" : "failure";
  stamp.firstElementChild.textContent = analysisResult?.passed ? "설계 승인" : "설계 보류";
  stamp.hidden = false;
  render();
  sound("place");
  let elapsed = 0, last;
  function tick(now) {
    if (experiment !== current) return;
    if (current.paused) { last = undefined; current.stampHandle = requestAnimationFrame(tick); return; }
    if (last !== undefined) elapsed += Math.min((now-last)/1000,.1);
    last = now;
    if (elapsed >= 1.05) {
      stamp.hidden = true; current.stamping = false; render(); scheduleSecretCard();
    } else current.stampHandle = requestAnimationFrame(tick);
  }
  current.stampHandle = requestAnimationFrame(tick);
}

function finishExperiment(record, { playSound = true, playBreak = false } = {}) {
  const { frame } = record;
  const improved = mission && record.score && record.score.total > (session.state.works[mission.id]?.best?.score?.total ?? -1);
  experiment.phase = "finished";
  svg.classList.remove("in-transit");
  if (mission) {
    const id = mission.id;
    const stats = session.state.stats[id] ??= { success: 0, failure: 0 };
    if (stats.lastAttempt !== experiment.attemptId) {
      stats.lastAttempt = experiment.attemptId;
      stats[record.score ? "success" : "failure"]++;
      if (record.score) stats.lastFailure = frame.result.failureDetails?.map(detail => detail.code) ?? [];
      else recordFailureDetails(stats,frame.result.failureDetails);
      if (record.score) {
        stats.scoreHistory = [...(stats.scoreHistory ?? []), record.score.total].slice(-100);
        const work = { design, score: record.score };
        const works = session.state.works[id] ??= { first: work, best: work };
        works.latest = work;
        if (record.score.total > works.best.score.total) works.best = work;
      }
      session.changed();
    }
  }
  if (record.score) {
    const approval = progress.recordApproval(record.score);
    experiment.first = approval.firstApproval;
    experiment.firstChapterCompletion = approval.firstChapterCompletion;
    showTools();
    showChoices(progress, mission.id);
    showBrief(mission, progress);
  }
  svg.classList.toggle("approved", frame.result.passed);
  if (!frame.result.passed) guide("기준을 넘은 순간이에요. 강조된 구간에서 원인을 확인하세요.");
  else guide("설계를 수정하거나 같은 편성으로 다시 실험해 보세요.");
  session.flush().catch(() => {});
  // Optional registration must never interrupt local approval/save.
  const provider = session.rankingProvider;
  if (improved && frame.result.passed && provider?.submissionEnabled) {
    const current = experiment;
    const attempt = createRankingAttempt(provider, mission.id, design);
    const panel = $("#ranking-submit-status");
    const status = $("#ranking-submit-message");
    const retry = $("#ranking-submit-retry");
    const run = async () => {
      if (experiment !== current || session.rankingProvider !== provider) return;
      panel.hidden = false;
      retry.hidden = true;
      status.textContent = "공식 순위 등록 중…";
      const result = await attempt.run();
      if (experiment !== current || session.rankingProvider !== provider) return;
      status.textContent = result.status === "ready" ? "공식 순위 확인 완료" :
        result.status === "preparing" ? "순위 서비스 준비 중 · 학습 기록은 유지돼요." :
        result.status === "restricted" ? "순위 참여가 제한돼요. 학습 기록은 유지돼요." :
        result.status === "rate-limited" ? "요청이 많아요. 잠시 후 다시 시도하세요." :
        "순위 등록 실패 · 학습 기록은 유지돼요.";
      retry.hidden = !["error", "rate-limited"].includes(result.status);
    };
    retry.onclick = run;
    void run();
  }
  presentResultStamp();
  if (playSound) {
    if (frame.result.passed) sound("approved");
    else {
      const damage = frame.result.failureDetails?.some(d => ["buckling", "tension_strength", "compression_strength", "bending_strength"].includes(d.code));
      if (playBreak && damage) sound("break");
      sound("fail");
    }
  }
  if (!frame.result.passed) hintVisibility.close();
}

function animateTraffic() {
  return $("#traffic-speed").value !== "instant" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

$("#run-analysis").onclick = () => {
  if (experiment) leaveExperiment();
  pointers.reset();
  hintVisibility.reset();
  analysisResult = null;
  showForces = true;
  $("#forces").checked=true;
  const parityKey = mission?.id ?? FREE;
  const attemptParity = missionParity.get(parityKey) ?? 0;
  missionParity.set(parityKey, attemptParity ^ 1);
  experiment = { attemptId:crypto.randomUUID(), phase: "checking", selection: selected, attemptParity };
  selected = null;
  $("#arrival-count").textContent = "출발 준비";
  $("#peak-state").textContent = "최대 위험 순간";
  $("#deformation-key").textContent = `변형 ${EXAGGERATION}배 확대 표시`;
  guide("통행 실험 중에는 건설 도구가 잠겨요.");
  render();
  const options = { missionId: mission?.id ?? FREE, attemptParity, counts:inventory.counts };
  let roadside;
  experiment.playback = playTraffic(design, inventory.counts, () => $("#traffic-speed").value, ({ total }) => {
    experiment.phase = "playing";
    svg.classList.add("in-transit");
    $("#arrival-count").textContent = `도착 0 / ${total}`;
    renderAnalysis();
    if (animateTraffic()) {
      roadside = roadsideTraffic(design, mission?.traffic ?? inventory.counts);
      return { lead:roadside.lead, draw:time=>drawTraffic(roadside.at(time), [], options) };
    }
  }, record => {
    const { frame, done, total } = record;
    if (experiment.record?.samples === record.samples && !done) return;
    experiment.record = record;
    analysisResult = frame.result;
    const visible = roadside && (!done || (frame.result.passed && animateTraffic())) ? roadside.at(frame.time, frame.active) : frame.active;
    drawTraffic(visible, frame.result.memberForces, { ...options, moving: !done && !experiment.paused });
    $("#arrival-count").textContent = `도착 ${frame.arrived} / ${total}`;
    if (!done) { renderStructure(); return; }

    svg.classList.remove("in-transit");
    const instant = $("#traffic-speed").value === "instant" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!instant && frame.result.passed) {
      const current = experiment;
      current.phase = "celebrating";
      svg.classList.add("approved");
      guide("통과 완료! 교량의 모습을 확인해 보세요.");
      render();
      const finishAt = Math.max(3, (roadside?.tail ?? 0) + 0.35);
      let elapsed = 0, last, celebrated = false;
      function celebrateTick(now) {
        if (experiment !== current) return;
        if (current.paused) { last = undefined; current.celebrateHandle = requestAnimationFrame(celebrateTick); return; }
        const rate = $("#traffic-speed").value;
        if (rate === "instant") elapsed = finishAt;
        else if (last !== undefined) elapsed += Math.min((now - last) / 1000, 0.1) * (rate === "2" ? 2 : 1);
        last = now;
        if (roadside && elapsed > 0) drawTraffic(roadside.at(frame.time + elapsed), [], options);
        if (!celebrated && elapsed >= 0.5) {
          celebrated = true;
          spawnConfetti();
          sound("fanfare");
        }
        if (elapsed >= finishAt) {
          confettiLayer.replaceChildren();
          finishExperiment(record, { playSound: !celebrated });
        } else {
          current.celebrateHandle = requestAnimationFrame(celebrateTick);
        }
      }
      current.celebrateHandle = requestAnimationFrame(celebrateTick);
      return;
    }

    const collapse = analyzeCollapseState(design, frame.result);
    const deflectionOnly = !collapse && hasDeflectionOnlyFailure(frame.result);
    if (!instant && (collapse || deflectionOnly)) {
      const current = experiment;
      current.phase = "collapsing";
      const orderedWarnings = [...(frame.result.failureDetails ?? [])]
        .filter((d) => d.memberId)
        .sort((a, b) => (b.utilization ?? 0) - (a.utilization ?? 0))
        .map((d) => d.memberId);
      current.lockedWarningIds = new Set(orderedWarnings.slice(0, 2));
      const totalDuration = collapse ? COLLAPSE_TIMING.totalS : DEFORM_TIMING.totalS;
      const riskDuration = collapse ? COLLAPSE_TIMING.riskS : DEFORM_TIMING.riskS;
      let elapsed = 0, last, sounded = false;
      function tick(now) {
        if (experiment !== current) return;
        if (current.paused) { last = undefined; current.collapseHandle = requestAnimationFrame(tick); return; }
        const rate = $("#traffic-speed").value;
        if (rate === "instant") elapsed = totalDuration;
        else if (last !== undefined) elapsed += Math.min((now - last) / 1000, 0.1) * (rate === "2" ? 2 : 1);
        last = now;
        current.collapseSnapshot = collapse
          ? computeCollapseSnapshot(collapse, design, frame.result, frame.active, elapsed, x => groundAt(mission, x))
          : computeDeflectionSnapshot(design, frame.result, frame.active, elapsed);
        if (collapse && !sounded && elapsed >= riskDuration) { sounded = true; sound("break"); }
        drawTraffic(current.collapseSnapshot.traffic, current.collapseSnapshot.scaledForces ?? frame.result.memberForces, {
          moving: false, missionId: mission?.id ?? FREE, attemptParity: current.attemptParity, counts: inventory.counts,
        });
        renderStructure();
        if (current.collapseSnapshot.done) {
          finishExperiment(record, { playSound: true, playBreak: false });
        } else {
          current.collapseHandle = requestAnimationFrame(tick);
        }
      }
      current.collapseSnapshot = collapse
        ? computeCollapseSnapshot(collapse, design, frame.result, frame.active, 0, x => groundAt(mission, x))
        : computeDeflectionSnapshot(design, frame.result, frame.active, 0);
      if (current.collapseSnapshot.exaggerated) {
        $("#deformation-key").textContent = "변형 확대 연출 (교육용)";
      }
      guide(collapse
        ? "위험 부재와 파손 과정을 관찰해 보세요."
        : "처짐 한계를 넘었어요. 교육용 확대 변형 연출을 관찰해 보세요.");
      render();
      current.collapseHandle = requestAnimationFrame(tick);
      return;
    }

    finishExperiment(record, { playSound: true, playBreak: true });
  }, error => {
    analysisResult = error;
    svg.classList.toggle("unstable", error.analysisStatus === "unstable");
    $("#arrival-count").textContent = "출발 보류";
    const finishError = () => {
      experiment.phase = "finished";
      if (mission && hasUnstableFailure(error)) {
        const stats = session.state.stats[mission.id] ??= {success:0,failure:0};
        if (stats.lastAttempt !== experiment.attemptId) {
          stats.lastAttempt = experiment.attemptId;
          stats.failure++;
          recordFailureDetails(stats,error.failureDetails);
          session.changed();
          session.flush().catch(()=>{});
        }
      }
      guide(error.failureReasons[0], true);
      presentResultStamp();
      hintVisibility.close();
      sound("fail");
    };
    const instant = $("#traffic-speed").value === "instant" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const unstable = hasUnstableFailure(error) ? analyzeUnstableState(design, error) : null;
    if (!instant && unstable) {
      const current = experiment;
      current.phase = "collapsing";
      let elapsed = 0, last;
      function unstableTick(now) {
        if (experiment !== current) return;
        if (current.paused) { last = undefined; current.collapseHandle = requestAnimationFrame(unstableTick); return; }
        const rate = $("#traffic-speed").value;
        if (rate === "instant") elapsed = DEFORM_TIMING.totalS;
        else if (last !== undefined) elapsed += Math.min((now - last) / 1000, 0.1) * (rate === "2" ? 2 : 1);
        last = now;
        current.collapseSnapshot = computeUnstableSnapshot(unstable, design, elapsed, x => groundAt(mission, x));
        renderStructure();
        if (current.collapseSnapshot.done) finishError();
        else current.collapseHandle = requestAnimationFrame(unstableTick);
      }
      current.collapseSnapshot = computeUnstableSnapshot(unstable, design, 0, x => groundAt(mission, x));
      $("#deformation-key").textContent = "불안정 예시 연출 (교육용)";
      guide(`${error.failureReasons[0]} (교육용 불안정 예시 연출)`, true);
      render();
      current.collapseHandle = requestAnimationFrame(unstableTick);
      return;
    }
    finishError();
  }, mission?.id ?? FREE, progress.toolOrder);
};
$("#close-hint").addEventListener("click", () => hintVisibility.close());
$("#show-hint").addEventListener("click", () => hintVisibility.reopen());

svg.addEventListener("keydown", (event) => {
  const id = event.target.closest("[data-hint-member-id]")?.dataset.hintMemberId;
  if (id && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    selectTarget({ kind: "member", id }, true);
    svg.querySelector(`[data-hint-member-id="${id}"]`)?.focus({ preventScroll: true });
  }
});
document.addEventListener("keydown", (event) => {
  if ($(".game-shell").hidden || document.querySelector("dialog[open]")) return;
  if (event.key === "Escape" && archDraft) { pointers.reset(); return; }
  if (experiment || event.target.closest("input, select, textarea, [contenteditable]")) return;
  if ((event.key === "Delete" || event.key === "Backspace") && selected) {
    event.preventDefault();
    erase(selected);
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
    event.preventDefault();
    $(event.shiftKey ? "#redo-design" : "#undo-design").click();
  }
});
function enter(id) {
  if (!progress.canEnter(id)) return;
  syncRunReadyState(false);
  effectLayer.replaceChildren();
  leaveExperiment();
  pointers.reset();
  cancelDrag();
  if (!mission) freeCounts = { ...inventory.counts };
  if(history) drafts.set(mission?.id??FREE,{history,view,tool,allowFirstRoad});
  const saved=drafts.get(id);
  mission = missionById(id);
  $("#limit-mm").textContent = number((mission?.approval.verticalLimitM ?? EXPERIMENT.verticalLimitM) * 1000, 3);
  drawTraffic();
  inventory.setCounts(mission?.traffic ?? freeCounts);
  history = saved?.history ?? createEditHistory(session.state.drafts[id] ?? initialDesign(mission));
  design = history.design;
  selected = null;
  allowFirstRoad = saved?.allowFirstRoad ?? true;
  const art=$("#scene-art");
  if(mission) art.setAttribute("href",missionArtUrl(mission.order));
  else art.removeAttribute("href");
  invalidateAnalysis();
  showTools();
  showChoices(progress, id);
  showBrief(mission, progress);
  showView(saved?.view ?? defaultCamera());
  setTool(saved?.tool ?? "road");
}
setupWorkbench();
installControls({
  settings:session.state.settings, changed:session.changed,
  suspend() {
    pointers.reset();
    const playback = experiment?.playback;
    if (!playback || (experiment.phase === "finished" && !experiment.stamping)) return false;
    experiment.paused = true;
    const frame = experiment.record?.frame;
    if (frame && experiment.phase === "collapsing") drawTraffic(experiment.collapseSnapshot?.traffic ?? frame.active, frame.result.memberForces, {
      moving: false, missionId: mission?.id ?? FREE, attemptParity: experiment.attemptParity, counts: inventory.counts,
    });
    playback.pause();
    return true;
  },
  resume() {
    if (experiment) experiment.paused = false;
    experiment?.playback?.resume();
  },
});
const office = createOffice(progress, enter, () => session.state, {rankingProvider:session.rankingProvider});
office.home();
if(session.state.settings.grid===false) $("#toggle-grid").click();
$("#traffic-speed").value=session.state.settings.speed ?? "1";
$("#traffic-speed").addEventListener("change", e=>{session.state.settings.speed=e.target.value;session.changed();});
$("#back-office").addEventListener("click",()=>session.flush().catch(()=>{}));
function openCommission(id) {
  $("#notebook").close();
  leaveExperiment();
  pointers.reset();
  office.commission(id);
}
$("#mission-select").onchange = event => openCommission(event.target.value);
$("#next-mission").onclick = () => {
  if(experiment?.firstChapterCompletion) {
    const score=experiment.record.score;
    leaveExperiment();sound("chapter");office.celebrate(score,mission);
  } else openCommission(MISSIONS[mission.order]?.id ?? FREE);
};
$("#back-office").onclick = () => {
  if($(".game-shell").hidden) return office.back();
  if(experiment?.firstChapterCompletion) return $("#next-mission").click();
  if(experiment) return leaveExperiment();
  pointers.reset();
  office.site(mission?.id??FREE);
};

document.addEventListener("session-lock",()=>{leaveExperiment();pointers.reset();});

document.addEventListener("session-policy",()=>{
  leaveExperiment();
  pointers.reset();
  office.home();
});

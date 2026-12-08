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
  BUILD_VIEW, cableSnap, editorSnap, firstRoadStart, FIT_VIEW, hitDesign, hitPier, memberEnd, memberSegments, moveView, pointerPoint, pointerRadius, nodeMagnetRadius, samePoint,
} from "./editor-geometry.js";
import { createPointerInteraction, eraserTap, pinchGeometry } from "./editor-pointers.js";
import { DEFAULT_TRAFFIC, EXPERIMENT, TRAFFIC } from "./traffic.js";
import { createTrafficDisplay, displaced, EXAGGERATION, roadPoints } from "./traffic-display.js";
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
const message = $("#design-message");
const progress = createProgress({
  load:()=>session.state.progress,
  save:value=>{session.state.progress=value;session.changed();}
});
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
let view = BUILD_VIEW;
let allowFirstRoad = true;
const trafficNames = new Map(TRAFFIC.map(item => [item.id, item.name]));
let experiment = null;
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
    line(top, ground, "pier-shaft"),
    line({ x: ground.x - PIER.foot, y: ground.y }, { x: ground.x + PIER.foot, y: ground.y }, "pier-foot"),
    line({ x: top.x - PIER.cap, y: top.y }, { x: top.x + PIER.cap, y: top.y }, "pier-cap"),
  );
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
  else if (experiment) status = experiment.phase === "checking" ? "교량 안정성 확인 중…" : "통행 중";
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
  const hotNodes = new Set();
  const forces = new Map(analysisResult?.memberForces?.map((force) => [force.memberId, force]));
  const utilization = new Map(analysisResult?.memberUtilizations?.map((item) => [item.memberId, item]));
  const risks = new Set(analysisResult?.riskMemberIds);
  const pierTops = new Set(design.piers.map(({ topNodeId }) => topNodeId));
  const members = [];
  const warnings = [];
  let roadCount = 0;
  for (const { member, a: from, b: to } of memberSegments(design)) {
    const a = displaced(from, motion[from.id]), b = displaced(to, motion[to.id]);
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
    const points = force?.profile ? roadPoints(from, to, force.profile) : [a, b];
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
    const broken = failed && !experiment?.inspect && ratio?.utilization>1;
    if (broken && ["compression_strength","buckling"].includes(ratio.code)) {
      const length = memberLength(a, b);
      shape = `M${a.x} ${a.y}Q${center.x - 14 * (b.y - a.y) / length} ${center.y + 14 * (b.x - a.x) / length} ${b.x} ${b.y}`;
    } else if (broken && ratio.code === "tension_strength") {
      const dx = b.x - a.x, dy = b.y - a.y;
      shape = `M${a.x} ${a.y}l${dx * 0.43} ${dy * 0.43}M${a.x + dx * 0.57} ${a.y + dy * 0.57}L${b.x} ${b.y}`;
      if(member.type==="cable") classes.push("recoil");
    }
    if (failed || Math.max(ratio?.utilization ?? 0, ratio?.deflectionRatio ?? 0) >= 0.8) {
      hotNodes.add(from.id);
      hotNodes.add(to.id);
      members.push(svgElement("path", { d: shape, class: "risk-outline" }));
    }
    members.push(svgElement("path", { d: shape, class: classes.join(" "), ...(force && showForces && {style:`stroke:${axialColor(force)}`}),
      "data-member-id": member.id, ...(ratio && { "data-utilization": ratio.utilization }) }));
    if (failed || Math.max(ratio?.utilization??0,ratio?.deflectionRatio??0)>=.8) {
      const failure = (analysisResult.failureDetails??[]).filter(f => f.memberId === member.id)
        .sort((a, b) => b.utilization - a.utilization)[0];
      const t = failure?.position ?? 0.5;
      const mid = road ? displaced({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t },
        force?.profile?.find(p => p.position === t)) : center;
      const marker = svgElement("g", {
        class: "warning-marker", "data-hint-member-id": member.id, role: "button", tabindex: 0,
        "aria-label": `${member.id} 구간 ${failed?"실패 원인":"위험도"} 보기`,
      });
      marker.append(circle(mid, 14, "warning-dot"), svgElement("text", { x: mid.x, y: mid.y + 7 }, "!"));
      warnings.push(marker);
    }
  }
  $("#members-layer").replaceChildren(...members);
  $("#hint-layer").replaceChildren(...warnings);
  $("#piers-layer").replaceChildren(...design.piers.map((pier) => pierArt(
    displaced(nodeById(pier.topNodeId), motion[pier.topNodeId]), pier.ground, isSelected("pier", pier.id) ? "pier is-selected" : "pier", pier.id,
  )));
  $("#nodes-layer").replaceChildren(...design.nodes.map((node) => {
    const className = node.fixed ? "node fixed" : pierTops.has(node.id) ? "node pier-node" : "node";
    const element = circle(displaced(node, motion[node.id]), node.fixed ? 9 : 6, className + (hotNodes.has(node.id) ? " risk-node" : ""));
    element.dataset.nodeId = node.id;
    return element;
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
  $("#analysis-result").hidden=!finished;
  $("#result-title").textContent=experiment?.inspect?"실패 순간 · 원인 분석":analysisResult?.passed ? "설계 승인 / APPROVED":"승인 실패 / FAILED";
  $("#inspect-failure").hidden=!finished || !!analysisResult?.passed || !!experiment?.inspect;
  $("#analysis-note").hidden=!experiment?.inspect;
  $("#secret-card").hidden=!experiment?.first;
  if(experiment?.first) $("#secret-card").innerHTML=learningCard(mission);
  $("#run-analysis").disabled = !roadConnected || !Object.values(inventory.counts).some(Boolean) || (locked && !finished);
  $("#run-analysis").title=roadConnected?"지정 통행 실험":"양쪽 받침 사이에 도로를 먼저 연결하세요.";
  $("#run-analysis").textContent = finished ? "▶ 다시 실험" : "▶ 통행 실험";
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
    const reason = state === "locked" ? " · 아직 잠겨 있어요" : state === "restricted" ? " · 이 미션에서는 사용할 수 없어요" : "";
    button.title = TOOLS[id].name + reason;
    button.setAttribute("aria-label", button.title);
  });
  inventory.lock(locked || Boolean(mission));
  showCost(design, mission);
  showScore(experiment?.record?.score, experiment?.first, mission, progress);
  if(experiment?.firstChapterCompletion) $("#next-mission").textContent="챕터 완료 · 편지 보기";
  renderAnalysis();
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

function commitEdit(operation, label) {
  if (experiment) return;
  const result = history.apply(operation);
  if (result.ok) {
    updateDesign(result.design, label);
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
  if (experiment && experiment.phase !== "finished") return;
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
  if (!mission) return BUILD_VIEW;
  return matchMedia("(orientation:landscape) and (max-height:540px)").matches
    ? {x:0,y:148,width:960,height:352} : FIT_VIEW;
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
  if (!experiment) return;
  experiment.playback?.();
  pointers.reset();
  selected = experiment.selection;
  experiment = null;
  analysisResult = null;
  svg.classList.remove("in-transit", "approved", "unstable");
  hintVisibility.reset();
  drawTraffic();
  guide(TOOLS[tool].use);
  render();
}

$("#peak-state").onclick = () => {
  const record = experiment.record;
  experiment.showPeak = !experiment.showPeak;
  const frame = experiment.showPeak ? record.worst : record.frame;
  analysisResult = frame.result;
  drawTraffic(frame.active, frame.result.memberForces);
  renderStructure();
  $("#arrival-count").textContent = experiment.showPeak ? `최대 위험 · ${number(frame.time, 2)}초` : `도착 ${frame.arrived} / ${record.total}`;
  $("#peak-state").textContent = experiment.showPeak ? "도착 순간" : "최대 위험 순간";
};
$("#exit-test").onclick = leaveExperiment;
$("#redesign").onclick=leaveExperiment;
$("#forces").onclick=()=>{
  showForces=!showForces;
  $("#forces").setAttribute("aria-pressed",String(showForces));
  $("#forces").textContent=showForces?"힘 보기 ✓":"힘 보기 끔";
  renderStructure();
};
$("#inspect-failure").onclick=()=>{
  experiment.inspect=true;
  render();
  hintVisibility.reopen();
};
$("#run-analysis").onclick = () => {
  if (experiment) leaveExperiment();
  pointers.reset();
  hintVisibility.reset();
  analysisResult = null;
  showForces = true;
  $("#forces").setAttribute("aria-pressed","true");
  $("#forces").textContent="힘 보기 ✓";
  experiment = { attemptId:crypto.randomUUID(), phase: "checking", selection: selected };
  selected = null;
  $("#arrival-count").textContent = "출발 준비";
  $("#peak-state").textContent = "최대 위험 순간";
  guide("통행 실험 중에는 건설 도구가 잠겨요.");
  render();
  experiment.playback = playTraffic(design, inventory.counts, () => $("#traffic-speed").value, ({ total }) => {
    experiment.phase = "playing";
    svg.classList.add("in-transit");
    $("#arrival-count").textContent = `도착 0 / ${total}`;
    renderAnalysis();
  }, record => {
    const { frame, done, total } = record;
    if (experiment.record?.samples === record.samples && !done) return;
    experiment.record = record;
    analysisResult = frame.result;
    if (done) {
      experiment.phase = "finished";
      svg.classList.remove("in-transit");
      if (mission) {
        const id=mission.id;
        const stats=session.state.stats[id] ??= {success:0, failure:0};
        if (stats.lastAttempt!==experiment.attemptId) {
          stats.lastAttempt=experiment.attemptId;
          stats[record.score ? "success" : "failure"]++;
          stats.lastFailure=frame.result.failureDetails?.map(detail=>detail.code) ?? [];
          if (record.score) {
            const work={design, score:record.score};
            const works=session.state.works[id] ??= {first:work,best:work};
            works.latest=work;
            if (record.score.total>works.best.score.total) works.best=work;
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
    }
    drawTraffic(frame.active, frame.result.memberForces);
    $("#arrival-count").textContent = `도착 ${frame.arrived} / ${total}`;
    if (done) {
      session.flush().catch(()=>{});
      render();
      if(frame.result.passed) sound("approved");
      else {
        const damage=frame.result.failureDetails?.some(d=>["buckling","tension_strength","compression_strength","bending_strength"].includes(d.code));
        if(damage) sound("break");
        sound("fail");
      }
      if (!frame.result.passed) hintVisibility.close();
    } else renderStructure();
  }, error => {
    analysisResult = error;
    experiment.phase = "finished";
    svg.classList.toggle("unstable", error.analysisStatus === "unstable");
    $("#arrival-count").textContent = "출발 보류";
    guide(error.failureReasons[0], true);
    render();
    hintVisibility.close();
    sound("fail");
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
  leaveExperiment();
  pointers.reset();
  cancelDrag();
  if (!mission) freeCounts = { ...inventory.counts };
  if(history) drafts.set(mission?.id??FREE,{history,view,tool,allowFirstRoad});
  const saved=drafts.get(id);
  mission = missionById(id);
  $("#limit-mm").textContent = number((mission?.approval.verticalLimitM ?? EXPERIMENT.verticalLimitM) * 1000, 3);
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
    if (!playback || experiment.phase === "finished") return false;
    playback.pause();
    return true;
  },
  resume() { experiment?.playback?.resume(); },
});
const office = createOffice(progress, enter);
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

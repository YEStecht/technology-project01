import "./style.css";
import {
  addDesignMember, addPier, createDesign, createEditHistory, DEFAULT_EDIT_SETTINGS,
  findRoadPath, GRID_SIZE, memberLength, memberType, MEMBER_TYPES, movePier, removeMember, removePier, totalLength,
} from "./bridge-model.js";
import {
  BUILD_VIEW, editorSnap, firstRoadStart, FIT_VIEW, hitDesign, hitPier, memberEnd, memberSegments, moveView, pointerPoint, pointerRadius, samePoint,
} from "./editor-geometry.js";
import { createPointerInteraction, pinchGeometry } from "./editor-pointers.js";
import { prepareStaticTest, runStaticTest } from "./editor-analysis.js";
import { selectFailureHints, selectMemberHint } from "./failure-hints.js";
import { createHintVisibility } from "./hint-visibility.js";

const $ = (selector) => document.querySelector(selector);
const svg = $("#bridge-editor");
const previewLayer = $("#preview-layer");
const message = $("#design-message");
const history = createEditHistory(createDesign());
const tools = {
  road: ["도로", "도로의 시작점에서 끝점까지 드래그하세요."],
  truss: ["일반 부재", "가로, 세로 또는 대각선으로 부재를 드래그하세요."],
  pier: ["교각", "눌러서 배치하고, 설치된 교각의 상단을 드래그해 옮기세요."],
  select: ["선택·삭제", "부재 구간이나 교각을 눌러 선택하세요."],
  pan: ["화면 이동", "캔버스를 드래그해 화면을 이동하세요."],
};
const alreadySnapped = { snap: false };
let design = history.design;
let tool = "road";
let selected = null;
let drag = null;
let view = BUILD_VIEW;
const startsEmpty = !design.members.length && !design.piers.length;
let allowFirstRoad = startsEmpty;
const editorTest = { requireRoad: true };
const suggestedRoadStart = () => firstRoadStart(design, allowFirstRoad);
let analysisResult = null;
let analysisStale = false;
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
const loadN = () => Number($("#load-slider").value) * 1000;
const clientPoint = (event) => ({ x: event.clientX, y: event.clientY });
const worldPoint = (point) => pointerPoint(svg.getScreenCTM(), point);
const pickRadius = (pointer) => pointerRadius(svg.getScreenCTM(), pointer.type, true);
const snapPoint = (pointer, point = worldPoint(pointer), excludeNodeId) =>
  editorSnap(design, point, pointerRadius(svg.getScreenCTM(), pointer.type), excludeNodeId);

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
    line({ x: ground.x - 14, y: ground.y }, { x: ground.x + 14, y: ground.y }, "pier-foot"),
    line({ x: top.x - 12, y: top.y }, { x: top.x + 12, y: top.y }, "pier-cap"),
  );
  return group;
}

function renderLoad(target) {
  const layer = $("#load-layer");
  if (!target) {
    layer.replaceChildren();
    return;
  }
  const { x, y } = target.point;
  const top = Math.max(8, y - 76);
  layer.replaceChildren(
    line({ x, y: top }, { x, y: y - 16 }, "load-arrow"),
    svgElement("path", { d: `M${x - 10} ${y - 28}L${x} ${y - 12}L${x + 10} ${y - 28}Z`, class: "load-arrow-head" }),
    svgElement("text", { x: x + 13, y: top + 10, class: "load-label" }, `${loadN() / 1000} kN`),
  );
}

function renderHintText() {
  const memberHint = selected?.kind === "member" && selectMemberHint(analysisResult, selected.id);
  const hints = memberHint ? [memberHint] : selectFailureHints(analysisResult);
  if (!hints.length) return;
  $("#hint-cause").textContent = hints[0].cause;
  $("#hint-text").textContent = hints[0].hint;
  $("#additional-hints").replaceChildren(...hints.slice(1).map(({ cause, hint }) => listItem(`${cause} ${hint}`)));
}

function renderAnalysis(setup) {
  const panel = $("#analysis-result");
  const quick = $("#quick-result");
  const result = analysisResult;
  let state = setup.error ? "idle" : "ready";
  let summary = "설계와 하중을 설정하고 실험을 실행해 보세요.";
  let status = "정적 하중 실험을 시작할 수 있어요.";
  if (setup.error) status = setup.error.failureReasons[0];
  if (analysisStale) {
    state = "stale";
    summary = status = "설계나 하중이 바뀌었어요. 다시 실험해 주세요.";
  }
  if (result) {
    state = result.passed ? "success" : "failure";
    if (result.analysisStatus === "completed") {
      status = result.passed
        ? `${result.load / 1000} kN 하중을 허용 기준 안에서 견뎠어요.`
        : `${result.load / 1000} kN 하중에서 허용 기준을 넘은 구간이 있어요.`;
      summary = `${status} 최대 사용률 ${number(result.maxUtilization * 100)}%`;
    } else {
      status = selectFailureHints(result)[0]?.cause ?? "현재 설계를 해석할 수 없어요.";
      summary = "구조해석을 완료할 수 없어요.";
    }
  }
  quick.dataset.state = state;
  quick.textContent = status;
  quick.hidden = !result && !analysisStale && setup.error?.failureDetails[0].code === "road_disconnected";
  panel.dataset.state = state;
  $("#result-summary").textContent = summary;
  const hints = selectFailureHints(result);
  const reasons = result?.analysisStatus === "completed" ? hints.map(({ cause }) => cause) : result?.failureReasons ?? [];
  $("#failure-reasons").replaceChildren(...reasons.map(listItem));
  renderHintText();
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
    info.textContent = "선택·삭제 도구로 부재를 누르면 길이와 실험 결과를 볼 수 있어요.";
    return;
  }
  const road = memberType(member) === MEMBER_TYPES.ROAD;
  const a = nodeById(member.startNodeId);
  const b = nodeById(member.endNodeId);
  const detail = forces.get(member.id);
  const ratio = utilization.get(member.id);
  const parts = [`${road ? "도로" : "일반 부재"} 구간 ${member.id}`, `${number(memberLength(a, b) / GRID_SIZE, 2)} m`];
  if (detail && ratio) {
    const forceLabel = { tension: "인장", compression: "압축", zero: "축력 거의 없음" };
    parts.push(`${forceLabel[detail.type]} ${number(Math.abs(detail.force) / 1000, 2)} kN`);
    if (road) parts.push(`최대 휨 모멘트 ${number(Math.abs(detail.moment) / 1000, 2)} kN·m`);
    parts.push(`사용률 ${number(ratio.utilization * 100)}%`);
  }
  info.textContent = parts.join(" · ");
}

function renderStructure() {
  const forces = new Map(analysisResult?.memberForces?.map((force) => [force.memberId, force]));
  const utilization = new Map(analysisResult?.memberUtilizations?.map((item) => [item.memberId, item]));
  const risks = new Set(analysisResult?.riskMemberIds);
  const pierTops = new Set(design.piers.map(({ topNodeId }) => topNodeId));
  const members = [];
  const warnings = [];
  let roadCount = 0;
  for (const { member, a, b } of memberSegments(design)) {
    const road = memberType(member) === MEMBER_TYPES.ROAD;
    if (road) roadCount += 1;
    const force = forces.get(member.id);
    const ratio = utilization.get(member.id);
    const classes = ["member", road ? "road" : "truss"];
    if (force && !road) classes.push(`is-${force.type}`);
    if (road && Math.abs(force?.moment ?? 0) > 1e-6) classes.push("is-bending");
    if (risks.has(member.id)) classes.push("is-failed");
    if (ratio?.code === "bending_strength" && risks.has(member.id)) classes.push("is-bending-failed");
    if (isSelected("member", member.id)) members.push(line(a, b, `selection-outline ${road ? "road" : "truss"}`));
    if (!road && risks.has(member.id)) members.push(line(a, b, "risk-outline"));
    members.push(line(a, b, classes.join(" "), {
      "data-member-id": member.id,
      ...(ratio && { "data-utilization": ratio.utilization }),
    }));
    if (risks.has(member.id)) {
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const marker = svgElement("g", {
        class: "warning-marker", "data-hint-member-id": member.id, role: "button", tabindex: 0,
        "aria-label": `${member.id} 구간 실패 원인 보기`,
      });
      marker.append(circle(mid, 14, "warning-dot"), svgElement("text", { x: mid.x, y: mid.y + 7 }, "!"));
      warnings.push(marker);
    }
  }
  $("#members-layer").replaceChildren(...members);
  $("#hint-layer").replaceChildren(...warnings);
  $("#piers-layer").replaceChildren(...design.piers.map((pier) => pierArt(
    nodeById(pier.topNodeId), pier.ground, isSelected("pier", pier.id) ? "pier is-selected" : "pier", pier.id,
  )));
  $("#nodes-layer").replaceChildren(...design.nodes.map((node) => {
    const className = node.fixed ? "node fixed" : pierTops.has(node.id) ? "node pier-node" : "node";
    const element = circle(node, node.fixed ? 9 : 6, className);
    element.dataset.nodeId = node.id;
    return element;
  }));
  $("#road-count").textContent = roadCount;
  $("#member-count").textContent = design.members.length - roadCount;
  $("#pier-count").textContent = design.piers.length;
  $("#total-length").textContent = number(totalLength(design) / GRID_SIZE);
  memberInfo(forces, utilization);
}

function render() {
  renderStructure();
  const roadConnected = Boolean(findRoadPath(design));
  const setup = prepareStaticTest(design, editorTest);
  const roadGuide = $("#road-guide");
  roadGuide.textContent = roadConnected
    ? "도로 연결 완료! 부재·교각으로 보강하거나 하중 실험을 해 보세요."
    : suggestedRoadStart()
      ? "첫 도로는 왼쪽 시작점에서 출발해요. 끝점을 누르거나 드래그해 설치하세요."
      : "초록색 도착점까지 도로를 이어 보세요. 도로가 연결되면 하중을 전달할 수 있어요.";
  svg.classList.toggle("road-connected", roadConnected);
  const badge = $("#connection-status");
  badge.textContent = setup.error ? "설계 중" : "실험 준비 완료";
  badge.classList.toggle("is-ready", !setup.error);
  const loadPoint = $("#load-point-message");
  loadPoint.hidden = Boolean(setup.error);
  if (setup.target) {
    loadPoint.textContent = setup.target.memberId
      ? "도로 경로 중앙 부근에 임시 정적 하중을 적용해요."
      : `중앙 절점 ${setup.target.nodeId}에 임시 정적 하중을 적용해요.`;
  }
  $("#delete-member").disabled = !selected;
  $("#undo-design").disabled = !history.canUndo;
  $("#redo-design").disabled = !history.canRedo;
  $("#reset-design").disabled = !design.members.length && !design.piers.length;
  renderLoad(setup.target);
  renderAnalysis(setup);
}

function invalidateAnalysis() {
  analysisStale ||= Boolean(analysisResult);
  analysisResult = null;
  hintVisibility.reset();
}

function updateDesign(next, label) {
  design = next;
  selected = null;
  invalidateAnalysis();
  guide(label);
  render();
}

function edit(perform, label) {
  const result = history.apply(perform);
  if (result.ok) updateDesign(result.design, label);
  else guide(result.message, true);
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
    guide(`${label} ${target.id}${warning ? "의 실패 원인을 확인하세요." : "을 선택했어요. 선택 삭제로 지울 수 있어요."}`);
  } else guide("부재 구간이나 교각을 눌러 선택하세요.");
  render();
  if (warning) hintVisibility.reopen();
}

function renderSnap(snap) {
  previewLayer.replaceChildren(...(snap?.target ? [circle(snap.point, 12, "snap-marker")] : []));
}

function beginDrag(pointer) {
  const point = worldPoint(pointer);
  drag = { tool, from: pointer, previous: pointer };
  if (tool === "pan") return;
  if (tool === "select" || pointer.warning) {
    drag.target = pointer.warning ? { kind: "member", id: pointer.warning } : hitDesign(design, point, pickRadius(pointer));
    if (drag.target?.kind === "member") {
      const segment = memberSegments(design).find(({ member }) => member.id === drag.target.id);
      previewLayer.replaceChildren(line(segment.a, segment.b, "selection-outline"));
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
  if (drag.tool === "pan") {
    showView(moveView(view, worldPoint(drag.previous), worldPoint(pointer)));
    drag.previous = pointer;
    return;
  }
  if (drag.tool === "select" || drag.from.warning) return;
  const snap = dragPoint(pointer);
  if (drag.tool === "pier") {
    const { point } = snap;
    const ground = { x: point.x, y: DEFAULT_EDIT_SETTINGS.groundY };
    const parts = [pierArt(point, ground, "pier pier-preview")];
    if (drag.nodeId) {
      for (const { a, b } of memberSegments(design)) {
        if (a.id === drag.nodeId) parts.push(line(point, b, "preview"));
        if (b.id === drag.nodeId) parts.push(line(a, point, "preview"));
      }
    }
    parts.push(circle(point, 11, "snap-marker"));
    previewLayer.replaceChildren(...parts);
    return;
  }
  previewMember(drag.start, snap, drag.tool);
}

const isVerticalRoad = (start, snap, type) => type === "road" && !samePoint(start, snap.point) && Math.abs(start.x - snap.point.x) < 1e-7;

function previewMember(start, snap, type) {
  const end = memberEnd(start, snap, type);
  if (isVerticalRoad(start, snap, type)) {
    previewLayer.replaceChildren(circle(start, 7, "snap-marker"));
    return;
  }
  const parts = [
    line(start, end.point, `preview ${type}`),
    circle(start, 7, "snap-marker"),
    circle(end.point, 11, "snap-marker"),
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
  const moved = memberLength(action.from, pointer) >= 4;
  if (action.tool === "pan") {
    previewDrag(pointer);
    cancelDrag();
    return;
  }
  const snapped = action.tool !== "select" && !action.from.warning ? dragPoint(pointer) : null;
  cancelDrag();
  if (action.from.warning || action.tool === "select") {
    if (!moved) selectTarget(action.target, Boolean(action.from.warning));
    return;
  }
  if (action.tool === "pier") {
    if (!action.pier) edit((current) => addPier(current, snapped.point, alreadySnapped), "교각을 설치했어요.");
    else if (moved && !samePoint(nodeById(action.nodeId), snapped.point)) {
      edit((current) => movePier(current, action.pier.id, snapped.point, alreadySnapped), "연결된 부재와 함께 교각을 옮겼어요.");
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
    end.limited ? "허용 범위까지 그렸어요." : road ? "도로를 추가했어요." : "일반 부재를 추가했어요.");
}

const pointers = createPointerInteraction({
  begin: beginDrag,
  update: previewDrag,
  finish: finishDrag,
  cancel: cancelDrag,
  navigate(before, after) {
    const previous = pinchGeometry(before);
    const next = pinchGeometry(after);
    showView(moveView(view, worldPoint(previous.center), worldPoint(next.center), next.distance / previous.distance));
  },
});
const readPointer = (event) => ({
  ...clientPoint(event), id: event.pointerId, type: event.pointerType,
  warning: event.target.closest("[data-hint-member-id]")?.dataset.hintMemberId,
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
  else if (pointer.type === "mouse" && ["road", "truss", "pier"].includes(tool)) {
    const start = tool === "road" && suggestedRoadStart();
    if (start) previewMember(start, snapPoint(pointer), tool);
    else renderSnap(snapPoint(pointer));
  }
});
svg.addEventListener("pointerleave", () => { if (!pointers.active) cancelDrag(); });
svg.addEventListener("pointerup", (event) => pointers.end(readPointer(event)));
svg.addEventListener("pointercancel", (event) => pointers.end(readPointer(event), true));
svg.addEventListener("lostpointercapture", (event) => pointers.end(readPointer(event), true));
window.addEventListener("resize", () => pointers.reset());
screen.orientation?.addEventListener("change", () => pointers.reset());
svg.addEventListener("wheel", (event) => {
  event.preventDefault();
  if (pointers.active) return;
  const size = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? svg.clientHeight : 1;
  const at = worldPoint(clientPoint(event));
  showView(moveView(view, at, at, Math.exp(-event.deltaY * size / 450)));
  cancelDrag();
}, { passive: false });

function setTool(next) {
  pointers.reset();
  selected = null;
  tool = next;
  svg.dataset.activeTool = next;
  document.querySelectorAll("button[data-tool]").forEach((button) => {
    const active = button.dataset.tool === next;
    button.classList.toggle("is-selected", active);
    button.setAttribute("aria-pressed", active);
  });
  showItem(next);
  guide(next === "road" && suggestedRoadStart() ? "첫 도로의 끝점을 눌러 설치하세요." : tools[next][1]);
  render();
}

function showItem(name) {
  $("#inventory-name").textContent = tools[name][0];
  $("#inventory-description").textContent = descriptions[name];
}
const descriptions = {
  road: "차량이 지나가는 길",
  truss: "교량을 지탱하는 구조물",
  pier: "교량을 아래에서 받치는 기둥",
  select: "설치한 구조물 제거",
  pan: "캔버스의 보이는 위치 이동",
};
document.querySelectorAll("button[data-tool]").forEach((button) => {
  const { tool: name } = button.dataset;
  button.addEventListener("click", () => setTool(name));
  button.addEventListener("focus", () => showItem(name));
  button.addEventListener("blur", () => showItem(tool));
  button.addEventListener("pointerenter", (event) => { if (event.pointerType === "mouse") showItem(name); });
  button.addEventListener("pointerleave", () => showItem(tool));
});
$("#delete-member").addEventListener("click", () => {
  if (!selected) return;
  pointers.reset();
  if (selected.kind === "pier") edit((current) => removePier(current, selected.id), "선택한 교각을 삭제했어요.");
  else edit((current) => ({ ok: true, design: removeMember(current, selected.id) }), "강조된 구간을 삭제했어요.");
});
$("#undo-design").addEventListener("click", () => {
  pointers.reset();
  updateDesign(history.undo(), "이전 설계로 돌아갔어요.");
});
$("#redo-design").addEventListener("click", () => {
  pointers.reset();
  updateDesign(history.redo(), "취소한 편집을 다시 적용했어요.");
});
$("#reset-design").addEventListener("click", () => {
  if (!window.confirm("도로, 일반 부재, 교각을 모두 지울까요?")) return;
  allowFirstRoad = true;
  edit(() => ({ ok: true, design: createDesign() }), "설계를 초기화했어요.");
  showView(BUILD_VIEW);
  setTool("road");
});
$("#toggle-grid").addEventListener("click", (event) => {
  const grid = svg.querySelector(".grid");
  const visible = grid.classList.toggle("is-hidden") === false;
  event.currentTarget.setAttribute("aria-pressed", visible);
  event.currentTarget.textContent = visible ? "격자 표시" : "격자 숨김";
});

function zoomFromCenter(factor) {
  pointers.reset();
  const center = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  showView(moveView(view, center, center, factor));
}

$("#zoom-out").addEventListener("click", () => zoomFromCenter(0.8));
$("#zoom-in").addEventListener("click", () => zoomFromCenter(1.25));
$("#fit-view").addEventListener("click", () => { pointers.reset(); showView(FIT_VIEW); });
$("#load-slider").addEventListener("input", () => {
  $("#load-value").value = `${loadN() / 1000} kN`;
  invalidateAnalysis();
  render();
});
$("#run-analysis").addEventListener("click", () => {
  analysisResult = runStaticTest(design, loadN(), editorTest);
  analysisStale = false;
  selected = null;
  render();
  if (analysisResult.passed) hintVisibility.reset();
  else hintVisibility.autoShow();
});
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
  if (event.target.closest("input, textarea, [contenteditable]")) return;
  if ((event.key === "Delete" || event.key === "Backspace") && selected) {
    event.preventDefault();
    $("#delete-member").click();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
    event.preventDefault();
    $(event.shiftKey ? "#redo-design" : "#undo-design").click();
  }
});
showView(BUILD_VIEW);
setTool("road");

import "./style.css";
import { GRID_SIZE, SUPPORTS, addFirstMember, addMember, clampMemberEnd, createDesign, isBridgeConnected, removeMember, snapToGrid, totalLength } from "./bridge-model.js";
import { analyzeTruss, findLoadNode } from "./truss-analysis.js";
import { selectFailureHints, selectMemberHint } from "./failure-hints.js";
import { createHintVisibility } from "./hint-visibility.js";

const $ = (selector) => document.querySelector(selector);
const svg = $("#bridge-editor");
const membersLayer = $("#members-layer");
const nodesLayer = $("#nodes-layer");
const previewLayer = $("#preview-layer");
const loadLayer = $("#load-layer");
const hintLayer = $("#hint-layer");
const message = $("#design-message");
let design = createDesign();
let history = [];
let tool = "draw";
let selectedId = null;
let drag = null;
let firstTouchEnd = null;
let analysisResult = null;
let analysisStale = false;
let isAnalyzing = false;
let hintResult = null;
let hintFadeTimer = null;

const hintVisibility = createHintVisibility({
  showCard: () => {
    window.clearTimeout(hintFadeTimer);
    const card = $("#design-hints");
    card.hidden = false;
    $("#show-hint").hidden = true;
    window.requestAnimationFrame(() => card.classList.add("is-visible"));
  },
  hideCard: (available) => {
    window.clearTimeout(hintFadeTimer);
    const card = $("#design-hints");
    card.classList.remove("is-visible");
    $("#show-hint").hidden = !available;
    hintFadeTimer = window.setTimeout(() => { card.hidden = true; }, 240);
  },
});

const svgPoint = (event) => {
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
  return { x: Math.max(40, Math.min(920, snapToGrid(point.x))), y: Math.max(40, Math.min(440, snapToGrid(point.y))) };
};
const nodeById = (id) => design.nodes.find((node) => node.id === id);
const samePoint = (a, b) => a?.x === b.x && a?.y === b.y;
const svgElement = (name, attributes = {}) => {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
  return element;
};
const line = (a, b, className, id = "") => {
  const element = svgElement("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: className });
  if (id) element.dataset.memberId = id;
  return element;
};
const formatNumber = (value, digits = 1) => Number(value).toFixed(digits).replace(/\.0$/, "");
const loadN = () => Number($("#load-slider").value) * 1000;

function renderPreview(start, requestedEnd) {
  const { point, limited } = clampMemberEnd(start, requestedEnd);
  const elements = [line(start, point, "preview")];
  if (limited) {
    const label = svgElement("text", { x: point.x + 10, y: point.y - 12, class: "max-length-label" });
    label.textContent = "최대 길이";
    elements.push(label);
  }
  previewLayer.replaceChildren(...elements);
  return point;
}

function resultForMember(memberId) {
  if (analysisResult?.analysisStatus !== "completed") return null;
  const force = analysisResult.memberForces.find((item) => item.memberId === memberId);
  const utilization = analysisResult.memberUtilizations.find((item) => item.memberId === memberId);
  return force && utilization ? { ...force, ...utilization } : null;
}

function renderLoad(loadNode) {
  if (!loadNode) { loadLayer.replaceChildren(); return; }
  const arrowTop = Math.max(55, loadNode.y - 82);
  const shaft = svgElement("line", { x1: loadNode.x, y1: arrowTop, x2: loadNode.x, y2: loadNode.y - 18, class: "load-arrow" });
  const head = svgElement("path", { d: `M${loadNode.x - 11} ${loadNode.y - 32} L${loadNode.x} ${loadNode.y - 14} L${loadNode.x + 11} ${loadNode.y - 32}Z`, class: "load-arrow-head" });
  const label = svgElement("text", { x: loadNode.x + 14, y: arrowTop + 12, class: "load-label" });
  label.textContent = `${$("#load-slider").value} kN`;
  loadLayer.replaceChildren(shaft, head, label);
}

function renderAnalysis() {
  const panel = $("#analysis-result");
  const summary = $("#result-summary");
  const reasons = $("#failure-reasons");
  reasons.replaceChildren();
  if (!analysisResult) {
    panel.dataset.state = "idle";
    summary.textContent = "설계나 하중이 바뀌면 다시 구조해석해야 해요.";
  } else if (analysisResult.analysisStatus !== "completed") {
    panel.dataset.state = "failure";
    summary.textContent = analysisResult.analysisStatus === "unstable" ? "❌ 구조 불안정 — 해석할 수 없어요." : "⚠️ 해석을 시작할 수 없어요.";
    reasons.replaceChildren(...analysisResult.failureReasons.map((reason) => {
      const item = document.createElement("li"); item.textContent = reason; return item;
    }));
  } else {
    panel.dataset.state = analysisResult.passed ? "success" : "failure";
    summary.textContent = analysisResult.passed
      ? `✅ ${formatNumber(analysisResult.load / 1000)} kN 하중을 허용 기준 안에서 견뎠어요!`
      : `❌ ${formatNumber(analysisResult.load / 1000)} kN에서 허용 기준을 넘은 부재가 있어요.`;
    reasons.replaceChildren(...analysisResult.failureReasons.map((reason) => {
      const item = document.createElement("li"); item.textContent = reason; return item;
    }));
  }
  const memberHint = selectMemberHint(analysisResult, selectedId);
  const hints = memberHint ? [memberHint] : selectFailureHints(analysisResult);
  if (hints.length) {
    $("#hint-cause").textContent = `원인: ${hints[0].cause}`;
    $("#hint-text").textContent = hints[0].hint;
    $("#additional-hints").replaceChildren(...hints.slice(1).map((hint) => {
      const item = document.createElement("li");
      item.textContent = `추가 확인: ${hint.cause} ${hint.hint}`;
      return item;
    }));
  } else {
    $("#additional-hints").replaceChildren();
  }
  if (!hints.length && hintResult !== null) {
    hintResult = null;
    hintVisibility.reset();
  } else if (hints.length && analysisResult !== hintResult) {
    hintResult = analysisResult;
    hintVisibility.autoShow();
  }
  const detail = resultForMember(selectedId);
  $("#member-info").textContent = detail
    ? `${detail.memberId} · 길이 ${formatNumber(detail.length, 2)} m · ${detail.type === "tension" ? "인장(잡아당김)" : detail.type === "compression" ? "압축(누름)" : "힘 거의 없음"} · 축력 ${formatNumber(Math.abs(detail.force) / 1000, 2)} kN · 사용률 ${formatNumber(detail.utilization * 100, 1)}%`
    : "선택하기 도구로 부재를 누르면 길이와 힘을 확인할 수 있어요.";
}

function renderVisualHints() {
  hintLayer.replaceChildren();
  if (!analysisResult || analysisResult.passed) return;
  const failedIds = [...new Set((analysisResult.failureDetails || []).map(({ memberId }) => memberId).filter(Boolean))];
  const members = Object.fromEntries(design.members.map((member) => [member.id, member]));
  hintLayer.replaceChildren(...failedIds.map((memberId) => {
    const member = members[memberId];
    if (!member) return svgElement("g");
    const a = nodeById(member.startNodeId);
    const b = nodeById(member.endNodeId);
    const group = svgElement("g", { class: "warning-marker", "data-hint-member-id": memberId, role: "button", tabindex: "0", "aria-label": `${memberId} 실패 원인 보기` });
    group.append(
      svgElement("circle", { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, r: 15 }),
      svgElement("text", { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 7 },),
    );
    group.lastChild.textContent = "!";
    return group;
  }));
}

function invalidateAnalysis() {
  if (analysisResult) analysisStale = true;
  analysisResult = null;
}

function renderQuickResult(connected, loadNode) {
  const quick = $("#quick-result");
  if (isAnalyzing) {
    quick.dataset.state = "running";
    quick.textContent = "⏳ 구조를 해석하고 있어요…";
  } else if (analysisResult?.analysisStatus === "completed") {
    quick.dataset.state = analysisResult.passed ? "success" : "failure";
    quick.textContent = analysisResult.passed
      ? `✅ ${formatNumber(analysisResult.load / 1000)} kN 하중 실험 성공!`
      : `❌ ${formatNumber(analysisResult.load / 1000)} kN 하중에서 보강이 필요해요.`;
  } else if (analysisResult) {
    quick.dataset.state = "failure";
    quick.textContent = analysisResult.analysisStatus === "unstable" ? "⚠️ 구조가 불안정해요." : "⚠️ 현재 설계를 해석할 수 없어요.";
  } else if (analysisStale) {
    quick.dataset.state = "stale";
    quick.textContent = "🔄 설계나 하중이 바뀌었어요. 다시 실험해 주세요.";
  } else if (!connected) {
    quick.dataset.state = "idle";
    quick.textContent = "양쪽 지지점을 연결하면 하중 실험을 시작할 수 있어요.";
  } else if (!loadNode) {
    quick.dataset.state = "idle";
    quick.textContent = "교량 중앙 부근에 하중을 받을 절점을 만들어 주세요.";
  } else {
    quick.dataset.state = "ready";
    quick.textContent = "하중을 설정하고 ▶ 하중 실험을 눌러 보세요.";
  }
}

function render() {
  if (!design.members.length) {
    drag = null; firstTouchEnd = null; previewLayer.replaceChildren();
  }
  const maxUtilization = analysisResult?.maxUtilization;
  membersLayer.replaceChildren(...design.members.map((member) => {
    const result = resultForMember(member.id);
    const classes = ["member"];
    if (result) {
      if (result.type === "tension") classes.push("is-tension");
      if (result.type === "compression") classes.push("is-compression");
      if (result.utilization > 1) classes.push("is-failed");
      if (result.utilization === maxUtilization) classes.push("is-critical");
    }
    if (selectedId === member.id) classes.push("selected");
    return line(nodeById(member.startNodeId), nodeById(member.endNodeId), classes.join(" "), member.id);
  }));
  nodesLayer.replaceChildren(...design.nodes.map((node) =>
    svgElement("circle", { cx: node.x, cy: node.y, r: node.fixed ? 10 : 7, class: `node${node.fixed ? " fixed" : ""}` })));
  $("#member-count").textContent = design.members.length;
  $("#total-length").textContent = formatNumber(totalLength(design) / GRID_SIZE);
  $("#delete-member").disabled = !selectedId;
  $("#undo-design").disabled = !history.length;

  const connected = isBridgeConnected(design);
  const loadNode = findLoadNode(design);
  const connectionStatus = $("#connection-status");
  connectionStatus.textContent = connected ? "✅ 양쪽 지지점 연결 완료!" : "⚠️ 오른쪽 도착 지지점까지 부재를 연결해 주세요!";
  connectionStatus.classList.toggle("is-complete", connected);
  $("#load-point-message").textContent = !connected
    ? "양쪽 지지점을 먼저 연결해 주세요."
    : loadNode ? `하중 위치: ${loadNode.id} 절점` : "중앙 부근에 절점이 필요해요.";
  $("#run-analysis").disabled = !connected || !loadNode || isAnalyzing;
  $("#run-analysis").textContent = isAnalyzing ? "⏳ 해석 중…" : "▶ 하중 실험";
  renderLoad(loadNode);
  renderAnalysis();
  renderVisualHints();
  renderQuickResult(connected, loadNode);
}

function saveAndSet(next) {
  history.push(structuredClone(design));
  design = next;
  selectedId = null;
  invalidateAnalysis();
  render();
}

function setTool(nextTool) {
  tool = nextTool; selectedId = null; firstTouchEnd = null; previewLayer.replaceChildren();
  document.querySelectorAll("[data-tool]").forEach((button) => {
    const active = button.dataset.tool === tool;
    button.classList.toggle("is-selected", active);
    button.setAttribute("aria-pressed", active);
  });
  $("#current-tool").textContent = tool === "draw" ? "부재 그리기" : "선택하기";
  message.textContent = tool === "draw"
    ? (design.members.length ? "연결된 절점에서 다른 격자점까지 드래그하세요." : "왼쪽 시작점은 자동 선택됐어요. PC는 끝점을 클릭하고, 모바일은 같은 점을 두 번 누르세요.")
    : "확인하거나 삭제할 부재를 눌러 선택하세요.";
  render();
}

svg.addEventListener("pointerdown", (event) => {
  const warning = event.target.closest?.("[data-hint-member-id]");
  if (warning) {
    event.preventDefault();
    selectedId = warning.dataset.hintMemberId;
    message.textContent = "강조된 부재의 실패 원인과 설계 힌트를 확인해 보세요.";
    render();
    hintVisibility.reopen();
    return;
  }
  if (tool === "select") {
    selectedId = event.target.dataset.memberId || null;
    message.textContent = selectedId ? "부재를 선택했어요. 아래에서 힘과 사용률을 확인하세요." : "선 위를 눌러 부재를 선택하세요.";
    render(); return;
  }
  event.preventDefault();
  svg.setPointerCapture(event.pointerId);
  if (!design.members.length) {
    drag = { pointerId: event.pointerId, firstMember: true, pointerType: event.pointerType };
    drag.end = renderPreview(SUPPORTS[0], svgPoint(event)); return;
  }
  drag = { pointerId: event.pointerId, start: svgPoint(event) };
  drag.end = renderPreview(drag.start, drag.start);
});
svg.addEventListener("pointermove", (event) => {
  if (tool === "draw" && !design.members.length && event.pointerType !== "touch" && !drag) {
    renderPreview(SUPPORTS[0], svgPoint(event)); return;
  }
  if (!drag || drag.pointerId !== event.pointerId) return;
  event.preventDefault();
  if (drag.firstMember) {
    drag.end = renderPreview(SUPPORTS[0], svgPoint(event)); return;
  }
  drag.end = renderPreview(drag.start, svgPoint(event));
});
const finishDrag = (event) => {
  if (!drag || drag.pointerId !== event.pointerId) return;
  if (drag.firstMember && drag.pointerType === "touch" && !samePoint(firstTouchEnd, drag.end)) {
    firstTouchEnd = drag.end; drag = null;
    renderPreview(SUPPORTS[0], firstTouchEnd);
    message.textContent = "이 격자점에 설치하려면 같은 위치를 한 번 더 눌러 주세요."; return;
  }
  const result = drag.firstMember ? addFirstMember(design, drag.end) : addMember(design, drag.start, drag.end);
  drag = null; firstTouchEnd = null; previewLayer.replaceChildren(); message.textContent = result.message;
  if (result.ok) saveAndSet(result.design);
};
svg.addEventListener("pointerup", finishDrag);
svg.addEventListener("pointercancel", () => { drag = null; if (!firstTouchEnd) previewLayer.replaceChildren(); });

document.querySelectorAll("[data-tool]").forEach((button) => button.addEventListener("click", () => setTool(button.dataset.tool)));
$("#delete-member").addEventListener("click", () => {
  if (!selectedId) return;
  saveAndSet(removeMember(design, selectedId)); message.textContent = "선택한 부재를 삭제했어요.";
});
$("#undo-design").addEventListener("click", () => {
  if (!history.length) return;
  design = history.pop(); selectedId = null; invalidateAnalysis(); message.textContent = "바로 전 작업으로 돌아갔어요."; render();
});
$("#reset-design").addEventListener("click", () => {
  if (!design.members.length) return;
  saveAndSet(createDesign()); message.textContent = "설계를 처음 상태로 되돌렸어요.";
});
$("#load-slider").addEventListener("input", () => {
  $("#load-value").textContent = `${$("#load-slider").value} kN`;
  invalidateAnalysis(); render();
});
$("#run-analysis").addEventListener("click", async () => {
  if (isAnalyzing) return;
  const loadNode = findLoadNode(design);
  isAnalyzing = true;
  render();
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
  analysisResult = analyzeTruss(design, { loadN: loadN(), loadNodeId: loadNode?.id });
  analysisStale = false;
  isAnalyzing = false;
  render();
});
$("#close-hint").addEventListener("click", () => hintVisibility.close());
$("#show-hint").addEventListener("click", () => hintVisibility.reopen());
document.addEventListener("keydown", (event) => {
  if ((event.key === "Delete" || event.key === "Backspace") && selectedId) $("#delete-member").click();
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); $("#undo-design").click(); }
});
$("#start-mission").addEventListener("click", () => {
  $("#mission-status").textContent = "설계 중";
  $("#mission-status").classList.add("is-ready");
  $("#design-zone").classList.add("is-active");
  message.textContent = "왼쪽 시작점은 자동 선택됐어요. PC는 끝점을 클릭하고, 모바일은 같은 점을 두 번 누르세요.";
  $("#design-zone").scrollIntoView({ behavior: "smooth", block: "start" });
  window.setTimeout(() => $("#design-canvas").focus({ preventScroll: true }), 450);
});
render();

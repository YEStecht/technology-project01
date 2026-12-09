const $ = selector => document.querySelector(selector);
// Chrome pointer coordinates pass through float32. Preserve exact SVG units at any zoom
// without quantizing real off-grid strokes (e.g. a cable anchored along a road).
export function cleanPointerRoundoff(value) {
  const unit=Math.round(value);
  return Math.abs(value-unit)<0.0001 ? unit : value;
}
export function setupWorkbench() {
  const book=$("#notebook");
  const header=$(".design-heading");
  header.append($(".budget-strip"),$(".traffic-toolbar"));
  $("#note-settings").append($(".mission-switch"),$("#traffic-settings"),$(".stats"),$("#reset-design"));
  $("#note-advice").append($(".hint-region"),$(".mission-brief"),$(".design-zone > details:last-child"));
  $("#note-tools").append($("#tool-library"),$(".inventory-info"));
  $(".design-zone > details").remove();
  $(".mission-brief details").open=true;
  $("#design-canvas").append($("#design-message"),$("#arch-actions"));
  $("#note-settings").prepend($("#road-guide"),$("#connection-status"));
  const toolNames={road:"도로",truss:"트러스",pier:"교각",rib:"아치",tower:"주탑",cable:"케이블",erase:"지우개"};
  for(const b of document.querySelectorAll(".item-slot")) {
    const label=document.createElement("span");
    label.className="tool-label";
    label.textContent=toolNames[b.dataset.tool];
    b.append(label);
  }
  const cameraBar=document.createElement("div");
  cameraBar.className="camera-bar";
  cameraBar.setAttribute("role","group");
  cameraBar.setAttribute("aria-label","편집 및 카메라");
  for (const [selector, icon, label, name] of [
    ["#undo-design","↶","취소","실행 취소"], ["#redo-design","↷","다시","다시 실행"],
    ['[data-tool="pan"]',"✥","이동","화면 이동"], ["#toggle-grid","▦","격자","격자 표시"],
    ["#zoom-in","＋","확대","확대"], ["#zoom-out","−","축소","축소"], ["#fit-view","⛶","맞춤","화면 맞춤"],
  ]) {
    const button=$(selector);
    const iconSpan=document.createElement("span");
    iconSpan.className="cam-icon";
    iconSpan.setAttribute("aria-hidden","true");
    iconSpan.textContent=icon;
    const labelSpan=document.createElement("span");
    labelSpan.className="cam-label";
    labelSpan.textContent=label;
    button.replaceChildren(iconSpan,labelSpan);
    button.title=name;
    button.setAttribute("aria-label",name);
    cameraBar.append(button);
  }
  header.after(cameraBar);
  $(".design-zone").append($("#mentor"));
  $("#mentor").title="설계 노트";
  $("#mentor").textContent="▤ 노트";
  $("#note-settings").prepend($("#hud-traffic"));
  for (const b of book.querySelectorAll("[data-tab]")) b.onclick=()=>{
    for(const tab of book.querySelectorAll("[data-tab]")){
      const active=tab===b;
      tab.setAttribute("aria-pressed",String(active));
      $("#note-"+tab.dataset.tab).hidden=!active;
    }
  };
  $("#mentor").onclick=()=>{book.showModal();book.querySelector('[data-tab="advice"]').click();};
  $("#analysis-note").onclick=()=>$("#mentor").click();
  $("#close-book").onclick=()=>book.close();
}

// Diagrams illustrate a load path, not a solved design or a second analysis.
const diagrams = [
  ["M12 45H148", "양쪽 받침으로", "사람이 가운데에 있을 때 거더가 가장 크게 휘는지 관찰해 보세요."],
  ["M12 45H148 M80 45V68", "중간 받침으로", "가운데 받침이 도로의 긴 구간을 둘로 나눠요."],
  ["M12 45L47 15L80 45L113 15L148 45 M12 45H148", "삼각형을 따라", "삼각형 꼭짓점에서 다음 부재로 힘이 이어져요."],
  ["M12 45L80 15L148 45Z", "누름과 당김", "절점에서 만나는 부재들이 서로 다른 방향으로 힘을 전달해요."],
  ["M12 56Q80 -15 148 56 M12 25H148 M55 25V29 M105 25V29", "리브에서 교대로", "눌린 아치가 밀어내는 힘을 양쪽 교대가 받아 줘요."],
  ["M12 52Q80 -20 148 52Z M80 16V52", "양끝을 잇는 타이", "아치가 밖으로 미는 동안 타이는 양끝을 안쪽으로 당겨요."],
  ["M12 48H148 M80 58V8 M24 48L80 8L136 48", "케이블에서 주탑으로", "비스듬한 케이블 장력의 위쪽 성분이 도로 하중을 나눠 받아요."],
  ["M12 48H148 M35 48V62 M122 48V62 M35 48L78 20L122 48", "여러 하중 전달 경로", "항로를 열어 둔 채 힘을 전달하는 경로를 바꾸면 비용과 처짐도 달라져요."],
];
export function learningCard(m) {
  const [path,label,description]=diagrams[m.order-1];
  return `<svg viewBox="0 0 160 70" role="img" aria-label="${label}"><path d="${path}" fill="none" stroke="#65594b" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M76 2v12m-5-5 5 5 5-5" fill="none" stroke="#a4513c" stroke-width="2.5" stroke-linecap="round"/></svg>
    <div><strong>설계의 비밀 · ${label}</strong><p>${m.knowledge} ${description}</p></div>`;
}
export function axialColor(force) {
  if(force.type==="zero" || force.slack) return "#737777";
  // Fixed display scale in newtons for the whole passage, including the peak frame.
  const lightness=57-23*Math.min(1,Math.abs(force.force)/100000);
  return `hsl(${force.type==="tension"?214:4} 72% ${lightness}%)`;
}

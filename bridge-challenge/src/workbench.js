import { researchNote } from "./research-notes.js";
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
export function learningCard(m) {
  return researchNote(m, axialColor);
}
export function axialColor(force) {
  if(force.type==="zero" || force.slack) return "#737777";
  // Fixed display scale in newtons for the whole passage, including the peak frame.
  const lightness=57-23*Math.min(1,Math.abs(force.force)/100000);
  return `hsl(${force.type==="tension"?214:4} 72% ${lightness}%)`;
}

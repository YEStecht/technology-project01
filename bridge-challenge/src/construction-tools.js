import { memberType } from "./bridge-model.js";

export const TOOLS = {
  road: {
    order: 1,
    name: "도로 · 상판과 거더",
    role: "상판은 통행하는 바닥이고, 거더는 그 아래에서 무게를 받치는 보예요.",
    use: "두 절점 사이를 드래그해 도로를 놓으세요.",
  },
  erase: {
    order: 1,
    name: "지우개",
    role: "강조된 구간이나 교각 하나를 지워요.",
    use: "대상을 한 번 누르세요. 실행 취소로 되돌릴 수 있어요.",
  },
  pier: {
    order: 2,
    name: "교각",
    role: "상판 아래에 지지점을 만들어 하중을 땅으로 전달해요.",
    use: "초록색 지면 위에 상단을 누르고, 상단을 끌어 위치를 바꾸세요.",
  },
  truss: {
    order: 3,
    name: "트러스 부재",
    role: "절점 사이에서 당기는 힘(인장)과 미는 힘(압축)을 전달하는 곧은 막대예요.",
    use: "두 절점 사이를 드래그해 부재를 연결하세요.",
  },
  rib: { order: 5, name: "아치 리브", role: "아치의 뼈대가 눌리면서 무게를 양끝으로 전달해요.", use: "시작점과 끝점을 누르고 가운데 점을 양끝을 잇는 선 위로 끌었다 놓으세요. 도로와 아치 사이가 자동으로 연결돼요." },
  tower: {order:7, name:"주탑", role:"케이블이 당기는 힘을 받아 기초로 전달하는 기둥이에요.", use:"표시된 기초에서 위로 끌어 높이를 정하세요."},
  cable: {order:7, name:"케이블", role:"팽팽할 때 인장력으로 도로를 들어 올려요.", use:"주탑과 도로 사이를 비스듬히 끌어 보세요. 초록색 케이블이 보일 때 놓으세요."},
  pan: {
    order: 0,
    name: "화면 이동·관찰",
    role: "설계를 옮겨 보거나 한 구간을 살펴봐요.",
    use: "드래그해 화면을 옮기거나 구간을 눌러 살펴보세요.",
  },
};

export function availableTools(order) {
  return Object.keys(TOOLS).filter((id) => TOOLS[id].order <= order);
}

export const FREE_DESIGN_TOOLS = ["road", "erase", "pier", "truss", "rib", "tower", "cable"];

export function toolState(id, order, mission) {
  if (!TOOLS[id] || TOOLS[id].order > order) return "locked";
  const allowed = mission ? mission.allowedTools : FREE_DESIGN_TOOLS;
  if (id !== "pan" && allowed && !allowed.includes(id)) return "restricted";
  return "available";
}

export function lockedDesignTool(design, order, mission) {
  if (design.piers?.length && toolState("pier", order, mission) !== "available") return "pier";
  const trussAccess = toolState("truss", order, mission);
  const accepted = trussAccess === "available" || (trussAccess === "restricted" && mission?.acceptExistingTruss);
  if (!accepted && design.members.some(m => memberType(m) === "truss")) return "truss";
  if (toolState("rib", order, mission) !== "available" && design.members.some(m => memberType(m) === "rib")) return "rib";
  for (const id of ["tower","cable"]) {
    if (toolState(id,order,mission)!=="available" && design.members.some(m=>m.type===id)) return id;
  }
  return null;
}

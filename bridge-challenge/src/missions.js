import { GRID_SIZE, SUPPORTS } from "./bridge-model.js";

export const CHAPTER = "새로운 길을 열다";
export const FREE = "free";
const chapterRules = {
  connectedRoad: true,
  stable: true,
  completeTraffic: true,
  structuralLimit: 1,
  clearTerrain: true,
};
function mission({ banks, bedY, pierZones = [], clearances = [], ...data }) {
  const [left, right] = banks;
  const deck = 320;
  const supports = SUPPORTS.map((node, index) => ({ ...node, x: index ? right : left, y: deck }));
  const ground = [
    [0, deck],
    [left, deck],
    [left + 40, bedY],
    [right - 40, bedY],
    [right, deck],
    [960, deck],
  ];
  return {
    ...data,
    id: "ch1-" + data.order,
    chapter: 1,
    supports,
    spanM: (right - left) / GRID_SIZE,
    terrain: { ground, pierZones, clearances, waterY: bedY - 22 },
    approval: { ...chapterRules },
  };
}
export const MISSIONS = [
  mission({
    order: 1,
    title: "마을을 연결하라!",
    difficulty: 1,
    banks: [320, 640],
    bedY: 400,
    pierZones: [[360, 600]],
    clearances: [],
    traffic: {
      car: 1,
    },
    budget: 165,
    evaluation: {
      marginTarget: 0.8,
      deflectionTargetM: 0.0003,
    },
    background: "개울 양쪽 마을이 오솔길로만 이어져 있어요.",
    request: "승용차 한 대가 건널 길을 만드세요.",
    tools: ["도로", "교각"],
    hint: "도로를 먼저 연결하고 교각을 더했을 때의 변화를 살펴보세요.",
    knowledge: "교각은 도로의 하중을 땅으로 전달해요.",
  }),
  mission({
    order: 2,
    title: "관광객을 맞이하라!",
    difficulty: 1,
    banks: [280, 680],
    bedY: 420,
    pierZones: [[320, 640]],
    clearances: [],
    traffic: {
      bus: 1,
    },
    budget: 250,
    evaluation: {
      marginTarget: 0.55,
      deflectionTargetM: 0.001,
    },
    background: "관광버스가 마을 축제에 도착했어요.",
    request: "버스가 지나갈 때 가장 많이 휘는 구간을 보강하세요.",
    tools: ["도로", "교각"],
    hint: "같은 도로라도 더 무거운 차가 지나면 더 크게 휘어요.",
    knowledge: "지지점 간격을 줄이면 도로의 휨을 줄일 수 있어요.",
  }),
  mission({
    order: 3,
    title: "예산이 부족해요!",
    difficulty: 2,
    banks: [240, 720],
    bedY: 440,
    pierZones: [
      [286, 354],
      [606, 674],
    ],
    clearances: [],
    traffic: {
      lightTruck: 2,
    },
    budget: 245,
    evaluation: {
      marginTarget: 0.55,
      deflectionTargetM: 0.003,
    },
    background: "장터로 가는 다리에 쓸 자재가 부족해요.",
    request: "재료비를 살피며 짐을 실은 트럭 두 대를 보내세요.",
    tools: ["도로", "일반 부재"],
    hint: "교각을 세우는 비용과 짧은 삼각형으로 보강하는 비용을 비교해 보세요.",
    knowledge: "삼각형은 모양이 쉽게 변하지 않아 적은 재료로 힘을 나눌 수 있어요.",
  }),
  mission({
    order: 4,
    title: "깊은 계곡을 건너라!",
    difficulty: 2,
    banks: [240, 720],
    bedY: 500,
    pierZones: [],
    clearances: [],
    traffic: {
      lightTruck: 2,
    },
    budget: 320,
    evaluation: {
      marginTarget: 0.55,
      deflectionTargetM: 0.003,
    },
    background: "계곡 바닥이 깊어 교각의 기초를 놓기 어려워요.",
    request: "중간 교각 없이 두 절벽 사이로 짐을 운반하세요.",
    tools: ["도로", "일반 부재"],
    hint: "도로에 실린 힘이 부재를 따라 양쪽 언덕으로 갈 수 있는지 살펴보세요.",
    knowledge: "트러스는 부재가 당기거나 밀리는 힘으로 하중을 지지점에 전달해요.",
  }),
  mission({
    order: 5,
    title: "배가 지나가는 강",
    difficulty: 3,
    banks: [200, 760],
    bedY: 480,
    pierZones: [
      [246, 366],
      [594, 714],
    ],
    clearances: [
      {
        left: 376,
        right: 584,
        top: 306,
        bottom: 472,
        name: "선박 통과 공간",
      },
    ],
    traffic: {
      lightTruck: 2,
    },
    budget: 370,
    evaluation: {
      marginTarget: 0.6,
      deflectionTargetM: 0.003,
    },
    background: "나룻배가 다리 아래를 오가야 해요.",
    request: "가운데 표시된 뱃길을 비우고 트럭을 통과시키세요.",
    tools: ["도로", "일반 부재", "교각"],
    hint: "양쪽에서 도로 높이를 바꾸면 뱃길 위에 공간을 남길 수 있어요.",
    knowledge: "교량을 설계할 때에는 물 위를 지나는 배의 높이도 고려해요.",
  }),
  mission({
    order: 6,
    title: "도시의 물류를 책임져라!",
    difficulty: 3,
    banks: [200, 760],
    bedY: 440,
    pierZones: [[240, 720]],
    clearances: [],
    traffic: {
      heavyTruck: 2,
    },
    budget: 540,
    evaluation: {
      marginTarget: 0.35,
      deflectionTargetM: 0.0006,
    },
    background: "물류 창고에서 무거운 화물을 옮겨요.",
    request: "대형 트럭이 연달아 지나가도 하중이 고르게 전달되게 하세요.",
    tools: ["교각", "도로", "일반 부재"],
    hint: "트럭이 어느 지지점 사이에 있을 때 위험도가 높아지는지 확인하세요.",
    knowledge: "차량이 움직이면 가장 큰 힘이 생기는 위치도 바뀌어요.",
  }),
  mission({
    order: 7,
    title: "넓은 강을 연결하라!",
    difficulty: 4,
    banks: [120, 840],
    bedY: 480,
    pierZones: [
      [230, 330],
      [433, 527],
      [630, 730],
    ],
    clearances: [],
    traffic: {
      bus: 2,
      lightTruck: 2,
    },
    budget: 455,
    evaluation: {
      marginTarget: 0.5,
      deflectionTargetM: 0.0025,
    },
    background: "넓은 강에서 단단한 지반을 찾은 곳이 세 군데예요.",
    request: "교각을 놓을 자리를 골라 긴 경간의 하중을 나누세요.",
    tools: ["교각", "도로", "일반 부재"],
    hint: "교각 사이 거리 중 가장 긴 곳에서 나타나는 변형을 비교해 보세요.",
    knowledge: "여러 경간으로 나누면 각 도로가 견뎌야 하는 휨이 달라져요.",
  }),
  mission({
    order: 8,
    title: "새로운 도시를 연결하라!",
    difficulty: 5,
    banks: [120, 840],
    bedY: 500,
    pierZones: [
      [166, 352],
      [608, 794],
    ],
    clearances: [
      {
        left: 368,
        right: 592,
        top: 306,
        bottom: 492,
        name: "선박 통과 공간",
      },
    ],
    traffic: {
      bus: 2,
      lightTruck: 2,
    },
    budget: 660,
    evaluation: {
      marginTarget: 0.55,
      deflectionTargetM: 0.003,
    },
    background: "두 도시 사이에서 여객선과 도로 교통이 한 강을 공유해요.",
    request: "뱃길을 확보하고 비용·안전 여유·처짐을 함께 개선하세요.",
    tools: ["도로", "교각", "일반 부재"],
    hint: "가장 위험했던 순간을 확인하고 한 곳씩 수정해 세 점수의 변화를 비교하세요.",
    knowledge: "안전한 여러 설계 중에도 비용과 통행 중 변형의 균형이 다를 수 있어요.",
  }),
];
export const missionById = (id) => MISSIONS.find((m) => m.id === id);

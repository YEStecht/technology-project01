const HINTS = {
  empty_design: {
    cause: "하중을 받을 부재가 없어요.",
    hint: "도로 또는 일반 부재를 드래그해서 그려 보세요.",
  },
  road_disconnected: {
    cause: "양쪽 지지점 사이의 도로가 끊어져 있어요.",
    hint: "도로 도구로 끊어진 구간을 이어 보세요.",
  },
  insufficient_support: {
    cause: "연결된 구조에 필요한 지지가 부족해요.",
    hint: "양쪽 지지점에 연결하거나 연결된 구조 아래에 교각을 배치해 보세요.",
  },
  disconnected_structure: {
    cause: "교량에 연결되지 않은 부재나 교각이 있어요.",
    hint: "떨어진 부재나 교각을 교량의 절점에 연결해 보세요.",
  },
  disconnected: {
    cause: "양쪽 지지점 사이의 부재 경로가 끊어져 있어요.",
    hint: "오른쪽 도착 지지점까지 부재가 이어져 있는지 확인해 보세요.",
  },
  unstable: {
    cause: "힘을 받으면 모양이 쉽게 변할 수 있는 구조예요.",
    hint: "삼각형 구조를 활용하면 모양이 변하는 것을 줄일 수 있을까요?",
  },
  tension_strength: {
    cause: "인장(잡아당기는 힘)이 허용 기준을 넘은 부재가 있어요.",
    hint: "이 부재를 잡아당기는 힘이 너무 커요. 힘을 다른 부재로 나눌 방법을 생각해 보세요.",
  },
  compression_strength: {
    cause: "압축(누르는 힘)이 허용 기준을 넘은 부재가 있어요.",
    hint: "이 부재에 큰 압축력이 작용하고 있어요. 주변 부재의 배치를 바꿔 볼까요?",
  },
  bending_strength: {
    cause: "도로가 휘면서 가장자리의 응력이 허용 기준을 넘었어요. 좁은 면적에 너무 큰 힘이 걸렸어요.",
    hint: "교각 위치를 바꾸면 거더의 휨이 어떻게 달라질까요?",
  },
  buckling: {
    cause: "긴 압축 부재가 옆으로 휘는 좌굴 기준을 넘었어요.",
    hint: "길고 가는 부재는 압축에 약해요. 압축 부재의 길이를 줄일 방법이 있을까요?",
  },
  deflection: {
    cause: "도로의 수직 변형이 실험 기준을 넘었어요.",
    hint: "도로가 크게 움직인 구간의 지지점 간격과 보강 부재를 살펴보세요.",
  },
  pier_load: {
    cause: "교각이 통행 하중을 충분히 받지 못했어요.",
    hint: "교각 상단이 통행로에 연결됐는지 확인하고 긴 경간을 나누어 보세요.",
  },
  truss_load: {
    cause: "트러스 부재에 전달된 인장력과 압축력이 작아요.",
    hint: "처지는 구간의 절점에서 받침 쪽으로 힘이 이어지도록 부재를 연결해 보세요.",
  },
  load_point: {
    cause: "하중을 적용할 중앙 절점을 찾지 못했어요.",
    hint: "하중은 절점에 작용해야 해요. 교량 중앙 부근에 적절한 절점이 있는지 확인해 보세요.",
  },
  cable_load: { cause:"케이블이 도로를 충분히 들어 올리지 못했어요.", hint:"주탑과 통행 도로를 잇는 각도·위치를 바꿔 보세요." },
  cable_convergence: { cause:"케이블의 장력과 이완 상태를 결정하지 못했어요.", hint:"케이블 연결 위치를 확인하고 다시 실험하세요." },
  numeric_error: {
    cause: "수치 계산을 안정적으로 마치지 못했어요.",
    hint: "현재 구조를 정확하게 분석하기 어려워요. 절점과 부재의 연결 상태를 확인해 보세요.",
  },
};

const PRIORITY = ["empty_design", "road_disconnected", "insufficient_support", "disconnected", "disconnected_structure", "unstable", "buckling", "bending_strength", "deflection", "pier_load", "truss_load", "cable_load", "cable_convergence", "tension_strength", "compression_strength", "load_point", "numeric_error"];
const NEUTRAL = {
  cause: "현재 구조의 실패 원인을 한 가지로 정확히 구분하기 어려워요.",
  hint: "현재 구조를 정확하게 분석하기 어려워요. 절점과 부재의 연결 상태를 확인해 보세요.",
};

export function selectFailureHints(result) {
  if (!result || result.passed) return [];
  const details = result.failureDetails || [];
  const codes = [...new Set(details.map(({ code }) => code))];
  const known = PRIORITY.filter((code) => codes.includes(code));
  if (!known.length) return [{ code: "unknown", ...NEUTRAL }];
  return known.map((code) => ({
    code,
    memberIds: details.filter((detail) => detail.code === code && detail.memberId).map(({ memberId }) => memberId),
    ...HINTS[code],
    ...(code === "bending_strength" && details.filter(d=>d.code===code).every(d=>d.memberType==="tower") && {
      cause:"주탑이 휘면서 가장자리의 응력이 허용치를 넘었어요.",
      hint:"주탑 양쪽의 케이블이 당기는 방향과 연결 높이를 살펴보세요.",
    }),
  }));
}

export function selectMemberHint(result, memberId) {
  if (!result || result.passed) return null;
  const details = (result.failureDetails || []).filter((detail) => detail.memberId === memberId);
  if (!details.length) return null;
  return selectFailureHints({ ...result, failureDetails: details })[0] || null;
}

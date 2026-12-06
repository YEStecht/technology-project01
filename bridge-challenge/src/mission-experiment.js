import { archMonitor } from "./arch-response.js";
import { createExperiment, EXPERIMENT } from "./traffic.js";
import { designCost, terrainProblem } from "./mission-design.js";
import { FREE, missionById, legacyFinalMission } from "./missions.js";
import { findRoadPath, memberType } from "./bridge-model.js";

import { lockedDesignTool, toolState, TOOLS } from "./construction-tools.js";
const invalid = (code, message) => ({
  passed: false,
  analysisStatus: "invalid",
  failureDetails: [{ code }],
  failureReasons: [message],
});
const points = (maximum, fraction) => Math.round(maximum * Math.min(1, Math.max(0, fraction)));

export function evaluateMission(design, mission, record) {
  const problem = terrainProblem(design, mission);
  if (problem) return { error: invalid(problem.code, problem.message) };
  const { frame, maxStructuralUse: use, maxDeflection: d } = record;
  const total = Object.values(mission.traffic).reduce((a, b) => a + b, 0);
  if (
    !findRoadPath(design) ||
    !record.done ||
    record.total !== total ||
    frame?.arrived !== total ||
    frame?.result?.analysisStatus !== "completed" ||
    frame.result.passed !== true
  ) {
    return {
      error:
        frame?.result?.passed === false
          ? frame.result
          : invalid("incomplete", "지정된 차량이 모두 도착해야 해요."),
    };
  }
  const cost = designCost(design, mission);
  if (![use, d, cost].every(Number.isFinite) || use < 0 || d < 0 || cost <= 0) {
    return {
      error: invalid("numeric_error", "계산 결과를 확인할 수 없어요. 절점과 연결 상태를 살펴보세요."),
    };
  }
  if (use > mission.approval.structuralLimit)
    return { error: invalid("strength", "부재가 견딜 수 있는 힘을 넘었어요.") };
  if (d > (mission.approval.verticalLimitM ?? EXPERIMENT.verticalLimitM))
    return { error: invalid("deflection", "도로가 기준보다 크게 처졌어요.") };
  const { loadTool, minForceN } = mission.approval;
  if (loadTool && !(Number.isFinite(record.peakToolForceN) && record.peakToolForceN >= minForceN)) {
    const code = loadTool + "_load";
    const message =
      loadTool === "pier"
        ? "교각이 통행 하중을 충분히 받지 못했어요."
         : loadTool === "cable" ? "케이블이 통행 도로를 충분히 들어 올리지 못했어요. 연결 위치와 각도를 살펴보세요."
        : "트러스 부재가 통행 하중을 충분히 전달하지 못했어요.";
    return { error: invalid(code, message) };
  }
  if (mission.approval.arch) {
    const arch = record.arch;
    if (!arch || ![arch.contributionN, arch.ribN, arch.tieN, arch.spreadM, arch.thrustN].every(Number.isFinite))
      return { error: invalid("numeric_error", "아치의 힘과 변형을 계산할 수 없어요.") };
    function rejected(code, message) {
      return { error: { ...invalid(code, message), analysisStatus: "completed" } };
    }
    if (mission.approval.deckPosition && !arch.layoutPath)
      return rejected("arch_layout", mission.approval.rockSeatsOnly
        ? "낮은 두 암반 교대를 리브로 잇고, 통행 도로가 리브 위로 지나가게 해 보세요."
        : "받침을 잇는 아치의 일부가 통행 도로 위로 솟도록 높이를 조절해 보세요.");
    if (arch.contributionN < minForceN) {
      if (arch.layoutRibN < minForceN) return rejected("arch_path", "양쪽 교대까지 압축이 충분히 이어지지 않았어요. 도로 하중이 리브에 전달되는 연결부를 살펴보세요.");
      return rejected("arch_path", mission.approval.arch === "tie"
        ? "리브가 눌릴 때 양끝을 잡는 힘이 부족해요. 도로와 아치 높이를 바꾸고 양끝 사이의 인장력을 비교해 보세요."
        : "리브가 눌릴 때 교대가 옆으로 받는 힘이 부족해요. 리브 양끝의 연결을 살펴보세요.");
    }
    if (mission.approval.spreadLimitM && arch.spreadM > mission.approval.spreadLimitM)
      return rejected("arch_spread", "양끝이 너무 많이 벌어졌어요. 아치 높이를 바꾸고 벌어짐을 비교해 보세요.");
  }
  const safetyMargin = 1 - use;
  const { marginTarget, deflectionTargetM } = mission.evaluation;
  const economy = points(300, (0.85 * mission.budget) / cost);
  const strength = points(400, safetyMargin / marginTarget);
  const service = points(300, Math.sqrt(deflectionTargetM / Math.max(deflectionTargetM, d)));
  return {
    score: {
      mode: "mission",
      missionId: mission.id,
      version: mission.version,
      total: economy + strength + service,
      economy,
      strength,
      service,
      cost,
      safetyMargin,
      maxStructuralUse: use,
      maxDeflectionM: d,
      ...(mission.approval.arch && { arch: { ...record.arch } }),
      ...(loadTool && { peakToolForceN: record.peakToolForceN }),
    },
  };
}

// Resolve the fixed schedule inside the worker, independently of the editor's controls.
export function startSession(design, modeId, freeCounts, toolOrder) {
  if (modeId === FREE) return createExperiment(design, freeCounts);
  const mission = missionById(modeId) ?? (modeId === "legacy-ch1-8" ? legacyFinalMission : undefined);
  if (!mission) return { error: invalid("mission_invalid", "미션을 다시 선택해 주세요.") };
  if (mission.inDevelopment && modeId !== "legacy-ch1-8")
    return { error: invalid("in_development", "이 미션의 건설 도구는 개발 중이에요.") };
  return runMission(design, mission, toolOrder);
}

export function runMission(design, mission, toolOrder = mission.order) {
  if (mission.towerSeats && !findRoadPath(design)) return {error:invalid("road_disconnected","양쪽 둑 사이에 도로를 먼저 연결하세요.")};
  const problem = terrainProblem(design, mission);
  if (problem) return { error: invalid(problem.code, problem.message) };
  const locked = lockedDesignTool(design, Number.isInteger(toolOrder) ? toolOrder : mission.order, mission);
  if (locked && toolState(locked, toolOrder, mission) === "restricted")
    return {
      error: invalid("tool_restricted", `이 미션에서는 ${TOOLS[locked].name} 도구를 사용할 수 없어요.`),
    };
  if (locked) return { error: invalid("tool_locked", `${TOOLS[locked].name} 도구가 아직 잠겨 있어요.`) };
  const { loadTool, verticalLimitM } = mission.approval;
  const pierTops = design.piers.map((pier) => pier.topNodeId);
  const trusses = new Set(design.members.filter((m) => memberType(m) === "truss").map((m) => m.id));
  const riseFactors = new Map();
  if (loadTool === "cable") {
    const route = new Set(findRoadPath(design)?.nodeIds);
    const nodes = new Map(design.nodes.map(n=>[n.id,n]));
    for (const m of design.members.filter(m=>m.type==="cable" && route.has(m.endNodeId))) {
      const a=nodes.get(m.startNodeId), b=nodes.get(m.endNodeId);
      if (b.restraints?.y) continue;
      riseFactors.set(m.id,(b.y-a.y)/Math.hypot(a.x-b.x,a.y-b.y));
    }
  }
  let peakToolForceN = 0;
  function trackForce(result) {
    if (loadTool === "pier") {
      // Screen y increases downward. Only an upward bearing reaction supports traffic.
      for (const id of pierTops) peakToolForceN = Math.max(peakToolForceN, -result.reactions[id].y);
    } else if (loadTool === "cable") {
      for (const f of result.memberForces) {
        if (riseFactors.has(f.memberId)) peakToolForceN = Math.max(peakToolForceN,f.force*riseFactors.get(f.memberId));
      }
    } else {
      for (const member of result.memberForces) {
        if (trusses.has(member.memberId)) peakToolForceN = Math.max(peakToolForceN, Math.abs(member.force));
      }
    }
  }
  const arch = mission.approval.arch && archMonitor(design, mission);
  const run = createExperiment(design, mission.traffic, {
    verticalLimitM,
    onSample: arch ? arch.sample : loadTool && trackForce,
  });
  if (run.error) return run;
  return {
    duration: run.duration,
    total: run.total,
    advance(until) {
      const record = run.advance(until);
      if (arch) record.arch = { ...arch.metrics };
      if (loadTool) record.peakToolForceN = peakToolForceN;
      if (verticalLimitM && !record.frame?.result.passed && record.maxDeflection > verticalLimitM) {
        const result = record.frame.result;
        if (!result.failureReasons.length)
          result.failureReasons.push(
            `통행 중 처짐이 의뢰 한도 ${(verticalLimitM * 1000).toLocaleString("ko-KR")} mm를 넘었어요. ${mission.hint}`
          );
      }
      if (record.done && record.frame.result.passed) {
        const { score, error } = evaluateMission(design, mission, record);
        if (error) record.frame = { ...record.frame, result: { ...record.frame.result, ...error } };
        else record.score = score;
      }
      return record;
    },
  };
}

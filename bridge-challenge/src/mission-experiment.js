import { createExperiment, EXPERIMENT } from "./traffic.js";
import { designCost, terrainProblem } from "./mission-design.js";
import { FREE, missionById } from "./missions.js";
import { findRoadPath } from "./bridge-model.js";

import { lockedDesignTool, TOOLS } from "./construction-tools.js";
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
  if (d > EXPERIMENT.verticalLimitM)
    return { error: invalid("deflection", "도로가 기준보다 크게 처졌어요.") };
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
    },
  };
}

// Resolve the fixed schedule inside the worker, independently of the editor's controls.
export function startSession(design, modeId, freeCounts, toolOrder) {
  if (modeId === FREE) return createExperiment(design, freeCounts);
  const mission = missionById(modeId);
  if (!mission) return { error: invalid("mission_invalid", "미션을 다시 선택해 주세요.") };
  const problem = terrainProblem(design, mission);
  if (problem) return { error: invalid(problem.code, problem.message) };
  const locked = lockedDesignTool(design, Number.isInteger(toolOrder) ? toolOrder : mission.order);
  if (locked) return { error: invalid("tool_locked", `${TOOLS[locked].name} 도구가 아직 잠겨 있어요.`) };
  const run = createExperiment(design, mission.traffic);
  if (run.error) return run;
  return {
    duration: run.duration,
    total: run.total,
    advance(until) {
      const record = run.advance(until);
      if (record.done && record.frame.result.passed) {
        const { score, error } = evaluateMission(design, mission, record);
        if (error) record.frame = { ...record.frame, result: error };
        else record.score = score;
      }
      return record;
    },
  };
}

import { startSession } from '../src/mission-experiment.js';
import { MISSIONS } from '../src/missions.js';

// Replay only. This is NOT an authorization or untrusted-design validation boundary.
// Call only after canonical geometry validation, access checks and resource limiting.
export function replayScore(design, missionId, toolOrder) {
  const mission = MISSIONS.find(m => m.id === missionId && !m.inDevelopment);
  if (!mission || !Number.isInteger(toolOrder) || toolOrder < mission.order || toolOrder > MISSIONS.length) return null;
  const run = startSession(design, missionId, undefined, toolOrder);
  if (run.error) return null;
  const result = run.advance(Infinity);
  const score = result.score;
  return result.done && result.frame?.result?.passed === true && Number.isInteger(score?.total) && score.total >= 0 && score.total <= 1000 ? score : null;
}

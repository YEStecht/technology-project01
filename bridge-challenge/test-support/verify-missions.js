import { createExperiment } from "../src/traffic.js";
import { designCost } from "../src/mission-design.js";
import { MISSIONS } from "../src/missions.js";
import { runMission, startSession } from "../src/mission-experiment.js";
import { buildFixture, CASES } from "./mission-designs.js";

for (const [i, m] of MISSIONS.entries()) {
  for (const options of CASES[i]) {
    const design = buildFixture(m, options);
    const run = m.inDevelopment ? runMission(design, m) : startSession(design, m.id);
    const record = !run.error && run.advance(Infinity);
    const error = run.error ?? record.frame.result;
    if (!record?.score) process.exitCode = 1;
    console.log(
      m.inDevelopment ? `보존된 v1 · ${m.order}` : m.order,
      JSON.stringify(options),
      record?.score ?? [error.failureDetails, error.failureReasons]
    );
  }
}

// Continue the same passage under the ordinary 60 mm limit for a comparable full-trip
// envelope. The official commission run stops at its own limit and issues no score.
for (const [i, m] of MISSIONS.slice(1, 4).entries()) {
  const ineffective = [{ piers: [2] }, { sideTriangle: true }, { centerPost: 1 }][i];
  for (const options of [{}, ineffective]) {
    const design = buildFixture(m, options);
    const attempt = startSession(design, m.id).advance(Infinity);
    const reference = createExperiment(design, m.traffic).advance(Infinity);
    if (attempt.score || attempt.frame.result.passed || !reference.frame.result.passed) process.exitCode = 1;
    console.log(m.id, options, {
      failedAtMm: 1000 * attempt.maxDeflection,
      fullTripMm: 1000 * reference.maxDeflection,
      fullTripMargin: 1 - reference.maxStructuralUse,
      cost: designCost(design, m),
      reason: attempt.frame.result.failureDetails[0].code,
    });
  }
}

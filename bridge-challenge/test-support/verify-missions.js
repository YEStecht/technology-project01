import { MISSIONS } from "../src/missions.js";
import { startSession } from "../src/mission-experiment.js";
import { buildFixture, CASES } from "./mission-designs.js";

for (const [i, m] of MISSIONS.entries()) {
  for (const options of CASES[i]) {
    const run = startSession(buildFixture(m, options), m.id);
    const record = !run.error && run.advance(Infinity);
    const error = run.error ?? record.frame.result;
    if (!record?.score) process.exitCode = 1;
    console.log(
      m.order,
      JSON.stringify(options),
      record?.score ?? [error.failureDetails, error.failureReasons]
    );
  }
}

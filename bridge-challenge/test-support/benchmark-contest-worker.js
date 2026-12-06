// After npm run build, exercise the emitted Web Worker over its normal message boundary.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { once } from "node:events";
import { Worker } from "node:worker_threads";
import { contestDesign } from "./contest-designs.js";
import { MISSIONS } from "../src/missions.js";

const assets = new URL("../dist/assets/", import.meta.url);
const file = readdirSync(assets).find((name) => /^traffic-worker-.*\.js$/.test(name));
const source = readFileSync(new URL(file, assets), "utf8");
const mission = MISSIONS.at(-1);
const design = contestDesign(mission, "maximum");
assert.equal(design.nodes.length, mission.designLimits.nodes);
assert.equal(design.members.length, mission.designLimits.members);
assert.equal(design.members.filter((m) => m.type === "cable").length, mission.designLimits.cables);
const bootstrap = `
  const { parentPort } = require("node:worker_threads");
  global.self = { postMessage: data => parentPort.postMessage(data) };
  ${source}
  parentPort.on("message", data => self.onmessage({ data }));
`;
async function measure() {
  const start = performance.now();
  const worker = new Worker(bootstrap, { eval: true });
  try {
    worker.postMessage({ design, modeId: mission.id, toolOrder: 8 });
    const [ready] = await once(worker, "message");
    assert.ok(ready.ready);
    worker.postMessage({ until: Infinity });
    const [result] = await once(worker, "message");
    assert.ok(result.done && result.score && result.frame.arrived === 3);
    return { ms: Math.round(performance.now() - start), samples: result.samples, score: result.score.total };
  } finally {
    await worker.terminate();
  }
}
await measure();
const runs = [];
for (let i = 0; i < 5; i++) runs.push(await measure());
console.log({ limits: mission.designLimits, runs, medianMs: runs.map((r) => r.ms).sort((a, b) => a - b)[2] });

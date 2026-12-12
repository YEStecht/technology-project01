import { parentPort, workerData } from 'node:worker_threads';
import { replayScore } from './score-replay.js';
parentPort.postMessage(replayScore(workerData.design, workerData.missionId, workerData.order));

import { parentPort, workerData } from 'node:worker_threads';
import { replayScore } from './score-replay.js';
import { rankingGeometry } from './ranking-geometry.js';

// Include derived mesh reconstruction in the worker time and memory budget.
const {design,missionId,order}=workerData;
parentPort.postMessage(rankingGeometry(design,missionId) ? replayScore(design,missionId,order) : null);

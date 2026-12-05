import { startSession } from "./mission-experiment.js";

let experiment;
self.onmessage = ({ data }) => {
  if (data.design) {
    experiment = startSession(data.design, data.modeId, data.counts, data.toolOrder);
    if (experiment.error) self.postMessage({ error: experiment.error });
    else self.postMessage({ ready: true, duration: experiment.duration, total: experiment.total });
    return;
  }
  self.postMessage(experiment.advance(data.until));
};

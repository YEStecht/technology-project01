import { createExperiment } from "./traffic.js";

let experiment;
self.onmessage = ({ data }) => {
  if (data.design) {
    experiment = createExperiment(data.design, data.counts);
    if (experiment.error) self.postMessage({ error: experiment.error });
    else self.postMessage({ ready: true, duration: experiment.duration, total: experiment.total });
    return;
  }
  self.postMessage(experiment.advance(data.until));
};

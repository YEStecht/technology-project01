import { existsSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
// Netlify bundles this module into netlify/functions/bridge-auth.mjs.
const localWorker = new URL('./ranking-replay-worker.js', import.meta.url);
const replayWorker = existsSync(localWorker) ? localWorker : new URL('../../server/ranking-replay-worker.js', import.meta.url);

// Isolate synchronous structural analysis so a timeout actually stops CPU work.
export function replayLimited(design, missionId, order, {timeoutMs=5000, workerUrl=replayWorker}={}) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(workerUrl,{workerData:{design,missionId,order},resourceLimits:{maxOldGenerationSizeMb:96,maxYoungGenerationSizeMb:16}});
    let settled=false;
    const finish=(error,value)=>{
      if(settled)return;
      settled=true; clearTimeout(timer);
      worker.terminate().then(()=>error?reject(error):resolve(value),reject);
    };
    const timer=setTimeout(()=>finish(new Error('ranking-replay-timeout')),timeoutMs);
    worker.once('message',value=>finish(null,value));
    worker.once('error',error=>finish(error));
    worker.once('exit',()=>finish(new Error('ranking-replay-exit')));
  });
}

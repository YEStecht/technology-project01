import {createHash} from 'node:crypto';
import {AccountError} from './class-accounts.js';
import {rankingPreflight} from './ranking-preflight.js';
import {replayLimited} from './ranking-replay-limited.js';
import {MISSIONS} from '../src/missions.js';

// Experimental path: keep disabled in the deployed handler until canonical
// editor geometry and emulator concurrency tests have been reviewed.
export async function submitRanking({db,store,identity,input,now=Date.now}) {
  const mission=MISSIONS.find(m=>m.id===input.missionId && !m.inDevelopment);
  if(!mission) throw new AccountError(400,'invalid-mission');
  const key=createHash('sha256').update(identity.uid).digest('hex');
  const ref=db.doc(`bridgeRankingLimits/${key}`);
  await db.runTransaction(async tx=>{
    const old=(await tx.get(ref)).data() ?? {};
    const time=now();
    const counters=[[60000,6],[3600000,40]].map(([duration,max],i)=>{
      const previous=old.counters?.[i];
      const c=previous?.until>time?previous:{until:time+duration,count:0};
      if(c.count>=max) throw new AccountError(429,'rate-limit');
      return {until:c.until,count:c.count+1};
    });
    tx.set(ref,{counters,expiresAt:new Date(Math.max(...counters.map(c=>c.until)))});
  });
  if(mission.order>1 && !await store.hasVerified(identity,MISSIONS[mission.order-2].id)) throw new AccountError(403,'mission-locked');
  if(!rankingPreflight(input.design)) throw new AccountError(400,'invalid-design');
  // Discard unrelated save metadata before replay and persistence.
  const {nodes,members,piers,editSource}=input.design;
  const design={nodes,members,piers,...(editSource!==undefined && {editSource})};
  let score;
  try { score=await replayLimited(design,mission.id,mission.order); }
  catch { throw new AccountError(503,'replay-unavailable'); }
  if(!score) throw new AccountError(400,'not-approved');
  const updated=await store.saveVerified(identity,mission.id,score,design);
  return {status:'ready',updated,score};
}

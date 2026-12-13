import { createHash } from 'node:crypto';
import { AccountError } from './class-accounts.js';
import { eligibleRecord, rankingProjection, TEST_YEAR } from './ranking-core.js';
import { MISSIONS } from '../src/missions.js';

// Only send the geometry needed by bridgePreview. Editor metadata and
// arbitrary nested user input must never become part of a public response.
function preview(design) {
  const ids = new Map(design.nodes.map((node,index)=>[node.id,index]));
  return {
    nodes:design.nodes.map(({id,x,y})=>({id:ids.get(id),x,y})),
    members:design.members.map(({type,startNodeId,endNodeId})=>({type,startNodeId:ids.get(startNodeId),endNodeId:ids.get(endNodeId)})),
    piers:design.piers.map(({topNodeId,ground})=>({topNodeId:ids.get(topNodeId),ground:{x:ground.x,y:ground.y}}))
  };
}

function valid(record,missionId,uid) {
  return eligibleRecord(record) && record.uid===uid && record.score.missionId===missionId;
}
export function createRankingStore(db, authorizeWrite) {
  function collection(missionId) {
    if (!MISSIONS.some(m => m.id === missionId && !m.inDevelopment)) throw new AccountError(400,'invalid-mission');
    return db.collection(`bridgeRankings/${TEST_YEAR}/missions/${missionId}/records`);
  }
  function ref(missionId,uid) {
    return collection(missionId).doc(createHash('sha256').update(uid).digest('hex'));
  }
  return {
    async hasVerified(identity,missionId) {
      const record=(await ref(missionId,identity.uid).get()).data();
      return valid(record,missionId,identity.uid);
    },
    // Caller must supply authenticated identity and independently verified score/design.
    async saveVerified(identity, missionId, score, design) {
      if (identity.schoolYear !== TEST_YEAR || !identity.uid || score?.missionId !== missionId || !Number.isInteger(score.total) || score.total<0 || score.total>1000) throw new AccountError(400,'invalid-record');
      const doc=ref(missionId,identity.uid);
      return db.runTransaction(async tx=>{
        await authorizeWrite?.(tx);
        const old=(await tx.get(doc)).data();
        if (old && !valid(old,missionId,identity.uid)) throw new AccountError(409,'record-changed');
        if (old && old.score.total>=score.total) return false;
        tx.set(doc,{uid:identity.uid,nickname:identity.nickname,schoolYear:TEST_YEAR,verified:true,score,design,artworkId:doc.id,consent:false});
        return true;
      });
    },
    async setConsent(identity,missionId,expectedScore,consent) {
      if(typeof consent!=='boolean') throw new AccountError(400,'invalid-input');
      const doc=ref(missionId,identity.uid);
      return db.runTransaction(async tx=>{
        await authorizeWrite?.(tx);
        const old=(await tx.get(doc)).data();
        if(!valid(old,missionId,identity.uid) || (consent && old.score.total!==expectedScore)) throw new AccountError(409,'record-changed');
        tx.update(doc,{consent});
        return true;
      });
    },
    async artwork(identity,missionId,artworkId) {
      if (typeof artworkId !== "string" || !/^[a-f0-9]{64}$/.test(artworkId)) throw new AccountError(400,"invalid-input");
      const own = (await ref(missionId,identity.uid).get()).data();
      const record = (await collection(missionId).doc(artworkId).get()).data();
      if (!eligibleRecord(record) || record.score.missionId!==missionId || ref(missionId,record.uid).id!==artworkId ||
          (record.uid!==identity.uid && (!valid(own,missionId,identity.uid) || record.consent!==true))) {
        return {status:"restricted",artwork:null};
      }
      const {total,economy,strength,service}=record.score;
      return {status:"ready",artwork:{missionId,schoolYear:TEST_YEAR,nickname:record.nickname,
        score:{total,economy,strength,service},design:preview(record.design)}};
    },
    async list(identity,missionId) {
      // Bounded TEST-only scan; fail closed rather than report inaccurate ranks.
      // Exclude designs from the scan. Projection reduces transferred bytes,
      // not the number of Firestore document reads.
      const snapshot=await collection(missionId).select(
        "uid","nickname","schoolYear","verified","score","artworkId","consent","teacher","admin","teacherTrial","role"
      ).limit(501).get();
      if(snapshot.docs.length>500) throw new AccountError(503,'ranking-capacity');
      const records=snapshot.docs.map(d=>d.data()).filter(r=>eligibleRecord(r) && r.score.missionId===missionId && ref(missionId,r.uid).id===r.artworkId);
      const approved=records.some(r=>r.uid===identity.uid && r.verified===true);
      return rankingProjection(records,identity.uid,approved);
    }
  };
}

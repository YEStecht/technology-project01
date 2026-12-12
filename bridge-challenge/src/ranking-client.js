import {bridgeRequest, serviceNotice} from "./bridge-api.js";
// Authenticated TEST adapter; experimental submission is disabled by default.
export function createRankingClient({getToken,isActive,fetcher=fetch,submissionEnabled=false}) {
  async function request(action,{missionId,schoolYear,artworkId,signal,design,expectedScore,consent}={}) {
    if (!isActive()) return {status:'restricted'};
    try {
      const token=await getToken();
      if (!isActive() || signal?.aborted) return {status:'restricted'};
      const query={action,missionId,schoolYear,artworkId,design,expectedScore,consent};
      const result=await bridgeRequest({action:"ranking",query},{token,signal,fetcher,timeout:15000});
      if (!isActive() || signal?.aborted) return {status:"restricted"};
      return ["ready","empty","restricted","preparing"].includes(result.status) ? result : {status:"error"};
    } catch(error) {
      if (signal?.aborted) throw error;
      if ([401,403].includes(error.status)) return {status:"restricted"};
      return {status:error.status===429?"rate-limited":"error",notice:serviceNotice(error)};
    }
  }
  return {submissionEnabled,submit:q=>submissionEnabled?request('submit',q):Promise.resolve({status:"preparing"}),consent:q=>request('consent',q),currentSchoolYear:'TEST',years:['TEST'],highScores:q=>request('highScores',q),hallOfFame:q=>request('hallOfFame',q),artwork:q=>request('artwork',q)};
}

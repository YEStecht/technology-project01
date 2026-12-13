import {bridgeRequest, serviceNotice} from "./bridge-api.js";
// Authenticated TEST adapter; submission is disabled by default.
export function createRankingClient({getToken,isActive,fetcher=fetch,enabled=true,submissionEnabled=false}) {
  async function request(action,{missionId,schoolYear,artworkId,signal,design,expectedScore,consent}={}) {
    if (!enabled) return {status:"preparing"};
    if (!isActive()) return {status:'restricted'};
    try {
      const token=await getToken();
      if (!isActive() || signal?.aborted) return {status:'restricted'};
      const query={action,missionId,schoolYear,artworkId,design,expectedScore,consent};
      const result=await bridgeRequest({action:"ranking",query},{token,signal,fetcher,timeout:15000});
      if (!isActive() || signal?.aborted) return {status:"restricted"};
      if (result.status==="preparing") enabled=false;
      return ["ready","empty","restricted","preparing"].includes(result.status) ? result : {status:"error"};
    } catch(error) {
      if (signal?.aborted) throw error;
      if (error.code==="ranking-disabled") {
        enabled=false;
        return {status:"preparing"};
      }
      if ([401,403].includes(error.status)) return {status:"restricted"};
      return {status:error.status===429?"rate-limited":"error",notice:serviceNotice(error)};
    }
  }
  return {get submissionEnabled(){return enabled && submissionEnabled;},submit:q=>submissionEnabled?request('submit',q):Promise.resolve({status:"preparing"}),consent:q=>request('consent',q),currentSchoolYear:'TEST',years:['TEST'],highScores:q=>request('highScores',q),hallOfFame:q=>request('hallOfFame',q),artwork:q=>request('artwork',q)};
}

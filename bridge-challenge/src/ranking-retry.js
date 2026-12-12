// One immutable approved design per result; retries never read the live editor.
export function createRankingAttempt(provider, missionId, design) {
  const query = {missionId, schoolYear:'TEST', design:structuredClone(design)};
  let pending = null, completed = null;
  return {run() {
    if (completed) return Promise.resolve(completed);
    if (pending) return pending;
    pending = Promise.resolve().then(()=>provider.submit(query)).catch(()=>({status:'error'})).then(result=>{
      if(result.status==='ready') completed=result;
      pending=null;
      return result;
    });
    return pending;
  }};
}

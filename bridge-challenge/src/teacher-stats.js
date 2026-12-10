import { MISSIONS } from "./missions.js";
import { createProgress } from "./mission-progress.js";
import { approvalHistory, count } from "./growth-visuals.js";

function addAttempts(rows) {
  return rows.reduce((sum,row)=>({
    success:sum.success+row.success, failure:sum.failure+row.failure, total:sum.total+row.total
  }), {success:0,failure:0,total:0});
}

export function studentRecord(student, state) {
  const progress = createProgress({load:()=>state?.progress});
  const missions = MISSIONS.map(mission=>{
    const stats = state?.stats?.[mission.id];
    const success = count(stats?.success), failure = count(stats?.failure);
    const history = approvalHistory(stats);
    const work = state?.works?.[mission.id]?.best;
    const validWork = Number.isFinite(work?.score?.total) && work.score.total>=0 && work.score.total<=1000 ? work : null;
    const recordedBest = [progress.best(mission.id)?.total, validWork?.score.total, ...progress.previous(mission.id).map(score=>score.total), ...history].filter(Number.isFinite);
    const reasons = new Map();
    for (const [code,frequency] of Object.entries(stats?.failureCounts ?? {})) {
      if (/^[a-z_]{1,40}$/.test(code) && count(frequency) && frequency<=failure) reasons.set(code,frequency);
    }
    const latest = failure && !stats?.failureCounts && Array.isArray(stats?.lastFailure)
      ? [...new Set(stats.lastFailure.filter(code=>typeof code==="string" && /^[a-z_]{1,40}$/.test(code)))]
      : [];
    return {
      mission, success, failure, total:success+failure, history, reasons, latest,
      completed:progress.approved(mission.id), work:validWork,
      best: recordedBest.length ? Math.max(...recordedBest) : null
    };
  });
  return {...student, missions, ...addAttempts(missions), completed:missions.filter(row=>row.completed).length};
}

export function classRecord(students) {
  const missions = MISSIONS.map((mission,index)=>{
    const rows = students.map(student=>student.missions[index]);
    const reasons = new Map(), latest = new Map();
    for (const row of rows) {
      for (const [code,frequency] of row.reasons) reasons.set(code,(reasons.get(code)??0)+frequency);
      for (const code of row.latest) latest.set(code,(latest.get(code)??0)+1);
    }
    return {...addAttempts(rows), mission, reasons, latest, completed:rows.filter(row=>row.completed).length};
  });
  return {...addAttempts(missions), missions, registered:students.length};
}

export function findStudents(students, query, order) {
  const search = query.normalize("NFKC").trim().toLowerCase();
  return students.filter(student=>student.nickname.normalize("NFKC").toLowerCase().includes(search))
    .sort((a,b)=>(order==="attempts" ? b.total-a.total : order==="progress" ? b.completed-a.completed : 0) ||
      a.nickname.localeCompare(b.nickname,"ko") || a.uid.localeCompare(b.uid));
}

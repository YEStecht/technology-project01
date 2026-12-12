// Pure ranking projection. Only pass server-verified records, never client scores.
export const TEST_YEAR = 'TEST';
export function eligibleRecord(r) {
  return r?.schoolYear === TEST_YEAR && r.verified === true && !r.teacher && !r.admin && !r.teacherTrial &&
    !['teacher','admin'].includes(r.role) && typeof r.uid === 'string' && !!r.uid &&
    Number.isInteger(r.score?.total) && r.score.total >= 0 && r.score.total <= 1000;
}

export function rankingProjection(records, ownId, approved = false) {
  const best = new Map();
  for (const r of records) {
    if (!eligibleRecord(r)) continue;
    const old = best.get(r.uid);
    if (!old || old.score.total < r.score.total) best.set(r.uid, r);
  }
  const sorted = [...best.values()].sort((a,b) => b.score.total-a.score.total || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  let rank = 0, previous;
  const rows = sorted.map((r,i) => {
    if (r.score.total !== previous) rank = i+1;
    previous = r.score.total;
    const isOwn = r.uid === ownId;
    const visible = isOwn || (approved && r.consent === true);
    return {rank, ...(isOwn ? {consent:r.consent===true} : {}), score:r.score.total, nickname:visible ? r.nickname : '', isOwn, artworkAvailable:visible && typeof r.artworkId === 'string', artworkId:visible ? r.artworkId ?? null : null};
  });
  return {entries:rows.slice(0,10), ownRecord:rows.find(r=>r.isOwn) ?? null, works:rows.filter((r,i)=>sorted[i].consent === true).slice(0,3)};
}

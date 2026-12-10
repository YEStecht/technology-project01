import { FREE, MISSIONS } from "./missions.js";

export function localProgressRepository(storage, key = "bridge-challenge.chapter1.v1") {
  return {
    load: () => JSON.parse(storage.getItem(key) || "null"),
    save: (state) => storage.setItem(key, JSON.stringify(state)),
  };
}

function validScore(s, m) {
  return (
    s?.mode === "mission" &&
    typeof s.version === "string" &&
    s.version.length > 0 &&
    s.missionId === m.id &&
    [
      [s.economy, 300],
      [s.strength, 400],
      [s.service, 300],
    ].every(([v, max]) => Number.isInteger(v) && v >= 0 && v <= max) &&
    s.total === s.economy + s.strength + s.service &&
    Number.isFinite(s.cost) &&
    s.cost > 0 &&
    Number.isFinite(s.maxDeflectionM) &&
    s.maxDeflectionM >= 0 &&
    Number.isFinite(s.safetyMargin) &&
    s.safetyMargin >= 0 &&
    s.safetyMargin <= 1
  );
}

export function createProgress(repository, access = {}) {
  const approved = new Set(),
    seenTools = new Set(),
    records = new Map();
  let storageError = false;

  function keep(m, score) {
    const versions = records.get(m.id) ?? new Map();
    if (!versions.has(score.version) || score.total > versions.get(score.version).total) {
      versions.set(score.version, { ...score });
    }
    records.set(m.id, versions);
  }

  function restore() {
    try {
      const saved = repository.load();
      if (!saved) return;
      const savedApprovals = Array.isArray(saved.approved) ? saved.approved : [];
      for (const m of MISSIONS) {
        // v1 stored one best per mission. Approval survives changes of scoring version.
        const scores = [saved.best?.[m.id], ...(Array.isArray(saved.records) ? saved.records : [])].filter(
          (s) => validScore(s, m)
        );
        if (!scores.length && !savedApprovals.includes(m.id) && !approved.has(m.id)) {
          if (access.teacherDemo) continue;
          break;
        }
        approved.add(m.id);
        scores.forEach((score) => keep(m, score));
      }
      if (Array.isArray(saved.seenTools)) saved.seenTools.forEach((id) => seenTools.add(id));
    } catch {
      storageError = true;
    }
  }
  function save() {
    try {
      repository.save({
        schema: 4,
        approved: [...approved],
        seenTools: [...seenTools],
        records: [...records.values()].flatMap((versions) => [...versions.values()]),
      });
      storageError = false;
    } catch {
      storageError = true;
    }
  }
  restore();

  function unlocked(id) {
    if (access.chapterOpen === false) return false;
    if (id === FREE) return access.freeDesign !== false && chapterComplete();
    const i = MISSIONS.findIndex((m) => m.id === id);
    return i >= 0 && (access.teacherDemo || i === 0 || approved.has(MISSIONS[i - 1].id));
  }
  // Contiguous restored approvals are also the completion record for older saves.
  const chapterComplete = () => MISSIONS.every(m=>approved.has(m.id));
  function recordApproval(score) {
    restore();
    const before = chapterComplete();
    const m = MISSIONS.find(m=>m.id===score?.missionId);
    let firstApproval = false;
    if (m && !m.inDevelopment && unlocked(m.id) && validScore(score,m) && score.version===m.version) {
      firstApproval = !approved.has(m.id);
      approved.add(m.id);
      keep(m,score);
      save();
    }
    const complete = chapterComplete();
    return {firstApproval, chapterComplete:complete, firstChapterCompletion:!before && complete};
  }
  return {
    unlocked,
    canEnter: (id) => unlocked(id) && !MISSIONS.find(m => m.id === id)?.inDevelopment,
    approved: (id) => approved.has(id),
    best: (id) => records.get(id)?.get(MISSIONS.find((m) => m.id === id)?.version),
    previous: (id) =>
      [...(records.get(id)?.values() ?? [])].filter(
        (s) => s.version !== MISSIONS.find((m) => m.id === id)?.version
      ),
    get toolOrder() {
      return access.teacherDemo ? MISSIONS.length : Math.min(approved.size + 1, MISSIONS.length);
    },
    seen: (id) => seenTools.has(id),
    acknowledge(ids) {
      restore();
      ids.forEach((id) => seenTools.add(id));
      save();
    },
    get storageError() {
      return storageError;
    },
    get chapterComplete() { return chapterComplete(); },
    get chapterOpen() { return access.chapterOpen !== false; },
    recordApproval,
    approve(score) { return recordApproval(score).firstApproval; },
  };
}

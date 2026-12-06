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

export function createProgress(repository) {
  const approved = new Set(),
    seenTools = new Set(),
    records = new Map();
  let storageError = false, legacyFinalUnlocked = false;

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
        if (!scores.length && !savedApprovals.includes(m.id) && !approved.has(m.id)) break;
        approved.add(m.id);
        scores.forEach((score) => keep(m, score));
      }
      if (saved.legacyFinalUnlocked || approved.has("ch1-8") || records.get("ch1-7")?.has("ch1-v1") ||
          (saved.schema !== 3 && savedApprovals.includes("ch1-7") && !records.get("ch1-7")?.has("stay-v1"))) {
        legacyFinalUnlocked = true;
      }
      if (Array.isArray(saved.seenTools)) saved.seenTools.forEach((id) => seenTools.add(id));
    } catch {
      storageError = true;
    }
  }
  function save() {
    try {
      repository.save({
        schema: 3,
        legacyFinalUnlocked,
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
    if (id === FREE) return approved.has(MISSIONS.at(-1).id);
    const i = MISSIONS.findIndex((m) => m.id === id);
    return i === 0 || (i > 0 && approved.has(MISSIONS[i - 1].id));
  }
  function legacyFinal(id) {
    return id === "ch1-8" && legacyFinalUnlocked;
  }
  return {
    unlocked,
    canEnter: (id) => unlocked(id) && (!MISSIONS.find(m => m.id === id)?.inDevelopment || legacyFinal(id)),
    approved: (id) => approved.has(id),
    best: (id) => records.get(id)?.get(MISSIONS.find((m) => m.id === id)?.version),
    previous: (id) =>
      [...(records.get(id)?.values() ?? [])].filter(
        (s) => s.version !== MISSIONS.find((m) => m.id === id)?.version
      ),
    get toolOrder() {
      return Math.min(approved.size + 1, MISSIONS.length);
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
    approve(score) {
      restore();
      const m = MISSIONS.find((m) => m.id === score?.missionId);
      if (!m || (m.inDevelopment && !legacyFinal(m.id)) || !unlocked(m.id) || !validScore(score, m) || score.version !== m.version) return false;
      const first = !approved.has(m.id);
      approved.add(m.id);
      keep(m, score);
      save();
      return first;
    },
  };
}

import { FREE, MISSIONS } from "./missions.js";
import { EVALUATION_VERSION } from "./mission-experiment.js";

export function localProgressRepository(storage, key = "bridge-challenge.chapter1.v1") {
  return {
    load() {
      return JSON.parse(storage.getItem(key) || "null");
    },
    save(state) {
      storage.setItem(key, JSON.stringify(state));
    },
  };
}
function validScore(s, m) {
  return (
    s?.mode === "mission" &&
    s.version === EVALUATION_VERSION &&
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
  let saved,
    storageError = false;
  try {
    saved = repository.load();
  } catch {
    storageError = true;
  }
  const best = {};
  for (const m of MISSIONS) {
    if (!validScore(saved?.best?.[m.id], m)) break;
    best[m.id] = saved.best[m.id];
  }
  function unlocked(id) {
    if (id === FREE) return Boolean(best[MISSIONS.at(-1).id]);
    const index = MISSIONS.findIndex((m) => m.id === id);
    return index === 0 || (index > 0 && Boolean(best[MISSIONS[index - 1].id]));
  }
  return {
    unlocked,
    best: (id) => best[id],
    get storageError() {
      return storageError;
    },
    approve(score) {
      const m = MISSIONS.find((m) => m.id === score?.missionId);
      if (!m || !unlocked(m.id) || !validScore(score, m)) return false;
      const first = !best[m.id];
      if (first || score.total > best[m.id].total) best[m.id] = { ...score };
      try {
        repository.save({ best });
        storageError = false;
      } catch {
        storageError = true;
      }
      return first;
    },
  };
}

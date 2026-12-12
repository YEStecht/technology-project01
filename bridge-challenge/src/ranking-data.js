// Ranking and Hall of Fame data boundary.
//
// The office UI only talks to the small provider interface below. A later server
// step can pass a real adapter to createOffice(..., { rankingProvider }) without
// changing any list or artwork markup:
//
//   provider.currentSchoolYear : number
//   provider.years             : number[] (newest first, current + two previous)
//   provider.highScores({ missionId, schoolYear, signal })
//   provider.hallOfFame({ missionId, schoolYear, signal })
//   provider.artwork({ missionId, schoolYear, artworkId, signal })
//
// Every call resolves to a plain result object:
//   highScores -> { status, entries, ownRecord }
//   hallOfFame -> { status, works }
//   artwork    -> { status, artwork }
// status is one of "ready" | "empty" | "preparing" | "error" | "restricted".
// Ranks and tie groups always come from the provider; the client never derives
// an official rank or re-sorts the list.

import { MISSIONS } from "./missions.js";

export const SCHOOL_YEAR_START_MONTH = 3;
export const RANKING_FIXTURE_QUERY = "rankingDemo";

export function schoolYearFor(date = new Date(), timeZone = "Asia/Seoul") {
  let year;
  let month;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
    }).formatToParts(date);
    year = Number(parts.find((part) => part.type === "year")?.value);
    month = Number(parts.find((part) => part.type === "month")?.value);
  } catch {
    year = date.getFullYear();
    month = date.getMonth() + 1;
  }
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    const fallback = new Date();
    return SCHOOL_YEAR_START_MONTH <= fallback.getMonth() + 1
      ? fallback.getFullYear()
      : fallback.getFullYear() - 1;
  }
  return month >= SCHOOL_YEAR_START_MONTH ? year : year - 1;
}

export function schoolYearChoices(current, count = 3) {
  const first = Number.isFinite(current) ? Math.trunc(current) : schoolYearFor();
  const size = Math.max(1, Math.trunc(Number(count) || 3));
  return Array.from({ length: size }, (_, index) => first - index);
}

// Fixtures are opt-in twice: only a development build, and only with an explicit
// query flag. A production or normal run always gets the preparing provider.
export function rankingFixtureMode() {
  if (!import.meta.env?.DEV || typeof location === "undefined") return null;
  try {
    const mode = new URLSearchParams(location.search).get(RANKING_FIXTURE_QUERY);
    return ["1", "empty", "error", "hallerror"].includes(mode) ? mode : null;
  } catch {
    return null;
  }
}

export function createRankingProvider({ fixtureMode = null, server = null, now = new Date(), timeZone = "Asia/Seoul" } = {}) {
  const currentSchoolYear = schoolYearFor(now, timeZone);
  if (server && typeof server.highScores === "function" && typeof server.hallOfFame === "function" && typeof server.artwork === "function") {
    const serverYear = server.currentSchoolYear === "TEST" ? "TEST" : Number.isFinite(server.currentSchoolYear)
      ? Math.trunc(server.currentSchoolYear)
      : currentSchoolYear;
    const years = serverYear === "TEST" ? ["TEST"] : Array.isArray(server.years) && server.years.length
      ? server.years.filter((year) => Number.isFinite(year)).map((year) => Math.trunc(year))
      : schoolYearChoices(serverYear);
    return {
      isFixture: false,
      currentSchoolYear: serverYear,
      years: years.length ? years : schoolYearChoices(serverYear),
      highScores: (query) => server.highScores(query),
      hallOfFame: (query) => server.hallOfFame(query),
      artwork: (query) => server.artwork(query),
    };
  }
  if (fixtureMode) return createFixtureProvider(currentSchoolYear, fixtureMode);
  return createPreparingProvider(currentSchoolYear);
}

function preparing(signal) {
  return Promise.resolve(signal?.aborted ? { status: "empty" } : { status: "preparing" });
}

function createPreparingProvider(currentSchoolYear) {
  return {
    isFixture: false,
    currentSchoolYear,
    years: schoolYearChoices(currentSchoolYear),
    highScores: ({ missionId, schoolYear, signal }) => preparing(signal).then((result) => ({
      ...result, missionId, schoolYear, entries: [], ownRecord: null,
    })),
    hallOfFame: ({ missionId, schoolYear, signal }) => preparing(signal).then((result) => ({
      ...result, missionId, schoolYear, works: [],
    })),
    artwork: ({ artworkId, signal }) => preparing(signal).then((result) => ({
      ...result, artworkId, artwork: null,
    })),
  };
}

// --- Development-only fixture provider -------------------------------------

const FIXTURE_NAMES = [
  "구름다리", "튼튼이", "아치맨", "보람찬", "초록바람", "노을빛",
  "작은거인", "별빛다리", "한걸음", "케이블", "미래로", "다리박사",
];

const FIXTURE_COUNTS = { 1: 6, 2: 12, 3: 10, 4: 8, 5: 11, 6: 0, 7: 9, 8: 12 };
const FIXTURE_HALL_COUNTS = { 1: 2, 2: 3, 3: 3, 4: 1, 5: 3, 6: 0, 7: 3, 8: 3 };
const FIXTURE_NO_OWN = new Set([4, 6]);

function abortError() {
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

function wait(ms, signal) {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function fixtureArtworkId(mission, schoolYear, index) {
  return `demo-${schoolYear}-${mission.order}-${index + 1}`;
}

function fixtureScore(total, index) {
  const economy = Math.max(0, Math.min(300, Math.round(total * 0.29 + (index % 3) * 4)));
  const strength = Math.max(0, Math.min(400, Math.round(total * 0.4 + (index % 2) * 6)));
  const service = Math.max(0, Math.min(300, total - economy - strength));
  return { total: economy + strength + service, economy, strength, service };
}

function fixtureDesign(mission, index) {
  const [left, right] = mission.supports;
  const peak = Math.max(60, left.y - 110 - (index % 4) * 16);
  const middle = (left.x + right.x) / 2;
  return {
    nodes: [
      { id: "left", x: left.x, y: left.y },
      { id: "top", x: middle, y: peak },
      { id: "right", x: right.x, y: right.y },
    ],
    members: [
      { startNodeId: "left", endNodeId: "right", type: "road" },
      { startNodeId: "left", endNodeId: "top", type: index % 2 ? "truss" : "cable" },
      { startNodeId: "top", endNodeId: "right", type: index % 2 ? "truss" : "cable" },
    ],
    piers: [],
  };
}

function createFixtureProvider(currentSchoolYear, mode) {
  const catalog = new Map();
  let failNext = mode === "error";
  // "hallerror" fails the first Hall of Fame read only, so the two lists can be
  // verified independently without changing the normal error fixture.
  let failHall = mode === "hallerror";

  function build(mission, schoolYear) {
    const key = `${schoolYear}:${mission.id}`;
    if (catalog.has(key)) return catalog.get(key);
    const count = mode === "empty" ? 0 : FIXTURE_COUNTS[mission.order] ?? 0;
    const drift = Math.max(0, currentSchoolYear - schoolYear) * 12;
    const entries = Array.from({ length: count }, (_, index) => {
      // Mission 2 shows a server-provided tie at rank 4 so the UI can be checked
      // without the client ever calculating a rank.
      const rank = mission.order === 2 && index >= 3 ? (index === 3 || index === 4 ? 4 : index + 1) : index + 1;
      const score = fixtureScore(Math.max(180, 978 - index * 43 - drift), index);
      return {
        // Mission 7 shows one server entry without a rank so the UI can prove it
        // renders "—" instead of inventing a client-side rank.
        rank: mission.order === 7 && index === 5 ? null : rank,
        nickname: FIXTURE_NAMES[(index + mission.order * 2) % FIXTURE_NAMES.length],
        score: score.total,
        // Mission 3 shows one approved record with no viewable artwork.
        artworkAvailable: !(mission.order === 3 && index === 4),
        artworkId: fixtureArtworkId(mission, schoolYear, index),
        isOwn: false,
      };
    });
    const works = entries.slice(0, FIXTURE_HALL_COUNTS[mission.order] ?? 0).map((entry, index) => ({
      ...entry,
      rank: index + 1,
    }));
    let ownRecord = null;
    if (!FIXTURE_NO_OWN.has(mission.order) && mode !== "empty") {
      // Mission 1 places the own record inside the top ten so the footer and
      // the highlighted row can be checked together. Every other fixture keeps
      // the own record outside the list, which is the harder footer case.
      const ownEntry = mission.order === 1 && entries.length
        ? entries[Math.min(2, entries.length - 1)]
        : null;
      if (ownEntry) {
        ownEntry.isOwn = true;
        ownRecord = { ...ownEntry, isOwn: true };
      } else {
        const ownRank = count + 2;
        const ownTotal = Math.max(180, 640 + mission.order * 19 - drift);
        ownRecord = {
          rank: ownRank,
          nickname: "나의 설계",
          score: ownTotal,
          artworkAvailable: true,
          artworkId: `demo-own-${schoolYear}-${mission.order}`,
          isOwn: true,
        };
      }
    }
    const record = { entries, works, ownRecord, designs: new Map() };
    for (const entry of [...entries, ...(ownRecord ? [ownRecord] : [])]) {
      if (!entry.artworkAvailable || !entry.artworkId) continue;
      const index = Math.max(0, entries.indexOf(entry));
      const scoreValue = fixtureScore(entry.score, index);
      record.designs.set(entry.artworkId, {
        nickname: entry.nickname,
        missionId: mission.id,
        schoolYear,
        score: scoreValue,
        design: fixtureDesign(mission, index),
        artworkId: entry.artworkId,
      });
    }
    catalog.set(key, record);
    return record;
  }

  async function delayed(value, signal) {
    await wait(mode === "error" || mode === "hallerror" ? 220 : 360, signal);
    return value;
  }

  return {
    isFixture: true,
    currentSchoolYear,
    years: schoolYearChoices(currentSchoolYear),

    async highScores({ missionId, schoolYear = currentSchoolYear, signal }) {
      const mission = MISSIONS.find((item) => item.id === missionId);
      if (!mission) return delayed({ status: "empty", missionId, schoolYear, entries: [], ownRecord: null }, signal);
      if (failNext) {
        failNext = false;
        await wait(220, signal);
        throw new Error("Fixture fetch failure");
      }
      const data = build(mission, schoolYear);
      return delayed({
        status: data.entries.length ? "ready" : "empty",
        missionId,
        schoolYear,
        entries: data.entries,
        ownRecord: data.ownRecord,
      }, signal);
    },

    async hallOfFame({ missionId, schoolYear = currentSchoolYear, signal }) {
      const mission = MISSIONS.find((item) => item.id === missionId);
      if (!mission) return delayed({ status: "empty", missionId, schoolYear, works: [] }, signal);
      if (failHall) {
        failHall = false;
        await wait(220, signal);
        throw new Error("Fixture Hall of Fame fetch failure");
      }
      const data = build(mission, schoolYear);
      return delayed({
        status: data.works.length ? "ready" : "empty",
        missionId,
        schoolYear,
        works: data.works,
      }, signal);
    },

    async artwork({ missionId, schoolYear = currentSchoolYear, artworkId, signal }) {
      const mission = MISSIONS.find((item) => item.id === missionId);
      if (!mission) return delayed({ status: "empty", artworkId, artwork: null }, signal);
      const data = build(mission, schoolYear);
      const artwork = data.designs.get(artworkId) ?? null;
      return delayed({
        status: artwork ? "ready" : "empty",
        artworkId,
        artwork,
      }, signal);
    },
  };
}

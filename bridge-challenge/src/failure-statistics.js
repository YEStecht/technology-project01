import { selectFailureHints } from "./failure-hints.js";

export function recordFailureDetails(stats, details) {
  stats.lastFailure = details?.map(detail => detail.code) ?? [];
  const reasonCounts = stats.failureCounts ??= {};
  for (const code of new Set(stats.lastFailure)) {
    if (typeof code !== "string" || !/^[a-z][a-z_]{0,39}$/.test(code)) continue;
    const previous = Object.hasOwn(reasonCounts,code) ? reasonCounts[code] : 0;
    reasonCounts[code] = (Number.isSafeInteger(previous) && previous>=0 ? previous : 0)+1;
  }
}

export function failureLabel(code) {
  if (code === "arch_seats") return "아치의 양끝 받침 연결 조건 미달";
  return selectFailureHints({failureDetails:[{code}]}).find(hint=>hint.code===code)?.cause
    ?? "세부 설명이 없는 보류 원인";
}

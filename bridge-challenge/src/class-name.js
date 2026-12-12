const themes = ["혁신", "발명", "창조", "도전", "탐구", "상상", "미래", "연결", "균형", "성장", "협력", "개척", "발견", "기술", "공학", "설계"];

// Suggestions are editable and avoid names already visible to this teacher.
export function suggestClassName(existing = [], random = Math.random) {
  const used = new Set(existing.map(name => String(name).normalize("NFKC").trim()));
  const candidates = themes.map(theme => `${theme} 설계 사무소`).filter(name => !used.has(name));
  if (candidates.length) return candidates[Math.floor(random() * candidates.length)];
  let n = 2;
  while (used.has(`도전 설계 사무소 ${n}`)) n++;
  return `도전 설계 사무소 ${n}`;
}

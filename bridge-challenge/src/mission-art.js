// The revision changes when the approved WebPs at these public paths change.
export function missionArtUrl(order) {
  const number = String(order).padStart(2, "0");
  return `${import.meta.env.BASE_URL}assets/backgrounds/mission-${number}.webp?v=7c3a`;
}

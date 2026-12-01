// ─── Score Calculation ───────────────────────────────────────
export function getScore(index, total) {
  if (total <= 1) return 10.0;
  return Math.round((10.0 * (1 - index / (total - 1))) * 10) / 10;
}

export function scoreClass(score) {
  if (score >= 7) return "score-high";
  if (score >= 4) return "score-mid";
  return "score-low";
}

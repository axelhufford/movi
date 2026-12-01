// ─── Compatibility Score ──────────────────────────────────
export function computeListCompatibility(myList, theirList) {
  if (!myList || !theirList || myList.length < 2 || theirList.length < 2) return null;
  const myMap = {};
  myList.forEach((m, i) => { myMap[m.id] = i / myList.length; });
  const theirMap = {};
  theirList.forEach((m, i) => { theirMap[m.id] = i / theirList.length; });
  const sharedIds = Object.keys(myMap).filter(id => id in theirMap);
  if (sharedIds.length < 2) return { score: null, shared: 0 };
  const rankDiffs = sharedIds.map(id => Math.abs(myMap[id] - theirMap[id]));
  const avgSimilarity = 1 - rankDiffs.reduce((a, b) => a + b, 0) / rankDiffs.length;
  const overlapRatio = sharedIds.length / Math.min(myList.length, theirList.length);
  const score = (avgSimilarity * 0.6 + Math.min(overlapRatio, 1) * 0.4) * 100;
  return { score: Math.round(score), shared: sharedIds.length };
}

export function computeCompatibility(myMovies, myTv, theirMovies, theirTv) {
  const movieResult = computeListCompatibility(myMovies, theirMovies);
  const tvResult = computeListCompatibility(myTv, theirTv);
  const movieShared = movieResult ? movieResult.shared : 0;
  const tvShared = tvResult ? tvResult.shared : 0;
  const totalShared = movieShared + tvShared;
  if (totalShared < 2) return null;
  const movieScore = movieResult && movieResult.score !== null ? movieResult.score : 0;
  const tvScore = tvResult && tvResult.score !== null ? tvResult.score : 0;
  const blended = (movieScore * movieShared + tvScore * tvShared) / totalShared;
  return Math.round(blended);
}

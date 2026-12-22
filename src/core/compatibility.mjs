// ─── Compatibility Score ──────────────────────────────────
// Where each title sits, as a share of the list's length. Kept with the list, which is
// never changed in place: the awards compare every list with every other.
const known = new WeakMap();
function placesIn(list) {
  let places = known.get(list);
  if (!places) {
    const map = {};
    list.forEach((m, i) => { map[m.id] = i / list.length; });
    places = { map, ids: Object.keys(map) };
    known.set(list, places);
  }
  return places;
}

export function computeListCompatibility(myList, theirList) {
  if (!myList || !theirList || myList.length < 2 || theirList.length < 2) return null;
  const { map: myMap, ids } = placesIn(myList);
  const { map: theirMap } = placesIn(theirList);
  const sharedIds = ids.filter(id => id in theirMap);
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

// ─── Binary Insertion ───────────────────────────────────────
export const GENRE_MIN_PEERS = 3;

export function globalIndexOf(list, movie) {
  for (let i = 0; i < list.length; i++) {
    if (list[i].id === movie.id) return i;
  }
  return -1;
}

// Quick placing asks this many at most, then takes the middle of what's left. Shorter
// lists never need more than that anyway.
export const QUICK_MATCHUPS = 4;
export const canBeQuick = list => list.length >= 2 ** QUICK_MATCHUPS;

// With `quick`, a long list isn't searched to the end, nor by genre first: each answer
// halves the whole list. The finished session says if the place is `rough`.
export function createSession(newMovie, rankedList, { quick = false } = {}) {
  if (quick && canBeQuick(rankedList)) {
    return advanceSession({ newMovie, list: rankedList, low: 0, high: rankedList.length, step: 0, maxSteps: QUICK_MATCHUPS, phase: null, quick: true });
  }
  if (newMovie.genre && rankedList.length > 0) {
    const gs = buildGenreSession(newMovie, rankedList);
    if (gs) return gs;
  }
  const session = {
    newMovie, list: rankedList, low: 0, high: rankedList.length,
    step: 0, maxSteps: Math.ceil(Math.log2(rankedList.length + 1)), phase: null,
  };
  return advanceSession(session);
}

function buildGenreSession(newMovie, rankedList) {
  const genreList = rankedList.filter(m => m.genre === newMovie.genre);
  if (genreList.length < GENRE_MIN_PEERS) return null;
  const phase1Steps = Math.ceil(Math.log2(genreList.length + 1));
  const phase2StepsEst = Math.ceil(Math.log2(rankedList.length + 1));
  return advanceSession({
    newMovie, list: rankedList, genreList, genreInsertIdx: null,
    phase: 1, low: 0, high: genreList.length,
    step: 0, phase1Steps, phase2Steps: phase2StepsEst,
    maxSteps: phase1Steps + phase2StepsEst,
  });
}

function transitionToPhase2(session) {
  const genreInsertIdx = session.low;
  const { genreList, list } = session;
  let globalLow, globalHigh;

  if (genreInsertIdx === 0) {
    globalLow = 0;
    globalHigh = globalIndexOf(list, genreList[0]);
  } else if (genreInsertIdx === genreList.length) {
    globalLow = globalIndexOf(list, genreList[genreList.length - 1]) + 1;
    globalHigh = list.length;
  } else {
    globalLow = globalIndexOf(list, genreList[genreInsertIdx - 1]) + 1;
    globalHigh = globalIndexOf(list, genreList[genreInsertIdx]);
  }

  if (globalLow >= globalHigh) {
    return { ...session, done: true, insertIndex: globalLow, genreInsertIdx, phase: 2 };
  }
  const phase2Steps = Math.ceil(Math.log2(globalHigh - globalLow + 1));
  return advanceSession({
    ...session, phase: 2, genreInsertIdx, low: globalLow, high: globalHigh,
    phase2Steps, maxSteps: session.phase1Steps + phase2Steps,
  });
}

function advanceSession(session) {
  if (session.phase === 1) {
    if (session.low >= session.high) return transitionToPhase2(session);
    const mid = Math.floor((session.low + session.high) / 2);
    return { ...session, done: false, compareMovie: session.genreList[mid], mid };
  }
  if (session.low >= session.high) return { ...session, done: true, insertIndex: session.low };
  if (session.quick && session.step >= QUICK_MATCHUPS) {
    return { ...session, done: true, rough: true, insertIndex: Math.floor((session.low + session.high) / 2) };
  }
  const mid = Math.floor((session.low + session.high) / 2);
  return { ...session, done: false, compareMovie: session.list[mid], mid };
}

// The session after an answer. `previous` is the one before it, for going back.
export function recordChoice(session, preferNew) {
  const next = {
    ...session, previous: session, step: session.step + 1,
    low: preferNew ? session.low : session.mid + 1,
    high: preferNew ? session.mid : session.high,
  };
  return advanceSession(next);
}

// Where a finished session's title goes in the list as it is now, which may have
// changed since the session began: after the nearest title ranked above it that is
// still there. Counted without the title itself. MoviCore's RankingSession.position(in:)
// must behave identically (shared/fixtures/position.json).
export function positionIn(session, current) {
  if (!session.done) return null;
  const key = m => String(m.id);
  const own = key(session.newMovie);
  const others = current.map(key).filter(id => id !== own);
  const list = session.list.map(key), at = session.insertIndex;
  if (others.length === list.length && others.every((id, i) => id === list[i])) return at;
  const places = new Map();
  others.forEach((id, i) => { if (!places.has(id)) places.set(id, i); });
  for (let i = at - 1; i >= 0; i--) if (places.has(list[i])) return places.get(list[i]) + 1;
  for (let i = at; i < list.length; i++) if (places.has(list[i])) return places.get(list[i]);
  return Math.min(at, others.length);
}

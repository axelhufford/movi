(() => {
  // src/core/score.mjs
  function getScore(index, total) {
    if (total <= 1) return 10;
    return Math.round(10 * (1 - index / (total - 1)) * 10) / 10;
  }
  function scoreClass(score) {
    if (score >= 7) return "score-high";
    if (score >= 4) return "score-mid";
    return "score-low";
  }

  // src/core/ranking.mjs
  var GENRE_MIN_PEERS = 3;
  function globalIndexOf(list, movie) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === movie.id) return i;
    }
    return -1;
  }
  function createSession(newMovie, rankedList) {
    if (newMovie.genre && rankedList.length > 0) {
      const gs = buildGenreSession(newMovie, rankedList);
      if (gs) return gs;
    }
    const session = {
      newMovie,
      list: rankedList,
      low: 0,
      high: rankedList.length,
      step: 0,
      maxSteps: Math.ceil(Math.log2(rankedList.length + 1)),
      phase: null
    };
    return advanceSession(session);
  }
  function buildGenreSession(newMovie, rankedList) {
    const genreList = rankedList.filter((m) => m.genre === newMovie.genre);
    if (genreList.length < GENRE_MIN_PEERS) return null;
    const phase1Steps = Math.ceil(Math.log2(genreList.length + 1));
    const phase2StepsEst = Math.ceil(Math.log2(rankedList.length + 1));
    return advanceSession({
      newMovie,
      list: rankedList,
      genreList,
      genreInsertIdx: null,
      phase: 1,
      low: 0,
      high: genreList.length,
      step: 0,
      phase1Steps,
      phase2Steps: phase2StepsEst,
      maxSteps: phase1Steps + phase2StepsEst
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
      ...session,
      phase: 2,
      genreInsertIdx,
      low: globalLow,
      high: globalHigh,
      phase2Steps,
      maxSteps: session.phase1Steps + phase2Steps
    });
  }
  function advanceSession(session) {
    if (session.phase === 1) {
      if (session.low >= session.high) return transitionToPhase2(session);
      const mid2 = Math.floor((session.low + session.high) / 2);
      return { ...session, done: false, compareMovie: session.genreList[mid2], mid: mid2 };
    }
    if (session.low >= session.high) return { ...session, done: true, insertIndex: session.low };
    const mid = Math.floor((session.low + session.high) / 2);
    return { ...session, done: false, compareMovie: session.list[mid], mid };
  }
  function recordChoice(session, preferNew) {
    const next = {
      ...session,
      step: session.step + 1,
      low: preferNew ? session.low : session.mid + 1,
      high: preferNew ? session.mid : session.high
    };
    return advanceSession(next);
  }

  // src/core/compatibility.mjs
  function computeListCompatibility(myList, theirList) {
    if (!myList || !theirList || myList.length < 2 || theirList.length < 2) return null;
    const myMap = {};
    myList.forEach((m, i) => {
      myMap[m.id] = i / myList.length;
    });
    const theirMap = {};
    theirList.forEach((m, i) => {
      theirMap[m.id] = i / theirList.length;
    });
    const sharedIds = Object.keys(myMap).filter((id) => id in theirMap);
    if (sharedIds.length < 2) return { score: null, shared: 0 };
    const rankDiffs = sharedIds.map((id) => Math.abs(myMap[id] - theirMap[id]));
    const avgSimilarity = 1 - rankDiffs.reduce((a, b) => a + b, 0) / rankDiffs.length;
    const overlapRatio = sharedIds.length / Math.min(myList.length, theirList.length);
    const score = (avgSimilarity * 0.6 + Math.min(overlapRatio, 1) * 0.4) * 100;
    return { score: Math.round(score), shared: sharedIds.length };
  }
  function computeCompatibility(myMovies, myTv, theirMovies, theirTv) {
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

  // src/core/stats.mjs
  function yearOf(title) {
    return parseInt(title.year);
  }
  function decadeOf(title) {
    const year = yearOf(title);
    return isNaN(year) ? null : Math.floor(year / 10) * 10 + "s";
  }
  function counted(names) {
    const counts = /* @__PURE__ */ new Map();
    for (const name of names) counts.set(name, (counts.get(name) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }
  function computeStats(ranked, { isTV = false, watchlist = 0, nytSeen = 0 } = {}) {
    const label = isTV ? "shows" : "movies";
    const total = ranked.length;
    const genres = counted(ranked.flatMap((m) => (m.genre || "Unknown").split(",").map((g) => g.trim())));
    const decades = [...counted(ranked.map(decadeOf).filter(Boolean))].sort((a, b) => parseInt(b[0]) - parseInt(a[0]));
    const topGenre = genres.length ? genres[0][0] : "N/A";
    const insights = [];
    if (total > 0) {
      if (genres.length) insights.push({ icon: "\u{1F3AC}", text: `Your #1 genre is ${topGenre} with ${genres[0][1]} ${label}` });
      if (decades.length) {
        const top = decades.reduce((a, b) => a[1] >= b[1] ? a : b);
        insights.push({ icon: "\u{1F4C5}", text: `Most of your ${label} are from the ${top[0]}` });
      }
      if (total >= 3 && new Set(ranked.slice(0, 3).map(decadeOf).filter(Boolean)).size === 3) {
        insights.push({ icon: "\u{1F31F}", text: "Your top 3 are all from different decades!" });
      }
      const recent = ranked.filter((m) => yearOf(m) >= 2e3).length;
      insights.push({ icon: "\u{1F52E}", text: `${Math.round(recent / total * 100)}% of your list is from the 21st century` });
      if (nytSeen > 0) insights.push({ icon: "\u{1F4F0}", text: `You've ranked ${nytSeen} of NYT's 100 best ${isTV ? "TV shows" : "movies"} of the century` });
      if (genres.length >= 5) insights.push({ icon: "\u{1F3AD}", text: `You've explored ${genres.length} different genres` });
    }
    return { total, watchlist, topGenre, genres, decades, insights };
  }

  // src/core/letterboxd.mjs
  function splitCsvLine(line) {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else {
        if (ch === ",") {
          out.push(cur);
          cur = "";
        } else if (ch === '"') {
          inQuotes = true;
        } else {
          cur += ch;
        }
      }
    }
    out.push(cur);
    return out;
  }
  function ratingsFileName(names) {
    return names.find((n) => n.toLowerCase() === "ratings.csv") || names.find((n) => n.toLowerCase().endsWith("ratings.csv")) || null;
  }
  function parseLetterboxdRatings(csvText) {
    const lines = csvText.split("\n").map((l) => l.trim()).filter((l) => l);
    if (lines.length < 2) throw new Error("CSV file is empty");
    const header = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
    const nameIdx = header.indexOf("name");
    const yearIdx = header.indexOf("year");
    const ratingIdx = header.indexOf("rating");
    if (nameIdx === -1 || ratingIdx === -1) throw new Error("CSV missing Name or Rating columns");
    const entries = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i]);
      const name = (cols[nameIdx] || "").trim();
      const year = yearIdx !== -1 ? (cols[yearIdx] || "").trim() : "";
      const rating = parseFloat(cols[ratingIdx] || "0");
      if (name && !isNaN(rating) && rating > 0) entries.push({ title: name, year, lbRating: rating });
    }
    return entries.sort((a, b) => b.lbRating - a.lbRating);
  }
  function orderMatches(matches) {
    const seen2 = /* @__PURE__ */ new Set();
    return [...matches].sort((a, b) => b.lbRating !== a.lbRating ? b.lbRating - a.lbRating : (b.movie.rating || 0) - (a.movie.rating || 0)).filter((m) => !seen2.has(m.movie.id) && seen2.add(m.movie.id));
  }
  function mergeImported(ranked, matches) {
    const have = new Set(ranked.map((m) => m.id));
    const added = orderMatches(matches).filter((m) => !have.has(m.movie.id));
    const all = ranked.map((movie, i) => ({ movie, score: getScore(i, ranked.length) })).concat(added.map((m) => ({ movie: m.movie, score: m.lbRating * 2 })));
    all.sort((a, b) => b.score - a.score);
    return { list: all.map((e) => e.movie), added: added.map((m) => m.movie) };
  }

  // src/core/merge.mjs
  var keyOf = (item) => String(item.id);
  function dedupe(list) {
    const seen2 = /* @__PURE__ */ new Set();
    return (list || []).filter((item) => {
      const key = keyOf(item);
      if (seen2.has(key)) return false;
      seen2.add(key);
      return true;
    });
  }
  function movedKeys(base, list) {
    const basePos = new Map(base.map((item, i) => [keyOf(item), i]));
    const common = list.map(keyOf).filter((key) => basePos.has(key));
    const tails = [];
    const prev = new Array(common.length).fill(-1);
    common.forEach((key, i) => {
      const pos = basePos.get(key);
      let lo = 0, hi = tails.length;
      while (lo < hi) {
        const mid = lo + hi >> 1;
        if (basePos.get(common[tails[mid]]) < pos) lo = mid + 1;
        else hi = mid;
      }
      if (lo > 0) prev[i] = tails[lo - 1];
      tails[lo] = i;
    });
    const kept = /* @__PURE__ */ new Set();
    for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) kept.add(common[i]);
    return new Set(common.filter((key) => !kept.has(key)));
  }
  var FIELDS = ["title", "year", "genre", "poster", "rating"];
  function combineItem(baseItem, remoteItem, localItem) {
    if (!remoteItem) return localItem;
    if (!localItem) return remoteItem;
    const item = { ...remoteItem };
    FIELDS.forEach((field) => {
      const mine = localItem[field];
      if (mine == null) return;
      const changedHere = baseItem && mine !== baseItem[field];
      if (changedHere || field === "rating" && item.rating == null) item[field] = mine;
    });
    return item;
  }
  function mergeLists(baseList, localList, remoteList, removedIds, remoteRemovedIds) {
    const hasBase = baseList != null;
    const base = dedupe(baseList), local = dedupe(localList), remote = dedupe(remoteList);
    const baseKeys = new Set(base.map(keyOf));
    const baseByKey = new Map(base.map((item) => [keyOf(item), item]));
    const localByKey = new Map(local.map((item) => [keyOf(item), item]));
    const remoteByKey = new Map(remote.map((item) => [keyOf(item), item]));
    const removed = new Set((removedIds || []).map(String).filter((key) => !localByKey.has(key)));
    const remoteRemoved = new Set((remoteRemovedIds || []).map(String).filter((key) => !remoteByKey.has(key)));
    const movedLocal = hasBase ? movedKeys(base, local) : /* @__PURE__ */ new Set();
    const movedRemote = hasBase ? movedKeys(base, remote) : /* @__PURE__ */ new Set();
    const place = /* @__PURE__ */ new Set();
    local.forEach((item) => {
      const key = keyOf(item);
      const inRemote = remoteByKey.has(key);
      if (baseKeys.has(key)) {
        if (inRemote ? movedLocal.has(key) : !remoteRemoved.has(key)) place.add(key);
      } else if (!inRemote || hasBase) {
        place.add(key);
      }
    });
    const result = remote.filter((item) => {
      const key = keyOf(item);
      return !removed.has(key) && !place.has(key);
    }).map((item) => combineItem(baseByKey.get(keyOf(item)), item, localByKey.get(keyOf(item))));
    const inResult = new Set(result.map(keyOf));
    let anchor = null;
    local.forEach((item) => {
      const key = keyOf(item);
      if (place.has(key)) {
        const at = anchor === null ? 0 : result.findIndex((r) => keyOf(r) === anchor) + 1;
        result.splice(at, 0, combineItem(baseByKey.get(key), remoteByKey.get(key), item));
        inResult.add(key);
        anchor = key;
      } else if (inResult.has(key) && !movedRemote.has(key)) {
        anchor = key;
      }
    });
    return result;
  }
  var LISTS = ["movies", "tvShows", "watchlist", "tvWatchlist"];
  function mergeProfiles(base, local, remote, removed) {
    const cloud2 = remote || {};
    const merged = { removed: {} };
    LISTS.forEach((name) => {
      merged[name] = mergeLists(
        base && remote ? base[name] || [] : null,
        local[name],
        cloud2[name],
        removed && removed[name],
        cloud2.removed && cloud2.removed[name]
      );
    });
    [["movies", "watchlist"], ["tvShows", "tvWatchlist"]].forEach(([ranked, watch]) => {
      const rankedKeys = new Set(merged[ranked].map(keyOf));
      const cloudRanked = new Set((cloud2[ranked] || []).map(keyOf));
      const both = new Set((cloud2[watch] || []).map(keyOf).filter((key) => cloudRanked.has(key)));
      merged[watch] = merged[watch].filter((item) => !rankedKeys.has(keyOf(item)) || both.has(keyOf(item)));
    });
    LISTS.forEach((name) => {
      const present = new Set(merged[name].map(keyOf));
      const all = [...cloud2.removed && cloud2.removed[name] || [], ...removed && removed[name] || []];
      merged.removed[name] = [...new Set(all.map(String))].filter((key) => !present.has(key));
    });
    const changedHere = !remote || !!base && !!local.isPrivate !== !!base.isPrivate;
    merged.isPrivate = changedHere ? !!local.isPrivate : !!cloud2.isPrivate;
    return merged;
  }

  // src/core/watch.mjs
  function row(lists) {
    const seen2 = /* @__PURE__ */ new Set();
    return lists.flat().filter((p) => p && Number.isInteger(p.provider_id) && typeof p.provider_name === "string").sort((a, b) => (a.display_priority ?? 9999) - (b.display_priority ?? 9999) || (a.provider_name < b.provider_name ? -1 : a.provider_name > b.provider_name ? 1 : 0)).filter((p) => !seen2.has(p.provider_id) && seen2.add(p.provider_id)).map((p) => ({ id: p.provider_id, name: p.provider_name, logo: typeof p.logo_path === "string" ? p.logo_path : null }));
  }
  function watchOptions(results, region) {
    const found = results && typeof results === "object" ? results[String(region || "").toUpperCase()] : null;
    if (!found || typeof found !== "object") return null;
    const list = (key) => Array.isArray(found[key]) ? found[key] : [];
    const stream = row([list("flatrate")]);
    const taken = new Set(stream.map((p) => p.id));
    const free = row([list("free"), list("ads")]).filter((p) => !taken.has(p.id));
    free.forEach((p) => taken.add(p.id));
    const buy = row([list("rent"), list("buy")]).filter((p) => !taken.has(p.id));
    if (!stream.length && !free.length && !buy.length) return null;
    const link = typeof found.link === "string" && found.link.startsWith("https://") ? found.link : null;
    return { link, stream, free, buy };
  }
  function watchRegion(locale) {
    const match = /[-_]([A-Za-z]{2})(?:$|[-_])/.exec(String(locale || ""));
    return match ? match[1].toUpperCase() : "US";
  }

  // src/core/genres.mjs
  function titleGenres(title, known) {
    if (Array.isArray(known) && known.length) return known;
    return String(title && title.genre || "").split(",").map((s) => s.trim()).filter(Boolean);
  }
  function countGenres(list, known) {
    const counts = /* @__PURE__ */ new Map();
    for (const title of list) {
      for (const name of new Set(titleGenres(title, known(title.id)))) counts.set(name, (counts.get(name) || 0) + 1);
    }
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
  function parseGenres(json, names) {
    if (!json || typeof json !== "object" || typeof json.id !== "number") return null;
    const seen2 = /* @__PURE__ */ new Set();
    return (Array.isArray(json.genres) ? json.genres : []).filter((g) => g && typeof g.id === "number" && typeof g.name === "string").map((g) => names[g.id] || g.name).filter((name) => !seen2.has(name) && seen2.add(name));
  }
  function wholeListMove(source, destination, shown) {
    if (!shown.length || !source.length || !source.every((i) => Number.isInteger(i) && i >= 0 && i < shown.length)) return null;
    if (!Number.isInteger(destination) || destination < 0 || destination > shown.length) return null;
    const sorted = [...new Set(source)].sort((a, b) => a - b);
    const target = destination - sorted.filter((i) => i < destination).length;
    if (sorted.every((i, n) => i === target + n)) return null;
    return { source: sorted.map((i) => shown[i]), destination: destination < shown.length ? shown[destination] : shown[shown.length - 1] + 1 };
  }

  // src/core/sync.mjs
  var LISTS2 = ["movies", "tvShows", "watchlist", "tvWatchlist"];
  var COUNTS = { movies: "movieCount", tvShows: "tvShowCount", watchlist: "watchlistCount", tvWatchlist: "tvWatchlistCount" };
  var KEY = "movi-sync";
  var BULK = 5;
  var MAX_REMOVED = 1e3;
  var emptyLibrary = () => ({ movies: [], tvShows: [], watchlist: [], tvWatchlist: [], isPrivate: false });
  var noRemovals = () => ({ movies: [], tvShows: [], watchlist: [], tvWatchlist: [] });
  var storedTitle = (m) => ({
    id: m.id,
    title: m.title ?? "",
    year: m.year ?? "",
    genre: m.genre ?? "",
    poster: m.poster ?? null,
    rating: m.rating || null
  });
  function toLibrary(source) {
    const library = { isPrivate: !!source.isPrivate };
    LISTS2.forEach((name) => {
      library[name] = (source[name] || []).map(storedTitle);
    });
    return library;
  }
  var sameList = (a, b) => JSON.stringify(a.map(storedTitle)) === JSON.stringify(b.map(storedTitle));
  var isEmpty = (library) => LISTS2.every((name) => library[name].length === 0);
  function rebaseList(seen2, current, next, removed) {
    return current === seen2 ? next : mergeLists(seen2, current, next, removed, notIn(seen2, next));
  }
  function rebaseLibrary(seen2, current, next, removed) {
    const out = { isPrivate: current.isPrivate !== seen2.isPrivate ? current.isPrivate : next.isPrivate };
    LISTS2.forEach((name) => {
      out[name] = rebaseList(seen2[name], current[name], next[name], removed[name]);
    });
    return out;
  }
  var noEdits = () => ({ added: { movies: [], tvShows: [] }, top10: { movies: false, tvShows: false } });
  var top10 = (list) => list.slice(0, 10).map((m) => m.id).join();
  function noteEdits(edits, before, after) {
    ["movies", "tvShows"].forEach((name) => {
      if (before[name] === after[name]) return;
      const had = new Set(before[name].map((m) => String(m.id))), has = new Set(after[name].map((m) => String(m.id)));
      edits.added[name] = [...edits.added[name].filter((id) => has.has(id)), ...[...has].filter((id) => !had.has(id) && !edits.added[name].includes(id))];
      if (before[name].length >= 10 && top10(before[name]) !== top10(after[name])) edits.top10[name] = true;
    });
  }
  function joinEdits(a, b) {
    const out = noEdits();
    ["movies", "tvShows"].forEach((name) => {
      out.added[name] = [.../* @__PURE__ */ new Set([...a.added[name], ...b.added[name]])];
      out.top10[name] = a.top10[name] || b.top10[name];
    });
    return out;
  }
  var anyEdits = (e) => ["movies", "tvShows"].some((name) => e.added[name].length || e.top10[name]);
  function notIn(before, after) {
    const kept = new Set(after.map((m) => String(m.id)));
    return before.map((m) => String(m.id)).filter((id) => !kept.has(id));
  }
  var browserTimers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) };
  function createSync({ backend, storage, library, onLibrary, onSaved, onStatus, delay = 1500, retry = (n) => Math.min(6e4, 2e3 * 2 ** n), timers = browserTimers }) {
    let local = library;
    let saved = { owner: null, base: null, removed: noRemovals(), backupDay: null };
    let uid = null, ready = false, saving = false, savedRev = 0;
    let edits = noEdits(), quiet = false;
    let held;
    let timer = null, rewatch = null, failures = 0, stopWatch = null, generation = 0;
    try {
      const stored = JSON.parse(storage.get(KEY));
      if (stored && typeof stored === "object") {
        saved = { ...saved, ...stored, removed: { ...noRemovals(), ...stored.removed } };
        if (saved.base) saved.base = toLibrary(saved.base);
      }
    } catch {
    }
    const persist = () => {
      try {
        storage.set(KEY, JSON.stringify(saved));
      } catch {
      }
    };
    const status = (state, error) => onStatus && onStatus(state, error);
    function setLocal(next) {
      if (LISTS2.every((name) => sameList(local[name], next[name])) && local.isPrivate === next.isPrivate) return;
      const seen2 = local;
      local = { isPrivate: next.isPrivate };
      LISTS2.forEach((name) => {
        local[name] = sameList(seen2[name], next[name]) ? seen2[name] : next[name];
      });
      onLibrary(local, seen2);
    }
    function schedule(ms) {
      if (!uid || !ready) return;
      if (timer) timers.clear(timer);
      timer = timers.set(() => {
        timer = null;
        save();
      }, ms);
    }
    function absorb(profile) {
      if (profile && (profile.rev || 0) < savedRev) return;
      ready = true;
      if (!profile) {
        savedRev = 0;
        if (!isEmpty(local)) schedule(delay);
        else status("synced");
        return;
      }
      const merged = mergeProfiles(saved.base, local, profile, saved.removed);
      saved.base = toLibrary(profile);
      setLocal(toLibrary(merged));
      persist();
      if (differs(merged, profile)) schedule(delay);
      else status("synced");
    }
    function differs(merged, profile) {
      if (!!merged.isPrivate !== !!profile.isPrivate) return true;
      if (LISTS2.some((name) => !sameList(merged[name], profile[name] || []))) return true;
      return LISTS2.some((name) => {
        const recorded = new Set(((profile.removed || {})[name] || []).map(String));
        return saved.removed[name].some((id) => merged.removed[name].includes(String(id)) && !recorded.has(String(id)));
      });
    }
    async function save() {
      if (!uid || !ready || saving) return;
      saving = true;
      const mine = generation, owner = uid;
      const sent = local, base = saved.base, removed = saved.removed, sentEdits = edits;
      edits = noEdits();
      let merged, rev, created, wrote;
      status("saving");
      try {
        await backend.transact(owner, (profile) => {
          merged = mergeProfiles(base, sent, profile, removed);
          created = !profile;
          wrote = !profile || differs(merged, profile);
          rev = (profile && profile.rev || 0) + (wrote ? 1 : 0);
          if (!wrote) return null;
          const fields = { isPrivate: merged.isPrivate, rev, removed: {} };
          LISTS2.forEach((name) => {
            fields[name] = merged[name].map(storedTitle);
            fields[COUNTS[name]] = merged[name].length;
            fields.removed[name] = merged.removed[name].slice(-MAX_REMOVED);
          });
          return fields;
        });
        if (mine !== generation) return;
        failures = 0;
        savedRev = rev;
        const later = noRemovals();
        LISTS2.forEach((name) => {
          later[name] = saved.removed[name].filter((id) => !removed[name].includes(id));
        });
        const now = local;
        const next = toLibrary(merged);
        saved.removed = later;
        saved.base = next;
        setLocal(now === sent ? next : rebaseLibrary(sent, now, next, later));
        persist();
        if (onSaved && (created || anyEdits(sentEdits))) onSaved({ edits: sentEdits, library: next, created });
        status("synced");
        if (now !== sent || LISTS2.some((name) => later[name].length)) schedule(delay);
      } catch (error) {
        if (mine !== generation) return;
        edits = joinEdits(sentEdits, edits);
        if (failures > 0) status("waiting", error);
        schedule(retry(failures++));
      } finally {
        if (mine === generation) {
          saving = false;
          const waiting = held;
          held = void 0;
          if (waiting !== void 0) absorb(waiting);
        }
      }
    }
    function watch(owner, attempt) {
      const mine = generation;
      stopWatch = backend.watch(owner, (profile) => {
        if (mine !== generation) return;
        attempt = 0;
        const day = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
        if (profile && saved.backupDay !== day) {
          Promise.resolve(backend.backup(owner, profile, day)).then(() => {
            if (mine === generation) {
              saved.backupDay = day;
              persist();
            }
          }, () => {
          });
        }
        if (saving) held = profile;
        else absorb(profile);
      }, (error) => {
        if (mine !== generation) return;
        status("waiting", error);
        rewatch = timers.set(() => {
          if (mine === generation) watch(owner, attempt + 1);
        }, retry(attempt));
      });
    }
    function putAwayFor(owner) {
      try {
        const theirs = JSON.parse(storage.get(KEY + "-" + owner));
        return theirs && typeof theirs === "object" && theirs.saved ? theirs : null;
      } catch {
        return null;
      }
    }
    function takeBack(theirs, owner) {
      saved = { base: null, backupDay: null, ...theirs.saved, owner, removed: { ...noRemovals(), ...theirs.saved.removed } };
      if (saved.base) saved.base = toLibrary(saved.base);
    }
    function stop() {
      generation++;
      if (timer) timers.clear(timer);
      if (rewatch) timers.clear(rewatch);
      if (stopWatch) stopWatch();
      timer = rewatch = stopWatch = null;
      uid = null;
      ready = saving = false;
      held = void 0;
      failures = 0;
      savedRev = 0;
    }
    return {
      // The lists as the user sees them, after any edit.
      update(next) {
        if (LISTS2.every((name) => local[name] === next[name]) && local.isPrivate === next.isPrivate) return;
        if (!quiet) noteEdits(edits, local, next);
        quiet = false;
        local = { isPrivate: !!next.isPrivate };
        LISTS2.forEach((name) => {
          local[name] = next[name];
        });
        schedule(delay);
      },
      // The next edit isn't news, e.g. restoring a backup.
      quietly() {
        quiet = true;
      },
      // Call for every title the user takes off a list. Nothing else removes one.
      removed(name, ids) {
        const add = ids.map(String).filter((id) => !saved.removed[name].includes(id));
        if (!add.length) return;
        if (uid && add.length >= BULK) {
          const copy = { ...toLibrary(local) };
          LISTS2.forEach((list) => {
            copy[COUNTS[list]] = copy[list].length;
          });
          Promise.resolve(backend.backup(uid, copy, (/* @__PURE__ */ new Date()).toISOString().slice(0, 19).replace(/:/g, "-"))).catch(() => {
          });
        }
        saved.removed = { ...saved.removed, [name]: [...saved.removed[name], ...add] };
        persist();
      },
      removedIds: () => saved.removed,
      signIn(nextUid) {
        if (uid === nextUid) return;
        stop();
        if (saved.owner && saved.owner !== nextUid) {
          try {
            storage.set(KEY + "-" + saved.owner, JSON.stringify({ saved, local }));
          } catch (error) {
            status("blocked", error);
            return;
          }
          const theirs = putAwayFor(nextUid);
          saved = { owner: nextUid, base: null, removed: noRemovals(), backupDay: null };
          if (theirs) takeBack(theirs, nextUid);
          const seen2 = local;
          edits = noEdits();
          local = theirs && theirs.local ? toLibrary(theirs.local) : emptyLibrary();
          onLibrary(local, seen2, true);
        } else if (!saved.owner) {
          const theirs = putAwayFor(nextUid);
          if (theirs) {
            takeBack(theirs, nextUid);
            const seen2 = local, kept = toLibrary(theirs.local || emptyLibrary());
            local = isEmpty(seen2) ? kept : toLibrary(mergeProfiles(null, seen2, kept, noRemovals()));
            onLibrary(local, seen2, true);
          } else {
            saved.removed = noRemovals();
          }
        }
        saved.owner = nextUid;
        persist();
        uid = nextUid;
        status("loading");
        watch(nextUid, 0);
      },
      signOut: stop,
      // Signing out on purpose: this account's lists, unsaved edits and all, are put
      // away until it signs in here again, and the page starts empty. Lists that
      // belong to nobody stay. Returns false, changing nothing, if they can't be put
      // away (storage full or blocked).
      putAway() {
        stop();
        if (!saved.owner) return true;
        try {
          storage.set(KEY + "-" + saved.owner, JSON.stringify({ saved, local }));
        } catch (error) {
          status("blocked", error);
          return false;
        }
        saved = { owner: null, base: null, removed: noRemovals(), backupDay: null };
        edits = noEdits();
        const seen2 = local;
        local = emptyLibrary();
        persist();
        onLibrary(local, seen2, true);
        return true;
      },
      // For an account that has been deleted: its lists go from this device. Lists
      // belonging to any other account, or to nobody, are left alone.
      forget(goneUid) {
        if (uid === goneUid) stop();
        const key = KEY + "-" + goneUid;
        try {
          if (storage.remove) storage.remove(key);
          else storage.set(key, "null");
        } catch {
        }
        if (saved.owner !== goneUid) return false;
        saved = { owner: null, base: null, removed: noRemovals(), backupDay: null };
        edits = noEdits();
        const seen2 = local;
        local = emptyLibrary();
        persist();
        onLibrary(local, seen2, true);
        return true;
      },
      library: () => local,
      pending: () => !!timer || saving,
      // Save what is waiting now, e.g. when back online or leaving the page.
      flush() {
        if (!timer) return Promise.resolve();
        timers.clear(timer);
        timer = null;
        return save();
      },
      _state: () => ({ local, saved, ready, saving, pending: !!timer })
    };
  }

  // src/core/people.mjs
  var USERNAME = /^[a-z0-9_]{3,20}$/;
  var RESERVED = /* @__PURE__ */ new Set(["admin", "administrator", "movi", "movirank", "support", "help", "about", "privacy", "terms", "settings", "login", "signin", "signup", "signout", "me", "you", "everyone", "official", "staff", "team", "moderator", "mod", "root", "system", "null", "undefined", "anonymous", "user", "users", "movie", "movies", "tv", "feed", "search", "invite"]);
  var ANYWHERE = ["fuck", "nigger", "nigga", "faggot", "bitch", "whore", "pornhub", "cocksuck"];
  var ALONE = ["shit", "cunt", "slut", "rapist", "nazi", "hitler", "kkk"];
  var plainText = (text) => String(text).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/0/g, "o").replace(/[1!|]/g, "i").replace(/3/g, "e").replace(/[4@]/g, "a").replace(/[5$]/g, "s").replace(/7/g, "t");
  function hasBlockedWord(text) {
    const plain = plainText(text);
    const letters = plain.replace(/[^a-z]/g, "");
    const words = plain.split(/[^a-z]+/);
    return ANYWHERE.some((w) => letters.includes(w)) || ALONE.some((w) => letters === w || words.includes(w) || words.includes(w + "s"));
  }
  function usernameProblem(name) {
    if (name.length < 3) return "Use at least 3 characters.";
    if (name.length > 20) return "Use 20 characters or fewer.";
    if (!USERNAME.test(name)) return "Use only lowercase letters, numbers and underscores.";
    if (RESERVED.has(name)) return "That username isn't available.";
    if (hasBlockedWord(name)) return "That username isn't allowed.";
    return null;
  }
  function displayNameProblem(name) {
    const text = String(name).trim();
    if (!text) return "Enter a name.";
    if (text.length > 50) return "Use 50 characters or fewer.";
    if (hasBlockedWord(text)) return "That name isn't allowed.";
    return null;
  }
  var cleanUsername = (text) => String(text).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/^@/, "").replace(/[\s.-]+/g, "_").replace(/[^a-z0-9_]/g, "").slice(0, 20);
  function suggestUsernames(displayName, taken = /* @__PURE__ */ new Set(), count = 3) {
    const words = cleanUsername(displayName).split("_").filter(Boolean);
    const joined = words.join("");
    const bases = [joined, words.join("_"), words[0] || "", words.length > 1 ? words[0] + words[words.length - 1][0] : ""].map((b) => b.slice(0, 20));
    const out = [];
    const offer = (name) => {
      if (!usernameProblem(name) && !taken.has(name) && !out.includes(name)) out.push(name);
    };
    bases.forEach(offer);
    const stem = (bases.find((b) => b.length >= 2 && !hasBlockedWord(b)) || "moviefan").slice(0, 16);
    for (let n = 2; out.length < count && n < 5e3; n++) offer(stem + n);
    return out.slice(0, count);
  }
  var TOP = 40;
  function topIds(library) {
    const pick = (list, mark) => (list || []).filter((m) => typeof m.id === "number").slice(0, TOP).map((m) => mark + m.id);
    return [...pick(library.movies, "m"), ...pick(library.tvShows, "t")];
  }
  function cardFields(library, isPrivate) {
    return {
      isPrivate: !!isPrivate,
      movieCount: (library.movies || []).length,
      tvShowCount: (library.tvShows || []).length,
      top: isPrivate ? [] : topIds(library)
    };
  }
  function friendsOfFriends(connections, me, following, hidden = /* @__PURE__ */ new Set()) {
    const via = /* @__PURE__ */ new Map();
    connections.forEach(({ follower, followee }) => {
      if (followee === me || following.has(followee) || hidden.has(followee)) return;
      if (!via.has(followee)) via.set(followee, /* @__PURE__ */ new Set());
      via.get(followee).add(follower);
    });
    return [...via].map(([uid, who]) => ({ uid, via: [...who] })).sort((a, b) => b.via.length - a.via.length || a.uid.localeCompare(b.uid));
  }
  function similarTaste(myTop, cards, me, following, hidden = /* @__PURE__ */ new Set()) {
    const mine = new Map(myTop.map((id, i) => [id, i]));
    return cards.filter((c) => c.uid !== me && !following.has(c.uid) && !hidden.has(c.uid) && !c.isPrivate).map((card) => {
      let shared = 0, closeness = 0;
      (card.top || []).forEach((id, i) => {
        if (!mine.has(id)) return;
        shared++;
        closeness += 1 - Math.min(1, Math.abs(mine.get(id) - i) / TOP);
      });
      return { uid: card.uid, shared, score: shared + closeness };
    }).filter((s) => s.shared > 0).sort((a, b) => b.score - a.score || a.uid.localeCompare(b.uid));
  }
  function followBack(followers, me, following, hidden = /* @__PURE__ */ new Set()) {
    return [...followers].filter(([uid]) => uid !== me && !following.has(uid) && !hidden.has(uid)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([uid]) => uid);
  }
  function similarFollows(connections, me, following, hidden = /* @__PURE__ */ new Set(), least = 2) {
    const via = /* @__PURE__ */ new Map();
    connections.forEach(({ follower, followee }) => {
      if (follower === me || following.has(follower) || hidden.has(follower)) return;
      if (!via.has(follower)) via.set(follower, /* @__PURE__ */ new Set());
      via.get(follower).add(followee);
    });
    return [...via].map(([uid, who]) => ({ uid, via: [...who] })).filter((s) => s.via.length >= least).sort((a, b) => b.via.length - a.via.length || a.uid.localeCompare(b.uid));
  }
  var DAY = 24 * 60 * 60 * 1e3;
  function newcomers(cards, me, following, hidden = /* @__PURE__ */ new Set(), now = Date.now(), days = 30) {
    return cards.filter((c) => !c.isPrivate && c.joined && now - c.joined <= days * DAY && c.uid !== me && !following.has(c.uid) && !hidden.has(c.uid)).sort((a, b) => b.joined - a.joined || a.uid.localeCompare(b.uid)).map((c) => c.uid);
  }
  var KEY2 = 15;
  var KEYS = 100;
  function searchWords(text) {
    return Array.from(String(text || "")).map((c) => c.toLowerCase()).join("").replace(/ς/g, "\u03C3").normalize("NFKD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  }
  function nameKeys(displayName, username) {
    const keys = /* @__PURE__ */ new Set();
    [...searchWords(displayName), ...searchWords(username)].forEach((word) => {
      const letters = Array.from(word);
      for (let n = 2; n <= Math.min(letters.length, KEY2); n++) keys.add(letters.slice(0, n).join(""));
    });
    return [...keys].slice(0, KEYS);
  }
  function searchKey(text) {
    const words = searchWords(text).map((w) => Array.from(w)).filter((w) => w.length >= 2);
    if (!words.length) return null;
    return words.reduce((a, b) => b.length > a.length ? b : a).slice(0, KEY2).join("");
  }
  function matchesSearch(text, card) {
    const typed = searchWords(text);
    const words = [...searchWords(card.displayName), ...searchWords(card.username)];
    return typed.length > 0 && typed.every((t) => words.some((w) => w.startsWith(t)));
  }
  var chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

  // src/cloud.mjs
  var KEEP_BACKUPS = 30;
  function createCloud({ db: db2, firebase: firebase2, identity, documents, token, hasCard = () => false }) {
    const profile = (uid) => db2.collection("profiles").doc(uid);
    const backups = (uid) => profile(uid).collection("backups");
    async function backupIds(uid) {
      const name = [{ fieldPath: "__name__" }];
      const response = await fetch(`${documents}/profiles/${encodeURIComponent(uid)}:runQuery`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + await token(uid) },
        body: JSON.stringify({ structuredQuery: {
          select: { fields: name },
          from: [{ collectionId: "backups" }],
          orderBy: [{ field: name[0], direction: "ASCENDING" }]
        } })
      });
      if (!response.ok) throw new Error("Couldn't list backups: " + response.status);
      const rows = await response.json();
      if (rows.some((row2) => row2.error)) throw new Error("Couldn't list backups");
      return rows.filter((row2) => row2.document).map((row2) => row2.document.name.split("/").pop());
    }
    return {
      watch(uid, onProfile, onError) {
        return profile(uid).onSnapshot({ includeMetadataChanges: true }, (snap) => {
          if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
          onProfile(snap.exists ? snap.data() : null);
        }, onError);
      },
      async transact(uid, update) {
        const run = (withCard) => db2.runTransaction(async (tx) => {
          const snap = await tx.get(profile(uid));
          const card = withCard ? await tx.get(db2.collection("users").doc(uid)) : null;
          const fields = update(snap.exists ? snap.data() : null);
          if (!fields) return;
          tx.set(profile(uid), {
            ...identity(),
            ...fields,
            updatedAt: firebase2.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
          if (card && card.exists) {
            const { displayName, username } = card.data();
            tx.set(card.ref, { ...cardFields(fields, fields.isPrivate), nameKeys: nameKeys(displayName, username), photoURL: identity().photoURL }, { merge: true });
          }
        });
        if (!hasCard(uid)) return run(false);
        try {
          await run(true);
        } catch (e) {
          if (e.code !== "permission-denied") throw e;
          await run(false);
        }
      },
      // Labels are dates, or dates with a time, so they sort oldest first. The
      // rules refuse to overwrite a copy, so the first with a label stands.
      async backup(uid, data, label) {
        const existing = await backups(uid).doc(label).get({ source: "server" });
        if (!existing.exists) {
          await backups(uid).doc(label).set({ ...data, savedAt: firebase2.firestore.FieldValue.serverTimestamp() });
        }
        const old = (await backupIds(uid)).sort().slice(0, -KEEP_BACKUPS);
        await Promise.all(old.map((id) => backups(uid).doc(id).delete()));
      },
      async listBackups(uid) {
        const all = await backups(uid).get({ source: "server" });
        return all.docs.map((d) => ({ label: d.id, data: d.data() })).sort((a, b) => b.label.localeCompare(a.label));
      }
    };
  }

  // src/core/reviews.mjs
  var REVIEW_LIMIT = 500;
  var reviewId = (uid, titleId, isTV) => `${uid}_review_${isTV ? "t" : "m"}${titleId}`;
  function cleanReview(text) {
    return String(text || "").replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/[ \t]+$/, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  var reviewLength = (text) => [...cleanReview(text)].length;
  var SLURS = ["nigger", "nigga", "faggot", "kike", "wetback", "tranny", "trannie", "raghead"];
  function hasSlur(text) {
    const words = plainText(text).split(/[^a-z]+/).filter(Boolean);
    if (words.some((w) => SLURS.includes(w) || w.endsWith("s") && SLURS.includes(w.slice(0, -1)))) return true;
    let run = "";
    for (const w of [...words, "end"]) {
      if (w.length === 1) {
        run += w;
        continue;
      }
      if (SLURS.some((s) => run.includes(s))) return true;
      run = "";
    }
    return false;
  }
  function reviewProblem(text) {
    const n = reviewLength(text);
    if (n === 0) return "Write something first.";
    if (n > REVIEW_LIMIT) return `Keep it to ${REVIEW_LIMIT} characters. This is ${n}.`;
    if (hasSlur(text)) return "Reviews can't include slurs.";
    return null;
  }
  function titleReviews(reviews, me, following = /* @__PURE__ */ new Set(), blocked = /* @__PURE__ */ new Set()) {
    const seen2 = /* @__PURE__ */ new Set();
    const group = (r) => r.uid === me ? 0 : following.has(r.uid) ? 1 : 2;
    return reviews.filter((r) => !blocked.has(r.uid) && !seen2.has(r._id) && seen2.add(r._id)).sort((a, b) => group(a) - group(b) || b.at - a.at || (a._id < b._id ? -1 : a._id > b._id ? 1 : 0));
  }
  function reviewRankChanges(reviews, movies, tvShows) {
    const places2 = (list) => {
      const found = /* @__PURE__ */ new Map();
      (list || []).forEach((m, i) => {
        if (!found.has(String(m.id))) found.set(String(m.id), i + 1);
      });
      return found;
    };
    const lists = { movie: places2(movies), tv: places2(tvShows) };
    const changes = [];
    for (const r of reviews) {
      const now = lists[r.isTV ? "tv" : "movie"].get(String(r.movieId)) ?? null;
      const had = Number.isInteger(r.rank) ? r.rank : null;
      if (now !== had) changes.push({ id: r._id, rank: now });
    }
    return changes;
  }

  // src/social.mjs
  var IN = 30;
  var PAGE = 200;
  function createSocial({ db: db2, firebase: firebase2 }) {
    const now = () => firebase2.firestore.FieldValue.serverTimestamp();
    const users = db2.collection("users"), usernames = db2.collection("usernames"), follows = db2.collection("follows");
    const blocks = db2.collection("blocks"), activity = db2.collection("activity"), profiles = db2.collection("profiles");
    const cards = /* @__PURE__ */ new Map();
    const FRESH = 5 * 60 * 1e3;
    const keep = (snap) => {
      const card = snap.exists ? { uid: snap.id, ...snap.data() } : null;
      cards.set(snap.id, { card, at: Date.now() });
      return card;
    };
    async function getCards(uids, { fresh = false } = {}) {
      const want = [...new Set(uids)].filter((uid) => fresh || !cards.has(uid) || Date.now() - cards.get(uid).at > FRESH);
      await Promise.all(chunks(want, IN).map(async (part) => {
        const snap = await users.where(firebase2.firestore.FieldPath.documentId(), "in", part).get();
        part.forEach((uid) => cards.set(uid, { card: null, at: Date.now() }));
        snap.docs.forEach(keep);
      }));
      return new Map(uids.map((uid) => [uid, (cards.get(uid) || {}).card]).filter(([, card]) => card));
    }
    async function claimUsername(user, name, { displayName, library, isPrivate }) {
      let created = false;
      await db2.runTransaction(async (tx) => {
        const cardRef = users.doc(user.uid), profileRef = profiles.doc(user.uid);
        const [taken, card, profile] = [await tx.get(usernames.doc(name)), await tx.get(cardRef), await tx.get(profileRef)];
        if (taken.exists && taken.data().uid !== user.uid) throw Object.assign(new Error("taken"), { code: "taken" });
        created = !profile.exists;
        const old = card.exists ? card.data().username : null;
        const hidden = profile.exists ? !!profile.data().isPrivate : !!isPrivate;
        const shown = (displayName || card.exists && card.data().displayName || user.displayName || name).trim().slice(0, 50);
        if (!profile.exists) {
          tx.set(profileRef, {
            displayName: shown,
            photoURL: user.photoURL || null,
            isPrivate: hidden,
            rev: 1,
            removed: {},
            updatedAt: now(),
            movies: [],
            tvShows: [],
            watchlist: [],
            tvWatchlist: [],
            movieCount: 0,
            tvShowCount: 0,
            watchlistCount: 0,
            tvWatchlistCount: 0
          });
        }
        if (!taken.exists) tx.set(usernames.doc(name), { uid: user.uid });
        tx.set(cardRef, {
          username: name,
          displayName: shown,
          nameLower: shown.toLowerCase(),
          nameKeys: nameKeys(shown, name),
          photoURL: user.photoURL || null,
          ...cardFields(profile.exists ? profile.data() : library || {}, hidden),
          createdAt: card.exists && card.data().createdAt ? card.data().createdAt : now()
        });
        if (old && old !== name) tx.delete(usernames.doc(old));
      });
      cards.delete(user.uid);
      return { card: (await getCards([user.uid])).get(user.uid), created };
    }
    async function refreshCard(card, library, isPrivate) {
      const next = { ...cardFields(library, isPrivate), nameKeys: nameKeys(card.displayName, card.username) };
      const same = card.isPrivate === next.isPrivate && card.movieCount === next.movieCount && card.tvShowCount === next.tvShowCount && JSON.stringify(card.top || []) === JSON.stringify(next.top) && JSON.stringify(card.nameKeys || []) === JSON.stringify(next.nameKeys);
      if (same) return false;
      await users.doc(card.uid).update(next);
      cards.delete(card.uid);
      return true;
    }
    async function usernameFree(name, uid) {
      const snap = await usernames.doc(name).get();
      return !snap.exists || snap.data().uid === uid;
    }
    async function uidFor(name) {
      if (!USERNAME.test(name)) return null;
      const snap = await usernames.doc(name).get();
      return snap.exists ? snap.data().uid : null;
    }
    async function setDisplayName(uid, name, username) {
      const shown = name.trim();
      await users.doc(uid).update({ displayName: shown, nameLower: shown.toLowerCase(), nameKeys: nameKeys(shown, username) });
      cards.delete(uid);
    }
    function watchConnections(uid, onChange, onError) {
      const state = { following: /* @__PURE__ */ new Map(), requested: /* @__PURE__ */ new Map(), followers: /* @__PURE__ */ new Map(), requests: /* @__PURE__ */ new Map(), blocked: /* @__PURE__ */ new Set() };
      const seen2 = { out: false, in: false, blocks: false };
      const tell = () => onChange({ ...state, ready: seen2.out && seen2.in && seen2.blocks });
      const split = (snap, other, active, pending) => {
        state[active] = /* @__PURE__ */ new Map();
        state[pending] = /* @__PURE__ */ new Map();
        snap.docs.forEach((d) => {
          const f = d.data({ serverTimestamps: "estimate" });
          state[f.status === "active" ? active : pending].set(f[other], f.createdAt && f.createdAt.toMillis ? f.createdAt.toMillis() : 0);
        });
      };
      const stops = [
        follows.where("follower", "==", uid).onSnapshot((s) => {
          split(s, "followee", "following", "requested");
          seen2.out = true;
          tell();
        }, onError),
        follows.where("followee", "==", uid).onSnapshot((s) => {
          split(s, "follower", "followers", "requests");
          seen2.in = true;
          tell();
        }, onError),
        blocks.where("blocker", "==", uid).onSnapshot((s) => {
          state.blocked = new Set(s.docs.map((d) => d.data().blocked));
          seen2.blocks = true;
          tell();
        }, onError)
      ];
      return () => stops.forEach((stop) => stop());
    }
    async function follow(me, uid) {
      const card = (await getCards([uid], { fresh: true })).get(uid);
      const write = (status) => follows.doc(me + "_" + uid).set({ follower: me, followee: uid, status, createdAt: now() });
      const first = card && card.isPrivate ? "pending" : "active";
      try {
        await write(first);
        return first;
      } catch (e) {
        if (e.code !== "permission-denied") throw e;
        const second = first === "active" ? "pending" : "active";
        await write(second);
        return second;
      }
    }
    const unfollow = (me, uid) => follows.doc(me + "_" + uid).delete();
    const removeFollower = (me, uid) => follows.doc(uid + "_" + me).delete();
    const approve = (me, uid) => follows.doc(uid + "_" + me).update({ status: "active" });
    async function approveAll(me, uids) {
      for (const part of chunks(uids, 400)) {
        const batch = db2.batch();
        part.forEach((uid) => batch.update(follows.doc(uid + "_" + me), { status: "active" }));
        await batch.commit();
      }
    }
    async function block(me, uid, connections) {
      const batch = db2.batch();
      batch.set(blocks.doc(me + "_" + uid), { blocker: me, blocked: uid, createdAt: now() });
      if (connections.following.has(uid) || connections.requested.has(uid)) batch.delete(follows.doc(me + "_" + uid));
      if (connections.followers.has(uid) || connections.requests.has(uid)) batch.delete(follows.doc(uid + "_" + me));
      await batch.commit();
      try {
        const group = db2.collectionGroup("likes");
        const found = await Promise.all([group.where("owner", "==", me).where("liker", "==", uid).get(), group.where("liker", "==", me).where("owner", "==", uid).get()]);
        for (const part of chunks(found.flatMap((s) => s.docs), 400)) {
          const clear = db2.batch();
          part.forEach((d) => clear.delete(d.ref));
          await clear.commit();
        }
      } catch (e) {
        console.error("Couldn't clear likes after blocking:", e);
      }
    }
    const unblock = (me, uid) => blocks.doc(me + "_" + uid).delete();
    const report = (me, uid, reason, details, post) => db2.collection("reports").add({
      reporter: me,
      reported: uid,
      reason,
      details: (details || "").slice(0, 500),
      createdAt: now(),
      ...post ? { post } : {}
    });
    async function people(uid, side) {
      try {
        const snap = await follows.where(side, "==", uid).where("status", "==", "active").limit(PAGE).get();
        const other = side === "followee" ? "follower" : "followee";
        return snap.docs.map((d) => d.data()[other]);
      } catch (e) {
        if (e.code === "permission-denied") return null;
        throw e;
      }
    }
    async function feed(uids, limit = 30) {
      const read = async (query) => {
        try {
          return (await query.orderBy("timestamp", "desc").limit(limit).get()).docs.map((d) => ({ ...d.data(), _id: d.id }));
        } catch (e) {
          console.error("Part of the feed couldn't load:", e);
          return [];
        }
      };
      const [known, ...open] = await Promise.all([
        getCards(uids),
        ...chunks(uids, IN).map((part) => read(activity.where("uid", "in", part).where("visibility", "==", "public")))
      ]);
      const closed = uids.filter((uid) => known.get(uid) && known.get(uid).isPrivate);
      const shut = await Promise.all(closed.map((uid) => read(activity.where("uid", "==", uid))));
      const time = (e) => e.timestamp && e.timestamp.toMillis ? e.timestamp.toMillis() : 0;
      const byId = new Map([...open, ...shut].flat().map((e) => [e._id, e]));
      return [...byId.values()].sort((a, b) => time(b) - time(a)).slice(0, limit);
    }
    const likesOn = (id) => activity.doc(id).collection("likes");
    const likedAt = (d) => {
      const t = d.data({ serverTimestamps: "estimate" }).createdAt;
      return t && t.toMillis ? t.toMillis() : 0;
    };
    async function likes(postIds) {
      return new Map(await Promise.all(postIds.map((id) => likesOn(id).get().then(
        (s) => [id, s.docs.map((d) => ({ liker: d.id, at: likedAt(d) }))],
        (e) => {
          console.error("Likes couldn't load:", e);
          return [id, []];
        }
      ))));
    }
    const like = (me, post) => likesOn(post._id).doc(me).set({ liker: me, owner: post.uid, createdAt: now() });
    const unlike = (me, post) => likesOn(post._id).doc(me).delete();
    async function likesOnMine(me, limit = 50) {
      const snap = await db2.collectionGroup("likes").where("owner", "==", me).orderBy("createdAt", "desc").limit(limit).get();
      const postOf = (d) => d.ref.parent.parent.id;
      const ids = [...new Set(snap.docs.map(postOf))];
      const posts = new Map(await Promise.all(ids.map((id) => activity.doc(id).get().then((s) => [id, s.exists ? { ...s.data(), _id: id } : null], () => [id, null]))));
      return snap.docs.map((d) => ({ liker: d.data().liker, post: posts.get(postOf(d)), at: likedAt(d) })).filter((l) => l.post);
    }
    const withTime = (d) => {
      const data = d.data({ serverTimestamps: "estimate" });
      return { ...data, _id: d.id, at: data.timestamp && data.timestamp.toMillis ? data.timestamp.toMillis() : 0 };
    };
    async function reviewsOf(titleId, isTV, me, following = []) {
      const of = activity.where("type", "==", "review").where("movie.id", "==", titleId).where("isTV", "==", !!isTV);
      const ask = (q) => q.get().then((s) => s.docs.map(withTime), (e) => {
        console.error("Reviews couldn't load:", e);
        return [];
      });
      const known = following.length ? await getCards(following) : /* @__PURE__ */ new Map();
      const closed = following.filter((uid) => known.get(uid) && known.get(uid).isPrivate);
      const parts = await Promise.all([ask(of.where("visibility", "==", "public").limit(100)), ...[me, ...closed].filter(Boolean).map((uid) => ask(of.where("uid", "==", uid)))]);
      return parts.flat();
    }
    async function saveReview(me, { movie, isTV, rank, text, spoilers, isPrivate, identity }, had) {
      const ref = activity.doc(reviewId(me, movie.id, isTV));
      const who = { displayName: identity.displayName, photoURL: identity.photoURL || null };
      const at = Number.isInteger(rank) ? rank : null;
      if (had) return ref.update({ text, spoilers: !!spoilers, rank: at, editedAt: now(), ...who });
      return ref.set({
        uid: me,
        ...who,
        timestamp: now(),
        type: "review",
        movie: { id: movie.id, title: movie.title, poster: movie.poster || null },
        rank: at,
        count: null,
        isTV: !!isTV,
        visibility: isPrivate ? "followers" : "public",
        text,
        spoilers: !!spoilers
      });
    }
    async function moveReviewRanks(me, { movies, tvShows }) {
      const snap = await activity.where("uid", "==", me).where("type", "==", "review").get();
      const mine = snap.docs.map((d) => {
        const data = d.data();
        return { _id: d.id, movieId: data.movie && data.movie.id, isTV: !!data.isTV, rank: data.rank };
      });
      const changes = reviewRankChanges(mine, movies, tvShows);
      for (let i = 0; i < changes.length; i += 400) {
        const batch = db2.batch();
        changes.slice(i, i + 400).forEach((c) => batch.update(activity.doc(c.id), { rank: c.rank }));
        await batch.commit();
      }
      return changes.length;
    }
    const diaryOf = (uid) => db2.collection("profiles").doc(uid).collection("diary");
    const asEntry = (d) => {
      const data = d.data({ serverTimestamps: "estimate" });
      return { ...data, _id: d.id, at: data.at && data.at.toMillis ? data.at.toMillis() : 0 };
    };
    async function diary(uid, limit = 500) {
      const snap = await diaryOf(uid).orderBy("day", "desc").limit(limit).get();
      return snap.docs.map(asEntry);
    }
    async function watchesOfTitle(me, titleId, isTV) {
      const snap = await diaryOf(me).where("titleId", "==", titleId).where("isTV", "==", !!isTV).get();
      return snap.docs.map(asEntry);
    }
    async function logWatch(me, { movie, isTV, day, rewatch }) {
      const ref = diaryOf(me).doc();
      await ref.set({ titleId: movie.id, isTV: !!isTV, title: movie.title || "", poster: movie.poster || null, year: movie.year || "", day, rewatch: !!rewatch, at: now() });
      return ref.id;
    }
    const changeWatch = (me, id, { day, rewatch }) => diaryOf(me).doc(id).update({ day, rewatch: !!rewatch });
    const deleteWatch = (me, id) => diaryOf(me).doc(id).delete();
    async function deleteReview(review) {
      const ref = activity.doc(review._id);
      const liked = await ref.collection("likes").get();
      const batch = db2.batch();
      liked.docs.forEach((d) => batch.delete(d.ref));
      batch.delete(ref);
      await batch.commit();
    }
    async function matchPostsToPrivacy(uid, isPrivate) {
      const wrong = isPrivate ? "public" : "followers";
      for (; ; ) {
        const snap = await activity.where("uid", "==", uid).where("visibility", "==", wrong).limit(200).get();
        if (snap.empty) return;
        const batch = db2.batch();
        snap.docs.forEach((d) => batch.update(d.ref, { visibility: isPrivate ? "followers" : "public" }));
        await batch.commit();
      }
    }
    async function search(text, limit = 12) {
      const q = text.trim().toLowerCase().replace(/^@/, "");
      if (q.length < 2) return [];
      const starts = (field) => users.where(field, ">=", q).where(field, "<", q + "\uF8FF").limit(limit).get();
      const key = searchKey(q);
      const byWord = key ? users.where("nameKeys", "array-contains", key).limit(limit * 3).get().catch((e) => {
        console.error("Name search failed:", e);
        return { docs: [] };
      }) : { docs: [] };
      const [byUsername, byName, byKeys] = await Promise.all([starts("username"), starts("nameLower"), byWord]);
      const found = /* @__PURE__ */ new Map();
      [...byUsername.docs, ...byName.docs, ...byKeys.docs].forEach((d) => found.set(d.id, keep(d)));
      const rank = (c) => (c.username || "").startsWith(q) ? 0 : (c.nameLower || "").startsWith(q) ? 1 : 2;
      return [...found.values()].filter((c) => rank(c) < 2 || matchesSearch(q, c)).sort((a, b) => rank(a) - rank(b) || a.displayName.localeCompare(b.displayName)).slice(0, limit);
    }
    function suggestFollowBack(me, connections, hidden = /* @__PURE__ */ new Set()) {
      const known = /* @__PURE__ */ new Set([...connections.following.keys(), ...connections.requested.keys()]);
      return followBack(connections.followers, me, known, /* @__PURE__ */ new Set([...hidden, ...connections.blocked])).map((uid) => ({ uid }));
    }
    async function suggestAlike(me, connections, limit = 12) {
      const mine = [...connections.following.keys()].slice(0, 15);
      const lists = await Promise.all(mine.map(async (uid) => (await people(uid, "followee").catch(() => null) || []).map((follower) => ({ follower, followee: uid }))));
      const known = /* @__PURE__ */ new Set([...connections.following.keys(), ...connections.requested.keys()]);
      const found = similarFollows(lists.flat(), me, known, connections.blocked);
      const info = await getCards(found.slice(0, limit * 2).map((s) => s.uid));
      return found.filter((s) => info.get(s.uid) && !info.get(s.uid).isPrivate).slice(0, limit);
    }
    async function suggestFriends(me, connections, limit = 12) {
      const friends = [...connections.following.keys()].slice(0, 15);
      const lists = await Promise.all(friends.map(async (uid) => (await people(uid, "follower").catch(() => null) || []).map((followee) => ({ follower: uid, followee }))));
      const known = /* @__PURE__ */ new Set([...connections.following.keys(), ...connections.requested.keys()]);
      const found = friendsOfFriends(lists.flat(), me, known, connections.blocked);
      const info = await getCards(found.slice(0, limit * 2).map((s) => s.uid));
      return found.filter((s) => info.get(s.uid) && !info.get(s.uid).isPrivate).slice(0, limit);
    }
    async function suggestTaste(me, library, connections, limit = 12) {
      const mine = topIds(library);
      if (mine.length < 3) return [];
      const snap = await users.where("isPrivate", "==", false).where("top", "array-contains-any", mine.slice(0, IN)).limit(60).get();
      const known = /* @__PURE__ */ new Set([...connections.following.keys(), ...connections.requested.keys()]);
      return similarTaste(mine, snap.docs.map(keep), me, known, connections.blocked).slice(0, limit);
    }
    async function suggestNew(me, connections, limit = 12) {
      const snap = await users.orderBy("createdAt", "desc").limit(60).get();
      const joined = snap.docs.map(keep).map((c) => ({ ...c, joined: c.createdAt && c.createdAt.toMillis ? c.createdAt.toMillis() : 0 }));
      const when = new Map(joined.map((c) => [c.uid, c.joined]));
      const known = /* @__PURE__ */ new Set([...connections.following.keys(), ...connections.requested.keys()]);
      return newcomers(joined, me, known, connections.blocked).slice(0, limit).map((uid) => ({ uid, joined: when.get(uid) }));
    }
    async function visibleProfiles(uids) {
      const got = await Promise.all(uids.map((uid) => profiles.doc(uid).get().then((s) => s.exists ? { uid, ...s.data() } : null, () => null)));
      return got.filter(Boolean);
    }
    return {
      getCards,
      claimUsername,
      refreshCard,
      usernameFree,
      uidFor,
      setDisplayName,
      watchConnections,
      follow,
      unfollow,
      removeFollower,
      approve,
      approveAll,
      block,
      unblock,
      report,
      people,
      feed,
      likes,
      like,
      unlike,
      likesOnMine,
      reviewsOf,
      saveReview,
      deleteReview,
      moveReviewRanks,
      diary,
      watchesOfTitle,
      logWatch,
      changeWatch,
      deleteWatch,
      matchPostsToPrivacy,
      search,
      suggestFriends,
      suggestTaste,
      suggestFollowBack,
      suggestAlike,
      suggestNew,
      visibleProfiles,
      forget: (uid) => cards.delete(uid)
    };
  }

  // src/core/awards.mjs
  var places = /* @__PURE__ */ new WeakMap();
  function placeOf(list, id) {
    let map = places.get(list);
    if (!map) {
      map = /* @__PURE__ */ new Map();
      list.forEach((m, i) => {
        if (!map.has(m.id)) map.set(m.id, i);
      });
      places.set(list, map);
    }
    const at = map.get(id);
    return at === void 0 ? -1 : at;
  }
  function computeTrophies(allProfiles) {
    if (!allProfiles || allProfiles.length < 2) return [];
    var trophies = [];
    function maxBy(fn, minThreshold) {
      var best = null;
      var bestVal = -Infinity;
      allProfiles.forEach(function(p) {
        var val = fn(p);
        if (val > bestVal && (!minThreshold || val >= minThreshold)) {
          best = p;
          bestVal = val;
        }
      });
      return best ? { winner: best, val: bestVal } : null;
    }
    function minBy(fn, minMovies) {
      var best = null;
      var bestVal = Infinity;
      allProfiles.forEach(function(p) {
        if (minMovies && (p.movies || []).length < minMovies) return;
        var val = fn(p);
        if (val !== null && val < bestVal) {
          best = p;
          bestVal = val;
        }
      });
      return best ? { winner: best, val: bestVal } : null;
    }
    function pctGenre(p, genre) {
      var movies = p.movies || [];
      if (movies.length < 10) return 0;
      return countGenre(p, genre) / movies.length * 100;
    }
    function countGenre(p, genre) {
      return (p.movies || []).filter(function(m) {
        return m.genre === genre;
      }).length;
    }
    function pctEra(p, minY, maxY) {
      var movies = p.movies || [];
      if (movies.length < 10) return 0;
      return countEra(p, minY, maxY) / movies.length * 100;
    }
    function countEra(p, minY, maxY) {
      return (p.movies || []).filter(function(m) {
        var y = parseInt(m.year);
        return y >= minY && y <= maxY;
      }).length;
    }
    var r = maxBy(function(p) {
      return p.movieCount || 0;
    }, 1);
    if (r) trophies.push({ emoji: "\u{1F3AC}", name: "Film Buff", winner: r.winner, detail: r.val + " movies" });
    r = maxBy(function(p) {
      return p.tvShowCount || 0;
    }, 1);
    if (r) trophies.push({ emoji: "\u{1F4FA}", name: "Binge King", winner: r.winner, detail: r.val + " shows" });
    r = maxBy(function(p) {
      return (p.movieCount || 0) + (p.tvShowCount || 0);
    }, 1);
    if (r) trophies.push({ emoji: "\u{1F4DA}", name: "Completionist", winner: r.winner, detail: r.val + " total" });
    var genres = [
      { genre: "Horror", emoji: "\u{1F52A}", name: "Horror Fanatic" },
      { genre: "Comedy", emoji: "\u{1F602}", name: "Comedy King" },
      { genre: "Action", emoji: "\u{1F4A5}", name: "Action Hero" },
      { genre: "Sci-Fi", emoji: "\u{1F9EA}", name: "Sci-Fi Nerd" },
      { genre: "Romance", emoji: "\u{1F494}", name: "Hopeless Romantic" },
      { genre: "Drama", emoji: "\u{1F3AD}", name: "Drama Lover" }
    ];
    genres.forEach(function(g) {
      r = maxBy(function(p) {
        return pctGenre(p, g.genre);
      }, 1);
      if (r) trophies.push({ emoji: g.emoji, name: g.name, winner: r.winner, detail: Math.round(r.val) + "% " + g.genre.toLowerCase() });
    });
    r = maxBy(function(p) {
      return pctEra(p, 0, 1979);
    }, 1);
    if (r) trophies.push({ emoji: "\u{1F4FC}", name: "Old Soul", winner: r.winner, detail: Math.round(r.val) + "% pre-1980" });
    r = maxBy(function(p) {
      return pctEra(p, 1980, 1999);
    }, 1);
    if (r) trophies.push({ emoji: "\u{1F579}\uFE0F", name: "80s/90s Kid", winner: r.winner, detail: Math.round(r.val) + "% 80s/90s" });
    r = maxBy(function(p) {
      return pctEra(p, 2020, 2099);
    }, 1);
    if (r) trophies.push({ emoji: "\u2728", name: "Modern Critic", winner: r.winner, detail: Math.round(r.val) + "% 2020s" });
    r = maxBy(function(p) {
      var movies = (p.movies || []).slice(0, 10).filter(function(m) {
        return m.rating;
      });
      if (movies.length < 5) return -Infinity;
      return movies.reduce(function(sum, m) {
        return sum + m.rating;
      }, 0) / movies.length;
    }, 0);
    if (r && r.val > -Infinity) trophies.push({ emoji: "\u{1F3AF}", name: "Mainstream Maven", winner: r.winner, detail: "avg " + r.val.toFixed(1) + " TMDB" });
    r = minBy(function(p) {
      var movies = (p.movies || []).slice(0, 10).filter(function(m) {
        return m.rating;
      });
      if (movies.length < 5) return null;
      return movies.reduce(function(sum, m) {
        return sum + m.rating;
      }, 0) / movies.length;
    }, 10);
    if (r) trophies.push({ emoji: "\u{1F50D}", name: "Hidden Gem Hunter", winner: r.winner, detail: "avg " + r.val.toFixed(1) + " TMDB" });
    r = maxBy(function(p) {
      var g = {};
      (p.movies || []).forEach(function(m) {
        if (m.genre) g[m.genre] = true;
      });
      return Object.keys(g).length;
    }, 3);
    if (r) trophies.push({ emoji: "\u{1F30D}", name: "Globe Trotter", winner: r.winner, detail: r.val + " genres" });
    r = maxBy(function(p) {
      var years = (p.movies || []).map(function(m) {
        return parseInt(m.year);
      }).filter(function(y) {
        return y > 1900;
      });
      if (years.length < 5) return 0;
      return Math.max.apply(null, years) - Math.min.apply(null, years);
    }, 10);
    if (r) trophies.push({ emoji: "\u{1F4C5}", name: "Time Traveler", winner: r.winner, detail: r.val + " year span" });
    var compatScores = {};
    var bestPairScore = -1;
    var bestPair = null;
    allProfiles.forEach(function(a2) {
      compatScores[a2.uid] = { total: 0, count: 0 };
    });
    for (var i = 0; i < allProfiles.length; i++) {
      for (var j = i + 1; j < allProfiles.length; j++) {
        var a = allProfiles[i];
        var b = allProfiles[j];
        var score = computeCompatibility(a.movies || [], a.tvShows || [], b.movies || [], b.tvShows || []);
        if (score !== null) {
          compatScores[a.uid].total += score;
          compatScores[a.uid].count++;
          compatScores[b.uid].total += score;
          compatScores[b.uid].count++;
          if (score > bestPairScore) {
            bestPairScore = score;
            bestPair = [a, b];
          }
        }
      }
    }
    var hottestProfile = null;
    var hottestAvgRank = -1;
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 5) return;
      var top1Id = p.movies[0].id;
      var ranks = [];
      allProfiles.forEach(function(other) {
        if (other.uid === p.uid || !other.movies) return;
        var idx = placeOf(other.movies, top1Id);
        if (idx >= 0 && other.movies.length > 1) {
          ranks.push(idx / (other.movies.length - 1));
        }
      });
      if (ranks.length >= 1) {
        var avg = ranks.reduce(function(s, v) {
          return s + v;
        }, 0) / ranks.length;
        if (avg > hottestAvgRank) {
          hottestAvgRank = avg;
          hottestProfile = p;
        }
      }
    });
    if (hottestProfile) {
      trophies.push({ emoji: "\u{1F336}\uFE0F", name: "Hottest Take", winner: hottestProfile, detail: "#1: " + hottestProfile.movies[0].title });
    }
    var crowdBest = null;
    var crowdBestAvg = -1;
    allProfiles.forEach(function(p) {
      var cs = compatScores[p.uid];
      if (cs && cs.count >= 1) {
        var avg = cs.total / cs.count;
        if (avg > crowdBestAvg) {
          crowdBestAvg = avg;
          crowdBest = p;
        }
      }
    });
    if (crowdBest) trophies.push({ emoji: "\u{1F411}", name: "Crowd Pleaser", winner: crowdBest, detail: Math.round(crowdBestAvg) + "% avg" });
    var loneBest = null;
    var loneBestAvg = Infinity;
    allProfiles.forEach(function(p) {
      var cs = compatScores[p.uid];
      if (cs && cs.count >= 1) {
        var avg = cs.total / cs.count;
        if (avg < loneBestAvg) {
          loneBestAvg = avg;
          loneBest = p;
        }
      }
    });
    if (loneBest) trophies.push({ emoji: "\u{1F43A}", name: "Lone Wolf", winner: loneBest, detail: Math.round(loneBestAvg) + "% avg" });
    var contrarianBest = null;
    var contrarianGap = -1;
    var contrarianMovie = null;
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 10) return;
      p.movies.forEach(function(m, myIdx) {
        var myNorm = myIdx / (p.movies.length - 1);
        var otherNorms = [];
        allProfiles.forEach(function(other) {
          if (other.uid === p.uid || !other.movies || other.movies.length < 5) return;
          var k = placeOf(other.movies, m.id);
          if (k >= 0) otherNorms.push(k / (other.movies.length - 1));
        });
        if (otherNorms.length >= 1) {
          var avgOther = otherNorms.reduce(function(s, v) {
            return s + v;
          }, 0) / otherNorms.length;
          var gap = Math.abs(myNorm - avgOther);
          if (gap > contrarianGap) {
            contrarianGap = gap;
            contrarianBest = p;
            contrarianMovie = m;
          }
        }
      });
    });
    if (contrarianBest && contrarianMovie) {
      trophies.push({ emoji: "\u{1F4CF}", name: "The Contrarian", winner: contrarianBest, detail: contrarianMovie.title });
    }
    if (bestPair && bestPairScore > 0) {
      trophies.push({
        emoji: "\u{1F46F}",
        name: "Taste Twins",
        winner: bestPair[0],
        winner2: bestPair[1],
        detail: bestPairScore + "% match"
      });
    }
    return trophies;
  }
  var TROPHY_DESCRIPTIONS = {
    "Film Buff": "Most movies ranked in the community",
    "Binge King": "Most TV shows ranked in the community",
    "Completionist": "Most total movies and TV shows ranked combined",
    "Horror Fanatic": "Highest percentage of ranked movies are horror",
    "Comedy King": "Highest percentage of ranked movies are comedies",
    "Action Hero": "Highest percentage of ranked movies are action",
    "Sci-Fi Nerd": "Highest percentage of ranked movies are sci-fi",
    "Hopeless Romantic": "Highest percentage of ranked movies are romance",
    "Drama Lover": "Highest percentage of ranked movies are dramas",
    "Old Soul": "Highest percentage of ranked movies are from before 1980",
    "80s/90s Kid": "Highest percentage of ranked movies are from the 1980s and 1990s",
    "Modern Critic": "Highest percentage of ranked movies are from 2020 and beyond",
    "Mainstream Maven": "Highest average TMDB rating across their top 10 movies",
    "Hidden Gem Hunter": "Lowest average TMDB rating across their top 10 \u2014 loves the underdogs",
    "Globe Trotter": "Most diverse taste \u2014 ranks across the most different genres",
    "Time Traveler": "Widest year range between their oldest and newest ranked movie",
    "Hottest Take": "Their #1 movie is ranked the lowest by everyone else",
    "Crowd Pleaser": "Highest average compatibility with all other users",
    "Lone Wolf": "Lowest average compatibility \u2014 the most unique taste",
    "The Contrarian": "Biggest ranking gap vs. the community average on a single movie",
    "Taste Twins": "The two users with the highest compatibility score"
  };
  function computePersonalBadges(allProfiles) {
    if (!allProfiles || allProfiles.length === 0) return /* @__PURE__ */ new Map();
    function pctMovieGenre(movies, genre) {
      if (!movies || movies.length < 5) return 0;
      return movies.filter(function(m) {
        return m.genre === genre;
      }).length / movies.length;
    }
    function pctTvGenre(tv, genre) {
      if (!tv || tv.length < 5) return 0;
      return tv.filter(function(m) {
        return m.genre === genre;
      }).length / tv.length;
    }
    function pctDecade(movies, min, max) {
      if (!movies || movies.length < 5) return 0;
      return movies.filter(function(m) {
        var y = parseInt(m.year);
        return y >= min && y <= max;
      }).length / movies.length;
    }
    function top10Avg(movies) {
      var rated = (movies || []).slice(0, 10).filter(function(m) {
        return m.rating;
      });
      if (rated.length < 5) return null;
      return rated.reduce(function(s, m) {
        return s + m.rating;
      }, 0) / rated.length;
    }
    function distinctGenreCount(movies) {
      var g = {};
      (movies || []).forEach(function(m) {
        if (m.genre) g[m.genre] = true;
      });
      return Object.keys(g).length;
    }
    function movieYears(movies) {
      return (movies || []).map(function(m) {
        return parseInt(m.year);
      }).filter(function(y) {
        return y > 1900;
      });
    }
    function avgTitleLen(movies) {
      var items = (movies || []).slice(0, 10);
      if (items.length < 3) return null;
      return items.reduce(function(s, m) {
        return s + (m.title || "").length;
      }, 0) / items.length;
    }
    var allCands = [];
    function push(uid, label, emoji, strength, tooltip) {
      allCands.push({ uid, label, emoji, strength, tooltip });
    }
    var MOVIE_GENRES = [
      { g: "Horror", e: "\u{1F52A}", l: "Horror Soul" },
      { g: "Comedy", e: "\u{1F602}", l: "Laugh Track" },
      { g: "Action", e: "\u{1F4A5}", l: "Action Junkie" },
      { g: "Sci-Fi", e: "\u{1F9EA}", l: "Sci-Fi Devotee" },
      { g: "Romance", e: "\u{1F498}", l: "Hopeless Romantic" },
      { g: "Drama", e: "\u{1F3AD}", l: "Drama Seeker" },
      { g: "Animation", e: "\u{1F3A8}", l: "Animation Fan" },
      { g: "Thriller", e: "\u{1F631}", l: "Thrill Seeker" },
      { g: "Documentary", e: "\u{1F3A5}", l: "Doc Enthusiast" },
      { g: "Fantasy", e: "\u{1F9D9}", l: "Fantasy Dreamer" },
      { g: "Mystery", e: "\u{1F575}\uFE0F", l: "Sleuth" },
      { g: "Crime", e: "\u{1F52B}", l: "Crime Buff" },
      { g: "Family", e: "\u{1F46A}", l: "Family Viewer" },
      { g: "Adventure", e: "\u{1F5FA}\uFE0F", l: "Adventurer" },
      { g: "War", e: "\u2694\uFE0F", l: "War Film Fan" },
      { g: "Western", e: "\u{1F920}", l: "Wild West Fan" },
      { g: "Music", e: "\u{1F3B5}", l: "Music Lover" },
      { g: "History", e: "\u{1F4DC}", l: "History Buff" }
    ];
    var TV_GENRES = [
      { g: "Comedy", e: "\u{1F4FA}", l: "Sitcom Scholar" },
      { g: "Crime", e: "\u{1F6A8}", l: "Procedural Pro" },
      { g: "Drama", e: "\u{1F3C6}", l: "Prestige Binger" },
      { g: "Animation", e: "\u{1F578}\uFE0F", l: "Anime Acolyte" },
      { g: "Reality", e: "\u{1F648}", l: "Reality Rider" },
      { g: "Documentary", e: "\u{1F4C4}", l: "Docu-Series Devotee" },
      { g: "Sci-Fi", e: "\u{1F680}", l: "Sci-Fi Showrunner" },
      { g: "Thriller", e: "\u{1F628}", l: "Edge-of-Seat Fan" },
      { g: "Fantasy", e: "\u{1F309}", l: "Fantasy Realm" },
      { g: "Action", e: "\u{1F4A8}", l: "TV Action Fan" },
      { g: "Horror", e: "\u{1F47B}", l: "Scary TV Fan" },
      { g: "Romance", e: "\u{1F49E}", l: "TV Romantic" }
    ];
    var DECADE_DEFS = [
      { min: 1900, max: 1969, l: "Classic Cinephile", e: "\u{1F3A9}", era: "pre-1970" },
      { min: 1970, max: 1979, l: "70s Rebel", e: "\u270C\uFE0F", era: "the 1970s" },
      { min: 1980, max: 1989, l: "80s Kid", e: "\u{1F4FC}", era: "the 1980s" },
      { min: 1990, max: 1999, l: "90s Kid", e: "\u{1F4C0}", era: "the 1990s" },
      { min: 2e3, max: 2009, l: "2000s Fan", e: "\u{1F4BF}", era: "the 2000s" },
      { min: 2010, max: 2019, l: "2010s Binger", e: "\u{1F4F1}", era: "the 2010s" },
      { min: 2020, max: 2099, l: "Now Watcher", e: "\u2728", era: "2020 onwards" }
    ];
    allProfiles.forEach(function(p) {
      var mv = p.movies || [];
      var tv = p.tvShows || [];
      var uid = p.uid;
      var total = mv.length + tv.length;
      MOVIE_GENRES.forEach(function(g) {
        var pct = pctMovieGenre(mv, g.g);
        if (pct >= 0.3) push(uid, g.l, g.e, pct, Math.round(pct * 100) + "% of their ranked movies are " + g.g);
      });
      TV_GENRES.forEach(function(g) {
        var pct = pctTvGenre(tv, g.g);
        if (pct >= 0.3) push(uid, g.l, g.e, pct, Math.round(pct * 100) + "% of their ranked shows are " + g.g);
      });
      DECADE_DEFS.forEach(function(d) {
        var pct = pctDecade(mv, d.min, d.max);
        if (pct >= 0.3) push(uid, d.l, d.e, pct, Math.round(pct * 100) + "% of their movies are from " + d.era);
      });
      var avg = top10Avg(mv);
      if (avg !== null) {
        push(uid, "Tastemaker", "\u{1F3C5}", avg, "Top 10 avg " + avg.toFixed(1) + " on TMDB \u2014 high-calibre picks");
        push(uid, "Hidden Gem Hunter", "\u{1F50D}", 10 - avg, "Top 10 avg " + avg.toFixed(1) + " on TMDB \u2014 loves the underrated");
        var top5rated = mv.slice(0, 5).filter(function(m) {
          return m.rating;
        });
        if (top5rated.length >= 3) {
          var minR = Math.min.apply(null, top5rated.map(function(m) {
            return m.rating;
          }));
          push(uid, "All Killer", "\u{1F4BB}", minR, "Even their #5 is rated " + minR.toFixed(1) + " on TMDB");
        }
        if (mv.length >= 8) {
          var top10rated = mv.slice(0, 10).filter(function(m) {
            return m.rating;
          });
          if (top10rated.length >= 5) {
            var maxR = Math.max.apply(null, top10rated.map(function(m) {
              return m.rating;
            }));
            var minRt = Math.min.apply(null, top10rated.map(function(m) {
              return m.rating;
            }));
            push(uid, "Risk Taker", "\u{1F3B2}", maxR - minRt, "Top 10 ratings span " + (maxR - minRt).toFixed(1) + " points");
          }
        }
      }
      var yrs = movieYears(mv);
      if (yrs.length >= 5) {
        var span = Math.max.apply(null, yrs) - Math.min.apply(null, yrs);
        if (span >= 30) push(uid, "Time Traveler", "\u23F3", span, "Rankings span " + span + " years");
        var dcs = {};
        yrs.forEach(function(y) {
          dcs[Math.floor(y / 10) * 10] = true;
        });
        var dcCount = Object.keys(dcs).length;
        if (dcCount >= 5) push(uid, "Century Scholar", "\u{1F5BC}\uFE0F", dcCount, "Movies from " + dcCount + " different decades");
      }
      if (mv.length >= 8) {
        var dg = distinctGenreCount(mv);
        if (dg >= 6) push(uid, "Genre Omnivore", "\u{1F30D}", dg, "Ranks across " + dg + " different movie genres");
      }
      if (mv.length >= 10) {
        var dg2 = distinctGenreCount(mv);
        if (dg2 <= 2) push(uid, "Specialist", "\u{1F52C}", 10 - dg2, "Sticks to " + dg2 + " genre" + (dg2 === 1 ? "" : "s") + " \u2014 knows exactly what they like");
      }
      if (mv.length >= 5) {
        var t5 = mv.slice(0, 5);
        var t5g = t5.map(function(m) {
          return m.genre;
        }).filter(Boolean);
        var t5d = t5.map(function(m) {
          return Math.floor(parseInt(m.year) / 10) * 10;
        }).filter(function(d) {
          return d > 190;
        });
        var t5l = t5.map(function(m) {
          return ((m.title || "")[0] || "").toUpperCase();
        }).filter(Boolean);
        var uniqueG = Array.from ? Array.from(new Set(t5g)) : t5g.filter(function(v, i2, a2) {
          return a2.indexOf(v) === i2;
        });
        var uniqueD = Array.from ? Array.from(new Set(t5d)) : t5d.filter(function(v, i2, a2) {
          return a2.indexOf(v) === i2;
        });
        var uniqueL = Array.from ? Array.from(new Set(t5l)) : t5l.filter(function(v, i2, a2) {
          return a2.indexOf(v) === i2;
        });
        if (t5g.length >= 4 && uniqueG.length === 1) push(uid, "True to Genre", "\u{1F4A1}", 1, "Top 5 movies are all " + t5g[0]);
        if (t5d.length >= 4 && uniqueD.length === 1) push(uid, "Decade Loyalist", "\u{1F4C6}", 1, "Top 5 movies all from the " + t5d[0] + "s");
        if (t5g.length >= 5 && uniqueG.length >= 5) push(uid, "Wild Card", "\u{1F0CF}", 1, "Top 5 movies span 5 completely different genres");
        if (t5l.length >= 5 && uniqueL.length === 1) push(uid, "Letter Locked", "\u{1F4DD}", 1, 'Top 5 all start with "' + t5l[0] + '"');
        if (t5l.length >= 5 && uniqueL.length >= 5) push(uid, "Alphabet Soup", "\u{1F524}", 1, "Top 5 start with 5 different letters");
      }
      if (mv.length >= 5) {
        var atl = avgTitleLen(mv);
        if (atl !== null) {
          push(uid, "Long Titles", "\u{1F4D6}", atl, "Average title in their top 10 is " + Math.round(atl) + " characters");
          push(uid, "Short & Sweet", "\u26A1", -atl, "Average title in their top 10 is " + Math.round(atl) + " characters");
        }
      }
      if (total >= 100) push(uid, "Century Club", "\u{1F4DA}", total, total + " titles ranked \u2014 absolute legend");
      if (total >= 50) push(uid, "Half Century", "\u{1F4CA}", total, total + " titles ranked");
      if (total >= 25) push(uid, "Quarter Club", "\u{1F396}\uFE0F", total, total + " titles ranked");
      if (total >= 10) push(uid, "Starter Pack", "\u{1F516}", total, total + " titles ranked");
      if (total >= 5) push(uid, "Rising Ranker", "\u{1F4DD}", total, total + " titles ranked");
      if (total === 0) push(uid, "Fresh Face", "\u{1F331}", 0, "Just joined \u2014 rankings coming soon!");
      if (mv.length >= 10 && tv.length === 0) push(uid, "Pure Cinephile", "\u{1F3AC}", mv.length, mv.length + " movies, no TV \u2014 cinema purist");
      if (tv.length >= 10 && mv.length === 0) push(uid, "TV Evangelist", "\u{1F4FA}", tv.length, tv.length + " shows, no movies");
      if (mv.length >= 5 && tv.length >= 5) push(uid, "Dual Threat", "\u2694\uFE0F", Math.min(mv.length, tv.length), mv.length + " movies + " + tv.length + " shows");
      if (total >= 15 && tv.length > 0 && mv.length / tv.length >= 3) push(uid, "Film First", "\u{1F535}", mv.length / tv.length, "Movies \u2013 shows ratio: " + mv.length + ":" + tv.length);
      if (total >= 15 && mv.length > 0 && tv.length / mv.length >= 3) push(uid, "TV First", "\u{1F7E3}", tv.length / mv.length, "Shows \u2013 movies ratio: " + tv.length + ":" + mv.length);
      var wc = p.watchlistCount || 0;
      var twc = p.tvWatchlistCount || 0;
      if (wc > 0) push(uid, "Watchlist Hoarder", "\u{1F4CB}", wc, wc + " movies saved to the watchlist");
      if (twc > 0) push(uid, "Queue Master", "\u{1F4BC}", twc, twc + " shows in the TV queue");
      if (total >= 5) {
        var compR = total / (total + wc + twc + 1);
        push(uid, "Completionist", "\u{1F3C1}", compR, "More time ranking than collecting \u2014 gets it done");
      }
    });
    var globalMinYr = Infinity;
    var globalMaxYr = -Infinity;
    allProfiles.forEach(function(p) {
      var yrs = movieYears(p.movies || []);
      if (!yrs.length) return;
      var mn = Math.min.apply(null, yrs);
      var mx = Math.max.apply(null, yrs);
      if (mn < globalMinYr) globalMinYr = mn;
      if (mx > globalMaxYr) globalMaxYr = mx;
    });
    allProfiles.forEach(function(p) {
      var yrs = movieYears(p.movies || []);
      if (yrs.length < 3) return;
      var mn = Math.min.apply(null, yrs);
      var mx = Math.max.apply(null, yrs);
      if (mn === globalMinYr && globalMinYr < Infinity)
        push(p.uid, "The Archaeologist", "\u{1F7BA}", 1e4 - mn, "Has the oldest ranked film in the community (" + mn + ")");
      if (mx === globalMaxYr && globalMaxYr > -Infinity)
        push(p.uid, "The Futurist", "\u{1F6F8}", mx, "Has the newest ranked film in the community (" + mx + ")");
    });
    var compat = {};
    allProfiles.forEach(function(p) {
      compat[p.uid] = { total: 0, count: 0 };
    });
    for (var i = 0; i < allProfiles.length; i++) {
      for (var j = i + 1; j < allProfiles.length; j++) {
        var a = allProfiles[i];
        var b = allProfiles[j];
        var sc = computeCompatibility(a.movies || [], a.tvShows || [], b.movies || [], b.tvShows || []);
        if (sc !== null) {
          compat[a.uid].total += sc;
          compat[a.uid].count++;
          compat[b.uid].total += sc;
          compat[b.uid].count++;
        }
      }
    }
    allProfiles.forEach(function(p) {
      var cs = compat[p.uid];
      if (!cs || cs.count < 1) return;
      var avg = cs.total / cs.count;
      push(p.uid, "Crowd Pleaser", "\u{1F411}", avg, Math.round(avg) + "% avg compatibility \u2014 taste everyone shares");
      push(p.uid, "Lone Wolf", "\u{1F43A}", 100 - avg, Math.round(avg) + "% avg compatibility \u2014 totally unique taste");
    });
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 5) return;
      var id1 = p.movies[0].id;
      var ranks = [];
      allProfiles.forEach(function(o) {
        if (o.uid === p.uid || !o.movies) return;
        var k = placeOf(o.movies, id1);
        if (k >= 0) ranks.push(k / Math.max(o.movies.length - 1, 1));
      });
      if (ranks.length >= 1) {
        var avgR = ranks.reduce(function(s, v) {
          return s + v;
        }, 0) / ranks.length;
        push(p.uid, "Hottest Take", "\u{1F336}\uFE0F", avgR, '#1 pick ("' + p.movies[0].title + '") is ranked much lower by others');
      }
    });
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 10) return;
      var bestGap = 0;
      var bestMov = null;
      p.movies.forEach(function(m, mi) {
        var myNorm = mi / Math.max(p.movies.length - 1, 1);
        var others = [];
        allProfiles.forEach(function(o) {
          if (o.uid === p.uid || !o.movies || o.movies.length < 5) return;
          var k = placeOf(o.movies, m.id);
          if (k >= 0) others.push(k / Math.max(o.movies.length - 1, 1));
        });
        if (others.length >= 1) {
          var gap = Math.abs(myNorm - others.reduce(function(s, v) {
            return s + v;
          }, 0) / others.length);
          if (gap > bestGap) {
            bestGap = gap;
            bestMov = m;
          }
        }
      });
      if (bestMov) push(p.uid, "The Contrarian", "\u{1F4CF}", bestGap, 'Ranks "' + bestMov.title + '" very differently from everyone else');
    });
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 3) return;
      var id1 = p.movies[0].id;
      var shared = allProfiles.some(function(o) {
        return o.uid !== p.uid && (o.movies || []).slice(0, 5).some(function(m) {
          return m.id === id1;
        });
      });
      if (!shared) push(p.uid, "#1 Defender", "\u{1F6E1}\uFE0F", 1, '"' + p.movies[0].title + '" is theirs alone at #1');
    });
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 3) return;
      var id1 = p.movies[0].id;
      var cnt = allProfiles.filter(function(o) {
        return o.uid !== p.uid && (o.movies || []).slice(0, 10).some(function(m) {
          return m.id === id1;
        });
      }).length;
      if (cnt >= 1) push(p.uid, "Consensus Pick", "\u{1F91D}", cnt, '"' + p.movies[0].title + '" is loved by ' + cnt + " other" + (cnt === 1 ? "" : "s") + " in the community");
    });
    var LABEL_ORDER = [
      // Genre — movies (most distinctive personality)
      "Horror Soul",
      "Laugh Track",
      "Action Junkie",
      "Sci-Fi Devotee",
      "Hopeless Romantic",
      "Drama Seeker",
      "Animation Fan",
      "Thrill Seeker",
      "Doc Enthusiast",
      "Fantasy Dreamer",
      "Sleuth",
      "Crime Buff",
      "Family Viewer",
      "Adventurer",
      "War Film Fan",
      "Wild West Fan",
      "Music Lover",
      "History Buff",
      // Genre — TV
      "Sitcom Scholar",
      "Procedural Pro",
      "Prestige Binger",
      "Anime Acolyte",
      "Reality Rider",
      "Docu-Series Devotee",
      "Sci-Fi Showrunner",
      "Edge-of-Seat Fan",
      "Fantasy Realm",
      "TV Action Fan",
      "Scary TV Fan",
      "TV Romantic",
      // Social / comparative
      "Hottest Take",
      "#1 Defender",
      "The Contrarian",
      "Consensus Pick",
      "Crowd Pleaser",
      "Lone Wolf",
      // Year extremes
      "The Archaeologist",
      "The Futurist",
      "Time Traveler",
      "Century Scholar",
      // Top-5 patterns
      "True to Genre",
      "Decade Loyalist",
      "Wild Card",
      "Letter Locked",
      "Alphabet Soup",
      "Long Titles",
      "Short & Sweet",
      // Rating signals
      "Tastemaker",
      "Hidden Gem Hunter",
      "All Killer",
      "Risk Taker",
      // Variety / specialist
      "Genre Omnivore",
      "Specialist",
      // Decade — movies
      "Classic Cinephile",
      "70s Rebel",
      "80s Kid",
      "90s Kid",
      "2000s Fan",
      "2010s Binger",
      "Now Watcher",
      // Medium ratio
      "Pure Cinephile",
      "TV Evangelist",
      "Dual Threat",
      "Film First",
      "TV First",
      // Watchlist
      "Watchlist Hoarder",
      "Queue Master",
      "Completionist",
      // Volume (from most to least)
      "Century Club",
      "Half Century",
      "Quarter Club",
      "Starter Pack",
      "Rising Ranker",
      // Catch-all
      "Fresh Face"
    ];
    var byLabel = {};
    allCands.forEach(function(c) {
      if (!byLabel[c.label]) byLabel[c.label] = [];
      byLabel[c.label].push(c);
    });
    Object.keys(byLabel).forEach(function(l) {
      byLabel[l].sort(function(a2, b2) {
        return b2.strength - a2.strength;
      });
    });
    var assigned = {};
    LABEL_ORDER.forEach(function(label) {
      (byLabel[label] || []).some(function(c) {
        if (!assigned[c.uid]) {
          assigned[c.uid] = { emoji: c.emoji, label: c.label, tooltip: c.tooltip };
          return true;
        }
      });
    });
    var usedTitles = {};
    allProfiles.forEach(function(p) {
      if (assigned[p.uid]) return;
      var picks = (p.movies || []).concat(p.tvShows || []);
      for (var fi = 0; fi < Math.min(picks.length, 5); fi++) {
        var pick = picks[fi];
        if (pick && !usedTitles[pick.id]) {
          usedTitles[pick.id] = true;
          var short = (pick.title || "").length > 22 ? pick.title.slice(0, 22) + "\u2026" : pick.title;
          var rankLabel = fi === 0 ? "#1" : fi === 1 ? "#2" : "#" + (fi + 1);
          var rankEmoji = fi === 0 ? "\u{1F947}" : fi === 1 ? "\u{1F948}" : "\u{1F949}";
          assigned[p.uid] = { emoji: rankEmoji, label: rankLabel + ": " + short, tooltip: "Top pick: " + pick.title };
          return;
        }
      }
      var top = picks[0];
      if (top && top.genre) {
        assigned[p.uid] = { emoji: "\u{1F39E}\uFE0F", label: top.genre + " Fan", tooltip: "Their top pick is " + top.genre };
      } else if (top && top.year) {
        var dec = Math.floor(parseInt(top.year) / 10) * 10;
        assigned[p.uid] = { emoji: "\u{1F4C5}", label: "Rooted in " + dec % 100 + "s", tooltip: "Top pick from " + top.year };
      } else {
        assigned[p.uid] = { emoji: "\u{1F3AB}", label: "Getting Started", tooltip: "Building their list" };
      }
    });
    var result = /* @__PURE__ */ new Map();
    allProfiles.forEach(function(p) {
      result.set(p.uid, assigned[p.uid] || { emoji: "\u{1F331}", label: "Fresh Face", tooltip: "Just joined!" });
    });
    return result;
  }

  // src/account.mjs
  var BATCH = 200;
  function createEraser({ db: db2, firebase: firebase2, uid }) {
    const doc = (collection, id) => db2.collection(collection).doc(id);
    return {
      async isErased() {
        return (await doc("deleted", uid).get({ source: "server" })).exists;
      },
      async sweep() {
        const mine = [
          // Likes it gave, and likes on its posts (found even once the posts are gone).
          db2.collectionGroup("likes").where("liker", "==", uid),
          db2.collectionGroup("likes").where("owner", "==", uid),
          db2.collection("activity").where("uid", "==", uid),
          db2.collection("follows").where("follower", "==", uid),
          db2.collection("follows").where("followee", "==", uid),
          db2.collection("blocks").where("blocker", "==", uid),
          doc("profiles", uid).collection("backups"),
          doc("profiles", uid).collection("diary"),
          doc("notify", uid).collection("devices")
        ];
        for (const query of mine) {
          const found = await query.get({ source: "server" });
          for (const part of chunks(found.docs, BATCH)) {
            await db2.runTransaction(async (tx) => {
              part.forEach((d) => tx.delete(d.ref));
            });
          }
        }
      },
      // In one commit, so there is never a mark beside rankings, or neither.
      async erase() {
        await db2.runTransaction(async (tx) => {
          const mark = await tx.get(doc("deleted", uid)), card = await tx.get(doc("users", uid));
          if (mark.exists) return;
          const name = card.exists ? card.data().username : null;
          const held = name ? await tx.get(doc("usernames", name)) : null;
          tx.set(doc("deleted", uid), { at: firebase2.firestore.FieldValue.serverTimestamp() });
          tx.delete(doc("profiles", uid));
          tx.delete(doc("users", uid));
          tx.delete(doc("notify", uid));
          if (held && held.exists && held.data().uid === uid) tx.delete(held.ref);
        });
      }
    };
  }
  function rankingsCopy(library, now = /* @__PURE__ */ new Date()) {
    const lists = {};
    ["movies", "tvShows", "watchlist", "tvWatchlist"].forEach((name) => {
      lists[name] = (library[name] || []).map((m) => ({ id: m.id, title: m.title, year: m.year || "", genre: m.genre || "" }));
    });
    return JSON.stringify({ app: "Movi", savedAt: now.toISOString(), ...lists }, null, 2);
  }

  // src/core/deletion.mjs
  async function deleteAccount(steps) {
    await steps.reauthenticate();
    steps.pause();
    try {
      await steps.erase();
    } catch (error) {
      let gone = false;
      try {
        gone = await steps.isErased();
      } catch {
      }
      if (!gone) {
        steps.resume();
        throw error;
      }
    }
    steps.forget();
    return finish(steps);
  }
  async function finishDeletion(steps) {
    if (!await steps.isErased()) return "active";
    steps.pause();
    return finish(steps);
  }
  async function finish(steps) {
    try {
      await steps.sweep();
      await steps.removeLogin();
    } catch {
      return "unfinished";
    }
    return "deleted";
  }
  var deletionPhrase = (username) => username || "DELETE";
  function confirmsDeletion(typed, username) {
    const text = String(typed).trim().replace(/^@/, "");
    return username ? text.toLowerCase() === username : text === "DELETE";
  }

  // src/core/joining.mjs
  async function joinExisting(steps) {
    if (!await steps.isEmpty()) return "in-use";
    if (!await steps.signIn()) {
      await steps.undo();
      return "not-found";
    }
    try {
      await steps.removeEmpty();
    } catch {
      return "leftover";
    }
    return "joined";
  }
  var accountProof = (providers) => providers.includes("apple.com") ? "apple" : providers.includes("password") ? "password" : "google";

  // src/core/qr.mjs
  var VERSIONS = [null, [16, 1, 10, 0], [28, 1, 16, 18], [44, 1, 26, 22], [32, 2, 18, 26], [43, 2, 24, 30], [27, 4, 16, 34]];
  var EXP = new Uint8Array(512);
  var LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 256) x ^= 285;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  var mul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0;
  function errorWords(data, count) {
    let gen = [1];
    for (let i = 0; i < count; i++) {
      const next = new Array(gen.length + 1).fill(0);
      gen.forEach((g, j) => {
        next[j] ^= g;
        next[j + 1] ^= mul(g, EXP[i]);
      });
      gen = next;
    }
    const rest = [...data, ...new Array(count).fill(0)];
    for (let i = 0; i < data.length; i++) {
      const lead = rest[i];
      if (lead) gen.forEach((g, j) => {
        rest[i + j] ^= mul(g, lead);
      });
    }
    return rest.slice(data.length);
  }
  var MASKS = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => r * c % 2 + r * c % 3 === 0,
    (r, c) => (r * c % 2 + r * c % 3) % 2 === 0,
    (r, c) => ((r + c) % 2 + r * c % 3) % 2 === 0
  ];
  function penalty(m) {
    const n = m.length;
    let score = 0, dark = 0;
    const line = (get) => {
      let run = 1;
      const bits = Array.from({ length: n }, (_, i) => get(i));
      for (let i = 1; i <= n; i++) {
        if (i < n && bits[i] === bits[i - 1]) run++;
        else {
          if (run >= 5) score += run - 2;
          run = 1;
        }
      }
      const text = bits.map((b) => b ? 1 : 0).join("");
      for (let i = 0; i + 11 <= n; i++) {
        const s = text.slice(i, i + 11);
        if (s === "10111010000" || s === "00001011101") score += 40;
      }
    };
    for (let i = 0; i < n; i++) {
      line((j) => m[i][j]);
      line((j) => m[j][i]);
    }
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (m[r][c]) dark++;
      if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3;
    }
    return score + Math.floor(Math.abs(dark * 100 / (n * n) - 50) / 5) * 10;
  }
  function qr(text) {
    const bytes = [...new TextEncoder().encode(text)];
    const version = VERSIONS.findIndex((v) => v && bytes.length + 2 <= v[0] * v[1]);
    if (version < 0) throw new Error("Too long for a QR code");
    const [perBlock, blocks, ecCount, align] = VERSIONS[version];
    const size = 17 + 4 * version;
    let bits = "0100" + bytes.length.toString(2).padStart(8, "0") + bytes.map((b) => b.toString(2).padStart(8, "0")).join("") + "0000";
    const words = bits.match(/.{1,8}/g).map((b) => parseInt(b.padEnd(8, "0"), 2)).slice(0, perBlock * blocks);
    for (let pad = 236; words.length < perBlock * blocks; pad ^= 236 ^ 17) words.push(pad);
    const data = Array.from({ length: blocks }, (_, i) => words.slice(i * perBlock, (i + 1) * perBlock));
    const ec = data.map((d) => errorWords(d, ecCount));
    const stream = [];
    for (let i = 0; i < perBlock; i++) data.forEach((d) => stream.push(d[i]));
    for (let i = 0; i < ecCount; i++) ec.forEach((e) => stream.push(e[i]));
    const base = Array.from({ length: size }, () => new Array(size).fill(void 0));
    const finder = (r0, c0) => {
      for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
        if (base[r0 + r] === void 0 || c0 + c < 0 || c0 + c >= size) continue;
        base[r0 + r][c0 + c] = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r % 6 === 0 || c % 6 === 0 || r >= 2 && r <= 4 && c >= 2 && c <= 4);
      }
    };
    finder(0, 0);
    finder(0, size - 7);
    finder(size - 7, 0);
    if (align) for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) base[align + r][align + c] = Math.max(Math.abs(r), Math.abs(c)) !== 1;
    for (let i = 8; i < size - 8; i++) {
      base[6][i] = i % 2 === 0;
      base[i][6] = i % 2 === 0;
    }
    const formatCells = [];
    for (let i = 0; i < 15; i++) {
      const a = i < 6 ? [i, 8] : i < 8 ? [i + 1, 8] : i === 8 ? [8, 7] : [8, 14 - i];
      const b = i < 8 ? [8, size - 1 - i] : [size - 15 + i, 8];
      formatCells.push([a, b]);
      base[a[0]][a[1]] = false;
      base[b[0]][b[1]] = false;
    }
    base[size - 8][8] = true;
    const free = [];
    for (let col = size - 1, up = true; col > 0; col -= 2, up = !up) {
      if (col === 6) col--;
      for (let i = 0; i < size; i++) {
        const r = up ? size - 1 - i : i;
        for (const c of [col, col - 1]) if (base[r][c] === void 0) free.push([r, c]);
      }
    }
    bits = stream.map((w) => w.toString(2).padStart(8, "0")).join("").padEnd(free.length, "0");
    let best = null;
    MASKS.forEach((mask, id) => {
      const m = base.map((row2) => [...row2]);
      free.forEach(([r, c], i) => {
        m[r][c] = bits[i] === "1" !== mask(r, c);
      });
      let rem = id << 10;
      for (let i = 14; i >= 10; i--) if (rem >> i & 1) rem ^= 1335 << i - 10;
      const format = (id << 10 | rem) ^ 21522;
      formatCells.forEach((cells, i) => cells.forEach(([r, c]) => {
        m[r][c] = (format >> i & 1) === 1;
      }));
      const score = penalty(m);
      if (!best || score < best.score) best = { m, score };
    });
    return best.m;
  }

  // src/core/likes.mjs
  var ending = (n) => n % 100 >= 11 && n % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
  function likedWhat(post) {
    if (!post) return "your post";
    const tv = !!post.isTV;
    if (post.type === "ranked" && post.movie && post.movie.title && Number.isInteger(post.rank)) return `your #${post.rank} ranking of ${post.movie.title}`;
    if (post.type === "review" && post.movie && post.movie.title) return `your review of ${post.movie.title}`;
    if (post.type === "top10") return `your top 10 ${tv ? "TV shows" : "movies"}`;
    if (post.type === "milestone" && Number.isInteger(post.count)) return `your ${post.count}${ending(post.count)} ${tv ? "TV show" : "movie"}`;
    if (post.type === "joined") return "your post about joining Movirank";
    return "your post";
  }
  function visibleLikers(likes, blocked = /* @__PURE__ */ new Set()) {
    return [...likes].filter((l) => !blocked.has(l.liker)).sort((a, b) => b.at - a.at || (a.liker < b.liker ? -1 : 1)).map((l) => l.liker);
  }
  function activityItems(likes, followers, me, blocked = /* @__PURE__ */ new Set(), limit = 50) {
    const keep = (uid) => uid !== me && !blocked.has(uid);
    const items = [
      ...likes.filter((l) => keep(l.liker)).map((l) => ({ kind: "like", uid: l.liker, post: l.post, at: l.at })),
      ...[...followers].filter(([uid, at]) => keep(uid) && at > 0).map(([uid, at]) => ({ kind: "follow", uid, at }))
    ];
    const order = { like: 0, follow: 1 };
    return items.sort((a, b) => b.at - a.at || order[a.kind] - order[b.kind] || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0)).slice(0, limit);
  }
  var unseen = (items, since) => items.filter((i) => i.at > since).length;

  // src/core/diary.mjs
  var DAY2 = /^(\d{4})-(\d{2})-(\d{2})$/;
  function dayOf(date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }
  function validDay(day, today) {
    const m = DAY2.exec(String(day));
    if (!m) return false;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const days = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return y >= 1888 && mo >= 1 && mo <= 12 && d >= 1 && d <= days[mo - 1] && day <= today;
  }
  function sortDiary(entries) {
    return [...entries].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0) || (b.at || 0) - (a.at || 0) || (a._id < b._id ? -1 : a._id > b._id ? 1 : 0));
  }
  function diaryMonths(entries) {
    const months = [];
    for (const entry of sortDiary(entries)) {
      const month = entry.day.slice(0, 7);
      if (!months.length || months[months.length - 1].month !== month) months.push({ month, entries: [] });
      months[months.length - 1].entries.push(entry);
    }
    return months;
  }
  function seenBefore(entries, titleId, isTV, wasRanked) {
    return !!wasRanked || entries.some((e) => String(e.titleId) === String(titleId) && !!e.isTV === !!isTV);
  }

  // src/social-ui.jsx
  var { useState, useEffect, useRef, useMemo, useCallback } = React;
  var EMPTY = { following: /* @__PURE__ */ new Map(), requested: /* @__PURE__ */ new Map(), followers: /* @__PURE__ */ new Map(), requests: /* @__PURE__ */ new Map(), blocked: /* @__PURE__ */ new Set(), ready: false };
  var SITE = "https://movirank.com";
  var profileLink = (card) => SITE + "/u/" + card.username;
  function useSocial(social2, user) {
    const uid = user ? user.uid : null;
    const [card, setCard] = useState(void 0);
    const [connections, setConnections] = useState(EMPTY);
    const [failed, setFailed] = useState(false);
    const reloadCard = useCallback(async () => {
      if (!social2 || !uid) return null;
      const got = (await social2.getCards([uid], { fresh: true })).get(uid) || null;
      setCard(got);
      return got;
    }, [social2, uid]);
    useEffect(() => {
      setCard(void 0);
      setConnections(EMPTY);
      setFailed(false);
      if (!social2 || !uid) return;
      let on = true;
      const fail = (e) => {
        console.error("Following couldn't load:", e);
        if (on) setFailed(true);
      };
      social2.getCards([uid], { fresh: true }).then((m) => {
        if (on) setCard(m.get(uid) || null);
      }, fail);
      const stop = social2.watchConnections(uid, (c) => {
        if (on) setConnections(c);
      }, fail);
      return () => {
        on = false;
        stop();
      };
    }, [social2, uid]);
    return { uid, card, setCard, reloadCard, connections, failed };
  }
  function Avatar({ person, size = 40 }) {
    const [failed, setFailed] = useState(false);
    const style = { width: size, height: size };
    return person && person.photoURL && !failed ? /* @__PURE__ */ React.createElement("img", { src: person.photoURL, alt: "", className: "person-avatar", style, referrerPolicy: "no-referrer", onError: () => setFailed(true) }) : /* @__PURE__ */ React.createElement("div", { className: "person-avatar person-avatar-ph", style: { ...style, fontSize: size * 0.42 } }, (person && person.displayName || "?")[0]);
  }
  function Modal({ title, onClose, children, closeLabel = "Close" }) {
    const box = useRef(null);
    useEffect(() => {
      const before = document.activeElement;
      if (box.current) box.current.focus();
      const key = (e) => {
        if (e.key === "Escape" && onClose) onClose();
      };
      document.addEventListener("keydown", key);
      return () => {
        document.removeEventListener("keydown", key);
        if (before && before.focus) before.focus();
      };
    }, []);
    return /* @__PURE__ */ React.createElement("div", { className: "import-overlay", onClick: onClose }, /* @__PURE__ */ React.createElement("div", { className: "import-modal social-modal", ref: box, tabIndex: -1, role: "dialog", "aria-modal": "true", "aria-label": title, onClick: (e) => e.stopPropagation() }, /* @__PURE__ */ React.createElement("h3", null, title), children, onClose && /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: onClose }, closeLabel))));
  }
  function FollowButton({ person, ctx, small }) {
    const { uid, connections, act, needUsername, onSignIn } = ctx;
    const [busy, setBusy] = useState(false);
    if (uid === person.uid) return null;
    const { following, requested, followers, blocked } = connections;
    const state = blocked.has(person.uid) ? "blocked" : following.has(person.uid) ? "following" : requested.has(person.uid) ? "requested" : "none";
    const label = { blocked: "Unblock", following: "Following", requested: "Requested", none: followers.has(person.uid) ? "Follow back" : person.isPrivate ? "Request" : "Follow" }[state];
    async function click(e) {
      e.stopPropagation();
      if (!uid) return onSignIn();
      if (needUsername()) return;
      if (state === "following" && person.isPrivate && !window.confirm(`Unfollow ${person.displayName}? You'd need to ask again to see their rankings.`)) return;
      setBusy(true);
      await act[{ blocked: "unblock", following: "unfollow", requested: "unfollow", none: "follow" }[state]](person);
      setBusy(false);
    }
    return /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "follow-btn" + (state === "none" ? " primary" : "") + (small ? " small" : ""),
        disabled: busy || uid && !connections.ready,
        "aria-pressed": state === "following",
        "aria-label": `${label} ${person.displayName}`,
        onClick: click
      },
      label
    );
  }
  function PersonRow({ person, ctx, note, badge, score, actions }) {
    const open = () => ctx.onViewProfile(person.uid);
    return /* @__PURE__ */ React.createElement("div", { className: "person-row", role: "button", tabIndex: 0, onClick: open, onKeyDown: (e) => {
      if (e.key === "Enter" && e.target === e.currentTarget) open();
    } }, /* @__PURE__ */ React.createElement(Avatar, { person }), /* @__PURE__ */ React.createElement("div", { className: "person-info" }, /* @__PURE__ */ React.createElement("div", { className: "person-name" }, person.displayName, person.isPrivate && /* @__PURE__ */ React.createElement("span", { title: "Private account" }, " \u{1F512}")), /* @__PURE__ */ React.createElement("div", { className: "person-username" }, person.username ? "@" + person.username : "No username yet", note ? ` \xB7 ${note}` : ""), badge && /* @__PURE__ */ React.createElement(BadgeChip, { badge, name: person.uid === ctx.uid ? null : person.displayName })), score != null && /* @__PURE__ */ React.createElement(
      MatchChip,
      {
        score,
        name: person.displayName,
        tipSide: "right",
        className: "compatibility-badge " + (score >= 70 ? "compatibility-high" : score >= 40 ? "compatibility-mid" : "compatibility-low")
      },
      score,
      "%"
    ), actions || /* @__PURE__ */ React.createElement(FollowButton, { person, ctx, small: true }));
  }
  function matchExplanation(name) {
    return `How alike ${name ? `your rankings and ${name}'s` : "your rankings"} are. It looks at the movies and shows you've both ranked: mostly whether you put them in similar places, and partly how many you have in common.`;
  }
  function MatchChip({ score, name, className, tipSide, children }) {
    const [open, setOpen] = useState(false);
    const close = (e) => {
      e.stopPropagation();
      setOpen(false);
    };
    const text = matchExplanation(name);
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        className: className + " has-tip",
        "aria-label": `${score}% match. ${text}`,
        onClick: (e) => {
          e.stopPropagation();
          setOpen(true);
        },
        onKeyDown: (e) => e.stopPropagation()
      },
      children,
      /* @__PURE__ */ React.createElement("span", { className: "personal-badge-tip" + (tipSide === "right" ? " tip-right" : ""), role: "tooltip" }, text)
    ), open && /* @__PURE__ */ React.createElement("div", { className: "badge-modal-backdrop", onClick: close }, /* @__PURE__ */ React.createElement("div", { className: "badge-modal", role: "dialog", "aria-modal": "true", "aria-label": `${score}% match`, onClick: (e) => e.stopPropagation() }, /* @__PURE__ */ React.createElement("button", { className: "badge-modal-close", "aria-label": "Close", onClick: close }, "\xD7"), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-emoji" }, score, "%"), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-label" }, "Match", name ? ` with ${name}` : ""), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-tooltip" }, text), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-who", style: { marginTop: 12, marginBottom: 0 } }, "100% would be the same titles in the same order."), /* @__PURE__ */ React.createElement("button", { className: "badge-modal-action", onClick: close, autoFocus: true }, "Got it"))));
  }
  function BadgeChip({ badge, name }) {
    const [open, setOpen] = useState(false);
    const close = (e) => {
      e.stopPropagation();
      setOpen(false);
    };
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        className: "personal-badge",
        "aria-label": `${badge.label}: ${badge.tooltip}`,
        onClick: (e) => {
          e.stopPropagation();
          setOpen(true);
        },
        onKeyDown: (e) => e.stopPropagation()
      },
      /* @__PURE__ */ React.createElement("span", { className: "personal-badge-emoji", "aria-hidden": "true" }, badge.emoji),
      /* @__PURE__ */ React.createElement("span", { className: "personal-badge-label" }, badge.label),
      /* @__PURE__ */ React.createElement("span", { className: "personal-badge-tip", role: "tooltip" }, badge.tooltip)
    ), open && /* @__PURE__ */ React.createElement("div", { className: "badge-modal-backdrop", onClick: close }, /* @__PURE__ */ React.createElement("div", { className: "badge-modal", role: "dialog", "aria-modal": "true", "aria-label": badge.label, onClick: (e) => e.stopPropagation() }, /* @__PURE__ */ React.createElement("button", { className: "badge-modal-close", "aria-label": "Close", onClick: close }, "\xD7"), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-emoji", "aria-hidden": "true" }, badge.emoji), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-label" }, badge.label), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-who" }, name ? `${name}'s award` : "Your award", " among the people you follow"), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-tooltip" }, badge.tooltip), /* @__PURE__ */ React.createElement("button", { className: "badge-modal-action", onClick: close, autoFocus: true }, "Got it"))));
  }
  function usePeople(ctx, uids) {
    const key = uids ? uids.join() : null;
    const [people, setPeople] = useState(null);
    useEffect(() => {
      if (key === null) return;
      let on = true;
      ctx.social.getCards(uids).then((m) => {
        if (on) setPeople(uids.map((u) => m.get(u)).filter(Boolean));
      }, (e) => {
        console.error(e);
        if (on) setPeople([]);
      });
      return () => {
        on = false;
      };
    }, [key]);
    return people;
  }
  var Loading = () => /* @__PURE__ */ React.createElement("div", { className: "social-loading" }, /* @__PURE__ */ React.createElement("div", { className: "spinner" }));
  var Empty = ({ children }) => /* @__PURE__ */ React.createElement("div", { className: "community-empty" }, children);
  function PeopleModal({ title, uids, ctx, onClose, empty }) {
    const people = usePeople(ctx, uids);
    return /* @__PURE__ */ React.createElement(Modal, { title, onClose }, uids === null ? /* @__PURE__ */ React.createElement("p", null, "These are visible to approved followers only.") : !people ? /* @__PURE__ */ React.createElement(Loading, null) : people.length === 0 ? /* @__PURE__ */ React.createElement("p", null, empty || "Nobody yet.") : /* @__PURE__ */ React.createElement("div", { className: "person-list" }, people.map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx: { ...ctx, onViewProfile: (u) => {
      onClose();
      ctx.onViewProfile(u);
    } } }))));
  }
  function UsernameField({ value, onChange, social: social2, uid, current, onState }) {
    const [state, setState] = useState({ text: "", ok: false });
    useEffect(() => {
      const problem = usernameProblem(value);
      const set = (s) => {
        setState(s);
        onState(s.ok);
      };
      if (problem) return set({ text: value ? problem : "", ok: false });
      if (value === current) return set({ text: "This is your username.", ok: true });
      set({ text: "Checking\u2026", ok: false });
      let on = true;
      const t = setTimeout(() => social2.usernameFree(value, uid).then(
        (free) => {
          if (on) set(free ? { text: "Available", ok: true } : { text: "That username is taken.", ok: false });
        },
        () => {
          if (on) set({ text: "Couldn't check. Try again in a moment.", ok: false });
        }
      ), 400);
      return () => {
        on = false;
        clearTimeout(t);
      };
    }, [value, current]);
    return /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Username"), /* @__PURE__ */ React.createElement("div", { className: "username-input" }, /* @__PURE__ */ React.createElement("span", null, "@"), /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "auth-input",
        value,
        maxLength: 20,
        autoCapitalize: "none",
        autoCorrect: "off",
        spellCheck: false,
        onChange: (e) => onChange(cleanUsername(e.target.value)),
        "aria-describedby": "username-state"
      }
    )), /* @__PURE__ */ React.createElement("small", { id: "username-state", role: "status", className: state.ok ? "ok" : "" }, state.text || "3 to 20 letters, numbers or underscores."));
  }
  function UsernameModal({ ctx, user, library, isPrivate, onDone, onLater, reason }) {
    const { social: social2 } = ctx;
    const [name, setName] = useState("");
    const [shown, setShown] = useState(user.displayName || "");
    const [choice, setChoice] = useState(null);
    const hidden = choice === null ? isPrivate : choice;
    const [ok, setOk] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => {
      let on = true;
      (async () => {
        for (const s of suggestUsernames(user.displayName || "", /* @__PURE__ */ new Set(), 6)) {
          if (await social2.usernameFree(s, user.uid).catch(() => false)) {
            if (on) setName((n) => n || s);
            return;
          }
        }
      })();
      return () => {
        on = false;
      };
    }, []);
    async function save() {
      const bad = displayNameProblem(shown);
      if (bad) return setError(bad);
      setBusy(true);
      setError("");
      try {
        const { card, created } = await social2.claimUsername(user, name, { displayName: shown, library, isPrivate: hidden });
        onDone(card, choice, created);
      } catch (e) {
        console.error("Couldn't claim the username:", e);
        setError(e.code === "taken" ? "Someone just took that username. Try another." : "Couldn't save. Check your connection and try again.");
        setBusy(false);
      }
    }
    return /* @__PURE__ */ React.createElement(Modal, { title: "Pick your username", onClose: onLater, closeLabel: "Later" }, /* @__PURE__ */ React.createElement("p", null, reason || "It's how friends find and follow you. You can change it later."), /* @__PURE__ */ React.createElement(UsernameField, { value: name, onChange: setName, social: social2, uid: user.uid, onState: setOk }), /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Name"), /* @__PURE__ */ React.createElement("input", { className: "auth-input", value: shown, maxLength: 50, onChange: (e) => setShown(e.target.value) })), /* @__PURE__ */ React.createElement("fieldset", { className: "social-choice" }, /* @__PURE__ */ React.createElement("legend", null, "Who can see your rankings?"), /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("input", { type: "radio", name: "privacy", checked: !hidden, onChange: () => setChoice(false) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, "Everyone"), /* @__PURE__ */ React.createElement("small", null, "Anyone can follow you and see your lists and activity."))), /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("input", { type: "radio", name: "privacy", checked: hidden, onChange: () => setChoice(true) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, "Followers you approve"), /* @__PURE__ */ React.createElement("small", null, "Your name and photo are visible; your lists and activity aren't.")))), error && /* @__PURE__ */ React.createElement("div", { className: "auth-error", role: "alert" }, error), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary social-wide", disabled: !ok || busy, onClick: save }, busy ? "Saving\u2026" : "Continue"));
  }
  function AccountModal({ ctx, user, card, isPrivate, onTogglePrivate, onInvite, onBackups, onDelete, onAddMethod, onClose, onToast, onCard }) {
    const { social: social2 } = ctx;
    const [view, setView] = useState("main");
    const [name, setName] = useState(card.username);
    const [shown, setShown] = useState(card.displayName);
    const [ok, setOk] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const changed = name !== card.username || shown.trim() !== card.displayName;
    async function save() {
      const bad = displayNameProblem(shown);
      if (bad) return setError(bad);
      setBusy(true);
      setError("");
      try {
        if (name !== card.username) await social2.claimUsername(user, name, { displayName: shown });
        else await social2.setDisplayName(user.uid, shown, card.username);
        await onCard();
        onToast("Saved.");
      } catch (e) {
        console.error("Couldn't save the account:", e);
        setError(e.code === "taken" ? "That username is taken." : "Couldn't save. Check your connection and try again.");
      }
      setBusy(false);
    }
    const [, setAdded] = useState(0);
    const methods = user.providerData.map((p) => p.providerId);
    async function add(kind) {
      setError("");
      try {
        if (await onAddMethod(kind)) setAdded((n) => n + 1);
      } catch (e) {
        setError(e.message);
      }
    }
    if (view === "blocked") return /* @__PURE__ */ React.createElement(BlockedModal, { ctx, onClose: () => setView("main") });
    return /* @__PURE__ */ React.createElement(Modal, { title: "Account", onClose }, /* @__PURE__ */ React.createElement(UsernameField, { value: name, onChange: setName, social: social2, uid: user.uid, current: card.username, onState: setOk }), /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Name"), /* @__PURE__ */ React.createElement("input", { className: "auth-input", value: shown, maxLength: 50, onChange: (e) => setShown(e.target.value) })), error && /* @__PURE__ */ React.createElement("div", { className: "auth-error", role: "alert" }, error), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary social-wide", disabled: !changed || !ok || busy, onClick: save }, busy ? "Saving\u2026" : "Save"), /* @__PURE__ */ React.createElement("label", { className: "social-switch" }, /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, "Private account"), /* @__PURE__ */ React.createElement("small", null, isPrivate ? "Only followers you approve see your lists and activity." : "Anyone can follow you and see your lists and activity.")), /* @__PURE__ */ React.createElement("input", { type: "checkbox", role: "switch", checked: isPrivate, onChange: onTogglePrivate })), /* @__PURE__ */ React.createElement("div", { className: "social-links" }, /* @__PURE__ */ React.createElement("button", { onClick: onInvite }, "Invite friends"), !methods.includes("apple.com") && /* @__PURE__ */ React.createElement("button", { onClick: () => add("apple") }, "Add Sign in with Apple"), !methods.includes("google.com") && /* @__PURE__ */ React.createElement("button", { onClick: () => add("google") }, "Add Google sign-in"), /* @__PURE__ */ React.createElement("button", { onClick: () => setView("blocked") }, "Blocked people", ctx.connections.blocked.size ? ` (${ctx.connections.blocked.size})` : ""), /* @__PURE__ */ React.createElement("button", { onClick: onBackups }, "Backups"), /* @__PURE__ */ React.createElement("button", { className: "social-danger", onClick: onDelete }, "Delete account")));
  }
  function BlockedModal({ ctx, onClose }) {
    const people = usePeople(ctx, [...ctx.connections.blocked]);
    return /* @__PURE__ */ React.createElement(Modal, { title: "Blocked people", onClose, closeLabel: "Back" }, /* @__PURE__ */ React.createElement("p", null, "They can't follow you or see your rankings while signed in, and aren't told."), !people ? /* @__PURE__ */ React.createElement(Loading, null) : people.length === 0 ? /* @__PURE__ */ React.createElement("p", null, "You haven't blocked anyone.") : /* @__PURE__ */ React.createElement("div", { className: "person-list" }, people.map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx: { ...ctx, onViewProfile: () => {
    } } }))));
  }
  function InviteModal({ card, onClose, onToast }) {
    const link = profileLink(card);
    const rows = useMemo(() => qr(link), [link]);
    const n = rows.length + 8;
    const path = rows.map((row2, r) => row2.map((dark, c) => dark ? `M${c + 4} ${r + 4}h1v1h-1z` : "").join("")).join("");
    const share = () => {
      if (navigator.share) navigator.share({ title: "Movirank", text: `Follow me on Movirank: @${card.username}`, url: link }).catch(() => {
      });
      else copy();
    };
    const copy = () => navigator.clipboard ? navigator.clipboard.writeText(link).then(() => onToast("Link copied."), () => onToast(link)) : onToast(link);
    const message = `Follow me on Movirank, where I rank the movies and shows I've seen: ${link}`;
    return /* @__PURE__ */ React.createElement(Modal, { title: "Invite friends", onClose }, /* @__PURE__ */ React.createElement("p", null, "They'll see your profile with a Follow button."), /* @__PURE__ */ React.createElement("svg", { className: "invite-qr", viewBox: `0 0 ${n} ${n}`, role: "img", "aria-label": `QR code for ${link}`, shapeRendering: "crispEdges" }, /* @__PURE__ */ React.createElement("rect", { width: n, height: n, fill: "#fff" }), /* @__PURE__ */ React.createElement("path", { d: path, fill: "#000" })), /* @__PURE__ */ React.createElement("div", { className: "invite-link" }, link.replace("https://", "")), /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: share }, "Share"), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: copy }, "Copy link")), /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("a", { className: "import-btn import-btn-secondary", href: `sms:?&body=${encodeURIComponent(message)}` }, "Text"), /* @__PURE__ */ React.createElement("a", { className: "import-btn import-btn-secondary", href: `mailto:?subject=${encodeURIComponent("Follow me on Movirank")}&body=${encodeURIComponent(message)}` }, "Email")));
  }
  function NewcomerModal({ onStartNew, onJoin, onJoined, onCancel }) {
    const [view, setView] = useState("ask");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function join(...how) {
      setBusy(true);
      setError("");
      try {
        if (await onJoin(...how)) onJoined();
      } catch (e) {
        setError(e.message);
        setPassword("");
        setBusy(false);
      }
    }
    return /* @__PURE__ */ React.createElement(Modal, { title: "Have you used Movirank before?", onClose: busy ? null : onCancel, closeLabel: "Cancel" }, /* @__PURE__ */ React.createElement("p", null, "This Apple Account is new to Movirank. If you have an account here or in the app, sign in to it so your rankings stay together."), view === "ask" ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary social-wide", onClick: () => setView("join") }, "I already have an account"), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary social-wide", onClick: onStartNew }, "I'm new here")) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary social-wide", disabled: busy, onClick: () => join() }, "Sign in with Google"), /* @__PURE__ */ React.createElement("form", { onSubmit: (e) => {
      e.preventDefault();
      if (email && password && !busy) join(email, password);
    } }, /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Email"), /* @__PURE__ */ React.createElement("input", { className: "auth-input", type: "email", autoComplete: "username", value: email, onChange: (e) => setEmail(e.target.value), disabled: busy })), /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Password"), /* @__PURE__ */ React.createElement("input", { className: "auth-input", type: "password", autoComplete: "current-password", value: password, onChange: (e) => setPassword(e.target.value), disabled: busy })), /* @__PURE__ */ React.createElement("button", { type: "submit", className: "import-btn import-btn-secondary social-wide", disabled: busy || !email || !password }, "Sign in with email")), error && /* @__PURE__ */ React.createElement("div", { className: "auth-error", role: "alert" }, error)));
  }
  function AddAppleModal({ onAdd, onClose }) {
    const [error, setError] = useState("");
    async function add() {
      setError("");
      try {
        if (await onAdd()) onClose();
      } catch (e) {
        setError(e.message);
      }
    }
    return /* @__PURE__ */ React.createElement(Modal, { title: "You're signed in", onClose, closeLabel: "Not now" }, /* @__PURE__ */ React.createElement("p", null, "Add Apple to your account to sign in with it from now on."), error && /* @__PURE__ */ React.createElement("div", { className: "auth-error", role: "alert" }, error), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary social-wide", onClick: add }, "Add Sign in with Apple"));
  }
  function DeleteAccountModal({ username, providers, counts, onSaveCopy, onConfirm, onClose }) {
    const [typed, setTyped] = useState("");
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const proof = accountProof(providers), hasPassword = proof === "password";
    const ready = confirmsDeletion(typed, username) && (!hasPassword || password);
    async function go(e) {
      e.preventDefault();
      if (!ready || busy) return;
      setBusy(true);
      setError("");
      try {
        await onConfirm(hasPassword ? password : null);
      } catch (err) {
        console.error("Couldn't delete the account:", err);
        setError(err.message);
        setPassword("");
        setBusy(false);
      }
    }
    return /* @__PURE__ */ React.createElement(Modal, { title: "Delete your account?", onClose: busy ? null : onClose, closeLabel: "Cancel" }, /* @__PURE__ */ React.createElement("p", null, /* @__PURE__ */ React.createElement("b", null, "This can't be undone."), " It removes your ", counts.ranked, " ranked ", counts.ranked === 1 ? "title" : "titles", ", your watchlists, backups, posts, reviews, likes, followers and who you follow", username ? /* @__PURE__ */ React.createElement(React.Fragment, null, ", and frees ", /* @__PURE__ */ React.createElement("b", null, "@", username)) : null, ". They go from this device too."), /* @__PURE__ */ React.createElement("p", null, "Copies on your other devices stay there until you clear them, but can't be uploaded again."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary social-wide", onClick: onSaveCopy, disabled: busy }, "Save a copy of my rankings first"), /* @__PURE__ */ React.createElement("form", { onSubmit: go }, /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Type ", /* @__PURE__ */ React.createElement("b", null, deletionPhrase(username)), " to confirm"), /* @__PURE__ */ React.createElement("input", { className: "auth-input", value: typed, onChange: (e) => setTyped(e.target.value), autoCapitalize: "none", autoCorrect: "off", autoComplete: "off", spellCheck: false, disabled: busy })), hasPassword ? /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Your password"), /* @__PURE__ */ React.createElement("input", { className: "auth-input", type: "password", autoComplete: "current-password", value: password, onChange: (e) => setPassword(e.target.value), disabled: busy })) : /* @__PURE__ */ React.createElement("p", null, /* @__PURE__ */ React.createElement("small", null, "You'll be asked to sign in with ", proof === "apple" ? "Apple" : "Google", " once more.")), error && /* @__PURE__ */ React.createElement("div", { className: "auth-error", role: "alert" }, error), /* @__PURE__ */ React.createElement("button", { type: "submit", className: "import-btn social-wide social-delete", disabled: !ready || busy }, busy ? "Deleting\u2026" : "Delete my account")));
  }
  var REASONS = [["name", "Their name or username"], ["photo", "Their photo"], ["titles", "Titles they added"], ["harassment", "Harassment"], ["other", "Something else"]];
  function ReportModal({ person, ctx, onClose, onToast, post }) {
    const reasons = post ? [["review", "What this review says"], ...REASONS] : REASONS;
    const [reason, setReason] = useState(post ? "review" : "name");
    const [details, setDetails] = useState("");
    const [busy, setBusy] = useState(false);
    async function send() {
      setBusy(true);
      try {
        await ctx.social.report(ctx.uid, person.uid, reason, details, post && post._id);
        onToast("Thanks. We'll take a look.");
        onClose();
      } catch (e) {
        console.error(e);
        onToast("Couldn't send the report. Try again.");
        setBusy(false);
      }
    }
    return /* @__PURE__ */ React.createElement(Modal, { title: `Report ${person.displayName}`, onClose, closeLabel: "Cancel" }, /* @__PURE__ */ React.createElement("fieldset", { className: "social-choice" }, /* @__PURE__ */ React.createElement("legend", null, "What's wrong?"), reasons.map(([id, text]) => /* @__PURE__ */ React.createElement("label", { key: id }, /* @__PURE__ */ React.createElement("input", { type: "radio", name: "reason", checked: reason === id, onChange: () => setReason(id) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, text))))), /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Anything else? (optional)"), /* @__PURE__ */ React.createElement("textarea", { className: "auth-input", rows: 3, maxLength: 500, value: details, onChange: (e) => setDetails(e.target.value) })), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary social-wide", disabled: busy, onClick: send }, "Send report"));
  }
  function ProfileHeader({ person, ctx, score, onToast }) {
    const [lists, setLists] = useState({ followers: void 0, following: void 0 });
    const [open, setOpen] = useState(null);
    const [menu, setMenu] = useState(false);
    const [reporting, setReporting] = useState(false);
    const { social: social2, uid, connections, act } = ctx;
    const iFollow = connections.following.has(person.uid);
    useEffect(() => {
      let on = true;
      setLists({ followers: void 0, following: void 0 });
      if (!uid) return;
      Promise.all([social2.people(person.uid, "followee"), social2.people(person.uid, "follower")]).then(([followers, following]) => {
        if (on) setLists({ followers, following });
      }, (e) => {
        console.error(e);
        if (on) setLists({ followers: null, following: null });
      });
      return () => {
        on = false;
      };
    }, [person.uid, uid, iFollow]);
    const count = (list) => list === void 0 ? "\u2013" : list === null ? "\u{1F512}" : list.length >= 200 ? "200+" : list.length;
    const followsMe = connections.followers.has(person.uid);
    const blocked = connections.blocked.has(person.uid);
    return /* @__PURE__ */ React.createElement("div", { className: "profile-social" }, /* @__PURE__ */ React.createElement("div", { className: "person-username" }, "@", person.username, followsMe && /* @__PURE__ */ React.createElement("span", { className: "follows-you" }, "Follows you")), uid && /* @__PURE__ */ React.createElement("div", { className: "profile-counts" }, /* @__PURE__ */ React.createElement("button", { disabled: !lists.followers, onClick: () => setOpen("followers") }, /* @__PURE__ */ React.createElement("b", null, count(lists.followers)), " ", lists.followers && lists.followers.length === 1 ? "follower" : "followers"), /* @__PURE__ */ React.createElement("button", { disabled: !lists.following, onClick: () => setOpen("following") }, /* @__PURE__ */ React.createElement("b", null, count(lists.following)), " following"), score != null && /* @__PURE__ */ React.createElement(MatchChip, { score, name: person.displayName, className: "profile-match" }, /* @__PURE__ */ React.createElement("b", null, score, "%"), " match")), /* @__PURE__ */ React.createElement("div", { className: "profile-actions" }, /* @__PURE__ */ React.createElement(FollowButton, { person, ctx }), uid && uid !== person.uid && /* @__PURE__ */ React.createElement("button", { className: "follow-btn", "aria-haspopup": "menu", "aria-expanded": menu, "aria-label": "More", onClick: () => setMenu((m) => !m) }, "\u2022\u2022\u2022")), menu && /* @__PURE__ */ React.createElement("div", { className: "social-links profile-menu", role: "menu" }, followsMe && /* @__PURE__ */ React.createElement("button", { role: "menuitem", onClick: () => {
      setMenu(false);
      act.removeFollower(person);
    } }, "Remove follower"), /* @__PURE__ */ React.createElement("button", { role: "menuitem", onClick: () => {
      setMenu(false);
      if (blocked) act.unblock(person);
      else if (window.confirm(`Block ${person.displayName}? You'll stop following each other, and they won't be told.`)) act.block(person);
    } }, blocked ? "Unblock" : "Block"), /* @__PURE__ */ React.createElement("button", { role: "menuitem", onClick: () => {
      setMenu(false);
      setReporting(true);
    } }, "Report")), open && /* @__PURE__ */ React.createElement(PeopleModal, { title: open === "followers" ? "Followers" : "Following", uids: lists[open], ctx, onClose: () => setOpen(null) }), reporting && /* @__PURE__ */ React.createElement(ReportModal, { person, ctx, onClose: () => setReporting(false), onToast }));
  }
  function ReviewText({ review, mine }) {
    const [shown, setShown] = useState(false);
    if (!mine && hasSlur(review.text)) return /* @__PURE__ */ React.createElement("p", { className: "review-text review-hidden" }, "Review hidden");
    if (review.spoilers && !shown && !mine) {
      return /* @__PURE__ */ React.createElement("button", { className: "review-spoiler", onClick: (e) => {
        e.stopPropagation();
        setShown(true);
      } }, "Has spoilers. Show the review");
    }
    return /* @__PURE__ */ React.createElement("p", { className: "review-text" }, review.text);
  }
  function ReviewEditor({ review, onSave, onCancel }) {
    const [text, setText] = useState(review ? review.text : "");
    const [spoilers, setSpoilers] = useState(review ? !!review.spoilers : false);
    const [busy, setBusy] = useState(false);
    const n = reviewLength(text);
    const problem = reviewProblem(text);
    async function save() {
      if (problem) return;
      setBusy(true);
      if (!await onSave(cleanReview(text), spoilers)) setBusy(false);
    }
    return /* @__PURE__ */ React.createElement("div", { className: "review-editor" }, /* @__PURE__ */ React.createElement(
      "textarea",
      {
        className: "auth-input",
        rows: 4,
        autoFocus: true,
        value: text,
        onChange: (e) => setText(e.target.value),
        placeholder: "What did you think?",
        "aria-label": "Your review"
      }
    ), /* @__PURE__ */ React.createElement("div", { className: "review-editor-row" }, /* @__PURE__ */ React.createElement("label", { className: "review-spoiler-check" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: spoilers, onChange: (e) => setSpoilers(e.target.checked) }), " Has spoilers"), /* @__PURE__ */ React.createElement("span", { className: "review-count" + (n > REVIEW_LIMIT ? " over" : "") }, n, "/", REVIEW_LIMIT)), n > 0 && n <= REVIEW_LIMIT && problem && /* @__PURE__ */ React.createElement("p", { className: "review-problem", role: "alert" }, problem), /* @__PURE__ */ React.createElement("div", { className: "review-editor-row" }, /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", onClick: onCancel, disabled: busy }, "Cancel"), /* @__PURE__ */ React.createElement("button", { className: "title-page-btn primary", onClick: save, disabled: busy || !!problem }, busy ? "Saving\u2026" : review ? "Save" : "Post review")));
  }
  function TitleReviews({ ctx, movie, isTV, myRank, startWriting, timeAgo: timeAgo2 }) {
    const following = useMemo(() => [...ctx.connections.following.keys()].sort(), [ctx.connections.following]);
    const [reviews, setReviews] = useState(null);
    const [writing, setWriting] = useState(!!startWriting);
    const [reporting, setReporting] = useState(null);
    const [again, setAgain] = useState(0);
    useEffect(() => {
      if (!ctx.social || !movie) return;
      let on = true;
      ctx.social.reviewsOf(movie.id, isTV, ctx.uid, following).then((r) => {
        if (on) setReviews(r);
      });
      return () => {
        on = false;
      };
    }, [movie && movie.id, isTV, ctx.uid, following.join(), again]);
    useEffect(() => {
      if (startWriting) setWriting(true);
    }, [startWriting]);
    const shown = useMemo(() => titleReviews(reviews || [], ctx.uid, new Set(following), ctx.connections.blocked), [reviews, following, ctx.connections.blocked, ctx.uid]);
    const people = usePeople(ctx, reviews ? [...new Set(shown.map((r) => r.uid))] : null);
    if (!ctx.social || !movie) return null;
    const mine = shown.find((r) => r.uid === ctx.uid) || null;
    const canWrite = !!ctx.uid && myRank != null;
    const named = new Map((people || []).map((p) => [p.uid, p]));
    const others = shown.filter((r) => r.uid !== ctx.uid);
    if (reviews && !others.length && !mine && !canWrite) return null;
    async function save(text, spoilers) {
      if (ctx.needUsername()) return false;
      try {
        await ctx.social.saveReview(ctx.uid, { movie, isTV, rank: myRank, text, spoilers, isPrivate: ctx.isPrivate, identity: ctx.identity() }, mine);
        setWriting(false);
        setAgain((a) => a + 1);
        ctx.toast(mine ? "Review saved" : "Review posted");
        return true;
      } catch (e) {
        console.error(e);
        ctx.toast("Couldn't save the review. Check your connection and try again.");
        return false;
      }
    }
    async function remove() {
      if (!window.confirm("Delete your review? Its likes go with it.")) return;
      try {
        await ctx.social.deleteReview(mine);
        setAgain((a) => a + 1);
        ctx.toast("Review deleted");
      } catch (e) {
        console.error(e);
        ctx.toast("Couldn't delete the review. Try again.");
      }
    }
    const head = (r, person) => /* @__PURE__ */ React.createElement("div", { className: "review-head" }, /* @__PURE__ */ React.createElement("button", { className: "feed-avatar", "aria-label": `See ${person.displayName}'s profile`, onClick: () => ctx.onViewProfile(r.uid) }, /* @__PURE__ */ React.createElement(Avatar, { person, size: 28 })), /* @__PURE__ */ React.createElement("button", { className: "review-name", onClick: () => ctx.onViewProfile(r.uid) }, r.uid === ctx.uid ? "You" : person.displayName), Number.isInteger(r.rank) && /* @__PURE__ */ React.createElement("span", { className: "review-rank" }, r.uid === ctx.uid ? "rank" : "ranks", " it #", r.rank), /* @__PURE__ */ React.createElement("span", { className: "activity-time" }, timeAgo2(r.at), r.editedAt ? " \xB7 edited" : ""));
    return /* @__PURE__ */ React.createElement("section", { className: "reviews", "aria-label": "Reviews" }, /* @__PURE__ */ React.createElement("h3", { className: "reviews-title" }, "Reviews", others.length + (mine ? 1 : 0) > 0 ? ` (${others.length + (mine ? 1 : 0)})` : ""), writing && canWrite ? /* @__PURE__ */ React.createElement(ReviewEditor, { review: mine, onSave: save, onCancel: () => setWriting(false) }) : mine ? /* @__PURE__ */ React.createElement("div", { className: "review mine" }, head(mine, { ...ctx.identity(), uid: ctx.uid }), /* @__PURE__ */ React.createElement(ReviewText, { review: mine, mine: true }), mine.spoilers && /* @__PURE__ */ React.createElement("div", { className: "review-rank" }, "Marked as having spoilers"), /* @__PURE__ */ React.createElement("div", { className: "review-actions" }, /* @__PURE__ */ React.createElement("button", { onClick: () => setWriting(true) }, "Edit"), /* @__PURE__ */ React.createElement("button", { onClick: remove }, "Delete"))) : canWrite ? /* @__PURE__ */ React.createElement("button", { className: "title-page-btn review-write", onClick: () => {
      if (!ctx.needUsername()) setWriting(true);
    } }, "Write a review") : null, !reviews ? /* @__PURE__ */ React.createElement(Loading, null) : others.filter((r) => named.has(r.uid)).map((r) => /* @__PURE__ */ React.createElement("div", { key: r._id, className: "review" }, head(r, named.get(r.uid)), /* @__PURE__ */ React.createElement(ReviewText, { review: r }), ctx.uid && /* @__PURE__ */ React.createElement("div", { className: "review-actions" }, /* @__PURE__ */ React.createElement("button", { onClick: () => setReporting(r) }, "Report")))), reporting && named.get(reporting.uid) && /* @__PURE__ */ React.createElement(ReportModal, { person: named.get(reporting.uid), post: reporting, ctx, onClose: () => setReporting(null), onToast: ctx.toast }));
  }
  var shownDay = (day) => (/* @__PURE__ */ new Date(day + "T12:00:00")).toLocaleDateString(void 0, { month: "short", day: "numeric", year: "numeric" });
  function WatchForm({ entry, rewatch, onSave, onCancel, onRemove }) {
    const today = dayOf(/* @__PURE__ */ new Date());
    const [day, setDay] = useState(entry ? entry.day : today);
    const [again, setAgain] = useState(entry ? !!entry.rewatch : !!rewatch);
    const [busy, setBusy] = useState(false);
    const ok = validDay(day, today);
    async function run(work) {
      setBusy(true);
      if (!await work()) setBusy(false);
    }
    return /* @__PURE__ */ React.createElement("form", { className: "watch-form", onSubmit: (e) => {
      e.preventDefault();
      if (ok) run(() => onSave({ day, rewatch: again }));
    } }, /* @__PURE__ */ React.createElement("label", { className: "watch-form-day" }, "Watched ", /* @__PURE__ */ React.createElement("input", { className: "auth-input", type: "date", value: day, min: "1888-01-01", max: today, required: true, onChange: (e) => setDay(e.target.value) })), /* @__PURE__ */ React.createElement("label", { className: "review-spoiler-check" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: again, onChange: (e) => setAgain(e.target.checked) }), " Seen it before"), /* @__PURE__ */ React.createElement("div", { className: "review-editor-row" }, onRemove && /* @__PURE__ */ React.createElement("button", { type: "button", className: "title-page-btn", disabled: busy, onClick: () => run(onRemove) }, "Remove"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "title-page-btn", disabled: busy, onClick: onCancel }, "Cancel"), /* @__PURE__ */ React.createElement("button", { type: "submit", className: "title-page-btn primary", disabled: busy || !ok }, busy ? "Saving\u2026" : "Save")));
  }
  function TitleDiary({ ctx, movie, isTV, isRanked }) {
    const [watches, setWatches] = useState(null);
    const [editing, setEditing] = useState(null);
    const [again, setAgain] = useState(0);
    const signedIn = !!(ctx.social && ctx.uid);
    useEffect(() => {
      if (!signedIn || !movie) return;
      let on = true;
      ctx.social.watchesOfTitle(ctx.uid, movie.id, isTV).then(
        (w) => {
          if (on) setWatches(sortDiary(w));
        },
        (e) => {
          console.error("Diary couldn't load:", e);
          if (on) setWatches([]);
        }
      );
      return () => {
        on = false;
      };
    }, [ctx.uid, movie && movie.id, isTV, again]);
    if (!signedIn || !movie) return null;
    async function act(work, said) {
      try {
        await work();
        setEditing(null);
        setAgain((a) => a + 1);
        ctx.toast(said);
        return true;
      } catch (e) {
        console.error(e);
        ctx.toast("Couldn't update your diary. Check your connection and try again.");
        return false;
      }
    }
    const list = watches || [];
    return /* @__PURE__ */ React.createElement("section", { className: "diary", "aria-label": "Diary" }, /* @__PURE__ */ React.createElement("div", { className: "diary-head" }, /* @__PURE__ */ React.createElement("h3", { className: "reviews-title" }, "Diary"), editing === null && /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", onClick: () => setEditing("new") }, "Log a watch")), editing === "new" && /* @__PURE__ */ React.createElement(
      WatchForm,
      {
        rewatch: seenBefore(list, movie.id, isTV, isRanked),
        onCancel: () => setEditing(null),
        onSave: (w) => act(() => ctx.social.logWatch(ctx.uid, { movie, isTV, ...w }), "Added to your diary")
      }
    ), watches && !list.length && editing !== "new" && /* @__PURE__ */ React.createElement("p", { className: "diary-empty" }, "Keep track of when you watched it."), list.map((w) => editing && editing._id === w._id ? /* @__PURE__ */ React.createElement(
      WatchForm,
      {
        key: w._id,
        entry: w,
        onCancel: () => setEditing(null),
        onSave: (c) => act(() => ctx.social.changeWatch(ctx.uid, w._id, c), "Diary updated"),
        onRemove: () => act(() => ctx.social.deleteWatch(ctx.uid, w._id), "Taken out of your diary")
      }
    ) : /* @__PURE__ */ React.createElement("div", { key: w._id, className: "diary-watch" }, /* @__PURE__ */ React.createElement("span", null, "Watched ", shownDay(w.day), w.rewatch ? /* @__PURE__ */ React.createElement("span", { className: "review-rank" }, " \xB7 Rewatch") : null), editing === null && /* @__PURE__ */ React.createElement("button", { className: "diary-edit", onClick: () => setEditing(w) }, "Change"))));
  }
  function DiaryList({ ctx, uid, onMovieClick }) {
    const [entries, setEntries] = useState(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (!ctx.social) return;
      let on = true;
      setEntries(null);
      setFailed(false);
      ctx.social.diary(uid).then((e) => {
        if (on) setEntries(e);
      }, (e) => {
        console.error("Diary couldn't load:", e);
        if (on) setFailed(true);
      });
      return () => {
        on = false;
      };
    }, [uid]);
    if (failed) return /* @__PURE__ */ React.createElement("p", { className: "diary-empty" }, "Couldn't load the diary.");
    if (!entries) return /* @__PURE__ */ React.createElement(Loading, null);
    if (!entries.length) return /* @__PURE__ */ React.createElement("p", { className: "diary-empty" }, uid === ctx.uid ? "Nothing logged yet. Log a watch from any title's page." : "Nothing logged yet.");
    return /* @__PURE__ */ React.createElement("div", { className: "diary-list" }, diaryMonths(entries).map((m) => /* @__PURE__ */ React.createElement("section", { key: m.month, "aria-label": m.month }, /* @__PURE__ */ React.createElement("h3", { className: "diary-month" }, (/* @__PURE__ */ new Date(m.month + "-01T12:00:00")).toLocaleDateString(void 0, { month: "long", year: "numeric" })), m.entries.map((e) => {
      const date = /* @__PURE__ */ new Date(e.day + "T12:00:00");
      const movie = { id: e.titleId, title: e.title, year: e.year, poster: e.poster };
      return /* @__PURE__ */ React.createElement("button", { key: e._id, className: "diary-row", onClick: () => onMovieClick(movie, !!e.isTV) }, /* @__PURE__ */ React.createElement("span", { className: "diary-date" }, /* @__PURE__ */ React.createElement("strong", null, date.getDate()), /* @__PURE__ */ React.createElement("small", null, date.toLocaleDateString(void 0, { weekday: "short" }))), e.poster ? /* @__PURE__ */ React.createElement("img", { src: "https://image.tmdb.org/t/p/w92" + e.poster, alt: "", className: "activity-poster" }) : /* @__PURE__ */ React.createElement("span", { className: "activity-poster diary-noposter" }), /* @__PURE__ */ React.createElement("span", { className: "diary-title" }, /* @__PURE__ */ React.createElement("strong", null, e.title), /* @__PURE__ */ React.createElement("small", null, [e.year, e.isTV ? "TV" : "", e.rewatch ? "Rewatch" : ""].filter(Boolean).join(" \xB7 "))));
    }))));
  }
  function Likes({ ev, likers, ctx, onToggle, onShow }) {
    const mine = ev.uid === ctx.uid;
    const liked = likers.includes(ctx.uid);
    const n = likers.length;
    const who = ev.displayName || "this";
    return /* @__PURE__ */ React.createElement("div", { className: "like-group", onClick: (e) => e.stopPropagation() }, !mine && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "like-btn" + (liked ? " liked" : ""),
        "aria-pressed": liked,
        "aria-label": liked ? "Unlike" : "Like",
        title: liked ? "Unlike" : "Like",
        onClick: () => onToggle(ev, liked)
      },
      liked ? "\u2665" : "\u2661"
    ), n > 0 && /* @__PURE__ */ React.createElement("button", { className: "like-count", "aria-label": `${n} ${n === 1 ? "like" : "likes"}. See who liked it.`, onClick: () => onShow(ev) }, mine && "\u2665 ", n));
  }
  function FeedPost({ ev, person, ctx, onMovieClick, timeAgo: timeAgo2, likes }) {
    const label = ev.isTV ? "TV show" : "movie";
    const name = /* @__PURE__ */ React.createElement("strong", null, person ? person.displayName : ev.displayName);
    const ending2 = (n) => n % 100 >= 11 && n % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
    const text = ev.type === "ranked" && ev.movie ? /* @__PURE__ */ React.createElement(React.Fragment, null, name, " ranked ", /* @__PURE__ */ React.createElement("strong", null, ev.movie.title), " at #", ev.rank, ev.isTV ? " (TV)" : "") : ev.type === "top10" ? /* @__PURE__ */ React.createElement(React.Fragment, null, name, "\u2019s top 10 ", ev.isTV ? "TV shows" : "movies", " changed") : ev.type === "milestone" ? /* @__PURE__ */ React.createElement(React.Fragment, null, "\u{1F389} ", name, " ranked their ", ev.count, ending2(ev.count), " ", label, "!") : ev.type === "joined" ? /* @__PURE__ */ React.createElement(React.Fragment, null, name, " joined Movirank!") : ev.type === "review" && ev.movie ? /* @__PURE__ */ React.createElement(React.Fragment, null, name, " reviewed ", /* @__PURE__ */ React.createElement("strong", null, ev.movie.title), ev.isTV ? " (TV)" : "", Number.isInteger(ev.rank) ? /* @__PURE__ */ React.createElement("span", { className: "review-rank" }, " \xB7 ranks it #", ev.rank) : null) : null;
    if (!text) return null;
    const aboutTitle = (ev.type === "ranked" || ev.type === "review") && ev.movie;
    const open = aboutTitle ? () => onMovieClick(ev.movie, !!ev.isTV) : () => ctx.onViewProfile(ev.uid);
    return /* @__PURE__ */ React.createElement("div", { className: "activity-item clickable", role: "button", tabIndex: 0, onClick: open, onKeyDown: (e) => {
      if (e.key === "Enter" && e.target === e.currentTarget) open();
    } }, /* @__PURE__ */ React.createElement("button", { className: "feed-avatar", "aria-label": `See ${person ? person.displayName : ev.displayName}'s profile`, onClick: (e) => {
      e.stopPropagation();
      ctx.onViewProfile(ev.uid);
    } }, /* @__PURE__ */ React.createElement(Avatar, { person: person || ev, size: 34 })), /* @__PURE__ */ React.createElement("div", { className: "activity-text" }, text, ev.type === "review" && /* @__PURE__ */ React.createElement(ReviewText, { review: ev, mine: ev.uid === ctx.uid })), aboutTitle && ev.movie.poster && /* @__PURE__ */ React.createElement("img", { src: "https://image.tmdb.org/t/p/w92" + ev.movie.poster, alt: "", className: "activity-poster" }), /* @__PURE__ */ React.createElement("div", { className: "activity-time" }, timeAgo2(ev.timestamp)), likes && /* @__PURE__ */ React.createElement(Likes, { ev: { ...ev, displayName: person ? person.displayName : ev.displayName }, ctx, ...likes }));
  }
  function Feed({ ctx, onMovieClick, timeAgo: timeAgo2, onFind, onLoaded }) {
    const { social: social2, uid, connections } = ctx;
    const uids = useMemo(() => [...connections.following.keys(), uid].sort(), [connections.following, uid]);
    const key = uids.join();
    const [posts, setPosts] = useState(null);
    const [people, setPeople] = useState(/* @__PURE__ */ new Map());
    const [shown, setShown] = useState(20);
    const [likes, setLikes] = useState(/* @__PURE__ */ new Map());
    const [showing, setShowing] = useState(null);
    useEffect(() => {
      if (!connections.ready) return;
      let on = true;
      social2.feed(uids, 60).then(async (p) => {
        const cards = await social2.getCards([...new Set(p.map((e) => e.uid))]);
        if (on) {
          setPeople(cards);
          setPosts(p);
        }
      }).catch((e) => {
        console.error("Feed couldn't load:", e);
        if (on) setPosts([]);
      }).finally(() => {
        if (on && onLoaded) onLoaded();
      });
      return () => {
        on = false;
      };
    }, [key, connections.ready]);
    useEffect(() => {
      if (!posts) return;
      const want = posts.slice(0, shown).map((p) => p._id).filter((id) => !likes.has(id));
      if (!want.length) return;
      let on = true;
      social2.likes(want).then((got) => {
        if (on) setLikes((m) => new Map([...m, ...got]));
      });
      return () => {
        on = false;
      };
    }, [posts, shown]);
    async function toggle(ev, liked) {
      if (ctx.needUsername()) return;
      const before = likes.get(ev._id) || [];
      const after = liked ? before.filter((l) => l.liker !== uid) : [...before, { liker: uid, at: Date.now() }];
      setLikes((m) => new Map(m).set(ev._id, after));
      try {
        await (liked ? social2.unlike(uid, ev) : social2.like(uid, ev));
      } catch (e) {
        console.error(e);
        setLikes((m) => new Map(m).set(ev._id, before));
        ctx.toast(liked ? "Couldn't take the like back. Try again." : "Couldn't like that. Check your connection and try again.");
      }
    }
    if (!posts) return /* @__PURE__ */ React.createElement(Loading, null);
    const others = posts.filter((p) => p.uid !== uid);
    const likersOf = (ev) => visibleLikers(likes.get(ev._id) || [], connections.blocked);
    return /* @__PURE__ */ React.createElement(React.Fragment, null, connections.following.size === 0 && /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "Your feed shows what people you follow are ranking."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: onFind }, "Find people")), connections.following.size > 0 && others.length === 0 && /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "Nothing yet from the people you follow.")), /* @__PURE__ */ React.createElement("div", { className: "activity-feed" }, posts.slice(0, shown).map((ev) => /* @__PURE__ */ React.createElement(
      FeedPost,
      {
        key: ev._id,
        ev,
        person: people.get(ev.uid),
        ctx,
        onMovieClick,
        timeAgo: timeAgo2,
        likes: likes.has(ev._id) ? { likers: likersOf(ev), onToggle: toggle, onShow: setShowing } : null
      }
    )), posts.length > shown && /* @__PURE__ */ React.createElement("button", { className: "activity-more", onClick: () => setShown((s) => s + 20) }, "Show more")), showing && /* @__PURE__ */ React.createElement(PeopleModal, { title: "Liked by", uids: likersOf(showing), ctx, onClose: () => setShowing(null) }));
  }
  function useActivity(ctx, active) {
    const [likes, setLikes] = useState(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (!ctx.uid) return;
      let on = true;
      ctx.social.likesOnMine(ctx.uid).then((l) => {
        if (on) {
          setLikes(l);
          setFailed(false);
        }
      }, (e) => {
        console.error("Activity couldn't load:", e);
        if (on) setFailed(true);
      });
      return () => {
        on = false;
      };
    }, [ctx.uid, active]);
    const items = useMemo(
      () => activityItems(likes || [], ctx.connections.followers, ctx.uid, ctx.connections.blocked),
      [likes, ctx.connections.followers, ctx.connections.blocked, ctx.uid]
    );
    return { items, ready: likes !== null && ctx.connections.ready, failed };
  }
  function Activity({ ctx, activity, since, onMovieClick, timeAgo: timeAgo2 }) {
    const people = usePeople(ctx, activity.ready ? [...new Set(activity.items.map((i) => i.uid))] : null);
    if (activity.failed && !activity.ready) return /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "Activity couldn't load. Check your connection and try again."));
    if (!activity.ready || !people) return /* @__PURE__ */ React.createElement(Loading, null);
    const named = new Map(people.map((p) => [p.uid, p]));
    const items = activity.items.filter((i) => named.has(i.uid));
    if (!items.length) return /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "When people like your posts or follow you, you'll see it here."));
    return /* @__PURE__ */ React.createElement("div", { className: "activity-feed" }, items.map((i) => {
      const person = named.get(i.uid);
      const post = i.post;
      const aboutTitle = i.kind === "like" && (post.type === "ranked" || post.type === "review") && post.movie;
      const open = aboutTitle ? () => onMovieClick(post.movie, !!post.isTV) : () => ctx.onViewProfile(i.uid);
      return /* @__PURE__ */ React.createElement(
        "div",
        {
          key: i.kind + i.uid + (post ? post._id : ""),
          className: "activity-item clickable" + (i.at > since ? " unseen" : ""),
          role: "button",
          tabIndex: 0,
          onClick: open,
          onKeyDown: (e) => {
            if (e.key === "Enter" && e.target === e.currentTarget) open();
          }
        },
        /* @__PURE__ */ React.createElement("button", { className: "feed-avatar", "aria-label": `See ${person.displayName}'s profile`, onClick: (e) => {
          e.stopPropagation();
          ctx.onViewProfile(i.uid);
        } }, /* @__PURE__ */ React.createElement(Avatar, { person, size: 34 })),
        /* @__PURE__ */ React.createElement("div", { className: "activity-text" }, i.kind === "like" ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("strong", null, person.displayName), " liked ", likedWhat(post)) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("strong", null, person.displayName), " started following you")),
        aboutTitle && post.movie.poster && /* @__PURE__ */ React.createElement("img", { src: "https://image.tmdb.org/t/p/w92" + post.movie.poster, alt: "", className: "activity-poster" }),
        i.kind === "follow" && /* @__PURE__ */ React.createElement(FollowButton, { person, ctx, small: true }),
        /* @__PURE__ */ React.createElement("div", { className: "activity-time" }, timeAgo2(i.at))
      );
    }));
  }
  function Requests({ ctx }) {
    const uids = [...ctx.connections.requests.keys()];
    const people = usePeople(ctx, uids);
    if (!uids.length) return null;
    return /* @__PURE__ */ React.createElement("div", { className: "social-card" }, /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, "Follow requests"), !people ? /* @__PURE__ */ React.createElement(Loading, null) : people.map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx, actions: /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("button", { className: "follow-btn small primary", onClick: (e) => {
      e.stopPropagation();
      ctx.act.approve(p);
    } }, "Approve"), /* @__PURE__ */ React.createElement("button", { className: "follow-btn small", onClick: (e) => {
      e.stopPropagation();
      ctx.act.removeFollower(p, true);
    } }, "Decline")) })));
  }
  function NewFollowers({ ctx, since, dismissed, onDismiss }) {
    const uids = [...ctx.connections.followers].filter(([u, at]) => at > since && !(dismissed[u] >= at)).sort((a, b) => b[1] - a[1]).map(([u]) => u).slice(0, 5);
    const people = usePeople(ctx, uids);
    if (!uids.length || !people || !people.length) return null;
    const shown = people.filter((p) => uids.includes(p.uid));
    if (!shown.length) return null;
    return /* @__PURE__ */ React.createElement("div", { className: "social-card" }, /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, "New followers"), shown.map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx, actions: /* @__PURE__ */ React.createElement("div", { className: "person-actions" }, /* @__PURE__ */ React.createElement(FollowButton, { person: p, ctx, small: true }), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "dismiss-btn",
        "aria-label": `Dismiss ${p.displayName}. They still follow you.`,
        title: "Dismiss",
        onClick: (e) => {
          e.stopPropagation();
          onDismiss(p.uid);
        }
      },
      "\xD7"
    )) })));
  }
  function Followers({ ctx, onFind }) {
    const { connections, act } = ctx;
    const uids = [...connections.followers].sort((a, b) => b[1] - a[1]).map(([u]) => u);
    const people = usePeople(ctx, connections.ready ? uids : null);
    if (!connections.ready || uids.length && !people) return /* @__PURE__ */ React.createElement(Loading, null);
    if (!uids.length) return /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "No followers yet. Invite friends to follow you."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: onFind }, "Find people"));
    return /* @__PURE__ */ React.createElement("div", { className: "social-card" }, people.filter((p) => connections.followers.has(p.uid)).map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx, actions: /* @__PURE__ */ React.createElement("div", { className: "person-actions" }, /* @__PURE__ */ React.createElement(FollowButton, { person: p, ctx, small: true }), /* @__PURE__ */ React.createElement("button", { className: "follow-btn small", onClick: (e) => {
      e.stopPropagation();
      if (window.confirm(`Remove ${p.displayName} from your followers? They won't be told, and can follow you again.`)) act.removeFollower(p);
    } }, "Remove")) })));
  }
  function Following({ ctx, myMovies, myTv, me, tools, onFind }) {
    const { social: social2, connections } = ctx;
    const uids = useMemo(() => [...connections.following.keys()], [connections.following]);
    const people = usePeople(ctx, connections.ready ? uids : null);
    const [profiles, setProfiles] = useState(null);
    const key = uids.join();
    useEffect(() => {
      let on = true;
      social2.visibleProfiles(uids.slice(0, 50)).then((p) => {
        if (on) setProfiles(p);
      });
      return () => {
        on = false;
      };
    }, [key]);
    const extra = useMemo(() => {
      if (!profiles || !people) return null;
      const named = new Map(people.map((p) => [p.uid, p]));
      const all = [
        ...profiles.map((p) => ({ ...p, displayName: named.has(p.uid) ? named.get(p.uid).displayName : p.displayName })),
        { uid: ctx.uid, ...me, movies: myMovies, tvShows: myTv, movieCount: myMovies.length, tvShowCount: myTv.length }
      ];
      return {
        trophies: tools.computeTrophies(all),
        badges: tools.computePersonalBadges(all),
        scores: new Map(profiles.map((p) => [p.uid, tools.computeCompatibility(myMovies, myTv, p.movies || [], p.tvShows || [])]))
      };
    }, [profiles, people, myMovies, myTv]);
    if (!people) return /* @__PURE__ */ React.createElement(Loading, null);
    if (!people.length) return /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "You aren't following anyone yet."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: onFind }, "Find people"));
    const score = (p) => extra && extra.scores.get(p.uid) != null ? extra.scores.get(p.uid) : null;
    const sorted = [...people].sort((a, b) => (score(b) ?? -1) - (score(a) ?? -1) || a.displayName.localeCompare(b.displayName));
    return /* @__PURE__ */ React.createElement(React.Fragment, null, extra && /* @__PURE__ */ React.createElement(tools.TrophyShelf, { title: "Awards among people you follow", trophies: extra.trophies, onViewProfile: ctx.onViewProfile }), /* @__PURE__ */ React.createElement("div", { className: "person-list" }, sorted.map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx, score: score(p), badge: extra && extra.badges.get(p.uid) }))));
  }
  var SUGGESTED = ["back", "friends", "alike", "taste", "fresh"];
  var keptSuggestions = null;
  function useSuggestions(ctx, library, start) {
    const { social: social2, uid, connections } = ctx;
    const [found, setFound] = useState(null);
    useEffect(() => {
      if (!connections.ready || !start || found) return;
      const kept = keptSuggestions;
      if (kept && kept.uid === uid && Date.now() - kept.at < 5 * 60 * 1e3) {
        const known = (s) => connections.following.has(s.uid) || connections.requested.has(s.uid);
        setFound(Object.fromEntries(SUGGESTED.map((kind) => [kind, kept.found[kind].filter((s) => !known(s))])));
        return;
      }
      let on = true;
      const safe = (promise, what) => promise.catch((e) => {
        console.error(`${what} suggestions couldn't load:`, e);
        return [];
      });
      Promise.all([
        social2.suggestFollowBack(uid, connections).slice(0, 30),
        safe(social2.suggestFriends(uid, connections), "Friends of friends"),
        safe(social2.suggestAlike(uid, connections), "Similar follows"),
        safe(social2.suggestTaste(uid, library, connections), "Similar taste"),
        safe(social2.suggestNew(uid, connections), "New account")
      ]).then(async (lists) => {
        const cards = await social2.getCards([...new Set(lists.flat().flatMap((s) => [s.uid, ...s.via || []]))]);
        const seen2 = /* @__PURE__ */ new Set();
        const out = {};
        SUGGESTED.forEach((kind, i) => {
          out[kind] = lists[i].filter((s) => cards.get(s.uid) && !seen2.has(s.uid) && seen2.add(s.uid)).map((s) => ({
            ...s,
            kind,
            person: cards.get(s.uid),
            names: (s.via || []).map((v) => cards.get(v) && cards.get(v).displayName).filter(Boolean)
          }));
        });
        keptSuggestions = { uid, at: Date.now(), found: out };
        if (on) setFound(out);
      }).catch((e) => {
        console.error("Suggestions couldn't load:", e);
        if (on) setFound(Object.fromEntries(SUGGESTED.map((kind) => [kind, []])));
      });
      return () => {
        on = false;
      };
    }, [connections.ready, start]);
    return found;
  }
  function suggestionNote(s) {
    const n = s.names;
    if (s.kind === "back") return "Follows you";
    if (s.kind === "fresh") {
      const day = (t) => new Date(t).setHours(0, 0, 0, 0);
      const days = Math.round((day(Date.now()) - day(s.joined)) / 864e5);
      return days < 1 ? "Joined today" : days === 1 ? "Joined yesterday" : `Joined ${days} days ago`;
    }
    if (s.kind === "taste") return `${s.shared} shared ${s.shared === 1 ? "favorite" : "favorites"}`;
    if (s.kind === "alike") return n.length === 2 ? `Follows ${n[0]} and ${n[1]} too` : `Follows ${n[0]} and ${n.length - 1} others you follow`;
    return n.length === 1 ? `Followed by ${n[0]}` : n.length === 2 ? `Followed by ${n[0]} and ${n[1]}` : `Followed by ${n[0]} and ${n.length - 1} others`;
  }
  function SuggestedForYou({ ctx, suggestions, shows, onHide, onSeeAll }) {
    if (!suggestions) return null;
    const list = SUGGESTED.flatMap((kind) => suggestions[kind]).filter(shows).slice(0, 3);
    if (!list.length) return null;
    return /* @__PURE__ */ React.createElement("div", { className: "social-card" }, /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, "Suggested for you"), list.map((s) => /* @__PURE__ */ React.createElement(PersonRow, { key: s.uid, person: s.person, ctx, note: suggestionNote(s), actions: /* @__PURE__ */ React.createElement("div", { className: "person-actions" }, /* @__PURE__ */ React.createElement(FollowButton, { person: s.person, ctx, small: true }), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "dismiss-btn",
        "aria-label": `Stop suggesting ${s.person.displayName}`,
        title: "Don't suggest",
        onClick: (e) => {
          e.stopPropagation();
          onHide(s.uid);
        }
      },
      "\xD7"
    )) })), /* @__PURE__ */ React.createElement("button", { className: "activity-more", onClick: onSeeAll }, "See more people"));
  }
  var SUGGESTION_LABELS = { back: "Follows you", friends: "Friends of friends", alike: "Follows the same people", taste: "Similar taste", fresh: "New on Movirank" };
  function FindPeople({ ctx, suggestions, shows, onInvite }) {
    const { social: social2, uid, connections } = ctx;
    const [text, setText] = useState("");
    const [found, setFound] = useState(null);
    useEffect(() => {
      if (text.trim().length < 2) return setFound(null);
      let on = true;
      const t = setTimeout(() => social2.search(text).then((r) => {
        if (on) setFound(r);
      }, (e) => {
        console.error(e);
        if (on) setFound([]);
      }), 300);
      return () => {
        on = false;
        clearTimeout(t);
      };
    }, [text]);
    const visible = (p) => p.uid !== uid && !connections.blocked.has(p.uid);
    const sections = suggestions && SUGGESTED.map((kind) => [kind, suggestions[kind].filter(shows)]).filter(([, list]) => list.length);
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "find-row" }, /* @__PURE__ */ React.createElement("input", { className: "auth-input", type: "search", placeholder: "Search by name or @username", "aria-label": "Search for people", value: text, onChange: (e) => setText(e.target.value) }), /* @__PURE__ */ React.createElement("button", { className: "follow-btn primary", onClick: onInvite }, "Invite")), found ? found.filter(visible).length ? /* @__PURE__ */ React.createElement("div", { className: "person-list" }, found.filter(visible).map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx }))) : /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "No one found. Check the spelling, or invite them.")) : /* @__PURE__ */ React.createElement(React.Fragment, null, !sections ? /* @__PURE__ */ React.createElement(Loading, null) : sections.length ? sections.map(([kind, list]) => /* @__PURE__ */ React.createElement(React.Fragment, { key: kind }, /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, SUGGESTION_LABELS[kind]), /* @__PURE__ */ React.createElement("div", { className: "person-list" }, list.map((s) => /* @__PURE__ */ React.createElement(PersonRow, { key: s.uid, person: s.person, ctx, note: kind === "back" ? null : suggestionNote(s) }))))) : /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "No suggestions yet. Search for friends, or invite them."))));
  }
  function FeedTab({ ctx, user, account, library, tools, onMovieClick, onInvite, onSignIn, onPickUsername, seenAt, dismissed, onDismissFollower, onSeeFollowers, adminPanel }) {
    const [view, setView] = useState("feed");
    const [feedLoaded, setFeedLoaded] = useState(false);
    const suggestions = useSuggestions(ctx, library, feedLoaded || view !== "feed");
    const activity = useActivity(ctx, view === "activity");
    const activityKey = ctx.uid ? "movi-activity-seen-" + ctx.uid : null;
    const [activitySeen, setActivitySeen] = useState({ at: Infinity, before: Infinity });
    useEffect(() => {
      let at = 0;
      try {
        at = Number(activityKey && localStorage.getItem(activityKey)) || 0;
      } catch {
      }
      if (!at) {
        at = Date.now();
        try {
          localStorage.setItem(activityKey, String(at));
        } catch {
        }
      }
      setActivitySeen({ at, before: at });
    }, [activityKey]);
    const hiddenKey = ctx.uid ? "movi-hidden-suggestions-" + ctx.uid : null;
    const [hidden, setHidden] = useState(() => /* @__PURE__ */ new Set());
    useEffect(() => {
      let stored = [];
      try {
        stored = JSON.parse(hiddenKey && localStorage.getItem(hiddenKey)) || [];
      } catch {
      }
      setHidden(new Set(stored));
    }, [hiddenKey]);
    function hide(uid) {
      const next = new Set([...hidden, uid].slice(-500));
      setHidden(next);
      try {
        localStorage.setItem(hiddenKey, JSON.stringify([...next]));
      } catch {
      }
    }
    const shows = (s) => s.uid !== ctx.uid && !ctx.connections.blocked.has(s.uid) && !hidden.has(s.uid) && !(s.kind === "back" && dismissed[s.uid] >= ctx.connections.followers.get(s.uid));
    const inFeed = (s) => shows(s) && !(s.kind === "back" && ctx.connections.followers.get(s.uid) > seenAt);
    const open = (id) => {
      setView(id);
      if (id === "followers") onSeeFollowers();
      if (id === "activity") {
        const now = Date.now();
        try {
          localStorage.setItem(activityKey, String(now));
        } catch {
        }
        setActivitySeen((s) => ({ at: now, before: s.at }));
      }
    };
    if (!user) return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "Sign in to follow friends and see what they're ranking."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: onSignIn }, "Sign in")));
    if (account.failed) return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "Your feed couldn't load. Check your connection and reload the page.")));
    if (account.card === void 0) return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, /* @__PURE__ */ React.createElement(Loading, null));
    if (account.card === null) return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "Pick a username to follow friends and be found."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: onPickUsername }, "Pick a username")));
    const n = ctx.connections;
    const fresh = activity.ready && view !== "activity" ? unseen(activity.items, activitySeen.at) : 0;
    const tabs = [["feed", "Feed"], ["activity", /* @__PURE__ */ React.createElement(React.Fragment, null, "Activity", fresh > 0 && /* @__PURE__ */ React.createElement("span", { className: "tab-count", "aria-label": `, ${fresh} new` }, fresh))], ["following", `Following${n.ready ? ` (${n.following.size})` : ""}`], ["followers", `Followers${n.ready ? ` (${n.followers.size})` : ""}`], ["find", "Find people"]];
    return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, /* @__PURE__ */ React.createElement("div", { className: "profile-subtabs", role: "tablist" }, tabs.map(([id, label]) => /* @__PURE__ */ React.createElement("button", { key: id, role: "tab", "aria-selected": view === id, className: "profile-subtab" + (view === id ? " active" : ""), onClick: () => open(id) }, label))), view === "feed" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(Requests, { ctx }), /* @__PURE__ */ React.createElement(NewFollowers, { ctx, since: seenAt, dismissed, onDismiss: onDismissFollower }), /* @__PURE__ */ React.createElement(SuggestedForYou, { ctx, suggestions, shows: inFeed, onHide: hide, onSeeAll: () => setView("find") }), /* @__PURE__ */ React.createElement(Feed, { ctx, onMovieClick, timeAgo: tools.timeAgo, onFind: () => setView("find"), onLoaded: () => setFeedLoaded(true) })), view === "activity" && /* @__PURE__ */ React.createElement(Activity, { ctx, activity, since: activitySeen.before, onMovieClick, timeAgo: tools.timeAgo }), view === "following" && /* @__PURE__ */ React.createElement(Following, { ctx, myMovies: library.movies, myTv: library.tvShows, me: account.card, tools, onFind: () => setView("find") }), view === "followers" && /* @__PURE__ */ React.createElement(Followers, { ctx, onFind: () => setView("find") }), view === "find" && /* @__PURE__ */ React.createElement(FindPeople, { ctx, suggestions, shows, onInvite }), adminPanel);
  }
  function ReportRow({ report, db: db2, ctx, onDone }) {
    const [review, setReview] = useState(report.post ? void 0 : null);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
      if (!report.post) return;
      db2.collection("activity").doc(report.post).get().then((d) => setReview(d.exists ? { _id: d.id, ...d.data() } : null), (e) => {
        console.error(e);
        setReview(null);
      });
    }, [report.post]);
    async function remove(e) {
      e.stopPropagation();
      if (!window.confirm(`Delete ${review.displayName || "this person"}'s review of ${review.movie && review.movie.title}? Its likes go with it.`)) return;
      setBusy(true);
      try {
        await ctx.social.deleteReview(review);
        setReview(null);
      } catch (err) {
        console.error(err);
        window.alert("Couldn't delete the review.");
      }
      setBusy(false);
    }
    const done = (e) => {
      e.stopPropagation();
      db2.collection("reports").doc(report.id).delete().then(onDone);
    };
    return /* @__PURE__ */ React.createElement("div", { className: "person-row report-row", role: "button", tabIndex: 0, onClick: () => ctx.onViewProfile(report.reported) }, /* @__PURE__ */ React.createElement("div", { className: "person-info" }, /* @__PURE__ */ React.createElement("div", { className: "person-name" }, report.reason), /* @__PURE__ */ React.createElement("div", { className: "person-username" }, report.details || "No details"), report.post && (review === void 0 ? /* @__PURE__ */ React.createElement("div", { className: "person-username" }, "Loading the review\u2026") : review === null ? /* @__PURE__ */ React.createElement("div", { className: "person-username" }, "The review is gone.") : /* @__PURE__ */ React.createElement("div", { className: "report-review" }, /* @__PURE__ */ React.createElement("div", { className: "person-username" }, "Review of ", review.movie && review.movie.title, review.spoilers ? " \xB7 marked as spoilers" : ""), /* @__PURE__ */ React.createElement("p", { className: "review-text" }, review.text)))), /* @__PURE__ */ React.createElement("div", { className: "report-actions" }, review && /* @__PURE__ */ React.createElement("button", { className: "follow-btn small", disabled: busy, onClick: remove }, "Delete review"), /* @__PURE__ */ React.createElement("button", { className: "follow-btn small", onClick: done }, "Done")));
  }
  function AdminPanel({ db: db2, ctx, loadProfiles, deleteProfile: deleteProfile2 }) {
    const [open, setOpen] = useState(false);
    const [reports, setReports] = useState(null);
    const [profiles, setProfiles] = useState(null);
    useEffect(() => {
      if (!open) return;
      db2.collection("reports").get().then((s) => setReports(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => {
        console.error(e);
        setReports([]);
      });
      loadProfiles().then(async (list) => {
        const cards = await ctx.social.getCards(list.map((p) => p.uid)).catch(() => /* @__PURE__ */ new Map());
        setProfiles(list.map((p) => ({ ...p, username: cards.get(p.uid) ? cards.get(p.uid).username : null })));
      });
    }, [open]);
    const person = (p) => ({ uid: p.uid, displayName: p.displayName || "Anonymous", username: p.username, photoURL: p.photoURL, isPrivate: p.isPrivate });
    return /* @__PURE__ */ React.createElement("div", { className: "social-card" }, /* @__PURE__ */ React.createElement("button", { className: "activity-more", "aria-expanded": open, onClick: () => setOpen((o) => !o) }, "Admin"), open && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, "Reports"), !reports ? /* @__PURE__ */ React.createElement(Loading, null) : reports.length === 0 ? /* @__PURE__ */ React.createElement("p", { className: "person-username" }, "None.") : reports.map((r) => /* @__PURE__ */ React.createElement(ReportRow, { key: r.id, report: r, db: db2, ctx, onDone: () => setReports((list) => list.filter((x) => x.id !== r.id)) })), /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, "Everyone"), !profiles ? /* @__PURE__ */ React.createElement(Loading, null) : profiles.map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: person(p), ctx, actions: p.uid === ctx.uid ? /* @__PURE__ */ React.createElement("span", null) : /* @__PURE__ */ React.createElement("button", { className: "follow-btn small", onClick: (e) => {
      e.stopPropagation();
      if (window.confirm(`Delete ${p.displayName || "this user"}'s profile?`)) deleteProfile2(p.uid).then(() => setProfiles((list) => list.filter((x) => x.uid !== p.uid)));
    } }, "Delete") }))));
  }

  // src/app.jsx
  var { useState: useState2, useEffect: useEffect2, useRef: useRef2, useMemo: useMemo2, useCallback: useCallback2 } = React;
  var FIREBASE_READY = typeof FIREBASE_CONFIG !== "undefined" && FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.apiKey !== "YOUR_API_KEY_HERE";
  var PRACTICE = (() => {
    if (!["localhost", "127.0.0.1"].includes(location.hostname)) return false;
    try {
      if (new URLSearchParams(location.search).has("practice")) sessionStorage.setItem("movi-practice", "1");
      return sessionStorage.getItem("movi-practice") === "1";
    } catch {
      return false;
    }
  })();
  var db = null;
  var auth = null;
  if (FIREBASE_READY) {
    firebase.initializeApp(PRACTICE ? { ...FIREBASE_CONFIG, projectId: "demo-movi" } : FIREBASE_CONFIG);
    auth = firebase.auth();
    db = firebase.firestore();
    if (PRACTICE) {
      auth.useEmulator("http://127.0.0.1:9099");
      db.useEmulator("127.0.0.1", 8085);
    }
  }
  var ADMIN_UID = "lF7taXh4NETa3h2UPZI6SGnWWcj2";
  var APP_STORE_URL = "https://apps.apple.com/app/id6841715070";
  function AppStoreBadge() {
    return /* @__PURE__ */ React.createElement("a", { className: "app-store-badge", href: APP_STORE_URL, target: "_blank", rel: "noopener noreferrer" }, /* @__PURE__ */ React.createElement("img", { src: "/app-store-badge.svg", alt: "Download Movirank on the App Store", width: "120", height: "40" }));
  }
  function AppStoreLink() {
    return /* @__PURE__ */ React.createElement("div", { className: "app-store-link" }, /* @__PURE__ */ React.createElement("a", { href: APP_STORE_URL, target: "_blank", rel: "noopener noreferrer" }, /* @__PURE__ */ React.createElement("svg", { viewBox: "0 0 24 24", width: "15", height: "15", "aria-hidden": "true" }, /* @__PURE__ */ React.createElement("path", { fill: "currentColor", d: "M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" })), "Get the free iPhone app"));
  }
  var TMDB_IMG = "https://image.tmdb.org/t/p/w200";
  var TMDB_IMG_LG = "https://image.tmdb.org/t/p/w300";
  var TMDB_IMG_XL = "https://image.tmdb.org/t/p/w500";
  var CARD_IMG = "https://image.tmdb.org/t/p/w780";
  var CARD_IMG_NEIGHBOR = "https://image.tmdb.org/t/p/w342";
  var TMDB_API_KEY = typeof TMDB_API_KEY_CONFIG !== "undefined" && TMDB_API_KEY_CONFIG ? TMDB_API_KEY_CONFIG : "39a17d2f20e6ebc19af8eadbf015f5ab";
  var TMDB_SEARCH_URL = "https://api.themoviedb.org/3/search/movie";
  var NEW_RELEASE_YEAR = (/* @__PURE__ */ new Date()).getFullYear() - 1;
  var GENRE_MAP = { 28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary", 18: "Drama", 10751: "Family", 14: "Fantasy", 36: "History", 27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance", 878: "Sci-Fi", 10770: "TV Movie", 53: "Thriller", 10752: "War", 37: "Western" };
  var TV_GENRE_MAP = { 10759: "Action & Adventure", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary", 18: "Drama", 10751: "Family", 10762: "Kids", 9648: "Mystery", 10763: "News", 10764: "Reality", 10765: "Sci-Fi & Fantasy", 10766: "Soap", 10767: "Talk", 10768: "War & Politics", 37: "Western" };
  var seen = /* @__PURE__ */ new Set();
  var MOVIE_DB = MOVIE_DATA.map(([id, title, year, genre, poster]) => ({ id, title, year: String(year), genre, poster })).filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
  var MOVIE_DB_IDS = new Set(MOVIE_DB.map((m) => m.id));
  var tvSeen = /* @__PURE__ */ new Set();
  var TV_DB = (typeof TV_DATA !== "undefined" ? TV_DATA : []).map(([id, title, year, genre, poster]) => ({ id, title, year: String(year), genre, poster })).filter((m) => {
    if (tvSeen.has(m.id)) return false;
    tvSeen.add(m.id);
    return true;
  });
  var TV_DB_IDS = new Set(TV_DB.map((m) => m.id));
  function buildNytList(rows) {
    return rows.map(([nytRank, id, title, year, genre, poster]) => ({ id, title, year: String(year), genre, poster }));
  }
  var NYT_TV = buildNytList(typeof NYT_TV_100 !== "undefined" ? NYT_TV_100 : []);
  var NYT_MOVIES = buildNytList(typeof NYT_MOVIES_100 !== "undefined" ? NYT_MOVIES_100 : []);
  var NYT_TV_RANK = new Map(NYT_TV.map((m, i) => [m.id, i + 1]));
  var NYT_MOVIE_RANK = new Map(NYT_MOVIES.map((m, i) => [m.id, i + 1]));
  var NYT_LIST_INFO = {
    tv: { name: "100 Best TV Shows of the 21st Century", url: "https://www.nytimes.com/bestTV" },
    movie: { name: "100 Best Movies of the 21st Century", url: "https://www.nytimes.com/interactive/2025/movies/best-movies-21st-century.html" }
  };
  function nytRankFor(id, isTV) {
    return (isTV ? NYT_TV_RANK : NYT_MOVIE_RANK).get(id) || null;
  }
  var TMDB_TV_SEARCH_URL = "https://api.themoviedb.org/3/search/tv";
  async function searchTMDBTV(query) {
    try {
      const resp = await fetch(`${TMDB_TV_SEARCH_URL}?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(query)}&include_adult=false&language=en-US&page=1`);
      if (!resp.ok) return [];
      const data = await resp.json();
      return (data.results || []).map((s) => {
        const baseGenre = s.genre_ids && s.genre_ids.length ? TV_GENRE_MAP[s.genre_ids[0]] || "Drama" : "Drama";
        const rating = s.vote_average || null;
        return { id: s.id, title: s.name, year: s.first_air_date ? s.first_air_date.slice(0, 4) : "", genre: baseGenre, poster: s.poster_path || null, rating };
      });
    } catch (e) {
      console.error("TMDB TV search error:", e);
      return [];
    }
  }
  async function searchTMDB(query) {
    try {
      const resp = await fetch(`${TMDB_SEARCH_URL}?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(query)}&include_adult=false&language=en-US&page=1`);
      if (!resp.ok) return [];
      const data = await resp.json();
      return (data.results || []).map((m) => {
        const baseGenre = m.genre_ids && m.genre_ids.length ? GENRE_MAP[m.genre_ids[0]] || "Drama" : "Drama";
        const rating = m.vote_average || null;
        return { id: m.id, title: m.title, year: m.release_date ? m.release_date.slice(0, 4) : "", genre: baseGenre, poster: m.poster_path || null, rating };
      });
    } catch (e) {
      console.error("TMDB search error:", e);
      return [];
    }
  }
  function readTitleRoute() {
    var path = window.location.pathname.match(/^\/(movie|tv)\/(\d+)\/?$/);
    if (path) return { id: Number(path[2]), isTV: path[1] === "tv" };
    var params = new URLSearchParams(window.location.search);
    var movieId = params.get("movie");
    var tvId = params.get("tv");
    if (movieId && /^\d+$/.test(movieId)) return { id: Number(movieId), isTV: false };
    if (tvId && /^\d+$/.test(tvId)) return { id: Number(tvId), isTV: true };
    return null;
  }
  function readUserRoute() {
    var path = window.location.pathname.match(/^\/u\/@?([A-Za-z0-9_]{3,20})\/?$/);
    var name = path ? path[1] : new URLSearchParams(window.location.search).get("user");
    return name && /^[A-Za-z0-9_]{3,20}$/.test(name) ? name.toLowerCase() : null;
  }
  function titlePath(id, isTV) {
    return "/" + (isTV ? "tv" : "movie") + "/" + id;
  }
  function isCustomTitle(id) {
    return typeof id === "string" && id.indexOf("custom_") === 0;
  }
  function copyTitleLink(id, isTV, onToast) {
    var url = window.location.origin + titlePath(id, isTV);
    if (!navigator.clipboard) {
      onToast("Link: " + url);
      return;
    }
    navigator.clipboard.writeText(url).then(function() {
      onToast("Link copied to clipboard!");
    }).catch(function() {
      onToast("Link: " + url);
    });
  }
  function Poster({ poster, title, className, style, size }) {
    const [failed, setFailed] = React.useState(false);
    React.useEffect(() => {
      setFailed(false);
    }, [poster]);
    const base = size === "xl" ? TMDB_IMG_XL : size === "lg" ? TMDB_IMG_LG : TMDB_IMG;
    if (poster && !failed) {
      return /* @__PURE__ */ React.createElement("img", { src: `${base}${poster}`, alt: title, className, style, loading: "lazy", onError: () => setFailed(true) });
    }
    return /* @__PURE__ */ React.createElement("div", { className: `poster-placeholder ${className || ""}`, style }, title ? title.slice(0, 20) : "?");
  }
  var SHARE_SITE_URL = "https://movirank.com";
  var SHARE_TAGLINE = "Every movie ranked, one matchup at a time.";
  var SHARE_TAGLINE_TV = "Every show ranked, one matchup at a time.";
  var SHARE_THEMES = {
    movie: {
      bg: "#F5EFE4",
      bgRGB: "245,239,228",
      surface: "#FFFBF3",
      surface2: "#EBE3D4",
      text: "#1C1A17",
      muted: "#6A635A",
      faint: "#A0978A",
      ink: "28,26,23",
      accent: "#C8361F",
      shadow: "rgba(60,40,20,0.38)",
      scoreHigh: "#2F6B45",
      frameRadius: 3
    },
    tv: {
      bg: "#EEF0E5",
      bgRGB: "238,240,229",
      surface: "#F8F9F2",
      surface2: "#E2E6D8",
      text: "#1A1D19",
      muted: "#5F665C",
      faint: "#9AA095",
      ink: "26,29,25",
      // Ink, not green, so a high score doesn't read as the TV accent
      accent: "#1F6B4E",
      shadow: "rgba(30,45,35,0.38)",
      scoreHigh: "#1A1D19",
      frameRadius: 10
    }
  };
  var SHARE_SCORE_MID = "#8A6400";
  var SERIF = '"Fraunces", Georgia, "Times New Roman", serif';
  var SANS = '"Instrument Sans", "Helvetica Neue", Arial, sans-serif';
  var SHARE_LAYOUTS = {
    feed: {
      w: 1080,
      h: 1350,
      pad: 72,
      logoY: 40,
      logoScale: 0.88,
      wordmarkY: 178,
      wordmarkSize: 64,
      wordmarkTrack: -2,
      bylineY: 214,
      bylineSize: 25,
      rowH: 126,
      posterW: 84,
      rowGap: 24,
      aboveY: 232,
      heroY: 382,
      heroX: 305,
      heroW: 470,
      heroH: 705,
      belowY: 1124,
      footerY: 1296,
      footerSize: 40,
      taglineSize: 24,
      taglineGap: 34,
      heroTitleSizes: [54, 48, 42, 36],
      rankSize: 44,
      rankBadgeH: 74,
      scoreSize: 76,
      scorePillH: 112
    },
    // Kept clear of the Story UI: nothing above y=200 or below y=1760.
    story: {
      w: 1080,
      h: 1920,
      pad: 80,
      logoY: 210,
      logoScale: 1,
      wordmarkY: 372,
      wordmarkSize: 76,
      wordmarkTrack: -2.5,
      bylineY: 416,
      bylineSize: 28,
      rowH: 150,
      posterW: 100,
      rowGap: 28,
      aboveY: 452,
      heroY: 626,
      heroX: 270,
      heroW: 540,
      heroH: 810,
      belowY: 1490,
      footerY: 1706,
      footerSize: 46,
      taglineSize: 27,
      taglineGap: 40,
      heroTitleSizes: [60, 53, 46, 40],
      rankSize: 50,
      rankBadgeH: 84,
      scoreSize: 86,
      scorePillH: 126
    }
  };
  function shareScoreColor(score, theme) {
    if (score >= 7) return theme.scoreHigh;
    if (score >= 4) return SHARE_SCORE_MID;
    return theme.muted;
  }
  function loadImageCORS(url) {
    return new Promise(function(resolve) {
      if (!url) {
        resolve(null);
        return;
      }
      var settled = false;
      var done = function(v) {
        if (!settled) {
          settled = true;
          resolve(v);
        }
      };
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function() {
        done(img);
      };
      img.onerror = function() {
        done(null);
      };
      img.src = url;
      setTimeout(function() {
        done(null);
      }, 6e3);
    });
  }
  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    var rr = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
  function drawImageCover(ctx, img, x, y, w, h, r) {
    ctx.save();
    roundRectPath(ctx, x, y, w, h, r);
    ctx.clip();
    var iw = img.naturalWidth || img.width;
    var ih = img.naturalHeight || img.height;
    var scale = Math.max(w / iw, h / ih);
    var dw = iw * scale;
    var dh = ih * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
  }
  function truncateToWidth(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    var lo = 0, hi = text.length;
    while (lo < hi) {
      var mid = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(text.slice(0, mid) + "\u2026").width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return text.slice(0, lo).replace(/\s+$/, "") + "\u2026";
  }
  function wrapText(ctx, text, maxW, maxLines) {
    var words = String(text == null ? "" : text).split(/\s+/).filter(Boolean);
    var lines = [];
    var cur = "";
    var i = 0;
    while (i < words.length && lines.length < maxLines) {
      var trial = cur ? cur + " " + words[i] : words[i];
      if (!cur || ctx.measureText(trial).width <= maxW) {
        cur = trial;
        i++;
      } else {
        lines.push(cur);
        cur = "";
      }
    }
    if (cur && lines.length < maxLines) {
      lines.push(cur);
      cur = "";
    }
    if (!lines.length) return [];
    var last = lines.length - 1;
    var leftover = i < words.length || cur;
    lines[last] = truncateToWidth(ctx, leftover ? lines[last] + " " + (words[i] || "") : lines[last], maxW);
    return lines;
  }
  function fitText(ctx, text, maxW, maxLines, sizes, weight, family) {
    for (var i = 0; i < sizes.length; i++) {
      ctx.font = weight + " " + sizes[i] + "px " + family;
      var lines = wrapText(ctx, text, maxW, maxLines);
      var clipped = lines.some(function(l) {
        return l.slice(-1) === "\u2026";
      });
      if (!clipped) return { size: sizes[i], lines };
    }
    var small = sizes[sizes.length - 1];
    ctx.font = weight + " " + small + "px " + family;
    return { size: small, lines: wrapText(ctx, text, maxW, maxLines) };
  }
  function trackedWidth(ctx, text, tracking) {
    var w = 0;
    for (var i = 0; i < text.length; i++) w += ctx.measureText(text[i]).width + tracking;
    return w - (text.length ? tracking : 0);
  }
  function drawTracked(ctx, text, cx, y, tracking, align) {
    var total = trackedWidth(ctx, text, tracking);
    var x = align === "left" ? cx : align === "right" ? cx - total : cx - total / 2;
    var prev = ctx.textAlign;
    ctx.textAlign = "left";
    for (var i = 0; i < text.length; i++) {
      ctx.fillText(text[i], x, y);
      x += ctx.measureText(text[i]).width + tracking;
    }
    ctx.textAlign = prev;
    return total;
  }
  function drawFilmGlyph(ctx, cx, cy, scale, color) {
    ctx.save();
    ctx.translate(cx - 31 * scale, cy - 41 * scale);
    ctx.scale(scale, scale);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3;
    roundRectPath(ctx, 0, 0, 62, 82, 4);
    ctx.stroke();
    roundRectPath(ctx, 24, 5, 14, 5, 1);
    ctx.fill();
    roundRectPath(ctx, 24, 72, 14, 5, 1);
    ctx.fill();
    ctx.restore();
  }
  function drawPosterPlaceholder(ctx, x, y, w, h, r, theme) {
    ctx.save();
    roundRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = theme.surface2;
    ctx.fill();
    ctx.strokeStyle = "rgba(" + theme.ink + ",0.12)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.clip();
    drawFilmGlyph(ctx, x + w / 2, y + h * 0.42, Math.max(0.5, w / 190), "rgba(" + theme.ink + ",0.18)");
    ctx.restore();
  }
  function drawLogoStrip(ctx, cx, top, scale, theme) {
    ctx.save();
    ctx.translate(cx - 198 * scale / 2, top);
    ctx.scale(scale, scale);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "center";
    var idle = function(fx, label) {
      roundRectPath(ctx, fx, 8, 62, 74, theme.frameRadius);
      ctx.strokeStyle = "rgba(" + theme.ink + ",0.22)";
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = "rgba(" + theme.ink + ",0.12)";
      roundRectPath(ctx, fx + 24, 13, 14, 4, 1);
      ctx.fill();
      roundRectPath(ctx, fx + 24, 73, 14, 4, 1);
      ctx.fill();
      ctx.font = "600 30px " + SERIF;
      ctx.fillStyle = theme.faint;
      ctx.fillText(label, fx + 31, 56);
    };
    idle(0, "3");
    idle(136, "2");
    ctx.save();
    ctx.translate(93, 45);
    ctx.scale(1.1, 1.1);
    ctx.translate(-93, -45);
    roundRectPath(ctx, 62, 0, 62, 82, theme.frameRadius);
    ctx.fillStyle = theme.surface;
    ctx.fill();
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.fillStyle = theme.accent;
    ctx.globalAlpha = 0.35;
    roundRectPath(ctx, 86, 5, 14, 4, 1);
    ctx.fill();
    roundRectPath(ctx, 86, 73, 14, 4, 1);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.font = "800 36px " + SERIF;
    ctx.fillText("1", 93, 54);
    ctx.restore();
    ctx.restore();
  }
  function drawNeighborRow(ctx, L, y, entry, rank, img, theme) {
    var h = L.rowH;
    var pw = L.posterW;
    var px = L.pad + 96;
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "right";
    ctx.font = "italic 700 42px " + SERIF;
    ctx.fillStyle = "rgba(" + theme.ink + ",0.4)";
    ctx.fillText("#" + rank, L.pad + 78, y + h / 2 + 14);
    if (img) drawImageCover(ctx, img, px, y, pw, h, 6);
    else drawPosterPlaceholder(ctx, px, y, pw, h, 6, theme);
    var tx = px + pw + L.rowGap;
    var maxW = L.w - tx - L.pad;
    ctx.textAlign = "left";
    ctx.fillStyle = theme.text;
    var fitted = fitText(ctx, entry.title, maxW, 1, [36, 32, 28], "600", SANS);
    ctx.fillText(fitted.lines[0] || "", tx, y + h / 2 + 2);
    ctx.font = "400 26px " + SANS;
    ctx.fillStyle = theme.muted;
    var meta = [entry.year, entry.genre].filter(Boolean).join("  \xB7  ");
    ctx.fillText(truncateToWidth(ctx, meta, maxW), tx, y + h / 2 + 42);
    ctx.restore();
  }
  function drawSentinelRow(ctx, L, y, label, theme) {
    var h = L.rowH;
    var cy = y + h / 2;
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.font = "700 26px " + SANS;
    ctx.fillStyle = "rgba(" + theme.ink + ",0.42)";
    var w = drawTracked(ctx, label, L.w / 2, cy, 4, "center");
    ctx.strokeStyle = "rgba(" + theme.ink + ",0.14)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(L.pad, cy);
    ctx.lineTo(L.w / 2 - w / 2 - 28, cy);
    ctx.moveTo(L.w / 2 + w / 2 + 28, cy);
    ctx.lineTo(L.w - L.pad, cy);
    ctx.stroke();
    ctx.restore();
  }
  async function renderShareCard(opts) {
    var L = SHARE_LAYOUTS[opts.format] || SHARE_LAYOUTS.feed;
    var theme = opts.isTV ? SHARE_THEMES.tv : SHARE_THEMES.movie;
    var kind = opts.isTV ? "TV" : "movie";
    var glyphs = (opts.movie.title || "") + (opts.movie.genre || "") + (opts.displayName || "");
    var digits = "#0123456789./";
    try {
      await Promise.all([
        document.fonts.load('800 60px "Fraunces"', "Movirank1" + digits),
        document.fonts.load('700 56px "Fraunces"', glyphs + digits + "movirank.com"),
        document.fonts.load('600 36px "Fraunces"', "32"),
        document.fonts.load('italic 700 44px "Fraunces"', digits),
        document.fonts.load('italic 500 28px "Fraunces"', glyphs + SHARE_TAGLINE + SHARE_TAGLINE_TV + "My first ranked show movie TV 's ranking \xB7 ranked" + digits),
        document.fonts.load('400 26px "Instrument Sans"', glyphs + digits + "\xB7"),
        document.fonts.load('600 36px "Instrument Sans"', glyphs),
        document.fonts.load('700 26px "Instrument Sans"', "TOP BOTTOM OF MY LIST")
      ]);
      await document.fonts.ready;
    } catch (e) {
    }
    var loads = [
      loadImageCORS(opts.movie.poster ? CARD_IMG + opts.movie.poster : null),
      loadImageCORS(opts.above && opts.above.poster ? CARD_IMG_NEIGHBOR + opts.above.poster : null),
      loadImageCORS(opts.below && opts.below.poster ? CARD_IMG_NEIGHBOR + opts.below.poster : null)
    ];
    var imgs = await Promise.all(loads);
    var heroImg = imgs[0], aboveImg = imgs[1], belowImg = imgs[2];
    var canvas = document.createElement("canvas");
    canvas.width = L.w;
    canvas.height = L.h;
    var ctx = canvas.getContext("2d");
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, L.w, L.h);
    var canBlur = false;
    try {
      ctx.filter = "blur(2px)";
      canBlur = ctx.filter !== "none";
      ctx.filter = "none";
    } catch (e) {
    }
    if (heroImg && canBlur) {
      ctx.save();
      ctx.filter = "blur(60px) saturate(1.15)";
      ctx.globalAlpha = 0.8;
      drawImageCover(ctx, heroImg, -80, -80, L.w + 160, L.h + 160, 0);
      ctx.restore();
      ctx.filter = "none";
      var veil = ctx.createLinearGradient(0, 0, 0, L.h);
      veil.addColorStop(0, "rgba(" + theme.bgRGB + ",0.84)");
      veil.addColorStop(0.2, "rgba(" + theme.bgRGB + ",0.5)");
      veil.addColorStop(0.5, "rgba(" + theme.bgRGB + ",0.2)");
      veil.addColorStop(0.8, "rgba(" + theme.bgRGB + ",0.5)");
      veil.addColorStop(1, "rgba(" + theme.bgRGB + ",0.88)");
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, L.w, L.h);
    }
    drawLogoStrip(ctx, L.w / 2, L.logoY, L.logoScale, theme);
    ctx.font = "800 " + L.wordmarkSize + "px " + SERIF;
    ctx.fillStyle = theme.text;
    drawTracked(ctx, "Movirank", L.w / 2, L.wordmarkY, L.wordmarkTrack, "center");
    var who = (opts.displayName || "").trim();
    var first = who ? who.split(/\s+/)[0] : "";
    var byline;
    if (opts.total <= 1) byline = "My first ranked " + (opts.isTV ? "show" : "movie");
    else byline = (first ? first + "\u2019s " : "My ") + kind + " ranking \xB7 " + opts.total + " ranked";
    ctx.font = "italic 500 " + L.bylineSize + "px " + SERIF;
    ctx.fillStyle = theme.muted;
    ctx.textAlign = "center";
    ctx.fillText(truncateToWidth(ctx, byline, L.w - L.pad * 2), L.w / 2, L.bylineY);
    if (opts.above) drawNeighborRow(ctx, L, L.aboveY, opts.above, opts.rank - 1, aboveImg, theme);
    else drawSentinelRow(ctx, L, L.aboveY, "\u25B2  TOP OF MY LIST", theme);
    if (opts.below) drawNeighborRow(ctx, L, L.belowY, opts.below, opts.rank + 1, belowImg, theme);
    else drawSentinelRow(ctx, L, L.belowY, "\u25BC  BOTTOM OF MY LIST", theme);
    ctx.save();
    ctx.shadowColor = theme.shadow;
    ctx.shadowBlur = 50;
    ctx.shadowOffsetY = 22;
    roundRectPath(ctx, L.heroX, L.heroY, L.heroW, L.heroH, 14);
    ctx.fillStyle = theme.surface;
    ctx.fill();
    ctx.restore();
    if (heroImg) drawImageCover(ctx, heroImg, L.heroX, L.heroY, L.heroW, L.heroH, 14);
    else drawPosterPlaceholder(ctx, L.heroX, L.heroY, L.heroW, L.heroH, 14, theme);
    var scoreColor = shareScoreColor(opts.score, theme);
    var scoreLabel = opts.score.toFixed(1);
    var sufSize = Math.round(L.scoreSize * 0.36);
    ctx.font = "700 " + L.scoreSize + "px " + SERIF;
    var scoreW = ctx.measureText(scoreLabel).width;
    ctx.font = "600 " + sufSize + "px " + SERIF;
    var sufW = ctx.measureText("/10").width;
    var pillPad = Math.round(L.scoreSize * 0.4);
    var pillW = scoreW + 8 + sufW + pillPad * 2;
    var pillH = L.scorePillH;
    ctx.save();
    roundRectPath(ctx, L.heroX, L.heroY, L.heroW, L.heroH, 14);
    ctx.clip();
    var scrimTop = L.heroY + L.heroH - 300;
    var scrim = ctx.createLinearGradient(0, scrimTop, 0, L.heroY + L.heroH);
    scrim.addColorStop(0, "rgba(" + theme.ink + ",0)");
    scrim.addColorStop(0.55, "rgba(" + theme.ink + ",0.72)");
    scrim.addColorStop(1, "rgba(" + theme.ink + ",0.94)");
    ctx.fillStyle = scrim;
    ctx.fillRect(L.heroX, scrimTop, L.heroW, 300);
    var tx = L.heroX + 28;
    var tMaxW = L.heroW - 56;
    var metaBaseline = L.heroY + L.heroH - 40;
    ctx.textAlign = "left";
    ctx.font = "400 26px " + SANS;
    ctx.fillStyle = "rgba(255,251,243,0.78)";
    var meta = [opts.movie.year, opts.movie.genre].filter(Boolean).join("  \xB7  ");
    var metaMaxW = Math.max(150, L.heroW - pillW - 18);
    ctx.fillText(truncateToWidth(ctx, meta, metaMaxW), tx, metaBaseline);
    var fitted = fitText(ctx, opts.movie.title, tMaxW, 2, L.heroTitleSizes, "700", SERIF);
    ctx.fillStyle = "#FFFBF3";
    var lh = fitted.size * 1.12;
    var titleBottom = metaBaseline - 46;
    for (var li = 0; li < fitted.lines.length; li++) {
      var yy = titleBottom - (fitted.lines.length - 1 - li) * lh;
      ctx.fillText(fitted.lines[li], tx, yy);
    }
    ctx.restore();
    ctx.save();
    roundRectPath(ctx, L.heroX - 8, L.heroY - 8, L.heroW + 16, L.heroH + 16, 21);
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.font = "italic 700 " + L.rankSize + "px " + SERIF;
    var rankLabel = "#" + opts.rank;
    var badgeW = Math.max(92, ctx.measureText(rankLabel).width + 42);
    var badgeH = L.rankBadgeH;
    var badgeX = L.heroX - 24;
    var badgeY = L.heroY - 28;
    ctx.shadowColor = theme.shadow;
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 16);
    ctx.fillStyle = theme.accent;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = "#FFFBF3";
    ctx.textAlign = "center";
    ctx.fillText(rankLabel, badgeX + badgeW / 2, badgeY + badgeH / 2 + Math.round(L.rankSize * 0.34));
    ctx.restore();
    ctx.save();
    var pillX = L.heroX + L.heroW + 26 - pillW;
    var pillY = L.heroY + L.heroH - pillH / 2 - 10;
    ctx.shadowColor = theme.shadow;
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 10;
    roundRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fillStyle = theme.surface;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "rgba(" + theme.ink + ",0.14)";
    ctx.lineWidth = 2;
    ctx.stroke();
    var baseline = pillY + pillH / 2 + Math.round(L.scoreSize * 0.34);
    ctx.textAlign = "left";
    ctx.font = "700 " + L.scoreSize + "px " + SERIF;
    ctx.fillStyle = scoreColor;
    ctx.fillText(scoreLabel, pillX + pillPad, baseline);
    ctx.font = "600 " + sufSize + "px " + SERIF;
    ctx.fillStyle = theme.muted;
    ctx.fillText("/10", pillX + pillPad + scoreW + 8, baseline);
    ctx.restore();
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "700 " + L.footerSize + "px " + SERIF;
    ctx.fillStyle = theme.accent;
    ctx.fillText("movirank.com", L.w / 2, L.footerY);
    ctx.font = "italic 500 " + L.taglineSize + "px " + SERIF;
    ctx.fillStyle = theme.muted;
    ctx.fillText(opts.isTV ? SHARE_TAGLINE_TV : SHARE_TAGLINE, L.w / 2, L.footerY + L.taglineGap);
    ctx.restore();
    return canvas;
  }
  function shareProfileLink(item, user, isPrivate) {
    if (user && !isPrivate) {
      return SHARE_SITE_URL + "/?u=" + user.uid + (item.isTV ? "&type=tv" : "");
    }
    return SHARE_SITE_URL;
  }
  function buildShareCaption(item, user, isPrivate) {
    var kind = item.isTV ? "show" : "movie";
    var name = user && user.displayName ? user.displayName.trim().split(/\s+/)[0] : "";
    var who = name ? name + "'s" : "my";
    var link = shareProfileLink(item, user, isPrivate);
    var tags = item.isTV ? "#movirank #tvshows #ranking" : "#movirank #letterboxd #filmtwitter";
    var year = item.movie.year ? " (" + item.movie.year + ")" : "";
    var head = item.movie.title + year + " just landed at #" + item.rank + " of " + item.total + " in " + who + " " + kind + " ranking \u2014 " + item.score.toFixed(1) + "/10.";
    var body = head + "\n\nRank yours: " + link;
    var billed = body.length - link.length + 23 + tags.length + 2;
    return billed <= 280 ? body + "\n\n" + tags : body;
  }
  async function extractLetterboxdRatings(file) {
    let csvText;
    if (file.name.endsWith(".zip")) {
      const zip = await JSZip.loadAsync(file);
      const csvFile = ratingsFileName(Object.keys(zip.files));
      if (!csvFile) throw new Error("No ratings.csv found in ZIP");
      csvText = await zip.files[csvFile].async("string");
    } else {
      csvText = await file.text();
    }
    return parseLetterboxdRatings(csvText);
  }
  async function lookupTMDB(title, year) {
    try {
      let url = `${TMDB_SEARCH_URL}?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(title)}&include_adult=false&language=en-US&page=1`;
      if (year) url += `&year=${year}`;
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const data = await resp.json();
      if (!data.results || data.results.length === 0) {
        if (year) return lookupTMDB(title, "");
        return null;
      }
      const m = data.results[0];
      const baseGenre = m.genre_ids && m.genre_ids.length ? GENRE_MAP[m.genre_ids[0]] || "Drama" : "Drama";
      return { id: m.id, title: m.title, year: m.release_date ? m.release_date.slice(0, 4) : "", genre: baseGenre, poster: m.poster_path || null, rating: m.vote_average || null };
    } catch (e) {
      return null;
    }
  }
  var MILESTONES = [10, 25, 50, 100, 200, 500];
  async function writeActivityEvent(event) {
    if (!db) return;
    try {
      await db.collection("activity").add(event);
      _lastActivityWrite = Date.now();
    } catch (e) {
      console.error("Failed to write activity:", e);
    }
  }
  var _lastActivityWrite = 0;
  var social = db && createSocial({ db, firebase });
  var myCard = null;
  var cloud = db && createCloud({
    db,
    firebase,
    documents: PRACTICE ? "http://127.0.0.1:8085/v1/projects/demo-movi/databases/(default)/documents" : `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents`,
    token: async (uid) => {
      const user = auth.currentUser;
      if (!user || user.uid !== uid) throw new Error("Signed out");
      return user.getIdToken();
    },
    hasCard: (uid) => !!myCard && myCard.uid === uid,
    identity: () => ({
      displayName: myCard && myCard.displayName || auth.currentUser && auth.currentUser.displayName || "Anonymous",
      photoURL: auth.currentUser && auth.currentUser.photoURL || null
    })
  });
  function writeActivity(user, { edits, library, created }) {
    if (!user) return;
    if (Date.now() - _lastActivityWrite < 3e4) return;
    const event = (fields) => writeActivityEvent({
      uid: user.uid,
      displayName: myCard && myCard.displayName || user.displayName || "Anonymous",
      photoURL: user.photoURL || null,
      visibility: library.isPrivate ? "followers" : "public",
      timestamp: firebase.firestore.FieldValue.serverTimestamp(),
      movie: null,
      rank: null,
      count: null,
      ...fields
    });
    const ranked = (list, ids, extra) => {
      const index = list.findIndex((m2) => ids.includes(String(m2.id)));
      if (index === -1) return false;
      const m = list[index];
      event({ type: "ranked", movie: { id: m.id, title: m.title, poster: m.poster || null }, rank: index + 1, ...extra });
      return true;
    };
    if (created) {
      event({ type: "joined" });
      return;
    }
    const total = library.movies.length, before = total - edits.added.movies.length;
    const milestone = MILESTONES.filter((m) => before < m && total >= m).pop();
    if (milestone) {
      event({ type: "milestone", count: milestone });
      return;
    }
    if (edits.top10.movies) {
      event({ type: "top10" });
      return;
    }
    if (ranked(library.movies, edits.added.movies)) return;
    if (ranked(library.tvShows, edits.added.tvShows, { isTV: true })) return;
    if (edits.top10.tvShows) event({ type: "top10", isTV: true });
  }
  async function fetchProfile(uid) {
    if (!db) return null;
    const doc = await db.collection("profiles").doc(uid).get();
    return doc.exists ? doc.data() : null;
  }
  async function loadProfile(uid) {
    try {
      return await fetchProfile(uid);
    } catch (e) {
      console.error("Failed to load profile:", e);
      return null;
    }
  }
  async function adminSaveProfile(uid, movies, tvShows, before) {
    if (!db) return;
    try {
      const toSave = (m) => ({ id: m.id, title: m.title, year: m.year, genre: m.genre, poster: m.poster, rating: m.rating || null });
      const gone = (was, now) => {
        const kept = new Set(now.map((m) => m.id));
        return (was || []).filter((m) => !kept.has(m.id)).map((m) => String(m.id));
      };
      const { increment, arrayUnion, serverTimestamp } = firebase.firestore.FieldValue;
      const fields = {
        movies: movies.map(toSave),
        movieCount: movies.length,
        tvShows: tvShows.map(toSave),
        tvShowCount: tvShows.length,
        rev: increment(1),
        updatedAt: serverTimestamp()
      };
      const goneMovies = gone(before.movies, movies), goneShows = gone(before.tvShows, tvShows);
      if (goneMovies.length) fields["removed.movies"] = arrayUnion(...goneMovies);
      if (goneShows.length) fields["removed.tvShows"] = arrayUnion(...goneShows);
      await db.collection("profiles").doc(uid).update(fields);
    } catch (e) {
      console.error("Failed to admin save profile:", e);
    }
  }
  async function deleteProfile(uid) {
    if (!db) return;
    try {
      await db.collection("profiles").doc(uid).delete();
    } catch (e) {
      console.error("Failed to delete profile:", e);
    }
  }
  async function loadAllProfiles() {
    try {
      const snap = await db.collection("profiles").orderBy("updatedAt", "desc").limit(200).get();
      return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
    } catch (e) {
      console.error("Failed to load profiles:", e);
      return [];
    }
  }
  var POPULAR_MOVIE_IDS = [278, 155, 13, 550, 27205, 603, 680, 329, 597, 98, 862, 8587, 12, 105, 76341, 157336, 872585, 361743, 545611, 496243, 475557, 346698, 693134, 533535, 402431, 299534, 299536, 24428, 1726, 118340, 284054, 293660, 263115, 324857, 634649, 414906, 109445, 277834, 354912, 301528, 10681, 585, 38, 37799, 106646, 562, 949, 807, 274, 769, 500, 115, 578, 694, 348, 679, 62, 85, 10193, 14160, 9806, 2062, 244786, 1124, 77, 6977, 24, 73, 7345, 210577, 335984, 78, 37165, 68718, 16869, 424, 424694, 332562, 419430, 530915, 374720, 313369];
  var POPULAR_TV_IDS = [1396, 1399, 66732, 1418, 60735, 456, 1402, 1668, 63174, 71446, 82856, 76479, 1100, 95557, 84958, 2316, 94997, 93405, 60574, 62560, 87108, 85552, 100088, 114472, 71712, 44217, 1405, 63926, 31917, 67744, 69478, 32726, 4614, 1434, 2190, 1622, 246, 84773, 1395, 1104, 2382, 72879, 61889, 96677, 2734, 61175, 4607, 68507, 75006, 71789];
  var TMDB_GENRE_IDS = { Horror: 27, Animation: 16, Comedy: 35, Romance: 10749, Drama: 18, Action: 28, "Sci-Fi": 878, Thriller: 53 };
  var TMDB_TV_GENRE_IDS = { Drama: 18, Comedy: 35, "Sci-Fi & Fantasy": 10765, "Action & Adventure": 10759, Animation: 16, Crime: 80 };
  function parseTMDBResults(results, genreMap, isTV) {
    return (results || []).map(function(m) {
      return {
        id: m.id,
        title: isTV ? m.name : m.title,
        year: ((isTV ? m.first_air_date : m.release_date) || "").slice(0, 4),
        genre: m.genre_ids && m.genre_ids.length ? genreMap[m.genre_ids[0]] || "Drama" : "Drama",
        poster: m.poster_path || null,
        rating: m.vote_average || null
      };
    }).filter(function(m) {
      return m.poster && m.title;
    });
  }
  async function fetchTMDBCategory(endpoint, rankedIds, genreMap, isTV, limit) {
    try {
      const [r1, r2] = await Promise.all([
        fetch(endpoint + "&page=1").then((r) => r.json()),
        fetch(endpoint + "&page=2").then((r) => r.json())
      ]);
      var totalPages = r1.total_pages || 1;
      const all = parseTMDBResults([].concat(r1.results || [], r2.results || []), genreMap, isTV);
      const seen2 = /* @__PURE__ */ new Set();
      const unique = all.filter((m) => {
        if (seen2.has(m.id)) return false;
        seen2.add(m.id);
        return true;
      });
      const unranked = unique.filter((m) => !rankedIds.has(m.id));
      const ranked = unique.filter((m) => rankedIds.has(m.id));
      return { movies: [...unranked, ...ranked].slice(0, limit || 20), totalPages, nextPage: 3 };
    } catch (e) {
      return { movies: [], totalPages: 0, nextPage: 3 };
    }
  }
  async function fetchTMDBPage(endpoint, page, genreMap, isTV, existingIds) {
    try {
      var r = await fetch(endpoint + "&page=" + page).then(function(r2) {
        return r2.json();
      });
      var items = parseTMDBResults(r.results, genreMap, isTV);
      var fresh = items.filter(function(m) {
        return !existingIds.has(m.id);
      });
      return { movies: fresh, totalPages: r.total_pages || 1 };
    } catch (e) {
      return { movies: [], totalPages: 0 };
    }
  }
  function NytTag({ id, isTV }) {
    var rank = nytRankFor(id, isTV);
    if (!rank) return null;
    return /* @__PURE__ */ React.createElement(React.Fragment, null, " \xB7 ", /* @__PURE__ */ React.createElement("span", { className: "nyt-tag", title: "#" + rank + " on NYT's " + NYT_LIST_INFO[isTV ? "tv" : "movie"].name }, "NYT #", rank));
  }
  function NytProgress({ list, rankedIds, watchlistIds, isTV }) {
    var seen2 = 0, want = 0;
    list.forEach(function(m) {
      if (rankedIds.has(m.id)) seen2++;
      else if (watchlistIds && watchlistIds.has(m.id)) want++;
    });
    var info = NYT_LIST_INFO[isTV ? "tv" : "movie"];
    return /* @__PURE__ */ React.createElement("div", { className: "nyt-progress" }, /* @__PURE__ */ React.createElement("div", { className: "nyt-progress-text" }, /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, seen2), " of ", list.length, " ranked", want > 0 ? " \xB7 " + want + " on watchlist" : ""), /* @__PURE__ */ React.createElement("a", { className: "nyt-source", href: info.url, target: "_blank", rel: "noopener noreferrer" }, "NYT list \u2197")), /* @__PURE__ */ React.createElement(
      "div",
      {
        className: "nyt-progress-bar",
        role: "progressbar",
        "aria-label": "Ranked from NYT's " + info.name,
        "aria-valuemin": "0",
        "aria-valuemax": list.length,
        "aria-valuenow": seen2
      },
      /* @__PURE__ */ React.createElement("div", { className: "nyt-progress-fill", style: { width: (list.length ? seen2 / list.length * 100 : 0) + "%" } })
    ));
  }
  function Recommendations({ onSelect, onBookmark, rankedIds, watchlistIds, rankedList, localDb, mode }) {
    const isTV = mode === "tv";
    const [tmdbCats, setTmdbCats] = useState2({});
    const [expandedCat, setExpandedCat] = useState2(null);
    const rankedCountRef = useRef2(0);
    const endpointsRef = useRef2({});
    useEffect2(() => {
      if (!TMDB_API_KEY) return;
      const base = "https://api.themoviedb.org/3";
      const type = isTV ? "tv" : "movie";
      const gMap = isTV ? TV_GENRE_MAP : GENRE_MAP;
      const gIds = isTV ? TMDB_TV_GENRE_IDS : TMDB_GENRE_IDS;
      const genre1 = isTV ? "Drama" : "Horror";
      const genre2 = isTV ? "Comedy" : "Animation";
      const endpoints = {
        popular: `${base}/${type}/popular?api_key=${TMDB_API_KEY}&language=en-US`,
        acclaimed: `${base}/${type}/top_rated?api_key=${TMDB_API_KEY}&language=en-US`,
        newReleases: `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=popularity.desc&${isTV ? "first_air_date.gte" : "primary_release_date.gte"}=${NEW_RELEASE_YEAR}-01-01`,
        genre1: `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=popularity.desc&with_genres=${gIds[genre1] || 18}`,
        genre2: `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=popularity.desc&with_genres=${gIds[genre2] || 16}`,
        genre3: isTV ? `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=popularity.desc&with_genres=${gIds["Sci-Fi & Fantasy"] || 10765}` : `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=popularity.desc&with_genres=35`,
        genre4: isTV ? null : `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=popularity.desc&with_genres=10749`,
        classics: `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=vote_count.desc&${isTV ? "first_air_date.lte" : "primary_release_date.lte"}=${isTV ? "2005" : "1990"}-12-31`
      };
      var forYouEndpoint = null;
      let forYouPromise = Promise.resolve({ movies: [], totalPages: 0, nextPage: 3 });
      if (rankedList && rankedList.length >= 3) {
        var topPicks = rankedList.slice(0, 10).filter(function(m) {
          return typeof m.id === "number" || typeof m.id === "string" && m.id.indexOf("custom_") !== 0;
        }).slice(0, 5);
        if (topPicks.length > 0) {
          var similarPromises = topPicks.map(function(m) {
            var url = base + "/" + type + "/" + m.id + "/similar?api_key=" + TMDB_API_KEY + "&language=en-US&page=1";
            return fetch(url).then(function(r) {
              return r.json();
            }).then(function(data) {
              return parseTMDBResults(data.results || [], gMap, isTV);
            }).catch(function() {
              return [];
            });
          });
          forYouPromise = Promise.all(similarPromises).then(function(results) {
            var seen2 = /* @__PURE__ */ new Set();
            var all = [];
            results.forEach(function(movies2) {
              movies2.forEach(function(m) {
                if (!seen2.has(m.id) && m.poster) {
                  seen2.add(m.id);
                  all.push(m);
                }
              });
            });
            var unranked = all.filter(function(m) {
              return !rankedIds.has(m.id);
            });
            var ranked = all.filter(function(m) {
              return rankedIds.has(m.id);
            });
            var movies = unranked.concat(ranked).slice(0, 40);
            return { movies, totalPages: 1, nextPage: 2 };
          });
        } else {
          var topHalf = rankedList.slice(0, Math.ceil(rankedList.length / 2));
          var genreCounts = {};
          topHalf.forEach(function(m) {
            if (m.genre) genreCounts[m.genre] = (genreCounts[m.genre] || 0) + 1;
          });
          var topGenre = Object.entries(genreCounts).sort(function(a, b) {
            return b[1] - a[1];
          })[0];
          if (topGenre) {
            var topGenreId = gIds[topGenre[0]];
            if (topGenreId) {
              forYouEndpoint = base + "/discover/" + type + "?api_key=" + TMDB_API_KEY + "&language=en-US&sort_by=vote_average.desc&vote_count.gte=100&with_genres=" + topGenreId;
              forYouPromise = fetchTMDBCategory(forYouEndpoint, rankedIds, gMap, isTV, 20);
            }
          }
        }
      }
      endpointsRef.current = Object.assign({}, endpoints, { forYou: forYouEndpoint, _gMap: gMap, _isTV: isTV });
      var emptyResult = { movies: [], totalPages: 0, nextPage: 3 };
      Promise.all([
        forYouPromise,
        fetchTMDBCategory(endpoints.popular, rankedIds, gMap, isTV, 20),
        fetchTMDBCategory(endpoints.acclaimed, rankedIds, gMap, isTV, 20),
        fetchTMDBCategory(endpoints.newReleases, rankedIds, gMap, isTV, 20),
        fetchTMDBCategory(endpoints.genre1, rankedIds, gMap, isTV, 15),
        fetchTMDBCategory(endpoints.genre2, rankedIds, gMap, isTV, 15),
        fetchTMDBCategory(endpoints.genre3, rankedIds, gMap, isTV, 15),
        endpoints.genre4 ? fetchTMDBCategory(endpoints.genre4, rankedIds, gMap, isTV, 15) : Promise.resolve(emptyResult),
        fetchTMDBCategory(endpoints.classics, rankedIds, gMap, isTV, 15)
      ]).then(function(results) {
        var keys = ["forYou", "popular", "acclaimed", "newReleases", "g1", "g2", "g3", "g4", "classics"];
        var epKeys = ["forYou", "popular", "acclaimed", "newReleases", "genre1", "genre2", "genre3", "genre4", "classics"];
        var state = {};
        keys.forEach(function(k, i) {
          var r = results[i];
          state[k] = { movies: r.movies, totalPages: r.totalPages, nextPage: r.nextPage, loading: false, endpoint: endpointsRef.current[epKeys[i]] || null };
        });
        setTmdbCats(state);
      });
      rankedCountRef.current = rankedIds.size;
    }, [isTV, rankedIds.size]);
    useEffect2(function() {
      function handleKey(e) {
        if (e.key === "Escape") setExpandedCat(null);
      }
      document.addEventListener("keydown", handleKey);
      return function() {
        document.removeEventListener("keydown", handleKey);
      };
    }, []);
    var loadThrottleRef = useRef2({});
    function loadMoreMovies(catKey) {
      var now = Date.now();
      if (loadThrottleRef.current[catKey] && now - loadThrottleRef.current[catKey] < 800) return;
      loadThrottleRef.current[catKey] = now;
      var catData = tmdbCats[catKey];
      if (!catData || !catData.endpoint || catData.loading) return;
      if (catData.nextPage > catData.totalPages) return;
      var ep = endpointsRef.current;
      var gMap = ep._gMap;
      var tvMode = ep._isTV;
      var endpoint = catData.endpoint;
      var pageToFetch = catData.nextPage;
      setTmdbCats(function(prev) {
        var updated = Object.assign({}, prev);
        updated[catKey] = Object.assign({}, updated[catKey], { loading: true });
        return updated;
      });
      var existingIds = new Set((catData.movies || []).map(function(m) {
        return m.id;
      }));
      fetchTMDBPage(endpoint, pageToFetch, gMap, tvMode, existingIds).then(function(result) {
        setTmdbCats(function(prev) {
          var old = prev[catKey];
          if (!old) return prev;
          var currentIds = new Set(old.movies.map(function(m) {
            return m.id;
          }));
          var fresh = result.movies.filter(function(m) {
            return !currentIds.has(m.id);
          });
          var updated = Object.assign({}, prev);
          updated[catKey] = Object.assign({}, old, {
            movies: old.movies.concat(fresh),
            nextPage: old.nextPage + 1,
            totalPages: result.totalPages || old.totalPages,
            loading: false
          });
          return updated;
        });
      });
    }
    function getTmdbMovies(key) {
      var d = tmdbCats[key];
      if (!d) return [];
      return d.movies || d;
    }
    const categories = useMemo2(() => {
      const db2 = localDb;
      const genre1 = isTV ? "Drama" : "Horror";
      const genre2 = isTV ? "Comedy" : "Animation";
      const genre3Label = isTV ? "Sci-Fi & Fantasy" : "Comedy";
      const genre4Label = isTV ? null : "Romance";
      const forYouTitle = isTV ? "Shows You May Like" : "Movies You May Like";
      function mergeResults(localItems, tmdbItems, localLimit) {
        var maxLocal = localLimit || 10;
        var localUnranked = localItems.filter((m) => !rankedIds.has(m.id)).slice(0, maxLocal);
        const merged = /* @__PURE__ */ new Map();
        localUnranked.forEach((m) => merged.set(m.id, m));
        (tmdbItems || []).filter((m) => !rankedIds.has(m.id)).forEach((m) => {
          if (!merged.has(m.id)) merged.set(m.id, m);
        });
        if (merged.size < 5) {
          localItems.filter((m) => rankedIds.has(m.id)).slice(0, 5).forEach((m) => {
            if (!merged.has(m.id)) merged.set(m.id, m);
          });
          (tmdbItems || []).filter((m) => rankedIds.has(m.id)).forEach((m) => {
            if (!merged.has(m.id)) merged.set(m.id, m);
          });
        }
        return [...merged.values()];
      }
      const popularIds = isTV ? POPULAR_TV_IDS : POPULAR_MOVIE_IDS;
      const popularIdSet = new Set(popularIds);
      const cats = [];
      const nytList = isTV ? NYT_TV : NYT_MOVIES;
      if (nytList.length > 0) {
        cats.push({ title: isTV ? "NYT\u2019s 100 Best TV Shows" : "NYT\u2019s 100 Best Movies", catKey: "nyt", movies: nytList, nyt: true });
      }
      const localForYou = rankedList && rankedList.length >= 3 ? (() => {
        const topHalf = rankedList.slice(0, Math.ceil(rankedList.length / 2));
        const genreCounts = {};
        const decadeCounts = {};
        topHalf.forEach((m) => {
          if (m.genre) genreCounts[m.genre] = (genreCounts[m.genre] || 0) + 1;
          const decade = Math.floor(parseInt(m.year) / 10) * 10;
          if (decade) decadeCounts[decade] = (decadeCounts[decade] || 0) + 1;
        });
        const topGenres = Object.entries(genreCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map((e) => e[0]);
        const topDecades = Object.entries(decadeCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map((e) => Number(e[0]));
        return db2.filter((m) => !rankedIds.has(m.id) && (topGenres.includes(m.genre) || topDecades.includes(Math.floor(parseInt(m.year) / 10) * 10)));
      })() : [];
      const forYou = mergeResults(localForYou, getTmdbMovies("forYou"));
      if (forYou.length > 0) cats.push({ title: forYouTitle, catKey: "forYou", movies: forYou });
      cats.push({ title: "Popular", catKey: "popular", movies: mergeResults(db2.filter((m) => popularIdSet.has(m.id)), getTmdbMovies("popular")) });
      const localAcclaimed = db2.filter((m) => m.rating && m.rating >= 8);
      const acclaimedMerged = mergeResults(localAcclaimed, getTmdbMovies("acclaimed"));
      if (acclaimedMerged.length > 0) cats.push({ title: "Critically Acclaimed", catKey: "acclaimed", movies: acclaimedMerged });
      cats.push({ title: "New Releases", catKey: "newReleases", movies: mergeResults(db2.filter((m) => parseInt(m.year) >= NEW_RELEASE_YEAR), getTmdbMovies("newReleases")) });
      cats.push({ title: genre1, catKey: "g1", movies: mergeResults(db2.filter((m) => m.genre === genre1), getTmdbMovies("g1")) });
      cats.push({ title: genre2, catKey: "g2", movies: mergeResults(db2.filter((m) => m.genre === genre2), getTmdbMovies("g2")) });
      cats.push({ title: genre3Label, catKey: "g3", movies: mergeResults(
        isTV ? db2.filter((m) => m.genre === "Sci-Fi & Fantasy") : db2.filter((m) => m.genre === "Comedy"),
        getTmdbMovies("g3")
      ) });
      if (genre4Label) {
        cats.push({ title: genre4Label, catKey: "g4", movies: mergeResults(db2.filter((m) => m.genre === "Romance"), getTmdbMovies("g4")) });
      }
      const classicYear = isTV ? 2005 : 1990;
      cats.push({ title: "Classics", catKey: "classics", movies: mergeResults(db2.filter((m) => parseInt(m.year) <= classicYear), getTmdbMovies("classics")) });
      return cats;
    }, [localDb, isTV, tmdbCats, rankedIds.size, rankedList && rankedList.length >= 3 ? rankedList.slice(0, Math.ceil(rankedList.length / 2)).map((m) => m.id).join(",") : ""]);
    function renderCard(m, cat) {
      var isRanked = rankedIds.has(m.id);
      var isWatchlisted = watchlistIds && watchlistIds.has(m.id);
      var nytRank = cat && cat.nyt ? nytRankFor(m.id, isTV) : null;
      return /* @__PURE__ */ React.createElement(
        "div",
        {
          key: m.id,
          className: "rec-card" + (isRanked ? " ranked" : ""),
          onClick: function() {
            if (!isRanked && !isWatchlisted) {
              setExpandedCat(null);
              onSelect(m);
            }
          }
        },
        nytRank && /* @__PURE__ */ React.createElement("div", { className: "rec-card-nyt-rank" }, nytRank),
        isRanked && /* @__PURE__ */ React.createElement("div", { className: "rec-card-badge" }, "Ranked"),
        isWatchlisted && /* @__PURE__ */ React.createElement("div", { className: "rec-card-badge", style: { background: "rgba(245,197,24,0.9)" } }, "\u2605"),
        /* @__PURE__ */ React.createElement(
          Poster,
          {
            poster: m.poster,
            title: m.title,
            style: { width: "100%", height: "auto", aspectRatio: "2/3", borderRadius: 8 }
          }
        ),
        /* @__PURE__ */ React.createElement("div", { className: "rec-card-title" }, m.title),
        /* @__PURE__ */ React.createElement("div", { className: "rec-card-year" }, m.year)
      );
    }
    var ROW_INITIAL = 20;
    var ROW_STEP = 20;
    var [rowLimits, setRowLimits] = useState2({});
    function getRowLimit(catKey) {
      return rowLimits[catKey] || ROW_INITIAL;
    }
    function expandRowLimit(catKey) {
      setRowLimits(function(prev) {
        var cur = prev[catKey] || ROW_INITIAL;
        var updated = Object.assign({}, prev);
        updated[catKey] = cur + ROW_STEP;
        return updated;
      });
    }
    function handleRowScroll(e, catKey) {
      var el = e.target;
      if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 300) {
        var limit = getRowLimit(catKey);
        var catData = tmdbCats[catKey];
        var totalAvailable = 0;
        for (var ci = 0; ci < categories.length; ci++) {
          if (categories[ci].catKey === catKey) {
            totalAvailable = categories[ci].movies.length;
            break;
          }
        }
        if (limit < totalAvailable) {
          expandRowLimit(catKey);
        } else {
          loadMoreMovies(catKey);
        }
      }
    }
    function handleGridScroll(e, catKey) {
      var el = e.target;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 300) {
        loadMoreMovies(catKey);
      }
    }
    var freshExpandedCat = expandedCat ? categories.find(function(c) {
      return c.catKey === expandedCat.catKey;
    }) || expandedCat : null;
    function getExpandedMovies() {
      if (!freshExpandedCat) return [];
      var tmdbData = tmdbCats[freshExpandedCat.catKey];
      var tmdbMovies = tmdbData ? tmdbData.movies || [] : [];
      var seen2 = new Set(freshExpandedCat.movies.map(function(m) {
        return m.id;
      }));
      var extra = tmdbMovies.filter(function(m) {
        return !seen2.has(m.id);
      });
      return freshExpandedCat.movies.concat(extra);
    }
    var expandedTmdbData = freshExpandedCat ? tmdbCats[freshExpandedCat.catKey] : null;
    var isLoadingExpanded = expandedTmdbData && expandedTmdbData.loading;
    var hasMoreExpanded = expandedTmdbData && expandedTmdbData.nextPage <= expandedTmdbData.totalPages;
    return /* @__PURE__ */ React.createElement("div", { className: "recs-section" }, categories.map(function(cat) {
      var catLoading = tmdbCats[cat.catKey] && tmdbCats[cat.catKey].loading;
      var limit = getRowLimit(cat.catKey);
      var visibleMovies = cat.movies.slice(0, limit);
      return /* @__PURE__ */ React.createElement("div", { key: cat.title, className: "recs-category" }, /* @__PURE__ */ React.createElement("div", { className: "recs-category-title", onClick: function() {
        setExpandedCat(cat);
        loadMoreMovies(cat.catKey);
      } }, cat.title, " ", /* @__PURE__ */ React.createElement("span", { className: "expand-hint" }, "See all \u203A")), cat.nyt && /* @__PURE__ */ React.createElement(NytProgress, { list: cat.movies, rankedIds, watchlistIds, isTV }), /* @__PURE__ */ React.createElement("div", { className: "recs-row", onScroll: function(e) {
        handleRowScroll(e, cat.catKey);
      } }, visibleMovies.map(function(m) {
        return renderCard(m, cat);
      }), catLoading && /* @__PURE__ */ React.createElement("div", { className: "recs-row-loader" }, /* @__PURE__ */ React.createElement("div", { className: "recs-spinner" }))));
    }), freshExpandedCat && /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-overlay", onClick: function() {
      setExpandedCat(null);
    } }, /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-modal", onClick: function(e) {
      e.stopPropagation();
    } }, /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-header" }, /* @__PURE__ */ React.createElement("h2", null, freshExpandedCat.title), /* @__PURE__ */ React.createElement("button", { className: "expanded-cat-close", onClick: function() {
      setExpandedCat(null);
    } }, "\xD7")), freshExpandedCat.nyt && /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-sub" }, /* @__PURE__ */ React.createElement(NytProgress, { list: freshExpandedCat.movies, rankedIds, watchlistIds, isTV })), /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-grid", onScroll: function(e) {
      handleGridScroll(e, freshExpandedCat.catKey);
    } }, getExpandedMovies().map(function(m) {
      return renderCard(m, freshExpandedCat);
    }), isLoadingExpanded && /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-loader" }, /* @__PURE__ */ React.createElement("div", { className: "recs-spinner" })), !isLoadingExpanded && !hasMoreExpanded && /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-end" }, "That's all!")))));
  }
  function SearchBar({ onSelect, onBookmark, onRerank, rankedIds, watchlistIds, localDb, searchFn, placeholder, customLabel, dupeLabel }) {
    const [query, setQuery] = useState2("");
    const [open, setOpen] = useState2(false);
    const [tmdbResults, setTmdbResults] = useState2([]);
    const [searching, setSearching] = useState2(false);
    const containerRef = useRef2(null);
    const debounceRef = useRef2(null);
    const localResults = useMemo2(() => {
      if (!query.trim()) return [];
      const q = query.toLowerCase();
      return (localDb || MOVIE_DB).filter(
        (m) => m.title.toLowerCase().includes(q) || m.year.includes(q) || m.genre.toLowerCase().includes(q)
      ).slice(0, 10);
    }, [query, localDb]);
    const activeFn = searchFn || searchTMDB;
    useEffect2(() => {
      if (!TMDB_API_KEY || !query.trim() || query.trim().length < 2) {
        setTmdbResults([]);
        setSearching(false);
        return;
      }
      setSearching(true);
      clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(async () => {
        const results2 = await activeFn(query.trim());
        setTmdbResults(results2);
        setSearching(false);
      }, 350);
      return () => clearTimeout(debounceRef.current);
    }, [query, activeFn]);
    const results = useMemo2(() => {
      const localIds = new Set(localResults.map((m) => m.id));
      const extra = tmdbResults.filter((m) => !localIds.has(m.id));
      return [...localResults, ...extra].slice(0, 15);
    }, [localResults, tmdbResults]);
    useEffect2(() => {
      setOpen(results.length > 0 || query.trim().length > 0);
    }, [results, query]);
    useEffect2(() => {
      function handleClick(e) {
        if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false);
      }
      document.addEventListener("mousedown", handleClick);
      return () => document.removeEventListener("mousedown", handleClick);
    }, []);
    function handleSelect(movie) {
      if (rankedIds.has(movie.id)) {
        if (onRerank) {
          setQuery("");
          setOpen(false);
          onRerank(movie);
        }
        return;
      }
      setQuery("");
      setOpen(false);
      onSelect(movie);
    }
    function handleAddCustom() {
      const title = query.trim();
      if (!title) return;
      setQuery("");
      setOpen(false);
      onSelect({ id: "custom_" + Date.now(), title, year: "", genre: "", poster: null });
    }
    return /* @__PURE__ */ React.createElement("div", { className: "search-section", ref: containerRef }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "search-input",
        type: "text",
        placeholder: placeholder || "Search for a movie to rank...",
        value: query,
        onChange: (e) => setQuery(e.target.value),
        onFocus: () => query.trim() && setOpen(true)
      }
    ), open && /* @__PURE__ */ React.createElement("div", { className: "search-results" }, results.map((m) => {
      const isDupe = rankedIds.has(m.id);
      return /* @__PURE__ */ React.createElement(
        "div",
        {
          key: m.id,
          className: "search-item",
          style: isDupe && !onRerank ? { opacity: 0.5 } : {},
          onClick: () => handleSelect(m)
        },
        /* @__PURE__ */ React.createElement(Poster, { poster: m.poster, title: m.title, className: "search-item-poster" }),
        /* @__PURE__ */ React.createElement("div", { className: "search-item-info" }, /* @__PURE__ */ React.createElement("div", { className: "search-item-title" }, m.title), /* @__PURE__ */ React.createElement("div", { className: "search-item-year" }, m.year, " \xB7 ", m.genre)),
        isDupe && onRerank && /* @__PURE__ */ React.createElement("span", { className: "search-item-dupe", style: { color: "var(--accent)", cursor: "pointer" } }, "Re-rank \u21BB"),
        isDupe && !onRerank && /* @__PURE__ */ React.createElement("span", { className: "search-item-dupe" }, dupeLabel || "Already ranked"),
        onBookmark && !isDupe && /* @__PURE__ */ React.createElement(
          "button",
          {
            className: `bookmark-btn ${watchlistIds && watchlistIds.has(m.id) ? "bookmarked" : ""}`,
            disabled: watchlistIds && watchlistIds.has(m.id),
            onClick: (e) => {
              e.stopPropagation();
              onBookmark(m);
            },
            title: watchlistIds && watchlistIds.has(m.id) ? "On watchlist" : "Add to watchlist"
          },
          watchlistIds && watchlistIds.has(m.id) ? "\u2605" : "\u2606"
        )
      );
    }), searching && /* @__PURE__ */ React.createElement("div", { style: { textAlign: "center", padding: "10px", color: "var(--text-muted)", fontSize: "0.85rem" } }, "Searching TMDB..."), query.trim() && /* @__PURE__ */ React.createElement("div", { className: "search-add-custom", onClick: handleAddCustom }, /* @__PURE__ */ React.createElement("div", { className: "search-add-icon" }, "+"), /* @__PURE__ */ React.createElement("div", null, 'Add "', query.trim(), '" as custom ', customLabel || "movie"))));
  }
  function ComparisonView({ session, onChoice, onCancel, onWatchlist, onSkip, itemLabel }) {
    const [picked, setPicked] = useState2(null);
    useEffect2(() => {
      setPicked(null);
    }, [session && session.step, session && session.newMovie && session.newMovie.id]);
    useEffect2(() => {
      if (!session || session.done) return;
      function handleKey(e) {
        if (e.key === "Escape") onCancel();
      }
      document.addEventListener("keydown", handleKey);
      return () => document.removeEventListener("keydown", handleKey);
    }, [session]);
    if (!session || session.done) return null;
    const { newMovie, compareMovie, step, maxSteps } = session;
    var compareScore;
    if (session.phase === 1) {
      const globalMid = globalIndexOf(session.list, session.genreList[session.mid]);
      compareScore = globalMid >= 0 ? getScore(globalMid, session.list.length) : void 0;
    } else {
      compareScore = getScore(session.mid, session.list.length);
    }
    function handleChoice(isNew) {
      if (picked) return;
      setPicked(isNew ? "new" : "compare");
      setTimeout(() => onChoice(isNew), 200);
    }
    function Card({ movie, onClick, score, pickedState }) {
      var klass = "comparison-card";
      if (pickedState === "winner") klass += " is-winning";
      else if (pickedState === "loser") klass += " is-losing";
      return /* @__PURE__ */ React.createElement("div", { className: klass, onClick }, /* @__PURE__ */ React.createElement(Poster, { poster: movie.poster, title: movie.title, size: "lg" }), /* @__PURE__ */ React.createElement("div", { className: "comparison-card-info" }, /* @__PURE__ */ React.createElement("div", { className: "comparison-card-title" }, movie.title), /* @__PURE__ */ React.createElement("div", { className: "comparison-card-year" }, movie.year, movie.genre ? ` \xB7 ${movie.genre}` : "", score !== void 0 && /* @__PURE__ */ React.createElement("span", { className: `score-badge ${scoreClass(score)}`, style: { marginLeft: 8, fontSize: "0.7rem", padding: "2px 6px" } }, score.toFixed(1))), /* @__PURE__ */ React.createElement("div", { className: "comparison-label" }, "I prefer this")));
    }
    const totalCells = Math.max(maxSteps, 1);
    const currentCell = Math.min(step, totalCells - 1);
    const stripCells = [];
    for (var sc = 0; sc < totalCells; sc++) {
      var cellClass = "comparison-strip-cell";
      if (sc < step) cellClass += " filled";
      if (sc === currentCell) cellClass += " current";
      stripCells.push(/* @__PURE__ */ React.createElement("span", { key: sc, className: cellClass }));
    }
    return /* @__PURE__ */ React.createElement("div", { className: "comparison-overlay" }, /* @__PURE__ */ React.createElement("div", { className: "comparison-box" }, /* @__PURE__ */ React.createElement("div", { className: "comparison-title" }, "Which ", itemLabel || "movie", " do you ", /* @__PURE__ */ React.createElement("em", null, "prefer?")), /* @__PURE__ */ React.createElement(
      "div",
      {
        className: "comparison-strip",
        role: "progressbar",
        "aria-valuenow": step + 1,
        "aria-valuemin": 1,
        "aria-valuemax": totalCells,
        "aria-label": `Comparison ${step + 1} of ~${totalCells}`
      },
      stripCells
    ), /* @__PURE__ */ React.createElement("div", { className: "comparison-strip-text" }, "Comparison ", step + 1, " / ~", totalCells), session.phase === 1 && /* @__PURE__ */ React.createElement("div", { style: { fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 2 } }, "Finding rank among ", newMovie.genre, " movies\\u2026"), session.phase === 2 && /* @__PURE__ */ React.createElement("div", { style: { fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 2 } }, "Pinpointing exact position\\u2026"), /* @__PURE__ */ React.createElement("div", { className: "comparison-cards" }, /* @__PURE__ */ React.createElement(
      Card,
      {
        movie: newMovie,
        onClick: () => handleChoice(true),
        pickedState: picked === "new" ? "winner" : picked === "compare" ? "loser" : null
      }
    ), /* @__PURE__ */ React.createElement(
      Card,
      {
        movie: compareMovie,
        onClick: () => handleChoice(false),
        score: compareScore,
        pickedState: picked === "compare" ? "winner" : picked === "new" ? "loser" : null
      }
    )), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: "8px", justifyContent: "center", marginTop: "16px", flexWrap: "wrap" } }, onWatchlist && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "comparison-cancel",
        onClick: onWatchlist,
        style: { borderColor: "var(--gold)", color: "var(--gold)", marginTop: 0 }
      },
      "\u2606 Add to Watchlist"
    ), onSkip && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "comparison-cancel",
        onClick: onSkip,
        style: { borderColor: "var(--accent)", color: "var(--accent)", marginTop: 0 }
      },
      "\u{1F3B2} Can't Decide"
    ), /* @__PURE__ */ React.createElement("button", { className: "comparison-cancel", onClick: onCancel, style: { marginTop: 0 } }, "Cancel"))));
  }
  var GENRE_BOOK_KEY = "movi-genres";
  var genreBook = (function() {
    try {
      var saved = JSON.parse(localStorage.getItem(GENRE_BOOK_KEY) || "{}");
      return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
    } catch (e) {
      return {};
    }
  })();
  var genreAsking = /* @__PURE__ */ new Set();
  function genreKey(id, isTV) {
    return (isTV ? "tv:" : "movie:") + id;
  }
  function useGenreBook(list, isTV) {
    const [found, setFound] = useState2(0);
    const [retry, setRetry] = useState2(0);
    const ids = list.map((m) => m.id).join(",");
    useEffect2(function() {
      var missing = list.map((m) => m.id).filter((id) => /^\d+$/.test(String(id))).filter((id) => !genreBook[genreKey(id, isTV)] && !genreAsking.has(genreKey(id, isTV)));
      if (!missing.length) return;
      missing.forEach((id) => genreAsking.add(genreKey(id, isTV)));
      var queue = missing.slice(), stopped = false, got = 0;
      async function lookUp() {
        while (queue.length && !stopped) {
          var id = queue.shift();
          try {
            var r = await fetch(`https://api.themoviedb.org/3/${isTV ? "tv" : "movie"}/${id}?api_key=${TMDB_API_KEY}&language=en-US`);
            var names = r.ok ? parseGenres(await r.json(), isTV ? TV_GENRE_MAP : GENRE_MAP) : null;
            if (names) {
              genreBook[genreKey(id, isTV)] = names;
              got++;
            }
          } catch (e) {
          }
        }
      }
      Promise.all([1, 2, 3, 4, 5, 6].map(lookUp)).then(function() {
        missing.forEach((id) => genreAsking.delete(genreKey(id, isTV)));
        if (got) {
          try {
            localStorage.setItem(GENRE_BOOK_KEY, JSON.stringify(genreBook));
          } catch (e) {
          }
          setFound((n) => n + got);
        }
        if (stopped && queue.length) setRetry((n) => n + 1);
      });
      return function() {
        stopped = true;
      };
    }, [ids, isTV, retry]);
    const known = useCallback2((id) => genreBook[genreKey(id, isTV)], [isTV]);
    return [known, found];
  }
  function RankedList({ list, onRemove, onClear, onShare, onShareCard, onMove, readOnly, user, onAddMovie, onBookmark, rankedIds, watchlistIds, itemLabel, onMovieClick, isPrivate, onTogglePrivate, onImport, onUndoImport }) {
    const [confirmClear, setConfirmClear] = useState2(false);
    const [confirmUndo, setConfirmUndo] = useState2(false);
    const [genreFilter, setGenreFilter] = useState2(null);
    const [dragIndex, setDragIndex] = useState2(null);
    const [overIndex, setOverIndex] = useState2(null);
    const [rankShowAll, setRankShowAll] = useState2(false);
    const RANK_INITIAL_LIMIT = 50;
    const listRef = useRef2(null);
    const isDraggingRef = useRef2(false);
    const startPosRef = useRef2({ x: 0, y: 0, index: null });
    const cloneRef = useRef2(null);
    const scrollIntervalRef = useRef2(null);
    const itemRectsRef = useRef2([]);
    const lastClientYRef = useRef2(0);
    const total = list.length;
    const indexMap = useMemo2(() => {
      var m = /* @__PURE__ */ new Map();
      list.forEach(function(movie, idx) {
        m.set(movie.id, idx);
      });
      return m;
    }, [list]);
    const isTV = itemLabel === "TV show";
    const [knownGenres, genresFound] = useGenreBook(list, isTV);
    const genres = useMemo2(() => countGenres(list, knownGenres), [list, knownGenres, genresFound]);
    const filteredList = useMemo2(
      () => genreFilter ? list.filter((m) => titleGenres(m, knownGenres(m.id)).includes(genreFilter)) : list,
      [list, genreFilter, knownGenres, genresFound]
    );
    useEffect2(() => {
      setGenreFilter(null);
    }, [isTV]);
    const displayList = !rankShowAll && filteredList.length > RANK_INITIAL_LIMIT ? filteredList.slice(0, RANK_INITIAL_LIMIT) : filteredList;
    const hasMoreRanked = filteredList.length > RANK_INITIAL_LIMIT && !rankShowAll;
    useEffect2(() => {
      return () => {
        if (cloneRef.current) {
          cloneRef.current.remove();
          cloneRef.current = null;
        }
        if (scrollIntervalRef.current) {
          clearInterval(scrollIntervalRef.current);
          scrollIntervalRef.current = null;
        }
      };
    }, []);
    function computeOverIndex(clientY) {
      if (!listRef.current) return null;
      var listTop = listRef.current.getBoundingClientRect().top;
      var relY = clientY - listTop + listRef.current.scrollTop;
      var rects = itemRectsRef.current;
      for (var r = 0; r < rects.length; r++) {
        var mid = rects[r].top + rects[r].height / 2;
        if (relY < mid) return r;
      }
      return rects.length;
    }
    function startAutoScroll(clientY) {
      if (scrollIntervalRef.current) return;
      scrollIntervalRef.current = setInterval(function() {
        var y = lastClientYRef.current;
        var edge = 60;
        if (y < edge) {
          var speed = Math.round(2 + 6 * (1 - y / edge));
          window.scrollBy(0, -speed);
        } else if (y > window.innerHeight - edge) {
          var dist = y - (window.innerHeight - edge);
          var speed2 = Math.round(2 + 6 * (dist / edge));
          window.scrollBy(0, speed2);
        }
      }, 16);
    }
    function stopAutoScroll() {
      if (scrollIntervalRef.current) {
        clearInterval(scrollIntervalRef.current);
        scrollIntervalRef.current = null;
      }
    }
    function removeClone() {
      if (cloneRef.current) {
        cloneRef.current.remove();
        cloneRef.current = null;
      }
    }
    function handleDragStart(e, index) {
      if (e.target.closest && e.target.closest("button")) return;
      startPosRef.current = { x: e.clientX, y: e.clientY, index };
      isDraggingRef.current = false;
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
    function handleDragMove(e) {
      var sp = startPosRef.current;
      if (sp.index === null) return;
      if (!isDraggingRef.current) {
        var dx = Math.abs(e.clientX - sp.x);
        var dy = Math.abs(e.clientY - sp.y);
        if (dx + dy < 5) return;
        isDraggingRef.current = true;
        setDragIndex(sp.index);
        if (listRef.current) {
          var items = listRef.current.querySelectorAll(".ranked-item");
          var listTop = listRef.current.getBoundingClientRect().top;
          itemRectsRef.current = Array.from(items).map(function(el) {
            var r = el.getBoundingClientRect();
            return { top: r.top - listTop + listRef.current.scrollTop, height: r.height };
          });
        }
        var items2 = listRef.current.querySelectorAll(".ranked-item");
        var srcEl = items2[sp.index];
        if (srcEl) {
          var rect = srcEl.getBoundingClientRect();
          var clone = srcEl.cloneNode(true);
          clone.style.cssText = "position:fixed;z-index:9999;pointer-events:none;width:" + rect.width + "px;left:" + rect.left + "px;top:" + rect.top + "px;opacity:0.92;box-shadow:0 8px 32px rgba(0,0,0,0.35);transform:scale(1.02);border-radius:14px;transition:none;background:var(--surface);border:1px solid var(--accent);";
          document.body.appendChild(clone);
          cloneRef.current = clone;
          startPosRef.current.offsetY = e.clientY - rect.top;
        }
        startAutoScroll(e.clientY);
      }
      if (isDraggingRef.current) {
        lastClientYRef.current = e.clientY;
        if (cloneRef.current) {
          cloneRef.current.style.top = e.clientY - (startPosRef.current.offsetY || 0) + "px";
        }
        var newOver = computeOverIndex(e.clientY);
        setOverIndex(function(prev) {
          return newOver !== prev ? newOver : prev;
        });
      }
    }
    function handleDragEnd(e) {
      if (isDraggingRef.current && startPosRef.current.index !== null && onMove) {
        var fromDisplay = startPosRef.current.index;
        var toDisplay = overIndex;
        if (toDisplay !== null) {
          var shown = filteredList.map((m) => indexMap.get(m.id));
          var move = wholeListMove([fromDisplay], toDisplay, shown);
          if (move) onMove(list[move.source[0]].id, move.destination < list.length ? list[move.destination].id : null);
        }
      }
      removeClone();
      stopAutoScroll();
      setDragIndex(null);
      setOverIndex(null);
      isDraggingRef.current = false;
      startPosRef.current = { x: 0, y: 0, index: null };
    }
    function handleDragCancel(e) {
      removeClone();
      stopAutoScroll();
      setDragIndex(null);
      setOverIndex(null);
      isDraggingRef.current = false;
      startPosRef.current = { x: 0, y: 0, index: null };
    }
    if (total === 0 && !readOnly) {
      return /* @__PURE__ */ React.createElement("div", { className: "ranked-section" }, /* @__PURE__ */ React.createElement("h2", { style: { marginBottom: 16 } }, "Your Rankings"), /* @__PURE__ */ React.createElement("div", { className: "ranked-empty" }, /* @__PURE__ */ React.createElement("p", null, itemLabel === "TV show" ? "\u{1F4FA}" : "\u{1F3AC}"), /* @__PURE__ */ React.createElement("p", null, "Search or pick a ", itemLabel || "movie", " above to start ranking!")));
    }
    if (total === 0 && readOnly) {
      return /* @__PURE__ */ React.createElement("div", { className: "ranked-section" }, /* @__PURE__ */ React.createElement("div", { className: "ranked-empty" }, /* @__PURE__ */ React.createElement("p", null, itemLabel === "TV show" ? "\u{1F4FA}" : "\u{1F3AC}"), /* @__PURE__ */ React.createElement("p", null, "No ", itemLabel || "movie", "s ranked yet.")));
    }
    return /* @__PURE__ */ React.createElement("div", { className: "ranked-section" }, /* @__PURE__ */ React.createElement("div", { className: "ranked-header" }, /* @__PURE__ */ React.createElement("h2", null, readOnly ? "Rankings" : "Your Rankings", " (", genreFilter ? `${filteredList.length} of ${total} \xB7 ${genreFilter}` : total, ")"), !readOnly && /* @__PURE__ */ React.createElement("div", { className: "ranked-header-btns" }, user && onTogglePrivate && /* @__PURE__ */ React.createElement("button", { className: `private-toggle ${isPrivate ? "active" : ""}`, onClick: onTogglePrivate }, isPrivate ? "\u{1F512}" : "\u{1F513}"), user && onImport && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: onImport }, /* @__PURE__ */ React.createElement("span", null, "\u{1F4E5}"), " Import"), user && onUndoImport && localStorage.getItem("movi-import-backup") && Date.now() - parseInt(localStorage.getItem("movi-import-backup-time") || "0") < 864e5 && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: () => setConfirmUndo(true), style: { background: "var(--surface2)" } }, /* @__PURE__ */ React.createElement("span", null, "\u21A9"), " Undo Import"), user && onShare && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: onShare }, /* @__PURE__ */ React.createElement("span", null, "\u{1F517}"), " Share"), onShareCard && list.length > 0 && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: () => onShareCard(list[0]) }, /* @__PURE__ */ React.createElement("span", null, "\u{1F4E3}"), " Card"), /* @__PURE__ */ React.createElement("button", { className: "clear-btn", onClick: () => setConfirmClear(true) }, "Clear All"))), genres.length > 1 && /* @__PURE__ */ React.createElement("div", { className: "genre-pills" }, /* @__PURE__ */ React.createElement("button", { className: "genre-pill" + (!genreFilter ? " active" : ""), onClick: () => setGenreFilter(null) }, "All"), genres.map(({ name: g }) => /* @__PURE__ */ React.createElement("button", { key: g, className: "genre-pill" + (genreFilter === g ? " active" : ""), onClick: () => setGenreFilter(genreFilter === g ? null : g) }, g))), /* @__PURE__ */ React.createElement("div", { className: "ranked-list" + (dragIndex !== null ? " is-dragging" : ""), ref: listRef }, displayList.map((movie, displayIdx) => {
      var i = indexMap.has(movie.id) ? indexMap.get(movie.id) : list.indexOf(movie);
      const score = getScore(i, total);
      var itemClass = "ranked-item";
      if (dragIndex === displayIdx) itemClass += " dragging-source";
      if (overIndex === displayIdx && overIndex !== dragIndex && overIndex !== dragIndex + 1) itemClass += " drop-before";
      return /* @__PURE__ */ React.createElement("div", { key: movie.id, className: itemClass, style: { "--score-scale": Math.max(0.04, Math.min(1, score / 10)) } }, /* @__PURE__ */ React.createElement("div", { className: "ranked-item-tap", onClick: () => onMovieClick && onMovieClick(movie) }, /* @__PURE__ */ React.createElement("div", { className: "rank-number" }, i + 1), /* @__PURE__ */ React.createElement(
        Poster,
        {
          poster: movie.poster,
          title: movie.title,
          className: movie.poster ? "ranked-poster" : "ranked-poster-ph poster-placeholder"
        }
      ), /* @__PURE__ */ React.createElement("div", { className: "ranked-item-info" }, /* @__PURE__ */ React.createElement("div", { className: "ranked-item-title" }, movie.title), /* @__PURE__ */ React.createElement("div", { className: "ranked-item-year" }, movie.year, movie.genre ? ` \xB7 ${movie.genre}` : "", /* @__PURE__ */ React.createElement(NytTag, { id: movie.id, isTV: itemLabel === "TV show" }))), /* @__PURE__ */ React.createElement("div", { className: `score-badge ${scoreClass(score)}` }, score.toFixed(1))), !readOnly && onMove && /* @__PURE__ */ React.createElement(
        "div",
        {
          className: "drag-handle",
          onPointerDown: (e) => handleDragStart(e, displayIdx),
          onPointerMove: handleDragMove,
          onPointerUp: handleDragEnd,
          onPointerCancel: handleDragCancel,
          title: "Drag to reorder"
        },
        "\u2807"
      ), !readOnly && /* @__PURE__ */ React.createElement("button", { className: "remove-btn", onClick: (e) => {
        e.stopPropagation();
        onRemove(movie.id);
      }, title: "Remove" }, "\u2715"), onBookmark && /* @__PURE__ */ React.createElement(
        "button",
        {
          className: `bookmark-btn ${watchlistIds && watchlistIds.has(movie.id) ? "bookmarked" : ""}`,
          disabled: watchlistIds && watchlistIds.has(movie.id) || rankedIds && rankedIds.has(movie.id),
          onClick: (e) => {
            e.stopPropagation();
            onBookmark(movie);
          },
          title: watchlistIds && watchlistIds.has(movie.id) ? "On watchlist" : "Add to watchlist"
        },
        watchlistIds && watchlistIds.has(movie.id) ? "\u2605" : "\u2606"
      ), onAddMovie && /* @__PURE__ */ React.createElement(
        "button",
        {
          className: "profile-add-btn",
          disabled: rankedIds && rankedIds.has(movie.id),
          onClick: (e) => {
            e.stopPropagation();
            onAddMovie(movie);
          },
          title: "Add to your rankings"
        },
        rankedIds && rankedIds.has(movie.id) ? "Ranked" : "+ Add"
      ));
    })), hasMoreRanked && /* @__PURE__ */ React.createElement("button", { className: "show-more-ranked", onClick: () => setRankShowAll(true) }, "Show all ", filteredList.length, " rankings \u25BC"), rankShowAll && filteredList.length > RANK_INITIAL_LIMIT && /* @__PURE__ */ React.createElement("button", { className: "show-more-ranked", onClick: () => setRankShowAll(false) }, "Show less \u25B2"), confirmClear && /* @__PURE__ */ React.createElement("div", { className: "confirm-overlay" }, /* @__PURE__ */ React.createElement("div", { className: "confirm-box" }, /* @__PURE__ */ React.createElement("p", null, "Remove all ", total, " ", itemLabel || "movie", "s from your rankings?"), /* @__PURE__ */ React.createElement("div", { className: "confirm-btns" }, /* @__PURE__ */ React.createElement("button", { className: "confirm-yes", onClick: () => {
      onClear();
      setConfirmClear(false);
    } }, "Yes, Clear All"), /* @__PURE__ */ React.createElement("button", { className: "confirm-no", onClick: () => setConfirmClear(false) }, "Cancel")))), confirmUndo && /* @__PURE__ */ React.createElement("div", { className: "confirm-overlay" }, /* @__PURE__ */ React.createElement("div", { className: "confirm-box" }, /* @__PURE__ */ React.createElement("p", null, "Restore your rankings to before the last import?"), /* @__PURE__ */ React.createElement("div", { className: "confirm-btns" }, /* @__PURE__ */ React.createElement("button", { className: "confirm-yes", onClick: () => {
      onUndoImport();
      setConfirmUndo(false);
    } }, "Yes, Undo Import"), /* @__PURE__ */ React.createElement("button", { className: "confirm-no", onClick: () => setConfirmUndo(false) }, "Cancel")))));
  }
  function LetterboxdImport({ onImport, onClose, existingCount }) {
    const [step, setStep] = useState2("upload");
    const [progress, setProgress] = useState2({ current: 0, total: 0 });
    const [matched, setMatched] = useState2([]);
    const [failed, setFailed] = useState2([]);
    const [showFailed, setShowFailed] = useState2(false);
    function handleFile(e) {
      var file = e.target.files[0];
      if (!file) return;
      extractLetterboxdRatings(file).then(function(entries) {
        if (entries.length === 0) {
          alert("No rated movies found in file.");
          return;
        }
        setStep("matching");
        setProgress({ current: 0, total: entries.length });
        var matchedMovies = [];
        var failedMovies = [];
        function processNext(i) {
          if (i >= entries.length) {
            matchedMovies.sort(function(a, b) {
              if (b._lbRating !== a._lbRating) return b._lbRating - a._lbRating;
              return (b.rating || 0) - (a.rating || 0);
            });
            setMatched(matchedMovies.slice());
            setStep("results");
            return;
          }
          var entry = entries[i];
          lookupTMDB(entry.title, entry.year).then(function(movie) {
            if (movie) {
              movie._lbRating = entry.lbRating;
              matchedMovies.push(movie);
            } else {
              failedMovies.push(entry.title + (entry.year ? " (" + entry.year + ")" : ""));
            }
            setProgress({ current: i + 1, total: entries.length });
            setMatched(matchedMovies.slice());
            setFailed(failedMovies.slice());
            setTimeout(function() {
              processNext(i + 1);
            }, 100);
          });
        }
        processNext(0);
      }).catch(function(err) {
        alert("Error reading file: " + err.message);
      });
    }
    function handleImport(mode) {
      var cleanMovies = matched.map(function(m) {
        return { id: m.id, title: m.title, year: m.year, genre: m.genre, poster: m.poster, rating: m.rating };
      });
      var withRatings = matched.map(function(m) {
        return { id: m.id, title: m.title, year: m.year, genre: m.genre, poster: m.poster, rating: m.rating, _lbRating: m._lbRating };
      });
      onImport(cleanMovies, mode, withRatings);
    }
    if (step === "upload") {
      return /* @__PURE__ */ React.createElement("div", { className: "import-overlay", onClick: onClose }, /* @__PURE__ */ React.createElement("div", { className: "import-modal", onClick: function(e) {
        e.stopPropagation();
      } }, /* @__PURE__ */ React.createElement("h3", null, "Import from Letterboxd"), /* @__PURE__ */ React.createElement("p", null, "Export your Letterboxd data at ", /* @__PURE__ */ React.createElement("strong", null, "letterboxd.com/settings/data"), ", then upload the ZIP file below."), /* @__PURE__ */ React.createElement("label", { className: "import-file-input" }, "\u{1F4C1}", " Choose ZIP or CSV file", /* @__PURE__ */ React.createElement(
        "input",
        {
          type: "file",
          accept: ".zip,.csv",
          onChange: handleFile,
          style: { display: "none" }
        }
      )), /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-cancel", onClick: onClose }, "Cancel"))));
    }
    if (step === "matching") {
      var pct = progress.total > 0 ? progress.current / progress.total * 100 : 0;
      return /* @__PURE__ */ React.createElement("div", { className: "import-overlay" }, /* @__PURE__ */ React.createElement("div", { className: "import-modal", onClick: function(e) {
        e.stopPropagation();
      } }, /* @__PURE__ */ React.createElement("h3", null, "Matching movies..."), /* @__PURE__ */ React.createElement("div", { className: "import-progress-bar" }, /* @__PURE__ */ React.createElement("div", { className: "import-progress-fill", style: { width: pct + "%" } })), /* @__PURE__ */ React.createElement("div", { className: "import-status" }, progress.current, " / ", progress.total, " movies processed"), failed.length > 0 && /* @__PURE__ */ React.createElement("div", { className: "import-status" }, matched.length, " matched, ", failed.length, " not found")));
    }
    return /* @__PURE__ */ React.createElement("div", { className: "import-overlay", onClick: onClose }, /* @__PURE__ */ React.createElement("div", { className: "import-modal", onClick: function(e) {
      e.stopPropagation();
    } }, /* @__PURE__ */ React.createElement("h3", null, "Import Complete"), /* @__PURE__ */ React.createElement("div", { className: "import-results" }, /* @__PURE__ */ React.createElement("div", { className: "import-success" }, "Matched ", matched.length, " of ", matched.length + failed.length, " movies"), failed.length > 0 && /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("button", { className: "import-failed-toggle", onClick: function() {
      setShowFailed(!showFailed);
    } }, showFailed ? "Hide" : "Show", " ", failed.length, " unmatched ", failed.length === 1 ? "movie" : "movies"), showFailed && /* @__PURE__ */ React.createElement("div", { className: "import-failed-list" }, failed.map(function(f, i) {
      return /* @__PURE__ */ React.createElement("div", { key: i }, f);
    })))), existingCount > 0 ? /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { className: "import-warning" }, "You have ", existingCount, " existing rankings."), /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: function() {
      handleImport("replace");
    } }, "Replace All"), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: function() {
      handleImport("merge");
    } }, "Merge"), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-cancel", onClick: onClose }, "Cancel"))) : /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: function() {
      handleImport("replace");
    } }, "Import ", matched.length, " Movies"), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-cancel", onClick: onClose }, "Cancel"))));
  }
  function timeAgo(timestamp) {
    if (!timestamp) return "";
    var date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
    var seconds = Math.floor((Date.now() - date.getTime()) / 1e3);
    if (seconds < 60) return "just now";
    var minutes = Math.floor(seconds / 60);
    if (minutes < 60) return minutes + "m ago";
    var hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + "h ago";
    var days = Math.floor(hours / 24);
    if (days < 30) return days + "d ago";
    var months = Math.floor(days / 30);
    return months + "mo ago";
  }
  function TrophyShelf({ title, trophies, onViewProfile }) {
    const [selected, setSelected] = useState2(null);
    if (!trophies || trophies.length === 0) return null;
    function renderAvatar(p) {
      if (!p) return null;
      return p.photoURL ? React.createElement("img", { src: p.photoURL, className: "trophy-avatar", referrerPolicy: "no-referrer" }) : React.createElement("div", { className: "trophy-avatar-ph" }, (p.displayName || "?")[0]);
    }
    return React.createElement(
      "div",
      null,
      React.createElement("div", { className: "trophy-section-title" }, "\u{1F3C6} " + title),
      selected !== null && trophies[selected] ? React.createElement(
        "div",
        { className: "trophy-explainer" },
        React.createElement("button", { className: "trophy-explainer-close", onClick: function() {
          setSelected(null);
        } }, "\xD7"),
        React.createElement("strong", null, trophies[selected].emoji + " " + trophies[selected].name),
        " \u2014 ",
        TROPHY_DESCRIPTIONS[trophies[selected].name] || ""
      ) : null,
      React.createElement(
        "div",
        { className: "trophy-shelf" },
        trophies.map(function(t, idx) {
          return React.createElement(
            "div",
            {
              key: idx,
              className: "trophy-card" + (selected === idx ? " trophy-card-selected" : ""),
              onClick: function(e) {
                e.stopPropagation();
                if (selected === idx) {
                  onViewProfile(t.winner.uid);
                } else {
                  setSelected(idx);
                }
              }
            },
            React.createElement("div", { className: "trophy-emoji" }, t.emoji),
            React.createElement("div", { className: "trophy-name" }, t.name),
            React.createElement(
              "div",
              { className: "trophy-winner-row" },
              renderAvatar(t.winner),
              t.winner2 ? renderAvatar(t.winner2) : null,
              React.createElement(
                "div",
                { className: "trophy-winner-name" },
                t.winner2 ? (t.winner.displayName || "?").split(" ")[0] + " & " + (t.winner2.displayName || "?").split(" ")[0] : t.winner.displayName || "Anonymous"
              )
            ),
            React.createElement("div", { className: "trophy-detail" }, t.detail)
          );
        })
      )
    );
  }
  function ProfileView({ uid, onBack, onAddMovie, onBookmark, rankedIds, tvRankedIds, watchlistIds, tvWatchlistIds, defaultTab, isAdmin, onTabChange, onMovieClick, ctx, myMovies, myTv, onToast }) {
    const [profile, setProfile] = useState2(null);
    const [card, setCard] = useState2(null);
    const [loading, setLoading] = useState2(true);
    const [profileTab, setProfileTab] = useState2(defaultTab || "movies");
    const [editedMovies, setEditedMovies] = useState2(null);
    const [editedTv, setEditedTv] = useState2(null);
    const [saving, setSaving] = useState2(false);
    const connected = ctx.connections.following.has(uid);
    useEffect2(() => {
      let on = true;
      Promise.all([
        social.visibleProfiles([uid]).then((list) => list[0] || null),
        social.getCards([uid], { fresh: true }).then((m) => m.get(uid) || null).catch(() => null)
      ]).then(([p, c]) => {
        if (!on) return;
        setProfile(p);
        setCard(c);
        setEditedMovies(p ? p.movies || [] : null);
        setEditedTv(p ? p.tvShows || [] : null);
        setLoading(false);
      });
      return () => {
        on = false;
      };
    }, [uid, connected]);
    if (loading) {
      return /* @__PURE__ */ React.createElement("div", { style: { textAlign: "center", padding: 60 } }, /* @__PURE__ */ React.createElement("div", { className: "spinner" }), /* @__PURE__ */ React.createElement("p", { style: { color: "var(--text-muted)", marginTop: 12 } }, "Loading rankings..."));
    }
    if (!profile && card) {
      return /* @__PURE__ */ React.createElement("div", { className: "profile-banner" }, card.photoURL ? /* @__PURE__ */ React.createElement("img", { src: card.photoURL, alt: "", className: "profile-avatar", referrerPolicy: "no-referrer" }) : /* @__PURE__ */ React.createElement("div", { className: "profile-avatar-ph" }, card.displayName[0]), /* @__PURE__ */ React.createElement("div", { className: "profile-name" }, card.displayName), /* @__PURE__ */ React.createElement(ProfileHeader, { person: card, ctx, onToast }), /* @__PURE__ */ React.createElement("p", { className: "profile-locked" }, card.isPrivate ? ctx.connections.requested.has(uid) ? "Your request is waiting for approval." : "\u{1F512} This account is private. Follow to see their rankings." : "These rankings aren't available."), /* @__PURE__ */ React.createElement("button", { className: "profile-back", onClick: onBack }, "\u2190 Back"));
    }
    if (!profile) {
      return /* @__PURE__ */ React.createElement("div", { style: { textAlign: "center", padding: 60 } }, /* @__PURE__ */ React.createElement("p", { style: { color: "var(--text-muted)" } }, "Profile not found."), /* @__PURE__ */ React.createElement("button", { className: "profile-back", onClick: onBack }, "Go Back"));
    }
    const movieList = isAdmin && editedMovies ? editedMovies : profile.movies || [];
    const tvList = isAdmin && editedTv ? editedTv : profile.tvShows || [];
    const activeList = profileTab === "movies" ? movieList : tvList;
    const activeIds = profileTab === "movies" ? rankedIds : tvRankedIds;
    const activeWlIds = profileTab === "movies" ? watchlistIds : tvWatchlistIds;
    function handleAdminRemove(id) {
      if (profileTab === "movies") {
        setEditedMovies((prev) => prev.filter((m) => m.id !== id));
      } else {
        setEditedTv((prev) => prev.filter((m) => m.id !== id));
      }
    }
    function handleAdminMove(draggedId, beforeId) {
      const setter = profileTab === "movies" ? setEditedMovies : setEditedTv;
      setter((prev) => {
        const next = prev.slice();
        const fromIdx = next.findIndex((m) => m.id === draggedId);
        if (fromIdx === -1) return prev;
        const [item] = next.splice(fromIdx, 1);
        if (beforeId === null) {
          next.push(item);
          return next;
        }
        const toIdx = next.findIndex((m) => m.id === beforeId);
        if (toIdx === -1) {
          next.push(item);
          return next;
        }
        next.splice(toIdx, 0, item);
        return next;
      });
    }
    async function handleAdminSave() {
      setSaving(true);
      await adminSaveProfile(uid, editedMovies || [], editedTv || [], profile);
      setSaving(false);
      const p = await loadProfile(uid);
      if (p) {
        setProfile(p);
        setEditedMovies(p.movies || []);
        setEditedTv(p.tvShows || []);
      }
    }
    const hasChanges = isAdmin && (JSON.stringify(editedMovies) !== JSON.stringify(profile.movies || []) || JSON.stringify(editedTv) !== JSON.stringify(profile.tvShows || []));
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { className: "profile-banner" }, profile.photoURL ? /* @__PURE__ */ React.createElement("img", { src: profile.photoURL, alt: "", className: "profile-avatar", referrerPolicy: "no-referrer" }) : /* @__PURE__ */ React.createElement("div", { className: "profile-avatar-ph" }, (profile.displayName || "?")[0]), /* @__PURE__ */ React.createElement("div", { className: "profile-name" }, card && card.displayName || profile.displayName || "Anonymous"), card && /* @__PURE__ */ React.createElement(
      ProfileHeader,
      {
        person: card,
        ctx,
        onToast,
        score: ctx.uid && ctx.uid !== uid ? computeCompatibility(myMovies, myTv, movieList, tvList) : null
      }
    ), isAdmin && /* @__PURE__ */ React.createElement("div", { style: { color: "var(--gold)", fontSize: "0.75rem", fontWeight: 600, marginBottom: 4 } }, "ADMIN MODE", profile.isPrivate ? " \u{1F512} Private" : ""), /* @__PURE__ */ React.createElement("div", { className: "profile-count" }, movieList.length > 0 && `${movieList.length} movies`, movieList.length > 0 && tvList.length > 0 && " \xB7 ", tvList.length > 0 && `${tvList.length} shows`, " ranked"), /* @__PURE__ */ React.createElement("div", { className: "profile-subtabs" }, /* @__PURE__ */ React.createElement(
      "button",
      {
        className: `profile-subtab ${profileTab === "movies" ? "active" : ""}`,
        onClick: () => {
          setProfileTab("movies");
          onTabChange && onTabChange("movies");
        }
      },
      "Movies (",
      movieList.length,
      ")"
    ), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: `profile-subtab ${profileTab === "tv" ? "active" : ""}`,
        onClick: () => {
          setProfileTab("tv");
          onTabChange && onTabChange("tv");
        }
      },
      "TV Shows (",
      tvList.length,
      ")"
    ), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: `profile-subtab ${profileTab === "diary" ? "active" : ""}`,
        onClick: () => setProfileTab("diary")
      },
      "Diary"
    )), hasChanges && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "profile-back",
        onClick: handleAdminSave,
        style: { background: "#2e7d32", marginRight: 8 },
        disabled: saving
      },
      saving ? "Saving..." : "Save Changes"
    ), /* @__PURE__ */ React.createElement("button", { className: "profile-back", onClick: onBack }, "\u2190 Back")), profileTab === "diary" ? /* @__PURE__ */ React.createElement(DiaryList, { ctx, uid, onMovieClick: (movie, tv) => {
      onTabChange && onTabChange(tv ? "tv" : "movies");
      onMovieClick(movie);
    } }) : isAdmin ? /* @__PURE__ */ React.createElement(
      RankedList,
      {
        list: activeList,
        readOnly: false,
        onRemove: handleAdminRemove,
        onMove: handleAdminMove,
        onClear: () => profileTab === "movies" ? setEditedMovies([]) : setEditedTv([]),
        onAddMovie: (movie) => onAddMovie(movie, profileTab === "tv" ? "tv" : "movies"),
        onBookmark: (movie) => onBookmark(movie, profileTab === "tv" ? "tv" : "movies"),
        rankedIds: activeIds,
        watchlistIds: activeWlIds,
        onMovieClick,
        itemLabel: profileTab === "tv" ? "TV show" : "movie"
      }
    ) : /* @__PURE__ */ React.createElement(
      RankedList,
      {
        list: activeList,
        readOnly: true,
        onAddMovie: (movie) => onAddMovie(movie, profileTab === "tv" ? "tv" : "movies"),
        onBookmark: (movie) => onBookmark(movie, profileTab === "tv" ? "tv" : "movies"),
        rankedIds: activeIds,
        watchlistIds: activeWlIds,
        onMovieClick,
        itemLabel: profileTab === "tv" ? "TV show" : "movie"
      }
    ));
  }
  function AppleButton({ onClick }) {
    return /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-apple", onClick }, /* @__PURE__ */ React.createElement("svg", { viewBox: "0 0 24 24", width: "17", height: "17", "aria-hidden": "true" }, /* @__PURE__ */ React.createElement("path", { fill: "currentColor", d: "M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" })), "Sign in with Apple");
  }
  function AuthBar({
    user,
    onAppleSignIn,
    card,
    syncStatus,
    onAccount,
    onRestore,
    onSignIn,
    onSignOut,
    authLoading,
    authMode,
    setAuthMode,
    authEmail,
    setAuthEmail,
    authPassword,
    setAuthPassword,
    authDisplayName,
    setAuthDisplayName,
    authError,
    onEmailSignIn,
    onEmailSignUp,
    onForgotPassword,
    hint
  }) {
    if (!FIREBASE_READY) return null;
    if (authLoading) {
      return /* @__PURE__ */ React.createElement("div", { className: "auth-bar" }, /* @__PURE__ */ React.createElement("div", { className: "spinner" }));
    }
    if (!user && authMode === "signin") {
      return /* @__PURE__ */ React.createElement("div", { className: "auth-form" }, /* @__PURE__ */ React.createElement("button", { className: "auth-back", onClick: () => setAuthMode(null) }, "\u2190 Back"), /* @__PURE__ */ React.createElement("h3", null, "Sign In"), authError && /* @__PURE__ */ React.createElement("div", { className: "auth-error" }, authError), /* @__PURE__ */ React.createElement(
        "input",
        {
          className: "auth-input",
          type: "email",
          placeholder: "Email",
          value: authEmail,
          onChange: (e) => setAuthEmail(e.target.value)
        }
      ), /* @__PURE__ */ React.createElement(
        "input",
        {
          className: "auth-input",
          type: "password",
          placeholder: "Password",
          value: authPassword,
          onChange: (e) => setAuthPassword(e.target.value),
          onKeyDown: (e) => e.key === "Enter" && onEmailSignIn()
        }
      ), /* @__PURE__ */ React.createElement("button", { className: "auth-form-submit", onClick: onEmailSignIn }, "Sign In"), /* @__PURE__ */ React.createElement("div", { className: "auth-form-footer" }, /* @__PURE__ */ React.createElement("button", { className: "auth-link", onClick: onForgotPassword }, "Forgot password?")), /* @__PURE__ */ React.createElement("div", { className: "auth-form-footer" }, "Don't have an account?", " ", /* @__PURE__ */ React.createElement("button", { className: "auth-link", onClick: () => setAuthMode("signup") }, "Sign up")));
    }
    if (!user && authMode === "signup") {
      return /* @__PURE__ */ React.createElement("div", { className: "auth-form" }, /* @__PURE__ */ React.createElement("button", { className: "auth-back", onClick: () => setAuthMode(null) }, "\u2190 Back"), /* @__PURE__ */ React.createElement("h3", null, "Create Account"), authError && /* @__PURE__ */ React.createElement("div", { className: "auth-error" }, authError), /* @__PURE__ */ React.createElement(
        "input",
        {
          className: "auth-input",
          type: "text",
          placeholder: "Display Name",
          value: authDisplayName,
          onChange: (e) => setAuthDisplayName(e.target.value)
        }
      ), /* @__PURE__ */ React.createElement(
        "input",
        {
          className: "auth-input",
          type: "email",
          placeholder: "Email",
          value: authEmail,
          onChange: (e) => setAuthEmail(e.target.value)
        }
      ), /* @__PURE__ */ React.createElement(
        "input",
        {
          className: "auth-input",
          type: "password",
          placeholder: "Password (min. 6 characters)",
          value: authPassword,
          onChange: (e) => setAuthPassword(e.target.value),
          onKeyDown: (e) => e.key === "Enter" && onEmailSignUp()
        }
      ), /* @__PURE__ */ React.createElement("button", { className: "auth-form-submit", onClick: onEmailSignUp }, "Create Account"), /* @__PURE__ */ React.createElement("div", { className: "auth-form-footer" }, "Already have an account?", " ", /* @__PURE__ */ React.createElement("button", { className: "auth-link", onClick: () => setAuthMode("signin") }, "Sign in")));
    }
    if (!user) {
      return /* @__PURE__ */ React.createElement("div", { className: "auth-bar", style: { flexDirection: "column", alignItems: "stretch", gap: "8px" } }, hint && /* @__PURE__ */ React.createElement("p", { className: "auth-hint" }, hint), /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-signin", onClick: onSignIn }, "Sign in with Google"), /* @__PURE__ */ React.createElement(AppleButton, { onClick: onAppleSignIn }), /* @__PURE__ */ React.createElement("div", { className: "auth-divider" }, "or"), /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-email", onClick: () => setAuthMode("signin") }, "Sign in with Email"));
    }
    return /* @__PURE__ */ React.createElement("div", { className: "auth-bar" }, /* @__PURE__ */ React.createElement("div", { className: "auth-sync" }, /* @__PURE__ */ React.createElement("span", { className: "auth-sync-dot" + (syncStatus === "synced" ? "" : " pending") }), " ", { synced: "Synced", saving: "Saving\u2026", loading: "Syncing\u2026", blocked: "Sync off" }[syncStatus] || "Waiting to sync"), /* @__PURE__ */ React.createElement("div", { className: "auth-user" }, user.photoURL ? /* @__PURE__ */ React.createElement("img", { src: user.photoURL, alt: "", className: "auth-avatar", referrerPolicy: "no-referrer" }) : /* @__PURE__ */ React.createElement("div", { className: "auth-avatar-placeholder" }, (user.displayName || "?")[0]), /* @__PURE__ */ React.createElement("span", { className: "auth-name" }, card ? card.displayName : user.displayName, card && /* @__PURE__ */ React.createElement("small", { className: "person-username" }, " @", card.username))), /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-signout", onClick: card ? onAccount : onRestore }, card ? "Account" : "Backups"), /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-signout", onClick: onSignOut }, "Sign Out"));
  }
  function Backups({ uid, onRestore, onDelete, onClose }) {
    const [items, setItems] = useState2(null);
    const [failed, setFailed] = useState2(false);
    useEffect2(() => {
      cloud.listBackups(uid).then(setItems, (e) => {
        console.error("Failed to load backups:", e);
        setFailed(true);
      });
    }, [uid]);
    return /* @__PURE__ */ React.createElement("div", { className: "import-overlay", onClick: onClose }, /* @__PURE__ */ React.createElement("div", { className: "import-modal", onClick: (e) => e.stopPropagation() }, /* @__PURE__ */ React.createElement("h3", null, "Backups"), /* @__PURE__ */ React.createElement("p", null, "A copy of your rankings is kept each day you use Movirank, and before a big removal such as Clear All. Restoring brings back missing titles and that copy's order. Anything you've ranked since stays."), failed && /* @__PURE__ */ React.createElement("p", null, "Backups couldn't be loaded."), !failed && !items && /* @__PURE__ */ React.createElement("div", { className: "spinner" }), items && items.length === 0 && /* @__PURE__ */ React.createElement("p", null, "No backups yet."), items && items.map(({ label, data }) => /* @__PURE__ */ React.createElement("div", { key: label, className: "backup-row" }, /* @__PURE__ */ React.createElement("span", null, (/* @__PURE__ */ new Date(label.slice(0, 10) + "T12:00:00")).toLocaleDateString(void 0, { month: "long", day: "numeric", year: "numeric" }), label.length > 10 ? ", before a big removal" : "", /* @__PURE__ */ React.createElement("small", null, (data.movies || []).length, " movies, ", (data.tvShows || []).length, " shows")), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: () => onRestore(data) }, "Restore"))), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: onClose }, "Close"), onDelete && /* @__PURE__ */ React.createElement("div", { className: "social-links" }, /* @__PURE__ */ React.createElement("button", { className: "social-danger", onClick: onDelete }, "Delete account"))));
  }
  function StatsView({ rankedList, watchlist, isTV }) {
    const itemLabel = isTV ? "shows" : "movies";
    const total = rankedList.length;
    if (total === 0) {
      return /* @__PURE__ */ React.createElement("div", { className: "stats-empty" }, "Rank some ", itemLabel, " to see your stats!");
    }
    const nytSeen = rankedList.filter((m) => nytRankFor(m.id, isTV)).length;
    const { watchlist: wlCount, topGenre, genres: genreSorted, decades: decadeSorted, insights } = computeStats(rankedList, { isTV, watchlist: (watchlist || []).length, nytSeen });
    const maxGenre = genreSorted[0] ? genreSorted[0][1] : 1;
    const maxDecade = decadeSorted.length ? Math.max(...decadeSorted.map((d) => d[1])) : 1;
    const barColors = [
      "#e94560",
      "#00b4d8",
      "#ffd166",
      "#06d6a0",
      "#ef476f",
      "#118ab2",
      "#fca311",
      "#8338ec",
      "#ff6b6b",
      "#48bfe3"
    ];
    return /* @__PURE__ */ React.createElement("div", { className: "stats-content" }, /* @__PURE__ */ React.createElement("div", { className: "stats-cards" }, /* @__PURE__ */ React.createElement("div", { className: "stats-card" }, /* @__PURE__ */ React.createElement("div", { className: "stats-card-number" }, total), /* @__PURE__ */ React.createElement("div", { className: "stats-card-label" }, itemLabel, " ranked")), /* @__PURE__ */ React.createElement("div", { className: "stats-card" }, /* @__PURE__ */ React.createElement("div", { className: "stats-card-number" }, wlCount), /* @__PURE__ */ React.createElement("div", { className: "stats-card-label" }, "on watchlist")), /* @__PURE__ */ React.createElement("div", { className: "stats-card" }, /* @__PURE__ */ React.createElement("div", { className: "stats-card-number" }, topGenre), /* @__PURE__ */ React.createElement("div", { className: "stats-card-label" }, "top genre")), /* @__PURE__ */ React.createElement("div", { className: "stats-card" }, /* @__PURE__ */ React.createElement("div", { className: "stats-card-number" }, genreSorted.length), /* @__PURE__ */ React.createElement("div", { className: "stats-card-label" }, "genres"))), /* @__PURE__ */ React.createElement("h4", { className: "stats-section-title" }, "Genre Breakdown"), /* @__PURE__ */ React.createElement("div", { className: "stats-bar-chart" }, genreSorted.slice(0, 10).map(([genre, count], i) => /* @__PURE__ */ React.createElement("div", { className: "stats-bar-row", key: genre }, /* @__PURE__ */ React.createElement("div", { className: "stats-bar-label" }, genre), /* @__PURE__ */ React.createElement("div", { className: "stats-bar-track" }, /* @__PURE__ */ React.createElement("div", { className: "stats-bar-fill", style: {
      width: Math.round(count / maxGenre * 100) + "%",
      background: barColors[i % barColors.length],
      opacity: 0.85
    } })), /* @__PURE__ */ React.createElement("div", { className: "stats-bar-count" }, count)))), /* @__PURE__ */ React.createElement("h4", { className: "stats-section-title" }, "By Decade"), /* @__PURE__ */ React.createElement("div", { className: "stats-bar-chart" }, decadeSorted.map(([decade, count]) => /* @__PURE__ */ React.createElement("div", { className: "stats-bar-row", key: decade }, /* @__PURE__ */ React.createElement("div", { className: "stats-bar-label" }, decade), /* @__PURE__ */ React.createElement("div", { className: "stats-bar-track" }, /* @__PURE__ */ React.createElement("div", { className: "stats-bar-fill", style: {
      width: Math.round(count / maxDecade * 100) + "%"
    } })), /* @__PURE__ */ React.createElement("div", { className: "stats-bar-count" }, count)))), insights.length > 0 && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("h4", { className: "stats-section-title" }, "Insights"), /* @__PURE__ */ React.createElement("div", { className: "stats-insights" }, insights.map((ins, i) => /* @__PURE__ */ React.createElement("div", { className: "stats-insight", key: i }, /* @__PURE__ */ React.createElement("span", { className: "stats-insight-icon" }, ins.icon), /* @__PURE__ */ React.createElement("span", null, ins.text))))));
  }
  function Toast({ message, actionLabel, onAction, secondLabel, onSecond }) {
    if (!message) return null;
    return /* @__PURE__ */ React.createElement("div", { className: "toast" }, /* @__PURE__ */ React.createElement("span", null, message), actionLabel && onAction && /* @__PURE__ */ React.createElement("button", { className: "toast-action", onClick: onAction }, actionLabel), secondLabel && onSecond && /* @__PURE__ */ React.createElement("button", { className: "toast-action", onClick: onSecond }, secondLabel));
  }
  function ShareCard({ item, user, isPrivate, onClose, onToast, onMakePublic }) {
    var [format, setFormat] = useState2(function() {
      try {
        return localStorage.getItem("movi-share-format") === "story" ? "story" : "feed";
      } catch (e) {
        return "feed";
      }
    });
    var [previewUrl, setPreviewUrl] = useState2(null);
    var [busy, setBusy] = useState2(false);
    var [error, setError] = useState2(null);
    var blobRef = useRef2(null);
    var canvasRef = useRef2(null);
    var canShareFiles = typeof navigator !== "undefined" && !!navigator.canShare && !!navigator.share;
    var canCopyImage = typeof ClipboardItem !== "undefined" && typeof navigator !== "undefined" && !!navigator.clipboard && !!navigator.clipboard.write;
    useEffect2(function() {
      function onKey(e) {
        if (e.key === "Escape") onClose();
      }
      if (item) document.addEventListener("keydown", onKey);
      return function() {
        document.removeEventListener("keydown", onKey);
      };
    }, [item, onClose]);
    useEffect2(function() {
      try {
        localStorage.setItem("movi-share-format", format);
      } catch (e) {
      }
    }, [format]);
    useEffect2(function() {
      if (!item) {
        setPreviewUrl(null);
        blobRef.current = null;
        canvasRef.current = null;
        return;
      }
      var cancelled = false;
      var url = null;
      setBusy(true);
      setError(null);
      renderShareCard({
        movie: item.movie,
        rank: item.rank,
        total: item.total,
        score: item.score,
        isTV: item.isTV,
        above: item.above,
        below: item.below,
        displayName: user ? user.displayName : null,
        format
      }).then(function(canvas) {
        if (cancelled) return;
        canvasRef.current = canvas;
        return new Promise(function(res) {
          canvas.toBlob(res, "image/jpeg", 0.92);
        });
      }).then(function(blob) {
        if (cancelled) return;
        if (!blob) {
          setError("Couldn't build the card. Check your connection and try again.");
          setBusy(false);
          return;
        }
        blobRef.current = blob;
        url = URL.createObjectURL(blob);
        setPreviewUrl(url);
        setBusy(false);
      }).catch(function(e) {
        if (cancelled) return;
        console.error("Share card render failed:", e);
        setError("Couldn't build the card. Check your connection and try again.");
        setBusy(false);
      });
      return function() {
        cancelled = true;
        if (url) URL.revokeObjectURL(url);
      };
    }, [item, format, user]);
    if (!item) return null;
    var caption = buildShareCaption(item, user, isPrivate);
    var fileName = "movirank-" + String(item.movie.title || "card").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) + "-" + item.rank + ".jpg";
    function shareFile() {
      if (!blobRef.current) return false;
      var file = new File([blobRef.current], fileName, { type: "image/jpeg" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], text: caption }).catch(function() {
        });
        return true;
      }
      return false;
    }
    function downloadImage() {
      if (!previewUrl) return;
      var a = document.createElement("a");
      if (!("download" in a)) {
        window.open(previewUrl, "_blank");
        return;
      }
      a.href = previewUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
    function copyCaption() {
      if (!navigator.clipboard) {
        onToast("Caption: " + caption);
        return;
      }
      navigator.clipboard.writeText(caption).then(function() {
        onToast("Caption copied!");
      }).catch(function() {
        onToast("Couldn't copy the caption.");
      });
    }
    function copyCaptionSilently() {
      if (navigator.clipboard) navigator.clipboard.writeText(caption).catch(function() {
      });
    }
    function handleInstagram() {
      if (shareFile()) return;
      downloadImage();
      copyCaptionSilently();
      onToast("Image saved & caption copied \u2014 post it from Instagram on your phone.", 5e3);
    }
    function handleX() {
      if (shareFile()) return;
      downloadImage();
      copyCaptionSilently();
      window.open("https://x.com/intent/post?text=" + encodeURIComponent(caption), "_blank", "noopener");
      onToast("Image saved \u2014 attach it in the X composer.", 5e3);
    }
    function handleCopyImage() {
      if (!canvasRef.current) return;
      var png = new Promise(function(res) {
        canvasRef.current.toBlob(res, "image/png");
      });
      navigator.clipboard.write([new ClipboardItem({ "image/png": png })]).then(function() {
        onToast("Image copied to clipboard!");
      }).catch(function() {
        onToast("Couldn't copy the image \u2014 try Download.");
      });
    }
    return /* @__PURE__ */ React.createElement("div", { className: "sharecard-overlay", onClick: onClose }, /* @__PURE__ */ React.createElement("div", { className: "sharecard-modal", onClick: function(e) {
      e.stopPropagation();
    } }, /* @__PURE__ */ React.createElement("button", { className: "sharecard-close", onClick: onClose, "aria-label": "Close" }, "\xD7"), /* @__PURE__ */ React.createElement("h3", { className: "sharecard-title" }, "Share your ranking"), /* @__PURE__ */ React.createElement("div", { className: "sharecard-formats" }, /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "sharecard-pill" + (format === "feed" ? " active" : ""),
        onClick: function() {
          setFormat("feed");
        }
      },
      "Feed 4:5"
    ), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "sharecard-pill" + (format === "story" ? " active" : ""),
        onClick: function() {
          setFormat("story");
        }
      },
      "Story 9:16"
    )), /* @__PURE__ */ React.createElement("div", { className: "sharecard-preview" + (format === "story" ? " story" : "") }, error ? /* @__PURE__ */ React.createElement("div", { className: "sharecard-status" }, error) : previewUrl ? /* @__PURE__ */ React.createElement("img", { src: previewUrl, alt: item.movie.title + " ranked #" + item.rank }) : /* @__PURE__ */ React.createElement("div", { className: "sharecard-status" }, "Building your card\u2026")), user && isPrivate && /* @__PURE__ */ React.createElement("div", { className: "sharecard-note" }, "Your rankings are private, so the caption links to the homepage instead of your list.", onMakePublic && /* @__PURE__ */ React.createElement("button", { className: "sharecard-note-btn", onClick: onMakePublic }, "Make public")), !user && /* @__PURE__ */ React.createElement("div", { className: "sharecard-note" }, "Sign in to link followers straight to your own ranked list."), /* @__PURE__ */ React.createElement("div", { className: "sharecard-actions" }, canShareFiles && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "sharecard-btn primary",
        disabled: busy || !previewUrl,
        onClick: function() {
          if (!shareFile()) handleInstagram();
        }
      },
      /* @__PURE__ */ React.createElement("span", null, "\u2934"),
      " Share"
    ), /* @__PURE__ */ React.createElement("button", { className: "sharecard-btn ig", disabled: busy || !previewUrl, onClick: handleInstagram }, /* @__PURE__ */ React.createElement("span", null, "\u{1F4F7}"), " ", canShareFiles ? "Instagram" : "Save for Instagram"), /* @__PURE__ */ React.createElement("button", { className: "sharecard-btn", disabled: busy || !previewUrl, onClick: handleX }, /* @__PURE__ */ React.createElement("span", null, "\u{1D54F}"), " Post on X"), /* @__PURE__ */ React.createElement("button", { className: "sharecard-btn", disabled: busy || !previewUrl, onClick: downloadImage }, /* @__PURE__ */ React.createElement("span", null, "\u2B07"), " Download"), canCopyImage && /* @__PURE__ */ React.createElement("button", { className: "sharecard-btn", disabled: busy || !previewUrl, onClick: handleCopyImage }, /* @__PURE__ */ React.createElement("span", null, "\u{1F5BC}"), " Copy image"), /* @__PURE__ */ React.createElement("button", { className: "sharecard-btn", onClick: copyCaption }, /* @__PURE__ */ React.createElement("span", null, "\u{1F4CB}"), " Copy caption")), /* @__PURE__ */ React.createElement("div", { className: "sharecard-caption" }, caption)));
  }
  function useTmdbDetail(id, isTV) {
    var [detail, setDetail] = useState2(null);
    var [loading, setLoading] = useState2(id != null);
    var [failed, setFailed] = useState2(false);
    useEffect2(function() {
      setDetail(null);
      setFailed(false);
      if (id == null || !TMDB_API_KEY || isCustomTitle(id)) {
        setLoading(false);
        return;
      }
      var cancelled = false;
      setLoading(true);
      var type = isTV ? "tv" : "movie";
      var detailUrl = "https://api.themoviedb.org/3/" + type + "/" + id + "?api_key=" + TMDB_API_KEY + "&language=en-US&append_to_response=credits,watch/providers";
      fetch(detailUrl).then(function(r) {
        if (!r.ok) throw new Error("TMDB " + r.status);
        return r.json();
      }).then(function(data) {
        if (cancelled) return;
        var director = "";
        var cast = [];
        if (data.credits) {
          var crew = data.credits.crew || [];
          var dirEntry = crew.find(function(c) {
            return c.job === "Director";
          });
          if (dirEntry) {
            director = dirEntry.name;
          } else if (data.created_by && data.created_by.length > 0) {
            director = data.created_by.map(function(c) {
              return c.name;
            }).join(", ");
          }
          cast = (data.credits.cast || []).slice(0, 5).map(function(c) {
            return c.name;
          });
        }
        var firstGenre = data.genres && data.genres[0];
        setDetail({
          title: (isTV ? data.name : data.title) || "",
          year: ((isTV ? data.first_air_date : data.release_date) || "").slice(0, 4),
          genre: firstGenre ? (isTV ? TV_GENRE_MAP : GENRE_MAP)[firstGenre.id] || firstGenre.name : "",
          poster: data.poster_path || null,
          overview: data.overview || "",
          director,
          cast,
          tmdbRating: data.vote_average || null,
          runtime: data.runtime || data.episode_run_time && data.episode_run_time[0] || null,
          seasons: data.number_of_seasons || null,
          watch: watchOptions(data["watch/providers"] && data["watch/providers"].results, watchRegion(navigator.language))
        });
        setLoading(false);
      }).catch(function() {
        if (cancelled) return;
        setFailed(true);
        setLoading(false);
      });
      return function() {
        cancelled = true;
      };
    }, [id, isTV]);
    return { detail, loading, failed };
  }
  function WhereToWatch({ options }) {
    if (!options) return null;
    var rows = [["Stream", options.stream], ["Free", options.free], ["Rent or buy", options.buy]];
    return /* @__PURE__ */ React.createElement("section", { className: "watch", "aria-label": "Where to watch" }, /* @__PURE__ */ React.createElement("div", { className: "watch-heading" }, "Where to watch"), rows.map(function(r) {
      if (!r[1].length) return null;
      return /* @__PURE__ */ React.createElement("div", { className: "watch-row", key: r[0] }, /* @__PURE__ */ React.createElement("span", { className: "movie-detail-meta-label" }, r[0]), /* @__PURE__ */ React.createElement("div", { className: "watch-logos" }, r[1].slice(0, 12).map(function(p) {
        return p.logo ? /* @__PURE__ */ React.createElement("img", { key: p.id, className: "watch-logo", src: "https://image.tmdb.org/t/p/w92" + p.logo, alt: p.name, title: p.name, loading: "lazy" }) : /* @__PURE__ */ React.createElement("span", { key: p.id, className: "watch-logo watch-logo-name" }, p.name);
      })));
    }), /* @__PURE__ */ React.createElement("div", { className: "watch-credit" }, options.link && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("a", { href: options.link, target: "_blank", rel: "noopener noreferrer" }, "Prices and links on TMDB"), " \xB7 "), "Streaming data from JustWatch"));
  }
  function TitlePage({ id, isTV, rankedList, watchlistIds, onRank, onWatchlist, onRerank, onShareCard, onToast, onHome, ctx }) {
    var catalogEntry = useMemo2(function() {
      return (isTV ? TV_DB : MOVIE_DB).find(function(m) {
        return m.id === id;
      }) || null;
    }, [id, isTV]);
    var tmdb = useTmdbDetail(id, isTV);
    var detail = tmdb.detail;
    var rankIndex = rankedList.findIndex(function(m) {
      return m.id === id;
    });
    var isRanked = rankIndex >= 0;
    var movie = isRanked ? rankedList[rankIndex] : catalogEntry;
    if (!movie && detail && detail.title) {
      movie = { id, title: detail.title, year: detail.year, genre: detail.genre, poster: detail.poster, rating: detail.tmdbRating };
    }
    var pageTitle = movie ? movie.title + (movie.year ? " (" + movie.year + ")" : "") + " \xB7 Movirank" : null;
    useEffect2(function() {
      if (!pageTitle) return;
      var previous = document.title;
      document.title = pageTitle;
      return function() {
        document.title = previous;
      };
    }, [pageTitle]);
    if (!movie) {
      return /* @__PURE__ */ React.createElement("main", { className: "title-page" }, /* @__PURE__ */ React.createElement("button", { className: "title-page-back", onClick: onHome }, "\u2190 Back to Movirank"), /* @__PURE__ */ React.createElement("div", { className: "title-page-status" }, tmdb.loading ? "Loading\u2026" : "We couldn\u2019t find that title."));
    }
    var score = isRanked ? getScore(rankIndex, rankedList.length) : null;
    var nytRank = nytRankFor(id, isTV);
    var onWatchlistAlready = watchlistIds.has(id);
    return /* @__PURE__ */ React.createElement("main", { className: "title-page" }, /* @__PURE__ */ React.createElement("button", { className: "title-page-back", onClick: onHome }, "\u2190 Back to Movirank"), /* @__PURE__ */ React.createElement("article", { className: "title-page-card" }, /* @__PURE__ */ React.createElement(Poster, { poster: movie.poster, title: movie.title, size: "xl", className: "title-page-poster" }), /* @__PURE__ */ React.createElement("div", { className: "title-page-info" }, /* @__PURE__ */ React.createElement("h1", { className: "title-page-title" }, movie.title), /* @__PURE__ */ React.createElement("div", { className: "title-page-facts" }, [
      movie.year,
      movie.genre,
      detail && detail.runtime ? `${detail.runtime}m` : null,
      detail && detail.seasons ? `${detail.seasons} season${detail.seasons > 1 ? "s" : ""}` : null
    ].filter(Boolean).join(" \xB7 ")), detail && detail.tmdbRating && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-rating" }, /* @__PURE__ */ React.createElement("span", { className: "tmdb-star" }, "\u2605"), " ", detail.tmdbRating.toFixed(1), "/10"), isRanked && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-rank" }, "Ranked ", /* @__PURE__ */ React.createElement("strong", null, "#", rankIndex + 1), " of ", rankedList.length, " \xB7 ", /* @__PURE__ */ React.createElement("span", { className: scoreClass(score) }, /* @__PURE__ */ React.createElement("strong", null, score.toFixed(1)))), nytRank && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-nyt" }, "#", nytRank, " on NYT\u2019s ", NYT_LIST_INFO[isTV ? "tv" : "movie"].name), tmdb.loading && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-loading" }, "Loading details..."), detail && detail.overview && /* @__PURE__ */ React.createElement("p", { className: "title-page-overview" }, detail.overview), detail && (detail.director || detail.cast.length > 0) && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta" }, detail.director && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta-row" }, /* @__PURE__ */ React.createElement("span", { className: "movie-detail-meta-label" }, isTV ? "Created by" : "Director"), detail.director), detail.cast.length > 0 && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta-row" }, /* @__PURE__ */ React.createElement("span", { className: "movie-detail-meta-label" }, "Cast"), detail.cast.join(", "))), detail && /* @__PURE__ */ React.createElement(WhereToWatch, { options: detail.watch }), /* @__PURE__ */ React.createElement("div", { className: "title-page-actions" }, isRanked ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("button", { className: "title-page-btn primary", onClick: function() {
      onShareCard(movie, isTV);
    } }, "Share card"), /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", onClick: function() {
      onRerank(movie);
    } }, "Re-rank")) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("button", { className: "title-page-btn primary", onClick: function() {
      onRank(movie);
    } }, "Rank it"), /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", disabled: onWatchlistAlready, onClick: function() {
      onWatchlist(movie);
    } }, onWatchlistAlready ? "On your watchlist" : "Add to watchlist")), /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", onClick: function() {
      copyTitleLink(id, isTV, onToast);
    } }, "Copy link")))), ctx && /* @__PURE__ */ React.createElement(TitleDiary, { ctx, movie, isTV, isRanked }), ctx && /* @__PURE__ */ React.createElement(TitleReviews, { ctx, movie, isTV, myRank: isRanked ? rankIndex + 1 : null, timeAgo }));
  }
  function MovieDetail({ movie, onClose, onRerank, onRemove, rankedList, isTV, onShareCard, onToast, ctx, writeReview }) {
    var tmdb = useTmdbDetail(movie ? movie.id : null, isTV);
    var tmdbDetail = tmdb.detail;
    var detailLoading = tmdb.loading;
    useEffect2(function() {
      if (!movie) return;
      function handleKey(e) {
        if (e.key === "Escape") onClose();
      }
      document.addEventListener("keydown", handleKey);
      return function() {
        document.removeEventListener("keydown", handleKey);
      };
    }, [movie && movie.id]);
    if (!movie) return null;
    var rankIndex = rankedList ? rankedList.findIndex(function(m) {
      return m.id === movie.id;
    }) : -1;
    var isRanked = rankIndex >= 0;
    var score = isRanked ? getScore(rankIndex, rankedList.length) : null;
    return /* @__PURE__ */ React.createElement("div", { className: "movie-detail-overlay", onClick: onClose }, /* @__PURE__ */ React.createElement("div", { className: "movie-detail-box", onClick: (e) => e.stopPropagation() }, /* @__PURE__ */ React.createElement("button", { className: "movie-detail-close", onClick: onClose }, "\u2715"), /* @__PURE__ */ React.createElement(
      Poster,
      {
        poster: movie.poster,
        title: movie.title,
        className: movie.poster ? "" : "poster-placeholder",
        style: { width: "100%", aspectRatio: "2/3", objectFit: "cover", display: "block", borderRadius: 0 }
      }
    ), /* @__PURE__ */ React.createElement("div", { className: "movie-detail-info" }, /* @__PURE__ */ React.createElement("div", { className: "movie-detail-title" }, movie.title), /* @__PURE__ */ React.createElement("div", { className: "movie-detail-year" }, [
      movie.year,
      movie.genre,
      tmdbDetail && tmdbDetail.runtime ? `${tmdbDetail.runtime}m` : null,
      tmdbDetail && tmdbDetail.seasons ? `${tmdbDetail.seasons} season${tmdbDetail.seasons > 1 ? "s" : ""}` : null
    ].filter(Boolean).join(" \xB7 ")), tmdbDetail && tmdbDetail.tmdbRating && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-rating" }, /* @__PURE__ */ React.createElement("span", { className: "tmdb-star" }, "\u2605"), " ", tmdbDetail.tmdbRating.toFixed(1), "/10"), isRanked && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-rank" }, "Ranked ", /* @__PURE__ */ React.createElement("strong", null, "#", rankIndex + 1), " of ", rankedList.length, " \xB7 ", /* @__PURE__ */ React.createElement("span", { className: scoreClass(score) }, /* @__PURE__ */ React.createElement("strong", null, score.toFixed(1)))), nytRankFor(movie.id, isTV) && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-nyt" }, "#", nytRankFor(movie.id, isTV), " on NYT\u2019s ", NYT_LIST_INFO[isTV ? "tv" : "movie"].name), detailLoading && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-loading" }, "Loading details..."), tmdbDetail && tmdbDetail.overview && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-overview" }, tmdbDetail.overview), tmdbDetail && (tmdbDetail.director || tmdbDetail.cast.length > 0) && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta" }, tmdbDetail.director && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta-row" }, /* @__PURE__ */ React.createElement("span", { className: "movie-detail-meta-label" }, isTV ? "Created by" : "Director"), tmdbDetail.director), tmdbDetail.cast.length > 0 && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta-row" }, /* @__PURE__ */ React.createElement("span", { className: "movie-detail-meta-label" }, "Cast"), tmdbDetail.cast.join(", "))), tmdbDetail && /* @__PURE__ */ React.createElement(WhereToWatch, { options: tmdbDetail.watch })), !isCustomTitle(movie.id) && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-links" }, /* @__PURE__ */ React.createElement("a", { href: titlePath(movie.id, isTV) }, "Open page"), /* @__PURE__ */ React.createElement("button", { onClick: function() {
      copyTitleLink(movie.id, isTV, onToast);
    } }, "Copy link")), isRanked && onRerank && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-actions" }, onShareCard && /* @__PURE__ */ React.createElement("button", { className: "movie-detail-sharecard", onClick: function() {
      onShareCard(movie, isTV);
      onClose();
    } }, "Share card"), /* @__PURE__ */ React.createElement("button", { className: "movie-detail-rerank", onClick: function() {
      onRerank(movie);
      onClose();
    } }, "Re-rank"), /* @__PURE__ */ React.createElement("button", { className: "movie-detail-remove", onClick: function() {
      onRemove(movie.id);
      onClose();
    } }, "Remove")), ctx && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-reviews" }, /* @__PURE__ */ React.createElement(TitleDiary, { key: "d" + (isTV ? "t" : "m") + movie.id, ctx, movie, isTV, isRanked }), /* @__PURE__ */ React.createElement(
      TitleReviews,
      {
        key: (isTV ? "t" : "m") + movie.id,
        ctx,
        movie,
        isTV,
        myRank: isRanked ? rankIndex + 1 : null,
        startWriting: writeReview,
        timeAgo
      }
    ))));
  }
  function ThemeToggle({ nightMode, onToggle }) {
    var label = nightMode ? "Switch to light mode" : "Switch to dark mode";
    return /* @__PURE__ */ React.createElement("button", { className: "theme-toggle", onClick: onToggle, title: label, "aria-label": label }, nightMode ? /* @__PURE__ */ React.createElement("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("circle", { cx: "12", cy: "12", r: "4" }), /* @__PURE__ */ React.createElement("path", { d: "M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" })) : /* @__PURE__ */ React.createElement("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" })));
  }
  function App() {
    const [titleRoute, setTitleRoute] = useState2(readTitleRoute);
    const [mode, setMode] = useState2(() => {
      if (titleRoute) return titleRoute.isTV ? "tv" : "movies";
      const params = new URLSearchParams(window.location.search);
      return params.get("type") === "tv" ? "tv" : "movies";
    });
    const [nightMode, setNightMode] = useState2(() => localStorage.getItem("movi-theme") === "dark");
    const [isPrivate, setIsPrivate] = useState2(() => localStorage.getItem("movi-private") === "true");
    const [rankedList, setRankedList] = useState2(() => {
      try {
        return JSON.parse(localStorage.getItem("movi-ranked-list")) || [];
      } catch {
        return [];
      }
    });
    const [tvRankedList, setTvRankedList] = useState2(() => {
      try {
        return JSON.parse(localStorage.getItem("movi-tv-ranked-list")) || [];
      } catch {
        return [];
      }
    });
    const [watchlist, setWatchlist] = useState2(() => {
      try {
        return JSON.parse(localStorage.getItem("movi-watchlist")) || [];
      } catch {
        return [];
      }
    });
    const [tvWatchlist, setTvWatchlist] = useState2(() => {
      try {
        return JSON.parse(localStorage.getItem("movi-tv-watchlist")) || [];
      } catch {
        return [];
      }
    });
    const [session, setSession] = useState2(null);
    const [tvSession, setTvSession] = useState2(null);
    const [toast, setToast] = useState2("");
    const [justRanked, setJustRanked] = useState2(null);
    const [shareCard, setShareCard] = useState2(null);
    const [detailMovie, setDetailMovie] = useState2(null);
    const [reviewFor, setReviewFor] = useState2(null);
    const [showImport, setShowImport] = useState2(false);
    const [showBackups, setShowBackups] = useState2(false);
    const [showDelete, setShowDelete] = useState2(false);
    const [addApple, setAddApple] = useState2(false);
    const [user, setUser] = useState2(null);
    const [authLoading, setAuthLoading] = useState2(FIREBASE_READY);
    const [authMode, setAuthMode] = useState2(null);
    const [authEmail, setAuthEmail] = useState2("");
    const [authPassword, setAuthPassword] = useState2("");
    const [authDisplayName, setAuthDisplayName] = useState2("");
    const [authError, setAuthError] = useState2("");
    const [tab, setTab] = useState2("rank");
    const [viewingUid, setViewingUid] = useState2(null);
    const [showAccount, setShowAccount] = useState2(false);
    const [showInvite, setShowInvite] = useState2(false);
    const [pickUsername, setPickUsername] = useState2(null);
    const account = useSocial(social, user);
    myCard = account.card || null;
    const { connections } = account;
    const seenKey = user ? "movi-seen-follows-" + user.uid : null;
    const [seenAt, setSeenAt] = useState2(Infinity);
    const [countedAt, setCountedAt] = useState2(0);
    const [statsOpen, setStatsOpen] = useState2(false);
    const [syncStatus, setSyncStatus] = useState2("synced");
    const syncHandlers = useRef2({});
    const [sync] = useState2(() => db && createSync({
      backend: cloud,
      storage: { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v), remove: (k) => localStorage.removeItem(k) },
      library: { movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist, isPrivate },
      // `seen` is what the engine last knew. An edit React has queued since
      // then is kept, moved onto the new list. `replace` is a different
      // account's lists, which share nothing with what was here.
      onLibrary: (next, seen2, replace) => {
        const apply = (set, name) => set((prev) => replace ? next[name] : rebaseList(seen2[name], prev, next[name], sync.removedIds()[name]));
        apply(setRankedList, "movies");
        apply(setTvRankedList, "tvShows");
        apply(setWatchlist, "watchlist");
        apply(setTvWatchlist, "tvWatchlist");
        setIsPrivate((prev) => replace || prev === seen2.isPrivate ? next.isPrivate : prev);
      },
      onSaved: (info) => writeActivity(auth.currentUser, info),
      onStatus: (state, error) => syncHandlers.current.status(state, error)
    }));
    const toastTimerRef = useRef2(null);
    function recordRemoved(name, ids) {
      if (sync) sync.removed(name, ids);
    }
    const idsNotIn = (list, kept) => {
      const keep = new Set(kept.map((m) => m.id));
      return list.filter((m) => !keep.has(m.id)).map((m) => m.id);
    };
    const tellFailed = (e) => {
      console.error(e);
      showToast("That didn't work. Check your connection and try again.");
    };
    const act = {
      follow: (p) => social.follow(user.uid, p.uid).then((s) => showToast(s === "active" ? `Following ${p.displayName}` : `Asked to follow ${p.displayName}`), tellFailed),
      unfollow: (p) => social.unfollow(user.uid, p.uid).catch(tellFailed),
      approve: (p) => social.approve(user.uid, p.uid).then(() => showToast(`${p.displayName} now follows you`), tellFailed),
      removeFollower: (p, declined) => social.removeFollower(user.uid, p.uid).then(() => showToast(declined ? "Request declined" : `${p.displayName} no longer follows you`), tellFailed),
      block: (p) => social.block(user.uid, p.uid, connections).then(() => showToast(`Blocked ${p.displayName}`), tellFailed),
      unblock: (p) => social.unblock(user.uid, p.uid).then(() => showToast(`Unblocked ${p.displayName}`), tellFailed)
    };
    const needUsername = () => {
      if (account.card) return false;
      if (account.card === null) setPickUsername("Pick a username so people know who's following them.");
      return true;
    };
    const identity = () => ({ displayName: account.card && account.card.displayName || user && user.displayName || "Anonymous", photoURL: user && user.photoURL || null });
    const ctx = {
      social,
      uid: account.uid,
      connections,
      act,
      needUsername,
      toast: showToast,
      onSignIn: () => {
        handleGoHome();
        setAuthMode("signin");
      },
      onViewProfile: handleViewProfile,
      identity,
      isPrivate
    };
    useEffect2(() => {
      if (!seenKey) return;
      let at = 0;
      try {
        at = Number(localStorage.getItem(seenKey)) || 0;
      } catch {
      }
      setSeenAt(at || Date.now());
      if (!at) try {
        localStorage.setItem(seenKey, String(Date.now()));
      } catch {
      }
    }, [seenKey]);
    const dismissKey = user ? "movi-dismissed-follows-" + user.uid : null;
    const [dismissedFollowers, setDismissedFollowers] = useState2({});
    useEffect2(() => {
      let stored = {};
      try {
        stored = JSON.parse(dismissKey && localStorage.getItem(dismissKey)) || {};
      } catch {
      }
      setDismissedFollowers(stored);
    }, [dismissKey]);
    function dismissFollower(uid) {
      const at = connections.followers.get(uid);
      if (!dismissKey || !at) return;
      const next = Object.fromEntries(Object.entries({ ...dismissedFollowers, [uid]: at }).filter(([u]) => connections.followers.has(u)));
      setDismissedFollowers(next);
      try {
        localStorage.setItem(dismissKey, JSON.stringify(next));
      } catch {
      }
    }
    function seeAllFollowers() {
      if (!seenKey) return;
      const now = Math.max(Date.now(), ...connections.followers.values());
      setSeenAt(now);
      setCountedAt(now);
      try {
        localStorage.setItem(seenKey, String(now));
      } catch {
      }
    }
    const newFollowers = [...connections.followers].filter(([u, at]) => at > Math.max(seenAt, countedAt) && !(dismissedFollowers[u] >= at)).length;
    const feedCount = connections.requests.size + newFollowers;
    useEffect2(() => {
      if (account.card !== null || !user || syncStatus !== "synced") return;
      try {
        if (sessionStorage.getItem("movi-username-later")) return;
      } catch {
      }
      setPickUsername("");
    }, [account.card, user, syncStatus]);
    const settledRef = useRef2("");
    useEffect2(() => {
      if (!user || !account.card || !connections.ready || syncStatus !== "synced" || sync.pending()) return;
      const key = user.uid + isPrivate;
      const library = { movies: rankedList, tvShows: tvRankedList };
      social.refreshCard(account.card, library, isPrivate).then((changed) => {
        if (changed) account.reloadCard();
      }, (e) => console.error("Card not updated:", e));
      if (settledRef.current === key) return;
      settledRef.current = key;
      social.matchPostsToPrivacy(user.uid, isPrivate).catch((e) => {
        settledRef.current = "";
        console.error("Older posts not updated:", e);
      });
      if (!isPrivate && connections.requests.size) social.approveAll(user.uid, [...connections.requests.keys()]).catch((e) => console.error(e));
    }, [user, account.card, connections.ready, syncStatus, isPrivate]);
    useEffect2(() => {
      if (!user || !account.card || syncStatus !== "synced" || sync.pending()) return;
      const timer = setTimeout(() => {
        social.moveReviewRanks(user.uid, { movies: rankedList, tvShows: tvRankedList }).catch((e) => console.error("Review ranks not updated:", e));
      }, 4e3);
      return () => clearTimeout(timer);
    }, [user, account.card, syncStatus, rankedList, tvRankedList]);
    const isTV = mode === "tv";
    const activeList = isTV ? tvRankedList : rankedList;
    const setActiveList = isTV ? setTvRankedList : setRankedList;
    const activeSession = isTV ? tvSession : session;
    const setActiveSession = isTV ? setTvSession : setSession;
    const rankedIds = new Set(rankedList.map((m) => m.id));
    const tvRankedIds = new Set(tvRankedList.map((m) => m.id));
    const activeIds = isTV ? tvRankedIds : rankedIds;
    const activeWatchlist = isTV ? tvWatchlist : watchlist;
    const setActiveWatchlist = isTV ? setTvWatchlist : setWatchlist;
    const watchlistIds = new Set(watchlist.map((m) => m.id));
    const tvWatchlistIds = new Set(tvWatchlist.map((m) => m.id));
    const activeWatchlistIds = isTV ? tvWatchlistIds : watchlistIds;
    useEffect2(() => {
      document.body.style.background = "";
      document.body.style.backgroundColor = nightMode ? isTV ? "#0D120F" : "#0F0E0D" : isTV ? "#EEF0E5" : "#F5EFE4";
    }, [isTV, nightMode]);
    function toggleNightMode() {
      const next = !nightMode;
      localStorage.setItem("movi-theme", next ? "dark" : "light");
      setNightMode(next);
    }
    async function backfillRatings(list, setList, type) {
      const needsCleanup = list.some((m) => m.genre && m.genre.includes("Critically Acclaimed"));
      if (needsCleanup) {
        setList((prev) => prev.map(
          (m) => m.genre && m.genre.includes("Critically Acclaimed") ? { ...m, genre: m.genre.replace(/, Critically Acclaimed/g, "").replace(/Critically Acclaimed,?\s*/g, "").trim() } : m
        ));
      }
      const needsRating = list.filter((m) => m.rating == null && !(typeof m.id === "string" && m.id.indexOf("custom_") === 0));
      console.log("[Backfill]", type, "needs rating:", needsRating.length, "of", list.length);
      if (needsRating.length === 0) return;
      const endpoint = type === "tv" ? "tv" : "movie";
      const fetches = needsRating.map(async (m) => {
        try {
          const resp = await fetch(`https://api.themoviedb.org/3/${endpoint}/${m.id}?api_key=${TMDB_API_KEY}`);
          if (!resp.ok) return { id: m.id, rating: null };
          const data = await resp.json();
          return { id: m.id, rating: data.vote_average || null };
        } catch (e) {
          return { id: m.id, rating: null };
        }
      });
      const results = await Promise.all(fetches);
      const ratingMap = {};
      results.forEach((r) => {
        ratingMap[r.id] = r.rating;
      });
      setList((prev) => prev.map((m) => {
        if (m.rating != null) return m;
        const r = ratingMap[m.id];
        return { ...m, rating: r };
      }));
    }
    useEffect2(() => {
      if (titleRoute) window.history.replaceState({}, "", titlePath(titleRoute.id, titleRoute.isTV));
    }, []);
    useEffect2(() => {
      const params = new URLSearchParams(window.location.search);
      const sharedUid = params.get("u");
      if (sharedUid && FIREBASE_READY) {
        setViewingUid(sharedUid);
      }
      const sharedName = readUserRoute();
      if (sharedName && FIREBASE_READY) {
        social.uidFor(sharedName).then((uid) => {
          if (uid) setViewingUid(uid);
          else {
            showToast(`There's no @${sharedName} on Movirank.`, 4e3);
            handleGoHome();
          }
        }, tellFailed);
      }
      if (params.get("type") === "tv") setMode("tv");
    }, []);
    const backfilledFor = useRef2(null);
    syncHandlers.current.status = (state, error) => {
      setSyncStatus(state);
      if (state === "waiting") {
        console.error("Sync is waiting:", error);
        stopIfDeleted();
        if (syncStatus !== "waiting") showToast("Can't reach the cloud. Your changes are safe on this device and will sync when it connects.", 5e3);
      }
      if (state === "blocked") showToast("This browser's storage is full, so syncing is off.", 5e3);
      const uid = auth.currentUser && auth.currentUser.uid;
      if (state === "synced" && uid && backfilledFor.current !== uid) {
        backfilledFor.current = uid;
        const library = sync.library();
        backfillRatings(library.movies, setRankedList, "movie");
        backfillRatings(library.tvShows, setTvRankedList, "tv");
      }
    };
    useEffect2(() => {
      if (!auth) return;
      return auth.onAuthStateChanged(authChanged);
    }, []);
    const holdRef = useRef2((() => {
      try {
        return sessionStorage.getItem("movi-apple-redirect") === "1";
      } catch {
        return false;
      }
    })());
    const [undecided, setUndecided] = useState2(null);
    const lastUid = useRef2(void 0);
    function authChanged(signedIn) {
      if (holdRef.current) return;
      const waits = !!signedIn && signedIn.uid === localStorage.getItem("movi-undecided-account");
      setUndecided(waits ? signedIn : null);
      const firebaseUser = waits ? null : signedIn;
      setAuthLoading(false);
      const uid = firebaseUser ? firebaseUser.uid : null;
      if (lastUid.current === uid) return;
      lastUid.current = uid;
      setUser(firebaseUser);
      if (firebaseUser) {
        sync.signIn(firebaseUser.uid);
        finishDeleting(firebaseUser);
      } else {
        sync.signOut();
        backfilledFor.current = null;
        const library = sync.library();
        backfillRatings(library.movies, setRankedList, "movie");
        backfillRatings(library.tvShows, setTvRankedList, "tv");
      }
    }
    async function holding(steps) {
      holdRef.current = true;
      try {
        return await steps();
      } finally {
        holdRef.current = false;
        authChanged(auth.currentUser);
      }
    }
    React.useLayoutEffect(() => {
      if (sync) sync.update({ movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist, isPrivate });
    }, [rankedList, tvRankedList, watchlist, tvWatchlist, isPrivate]);
    useEffect2(() => {
      if (!sync) return;
      const now = () => {
        if (document.visibilityState === "hidden" || navigator.onLine) sync.flush();
      };
      window.addEventListener("online", now);
      document.addEventListener("visibilitychange", now);
      return () => {
        window.removeEventListener("online", now);
        document.removeEventListener("visibilitychange", now);
      };
    }, []);
    useEffect2(() => {
      if (!auth) return;
      auth.getRedirectResult().then((result) => {
        if (result && result.user) {
          if (holdRef.current) noteNewcomer(result);
          else showToast("Signed in! Your rankings will sync to the cloud.");
        }
      }).catch((e) => {
        console.error("Redirect sign-in error:", e);
        if (holdRef.current) showToast(appleProblem(e), 8e3);
      }).finally(() => {
        if (!holdRef.current) return;
        sessionStorage.removeItem("movi-apple-redirect");
        holdRef.current = false;
        authChanged(auth.currentUser);
      });
    }, []);
    useEffect2(() => {
      localStorage.setItem("movi-ranked-list", JSON.stringify(rankedList));
    }, [rankedList]);
    useEffect2(() => {
      localStorage.setItem("movi-tv-ranked-list", JSON.stringify(tvRankedList));
    }, [tvRankedList]);
    useEffect2(() => {
      localStorage.setItem("movi-watchlist", JSON.stringify(watchlist));
    }, [watchlist]);
    useEffect2(() => {
      localStorage.setItem("movi-tv-watchlist", JSON.stringify(tvWatchlist));
    }, [tvWatchlist]);
    useEffect2(() => {
      localStorage.setItem("movi-private", isPrivate ? "true" : "false");
    }, [isPrivate]);
    function undoLastImport() {
      const backup = localStorage.getItem("movi-import-backup");
      if (!backup) {
        showToast("No import to undo");
        return;
      }
      let restored;
      try {
        restored = JSON.parse(backup);
      } catch {
        restored = null;
      }
      if (!Array.isArray(restored)) {
        showToast("Import backup is corrupted \u2014 cannot undo.");
        return;
      }
      recordRemoved("movies", idsNotIn(rankedList, restored));
      if (sync) sync.quietly();
      setRankedList(restored);
      localStorage.removeItem("movi-import-backup");
      localStorage.removeItem("movi-import-backup-time");
      showToast("Rankings restored to pre-import state!");
    }
    function handleRestore(data) {
      const merge = (set, name) => set((prev) => mergeLists(null, prev, data[name] || []));
      const had = new Set([...rankedList, ...tvRankedList].map((m) => m.id));
      const back = [...data.movies || [], ...data.tvShows || []].filter((m) => !had.has(m.id)).length;
      sync.quietly();
      merge(setRankedList, "movies");
      merge(setTvRankedList, "tvShows");
      setShowBackups(false);
      showToast(back ? `Brought back ${back} ${back === 1 ? "title" : "titles"}.` : "Order restored. No titles were missing.", 4e3);
    }
    function handleLetterboxdImport(movies, mode2, moviesWithRatings) {
      localStorage.setItem("movi-import-backup", JSON.stringify(rankedList));
      localStorage.setItem("movi-import-backup-time", Date.now().toString());
      if (mode2 === "replace") {
        recordRemoved("movies", idsNotIn(rankedList, movies));
        setRankedList(movies);
        showToast(`Imported ${movies.length} movies from Letterboxd!`);
      } else {
        const { list: merged, added } = mergeImported(rankedList, moviesWithRatings.map((m) => ({
          movie: { id: m.id, title: m.title, year: m.year, genre: m.genre, poster: m.poster, rating: m.rating },
          lbRating: m._lbRating
        })));
        if (added.length === 0) {
          showToast("All movies already in your rankings!");
          setShowImport(false);
          return;
        }
        setRankedList(merged);
        showToast(`Merged ${added.length} new movies from Letterboxd!`);
      }
      setShowImport(false);
    }
    function handleTogglePrivate() {
      const next = !isPrivate;
      setIsPrivate(next);
      showToast(next ? "Rankings set to private" : "Rankings set to public");
    }
    function showToast(msg, ms, share) {
      setToast(msg);
      setJustRanked(share || null);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setToast("");
        setJustRanked(null);
      }, ms || 2500);
    }
    function rankPayload(movie, list, index, useTV) {
      const total = list.length;
      return {
        movie,
        rank: index + 1,
        total,
        score: getScore(index, total),
        isTV: useTV,
        above: index > 0 ? list[index - 1] : null,
        below: index < total - 1 ? list[index + 1] : null
      };
    }
    function reviewJustRanked(ranked) {
      if (!ranked || needUsername()) return;
      setToast("");
      setJustRanked(null);
      handleActivityMovieClick(ranked.movie, !!ranked.isTV);
      setReviewFor(ranked.movie.id);
    }
    function handleActivityMovieClick(evMovie, evIsTV) {
      var list = evIsTV ? tvRankedList : rankedList;
      var mine = list.find(function(m) {
        return m.id === evMovie.id;
      });
      if (evIsTV !== isTV) setMode(evIsTV ? "tv" : "movies");
      setDetailMovie(mine || evMovie);
    }
    function openShareCardFor(movie, useTV) {
      const list = useTV ? tvRankedList : rankedList;
      const idx = list.findIndex((m) => m.id === movie.id);
      if (idx === -1) {
        showToast("Rank it first to make a share card!");
        return;
      }
      const total = list.length;
      setShareCard({
        movie: list[idx],
        rank: idx + 1,
        total,
        score: getScore(idx, total),
        isTV: useTV,
        above: idx > 0 ? list[idx - 1] : null,
        below: idx < total - 1 ? list[idx + 1] : null
      });
    }
    async function handleSignIn() {
      if (!auth) return;
      try {
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        try {
          await auth.signInWithPopup(provider);
          showToast("Signed in! Your rankings will sync to the cloud.");
        } catch (popupErr) {
          if (popupErr.code === "auth/popup-blocked" || popupErr.code === "auth/popup-closed-by-user" || popupErr.code === "auth/cancelled-popup-request") {
            await auth.signInWithRedirect(provider);
          } else {
            throw popupErr;
          }
        }
      } catch (e) {
        showToast("Sign-in failed. Please try again.");
        console.error("Sign-in error:", e);
      }
    }
    function appleProvider() {
      const provider = new firebase.auth.OAuthProvider("apple.com");
      provider.addScope("email");
      provider.addScope("name");
      return provider;
    }
    function noteNewcomer(result) {
      if (result.additionalUserInfo && result.additionalUserInfo.isNewUser) localStorage.setItem("movi-undecided-account", result.user.uid);
    }
    const appleProblem = (e) => e.code === "auth/account-exists-with-different-credential" ? "You already have a Movirank account with that email. Sign in the way you did before, then add Apple under Account." : "Couldn't sign in with Apple. Please try again.";
    async function handleAppleSignIn() {
      if (!auth) return;
      let redirecting = false;
      try {
        await holding(async () => {
          try {
            noteNewcomer(await auth.signInWithPopup(appleProvider()));
          } catch (e) {
            if (e.code !== "auth/popup-blocked") throw e;
            sessionStorage.setItem("movi-apple-redirect", "1");
            redirecting = true;
            await auth.signInWithRedirect(appleProvider());
          }
        });
      } catch (e) {
        if (redirecting) sessionStorage.removeItem("movi-apple-redirect");
        if (["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled"].includes(e.code)) return;
        console.error("Apple sign-in error:", e);
        showToast(appleProblem(e), 8e3);
      }
    }
    function handleStartNew() {
      localStorage.removeItem("movi-undecided-account");
      authChanged(auth.currentUser);
    }
    async function handleJoin(email, password) {
      const fresh = auth.currentUser;
      let outcome;
      try {
        await holding(async () => {
          outcome = await joinExisting({
            isEmpty: async () => !(await db.collection("profiles").doc(fresh.uid).get({ source: "server" })).exists,
            signIn: async () => {
              const result = email ? await auth.signInWithEmailAndPassword(email, password) : await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
              return !(result.additionalUserInfo && result.additionalUserInfo.isNewUser);
            },
            undo: async () => {
              await auth.currentUser.delete().catch(() => {
              });
              await auth.updateCurrentUser(fresh).catch(() => {
              });
            },
            // Deleting any user signs out, so go back to theirs.
            removeEmpty: async () => {
              const theirs = auth.currentUser;
              try {
                await fresh.delete();
              } finally {
                await auth.updateCurrentUser(theirs);
              }
            }
          });
          if (outcome !== "not-found") localStorage.removeItem("movi-undecided-account");
        });
      } catch (e) {
        if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(e.code)) throw new Error("");
        throw new Error(e.code === "auth/popup-blocked" ? "Your browser blocked the Google window. Allow popups for this site and try again." : getAuthErrorMessage(e.code));
      }
      if (outcome === "not-found") throw new Error("That account isn't on Movirank yet. Choose another, or start new.");
      if (outcome === "in-use") showToast("This Apple Account has been used on Movirank since, so you're signed in with it.", 8e3);
      return outcome === "joined";
    }
    async function handleAddMethod(kind) {
      try {
        await auth.currentUser.linkWithPopup(kind === "apple" ? appleProvider() : new firebase.auth.GoogleAuthProvider());
        showToast(`You can now sign in with ${kind === "apple" ? "Apple" : "Google"}.`);
        return true;
      } catch (e) {
        if (["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled"].includes(e.code)) return false;
        console.error("Couldn't add a way to sign in:", e);
        throw new Error(["auth/credential-already-in-use", "auth/email-already-in-use"].includes(e.code) ? "That already belongs to another Movirank account, so it can't be added to this one." : e.code === "auth/popup-blocked" ? "Your browser blocked the window. Allow popups for this site and try again." : "Couldn't add it. Please try again.");
      }
    }
    async function handleSignOut() {
      if (!auth) return;
      if (sync) await Promise.race([sync.flush(), new Promise((r) => setTimeout(r, 3e3))]);
      await auth.signOut();
      if (sync && !sync.putAway()) return showToast("Signed out. Your lists stay on this page: the browser had no room to put them away.");
      showToast("Signed out.");
    }
    async function revokeApple(target, token) {
      const response = await fetch(`https://identitytoolkit.googleapis.com/v2/accounts:revokeToken?key=${FIREBASE_CONFIG.apiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId: "apple.com", tokenType: "ACCESS_TOKEN", token, idToken: await target.getIdToken() })
      });
      if (!response.ok) throw new Error("Revoking answered " + response.status);
    }
    function deletionSteps(target, reauthenticate, here) {
      const uid = target.uid, eraser = createEraser({ db, firebase, uid });
      return {
        ...eraser,
        reauthenticate,
        pause: () => sync.signOut(),
        resume: () => {
          if (auth.currentUser && auth.currentUser.uid === uid) sync.signIn(uid);
        },
        removeLogin: async () => {
          if (here && here.appleToken) await revokeApple(target, here.appleToken).catch((e) => console.error("Couldn't end Apple's side:", e));
          await target.delete().catch((e) => {
            if (!here || !["auth/user-not-found", "auth/user-token-expired", "auth/invalid-user-token"].includes(e.code)) throw e;
          });
        },
        forget: () => {
          if (sync.forget(uid)) ["movi-import-backup", "movi-import-backup-time"].forEach((k) => localStorage.removeItem(k));
          localStorage.removeItem("movi-seen-follows-" + uid);
        }
      };
    }
    const deletingRef = useRef2(false);
    async function afterDeletion(outcome, here) {
      setShowDelete(false);
      if (outcome === "deleted") return showToast(here ? "Your account has been deleted." : "This account has been deleted. Any rankings still on this device are yours to keep or clear.", 8e3);
      await auth.signOut().catch(() => {
      });
      showToast(here ? "Your account's rankings have been deleted. Sign in once more to finish." : "This account has been deleted. The rankings on this device are still here. If you were deleting it, sign in once more to finish.", 12e3);
    }
    async function handleDeleteAccount(password) {
      const target = auth.currentUser;
      const proof = accountProof(target.providerData.map((p) => p.providerId)), provider = proof === "apple" ? "Apple" : "Google", here = {};
      deletingRef.current = true;
      const reauthenticate = async () => {
        try {
          if (proof === "apple") here.appleToken = ((await target.reauthenticateWithPopup(appleProvider())).credential || {}).accessToken;
          else if (password) await target.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(target.email, password));
          else await target.reauthenticateWithPopup(new firebase.auth.GoogleAuthProvider());
        } catch (e) {
          const why = {
            "auth/wrong-password": "That password isn't right.",
            "auth/invalid-credential": "That password isn't right.",
            "auth/invalid-login-credentials": "That password isn't right.",
            "auth/user-mismatch": `That's a different ${provider} account. Choose the one you use here.`,
            "auth/popup-closed-by-user": `Sign in with ${provider} to continue. Nothing was deleted.`,
            "auth/cancelled-popup-request": `Sign in with ${provider} to continue. Nothing was deleted.`,
            "auth/user-cancelled": `Sign in with ${provider} to continue. Nothing was deleted.`,
            "auth/popup-blocked": `Your browser blocked the ${provider} window. Allow popups for this site and try again.`,
            "auth/too-many-requests": "Too many attempts. Please try again later."
          }[e.code];
          throw new Error(why || "Couldn't confirm it's you. Check your connection and try again. Nothing was deleted.");
        }
      };
      let checked = false;
      const steps = deletionSteps(target, async () => {
        await reauthenticate();
        checked = true;
      }, here);
      try {
        await afterDeletion(await deleteAccount(steps), true);
      } catch (e) {
        if (!checked) throw e;
        console.error("Deleting stopped:", e);
        throw new Error("Couldn't finish. Your rankings are still here. Check your connection and try again.");
      } finally {
        deletingRef.current = false;
      }
    }
    async function finishDeleting(target) {
      let outcome;
      try {
        outcome = await finishDeletion(deletionSteps(target));
      } catch {
        return;
      }
      if (outcome !== "active") afterDeletion(outcome, false);
    }
    async function stopIfDeleted() {
      const target = auth.currentUser;
      if (!target || deletingRef.current) return;
      try {
        if (!await createEraser({ db, firebase, uid: target.uid }).isErased()) return;
      } catch {
        return;
      }
      if (deletingRef.current || auth.currentUser !== target) return;
      sync.signOut();
      afterDeletion("unfinished", false);
    }
    function handleSaveCopy() {
      const copy = rankingsCopy({ movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist });
      const url = URL.createObjectURL(new Blob([copy], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "movi-rankings.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1e4);
    }
    async function handleForgotPassword() {
      setAuthError("");
      if (!authEmail.trim()) return setAuthError("Enter your email above first.");
      try {
        await auth.sendPasswordResetEmail(authEmail.trim());
      } catch (e) {
        if (e.code !== "auth/user-not-found") return setAuthError(getAuthErrorMessage(e.code));
      }
      showToast("If that email has an account, a link to reset the password is on its way.", 6e3);
    }
    function getAuthErrorMessage(code) {
      const msgs = {
        "auth/email-already-in-use": "An account with this email already exists.",
        "auth/weak-password": "Password must be at least 6 characters.",
        "auth/invalid-email": "Please enter a valid email address.",
        "auth/user-not-found": "No account found with this email.",
        "auth/wrong-password": "Incorrect password.",
        "auth/invalid-credential": "Incorrect email or password.",
        "auth/too-many-requests": "Too many attempts. Please try again later."
      };
      return msgs[code] || "Something went wrong. Please try again.";
    }
    async function handleEmailSignIn() {
      if (!auth) return;
      setAuthError("");
      if (!authEmail || !authPassword) {
        setAuthError("Please enter both email and password.");
        return;
      }
      try {
        const methods = await auth.fetchSignInMethodsForEmail(authEmail);
        if (methods.length > 0 && !methods.includes("password") && methods.includes("google.com")) {
          setAuthError("This email uses Google sign-in. Please use the 'Sign in with Google' button instead.");
          return;
        }
        await auth.signInWithEmailAndPassword(authEmail, authPassword);
        setAuthMode(null);
        setAuthEmail("");
        setAuthPassword("");
        showToast("Signed in! Your rankings will sync to the cloud.");
      } catch (e) {
        setAuthError(getAuthErrorMessage(e.code));
      }
    }
    async function handleEmailSignUp() {
      if (!auth) return;
      setAuthError("");
      if (!authDisplayName.trim()) {
        setAuthError("Please enter a display name.");
        return;
      }
      if (!authEmail || !authPassword) {
        setAuthError("Please enter both email and password.");
        return;
      }
      try {
        const methods = await auth.fetchSignInMethodsForEmail(authEmail);
        if (methods.length > 0) {
          if (methods.includes("google.com")) {
            setAuthError("An account with this email already exists. Please sign in with Google instead.");
          } else {
            setAuthError("An account with this email already exists. Try signing in instead.");
          }
          return;
        }
        const cred = await auth.createUserWithEmailAndPassword(authEmail, authPassword);
        await cred.user.updateProfile({ displayName: authDisplayName.trim() });
        setUser({ ...cred.user, displayName: authDisplayName.trim() });
        setAuthMode(null);
        setAuthEmail("");
        setAuthPassword("");
        setAuthDisplayName("");
        showToast("Account created! Your rankings will sync to the cloud.");
      } catch (e) {
        setAuthError(getAuthErrorMessage(e.code));
      }
    }
    function handleShare() {
      if (!user) {
        showToast("Sign in to share your rankings!");
        return;
      }
      let url = account.card ? profileLink(account.card) : SHARE_SITE_URL + "/?u=" + user.uid;
      if (isTV) url += (account.card ? "?" : "&") + "type=tv";
      navigator.clipboard.writeText(url).then(() => {
        showToast("Share link copied to clipboard!");
      }).catch(() => {
        showToast("Share URL: " + url);
      });
    }
    function handleAddToWatchlistFromComparison() {
      const s = activeSession;
      if (!s) return;
      setActiveSession(null);
      handleAddToWatchlist(s.newMovie);
    }
    function handleAddToWatchlist(movie, forceType) {
      const useTV = forceType ? forceType === "tv" : isTV;
      const targetWl = useTV ? tvWatchlist : watchlist;
      const targetSetWl = useTV ? setTvWatchlist : setWatchlist;
      const targetWlIds = useTV ? tvWatchlistIds : watchlistIds;
      const targetRankedIds = useTV ? tvRankedIds : rankedIds;
      if (targetWlIds.has(movie.id)) {
        showToast(`"${movie.title}" is already on your watchlist!`);
        return;
      }
      if (targetRankedIds.has(movie.id)) {
        showToast(`"${movie.title}" is already ranked!`);
        return;
      }
      if (forceType && forceType !== mode) {
        setMode(forceType);
      }
      targetSetWl((prev) => [...prev, movie]);
      showToast(`"${movie.title}" added to watchlist!`);
    }
    function handleRemoveFromWatchlist(id) {
      recordRemoved(isTV ? "tvWatchlist" : "watchlist", [id]);
      setActiveWatchlist((prev) => prev.filter((m) => m.id !== id));
    }
    function removeFromWatchlistById(id, useTV) {
      const setWl = useTV ? setTvWatchlist : setWatchlist;
      if ((useTV ? tvWatchlistIds : watchlistIds).has(id)) recordRemoved(useTV ? "tvWatchlist" : "watchlist", [id]);
      setWl((prev) => prev.filter((m) => m.id !== id));
    }
    function handleWatchedIt(movie) {
      handleSelectMovie(movie);
    }
    function handleSelectMovie(movie, forceType) {
      const useTV = forceType ? forceType === "tv" : isTV;
      const targetList = useTV ? tvRankedList : rankedList;
      const targetSetList = useTV ? setTvRankedList : setRankedList;
      const targetIds = useTV ? tvRankedIds : rankedIds;
      const targetSetSession = useTV ? setTvSession : setSession;
      if (targetIds.has(movie.id)) {
        removeFromWatchlistById(movie.id, useTV);
        showToast(`"${movie.title}" is already ranked!`);
        return;
      }
      if (forceType && forceType !== mode) {
        setMode(forceType);
      }
      if (targetList.length === 0) {
        targetSetList([movie]);
        removeFromWatchlistById(movie.id, useTV);
        const score = getScore(0, 1);
        showToast(`"${movie.title}" added as #1 (${score.toFixed(1)})!`, 5e3, rankPayload(movie, [movie], 0, useTV));
        return;
      }
      const s = createSession(movie, targetList);
      s._isTV = useTV;
      if (s.done) {
        const newList = [...targetList];
        newList.splice(s.insertIndex, 0, movie);
        targetSetList(newList);
        removeFromWatchlistById(movie.id, useTV);
        const score = getScore(s.insertIndex, newList.length);
        showToast(`"${movie.title}" ranked #${s.insertIndex + 1} (${score.toFixed(1)})!`, 5e3, rankPayload(movie, newList, s.insertIndex, useTV));
      } else {
        targetSetSession(s);
      }
    }
    function handleRerank(movie) {
      const useTV = isTV;
      const targetList = useTV ? tvRankedList : rankedList;
      const targetSetList = useTV ? setTvRankedList : setRankedList;
      const targetSetSession = useTV ? setTvSession : setSession;
      const filtered = targetList.filter(function(m) {
        return m.id !== movie.id;
      });
      if (filtered.length === 0) {
        showToast('"' + movie.title + '" is your only ranked ' + (useTV ? "show" : "movie") + ".");
        return;
      }
      var s = createSession(movie, filtered);
      s._isTV = useTV;
      s._rerankId = movie.id;
      if (s.done) {
        var newList = filtered.slice();
        newList.splice(s.insertIndex, 0, movie);
        targetSetList(newList);
        var score = getScore(s.insertIndex, newList.length);
        showToast('"' + movie.title + '" re-ranked #' + (s.insertIndex + 1) + " (" + score.toFixed(1) + ")!", 5e3, rankPayload(movie, newList, s.insertIndex, useTV));
      } else {
        targetSetSession(s);
      }
    }
    function handleCancelSession() {
      var s = activeSession;
      if (s && s._rerankId != null) {
        showToast('"' + s.newMovie.title + '" kept at its original rank.');
      }
      setJustRanked(null);
      setActiveSession(null);
    }
    function handleCantDecide() {
      if (!activeSession) return;
      var preferNew = Math.random() < 0.5;
      var pickedTitle = preferNew ? activeSession.newMovie.title : activeSession.compareMovie.title;
      handleChoice(preferNew);
      showToast('Coin flip! \u{1F3B2} Picked "' + pickedTitle + '"');
    }
    function handleChoice(preferNew) {
      const sessionIsTV = activeSession._isTV !== void 0 ? activeSession._isTV : isTV;
      const choiceList = sessionIsTV ? tvRankedList : rankedList;
      const choiceSetList = sessionIsTV ? setTvRankedList : setRankedList;
      const choiceSetSession = sessionIsTV ? setTvSession : setSession;
      const next = recordChoice(activeSession, preferNew);
      next._isTV = sessionIsTV;
      if (next.done) {
        const base = next._rerankId != null ? choiceList.filter(function(m) {
          return m.id !== next._rerankId;
        }) : choiceList;
        const newList = [...base];
        newList.splice(next.insertIndex, 0, next.newMovie);
        choiceSetList(newList);
        removeFromWatchlistById(next.newMovie.id, sessionIsTV);
        const score = getScore(next.insertIndex, newList.length);
        showToast(`"${next.newMovie.title}" ranked #${next.insertIndex + 1} (${score.toFixed(1)})!`, 5e3, rankPayload(next.newMovie, newList, next.insertIndex, sessionIsTV));
        choiceSetSession(null);
      } else {
        choiceSetSession(next);
      }
    }
    function handleRemove(id) {
      recordRemoved(isTV ? "tvShows" : "movies", [id]);
      setActiveList((prev) => prev.filter((m) => m.id !== id));
    }
    function handleClear() {
      recordRemoved(isTV ? "tvShows" : "movies", activeList.map((m) => m.id));
      setActiveList([]);
    }
    function handleMove(draggedId, beforeId) {
      setActiveList(function(prev) {
        var next = prev.slice();
        var fromIdx = -1;
        for (var fi = 0; fi < next.length; fi++) {
          if (next[fi].id === draggedId) {
            fromIdx = fi;
            break;
          }
        }
        if (fromIdx === -1) return prev;
        var item = next.splice(fromIdx, 1)[0];
        if (beforeId === null) {
          next.push(item);
          return next;
        }
        var toIdx = -1;
        for (var ti = 0; ti < next.length; ti++) {
          if (next[ti].id === beforeId) {
            toIdx = ti;
            break;
          }
        }
        if (toIdx === -1) {
          next.push(item);
          return next;
        }
        next.splice(toIdx, 0, item);
        return next;
      });
    }
    function handleViewProfile(uid) {
      setViewingUid(uid);
      setTab("community");
    }
    function handleBackFromProfile() {
      setViewingUid(null);
      const url = new URL(window.location);
      if (url.pathname.startsWith("/u/")) url.pathname = "/";
      ["u", "user", "type"].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState({}, "", url);
    }
    function handleGoHome() {
      setViewingUid(null);
      setTitleRoute(null);
      setTab("rank");
      const url = new URL(window.location);
      url.pathname = "/";
      ["u", "user", "type"].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState({}, "", url);
    }
    function openFeed() {
      setTab("community");
      if (!seenKey) return;
      setCountedAt(Date.now());
      try {
        localStorage.setItem(seenKey, String(Date.now()));
      } catch {
      }
    }
    const newcomerModal = undecided && /* @__PURE__ */ React.createElement(NewcomerModal, { onStartNew: handleStartNew, onJoin: handleJoin, onCancel: () => auth.signOut(), onJoined: () => setAddApple(true) });
    const socialModals = user && /* @__PURE__ */ React.createElement(React.Fragment, null, pickUsername !== null && account.card === null && /* @__PURE__ */ React.createElement(
      UsernameModal,
      {
        ctx,
        user,
        library: { movies: rankedList, tvShows: tvRankedList },
        isPrivate,
        reason: pickUsername,
        onDone: (card, choice, created) => {
          setPickUsername(null);
          myCard = card;
          if (created) writeActivity(user, { created, library: { isPrivate: card.isPrivate } });
          if (choice !== null) setIsPrivate(choice);
          account.setCard(card);
          showToast(`You're @${card.username}`);
        },
        onLater: () => {
          try {
            sessionStorage.setItem("movi-username-later", "1");
          } catch {
          }
          setPickUsername(null);
        }
      }
    ), showAccount && account.card && /* @__PURE__ */ React.createElement(
      AccountModal,
      {
        ctx,
        user,
        card: account.card,
        isPrivate,
        onTogglePrivate: handleTogglePrivate,
        onInvite: () => {
          setShowAccount(false);
          setShowInvite(true);
        },
        onBackups: () => {
          setShowAccount(false);
          setShowBackups(true);
        },
        onDelete: () => {
          setShowAccount(false);
          setShowDelete(true);
        },
        onAddMethod: handleAddMethod,
        onCard: account.reloadCard,
        onToast: showToast,
        onClose: () => setShowAccount(false)
      }
    ), addApple && user && /* @__PURE__ */ React.createElement(AddAppleModal, { onAdd: () => handleAddMethod("apple"), onClose: () => setAddApple(false) }), showDelete && /* @__PURE__ */ React.createElement(
      DeleteAccountModal,
      {
        username: account.card ? account.card.username : null,
        providers: user.providerData.map((p) => p.providerId),
        counts: { ranked: rankedList.length + tvRankedList.length },
        onSaveCopy: handleSaveCopy,
        onConfirm: handleDeleteAccount,
        onClose: () => setShowDelete(false)
      }
    ), showInvite && account.card && /* @__PURE__ */ React.createElement(InviteModal, { card: account.card, onToast: showToast, onClose: () => setShowInvite(false) }));
    if (viewingUid && FIREBASE_READY) {
      if (user && viewingUid === user.uid) {
        handleBackFromProfile();
      } else {
        return /* @__PURE__ */ React.createElement("div", { className: `app-theme ${isTV ? "tv-mode" : ""} ${nightMode ? "night-mode" : ""}` }, /* @__PURE__ */ React.createElement(ThemeToggle, { nightMode, onToggle: toggleNightMode }), /* @__PURE__ */ React.createElement("div", { className: "header" }, /* @__PURE__ */ React.createElement("div", { className: "logo-strip", onClick: handleGoHome }, /* @__PURE__ */ React.createElement("div", { className: "logo-frame" }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, "3"), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" })), /* @__PURE__ */ React.createElement("div", { className: "logo-frame active" }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, "1"), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" })), /* @__PURE__ */ React.createElement("div", { className: "logo-frame" }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, "2"), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" }))), /* @__PURE__ */ React.createElement("div", { className: "logo-wordmark" }, "Movirank"), /* @__PURE__ */ React.createElement("div", { className: "logo-tv-sub" }, "Television"), /* @__PURE__ */ React.createElement("p", null, isTV ? "TV show" : "Movie", " rankings"), /* @__PURE__ */ React.createElement(AppStoreBadge, null)), /* @__PURE__ */ React.createElement(
          AuthBar,
          {
            user,
            card: account.card,
            onAccount: () => setShowAccount(true),
            syncStatus,
            onRestore: () => setShowBackups(true),
            onSignIn: handleSignIn,
            onSignOut: handleSignOut,
            authLoading,
            authMode,
            setAuthMode,
            authEmail,
            setAuthEmail,
            authPassword,
            setAuthPassword,
            authDisplayName,
            setAuthDisplayName,
            authError,
            onEmailSignIn: handleEmailSignIn,
            onEmailSignUp: handleEmailSignUp,
            onAppleSignIn: handleAppleSignIn,
            onForgotPassword: handleForgotPassword
          }
        ), /* @__PURE__ */ React.createElement(
          ProfileView,
          {
            uid: viewingUid,
            onBack: handleBackFromProfile,
            onAddMovie: handleSelectMovie,
            onBookmark: handleAddToWatchlist,
            rankedIds,
            tvRankedIds,
            watchlistIds,
            tvWatchlistIds,
            defaultTab: isTV ? "tv" : "movies",
            isAdmin: user && user.uid === ADMIN_UID,
            onTabChange: (tab2) => setMode(tab2 === "tv" ? "tv" : "movies"),
            onMovieClick: setDetailMovie,
            ctx,
            myMovies: rankedList,
            myTv: tvRankedList,
            onToast: showToast
          }
        ), newcomerModal, socialModals, /* @__PURE__ */ React.createElement(
          ComparisonView,
          {
            session: activeSession,
            onChoice: handleChoice,
            onCancel: handleCancelSession,
            onWatchlist: handleAddToWatchlistFromComparison,
            onSkip: handleCantDecide,
            itemLabel: isTV ? "TV show" : "movie"
          }
        ), /* @__PURE__ */ React.createElement(
          MovieDetail,
          {
            movie: detailMovie,
            onClose: () => {
              setDetailMovie(null);
              setReviewFor(null);
            },
            onRerank: handleRerank,
            onRemove: handleRemove,
            rankedList: activeList,
            isTV,
            onShareCard: openShareCardFor,
            onToast: showToast,
            ctx,
            writeReview: !!detailMovie && reviewFor === detailMovie.id
          }
        ), /* @__PURE__ */ React.createElement(
          ShareCard,
          {
            item: shareCard,
            user,
            isPrivate,
            onClose: () => setShareCard(null),
            onToast: showToast,
            onMakePublic: isPrivate ? handleTogglePrivate : null
          }
        ), /* @__PURE__ */ React.createElement(
          Toast,
          {
            message: toast,
            actionLabel: justRanked ? "Share \u2197" : null,
            onAction: () => setShareCard(justRanked),
            secondLabel: justRanked && account.uid ? "Review" : null,
            onSecond: () => reviewJustRanked(justRanked)
          }
        ), /* @__PURE__ */ React.createElement(AppStoreLink, null), /* @__PURE__ */ React.createElement("footer", { style: { textAlign: "center", padding: "16px 0 20px", opacity: 0.5 } }, /* @__PURE__ */ React.createElement("div", { style: { color: "var(--text-muted)", fontSize: "12px", marginBottom: "8px" } }, "a website by Axel Hufford \xB7 ", /* @__PURE__ */ React.createElement("a", { href: "https://axelhufford.com", target: "_blank", rel: "noopener noreferrer", style: { color: "var(--text-muted)" } }, "axelhufford.com")), /* @__PURE__ */ React.createElement("a", { href: "https://www.themoviedb.org", target: "_blank", rel: "noopener noreferrer", style: { display: "inline-flex", alignItems: "center", gap: "8px", color: "var(--text-muted)", textDecoration: "none", fontSize: "12px" } }, /* @__PURE__ */ React.createElement("img", { src: "https://www.themoviedb.org/assets/v4/logos/v2/blue_square_1-5bdc75aaebeb75dc7ae79426ddd9be3b2be1e342510f8202baf6bffa71d7f5c4.svg", alt: "TMDB", style: { height: "16px" } }), "Data provided by TMDB")));
      }
    }
    return /* @__PURE__ */ React.createElement("div", { className: `app-theme ${isTV ? "tv-mode" : ""} ${nightMode ? "night-mode" : ""}` }, /* @__PURE__ */ React.createElement(ThemeToggle, { nightMode, onToggle: toggleNightMode }), /* @__PURE__ */ React.createElement("div", { className: "header" }, /* @__PURE__ */ React.createElement("div", { className: "logo-strip", onClick: handleGoHome }, /* @__PURE__ */ React.createElement("div", { className: "logo-frame" }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, "3"), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" })), /* @__PURE__ */ React.createElement("div", { className: "logo-frame active" }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, "1"), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" })), /* @__PURE__ */ React.createElement("div", { className: "logo-frame" }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, "2"), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" }))), titleRoute ? /* @__PURE__ */ React.createElement("div", { className: "logo-wordmark" }, "Movirank") : /* @__PURE__ */ React.createElement("h1", { className: "logo-wordmark" }, "Movirank"), /* @__PURE__ */ React.createElement("div", { className: "logo-tv-sub" }, "Television"), /* @__PURE__ */ React.createElement("p", null, "Every ", isTV ? "TV show" : "movie", " ranked, one matchup at a time."), /* @__PURE__ */ React.createElement(AppStoreBadge, null)), !titleRoute && /* @__PURE__ */ React.createElement("div", { className: "mode-toggle" }, /* @__PURE__ */ React.createElement("button", { className: `mode-btn ${!isTV ? "active" : ""}`, onClick: () => setMode("movies") }, "Movies"), /* @__PURE__ */ React.createElement("button", { className: `mode-btn ${isTV ? "active" : ""}`, onClick: () => setMode("tv") }, "TV Shows")), /* @__PURE__ */ React.createElement(
      AuthBar,
      {
        user,
        card: account.card,
        onAccount: () => setShowAccount(true),
        syncStatus,
        onRestore: () => setShowBackups(true),
        onSignIn: handleSignIn,
        onSignOut: handleSignOut,
        authLoading,
        authMode,
        setAuthMode,
        authEmail,
        setAuthEmail,
        authPassword,
        setAuthPassword,
        authDisplayName,
        setAuthDisplayName,
        authError,
        onEmailSignIn: handleEmailSignIn,
        onEmailSignUp: handleEmailSignUp,
        onAppleSignIn: handleAppleSignIn,
        onForgotPassword: handleForgotPassword,
        hint: activeList.length > 0 ? "Sign in to save your rankings to the cloud and share them with friends." : null
      }
    ), titleRoute && /* @__PURE__ */ React.createElement(
      TitlePage,
      {
        id: titleRoute.id,
        isTV: titleRoute.isTV,
        rankedList: activeList,
        watchlistIds: activeWatchlistIds,
        onRank: handleSelectMovie,
        onWatchlist: handleAddToWatchlist,
        onRerank: handleRerank,
        onShareCard: openShareCardFor,
        onToast: showToast,
        onHome: handleGoHome,
        ctx
      }
    ), !titleRoute && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "nav-tabs" }, /* @__PURE__ */ React.createElement("button", { className: `nav-tab ${tab === "rank" ? "active" : ""}`, onClick: () => setTab("rank") }, "My Rankings"), /* @__PURE__ */ React.createElement("button", { className: `nav-tab ${tab === "watchlist" ? "active" : ""}`, onClick: () => setTab("watchlist") }, "Watchlist ", activeWatchlist.length > 0 ? `(${activeWatchlist.length})` : ""), FIREBASE_READY && /* @__PURE__ */ React.createElement("button", { className: `nav-tab ${tab === "community" ? "active" : ""}`, onClick: openFeed }, "Feed", feedCount > 0 && /* @__PURE__ */ React.createElement("span", { className: "nav-count", "aria-label": `${feedCount} new` }, feedCount))), tab === "rank" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(
      SearchBar,
      {
        onSelect: handleSelectMovie,
        onBookmark: handleAddToWatchlist,
        onRerank: handleRerank,
        rankedIds: activeIds,
        watchlistIds: activeWatchlistIds,
        localDb: isTV ? TV_DB : MOVIE_DB,
        searchFn: isTV ? searchTMDBTV : searchTMDB,
        placeholder: isTV ? "Search for a TV show to rank..." : "Search for a movie to rank...",
        customLabel: isTV ? "TV show" : "movie"
      }
    ), /* @__PURE__ */ React.createElement(
      Recommendations,
      {
        onSelect: handleSelectMovie,
        onBookmark: handleAddToWatchlist,
        rankedIds: activeIds,
        watchlistIds: activeWatchlistIds,
        rankedList: activeList,
        localDb: isTV ? TV_DB : MOVIE_DB,
        mode
      }
    ), /* @__PURE__ */ React.createElement(
      RankedList,
      {
        list: activeList,
        onRemove: handleRemove,
        onClear: handleClear,
        onMove: handleMove,
        onShare: handleShare,
        user,
        onShareCard: (m) => openShareCardFor(m, isTV),
        onMovieClick: setDetailMovie,
        isPrivate,
        onTogglePrivate: handleTogglePrivate,
        onImport: !isTV ? () => setShowImport(true) : void 0,
        onUndoImport: !isTV ? undoLastImport : void 0,
        itemLabel: isTV ? "TV show" : "movie"
      }
    ), activeList.length > 0 && /* @__PURE__ */ React.createElement("div", { className: `stats-accordion ${statsOpen ? "open" : ""}` }, /* @__PURE__ */ React.createElement("div", { className: "stats-accordion-header", onClick: () => setStatsOpen((o) => !o) }, /* @__PURE__ */ React.createElement("h3", null, "\u{1F4CA} Stats & Insights"), /* @__PURE__ */ React.createElement("span", { className: "stats-chevron" }, "\u25BC")), /* @__PURE__ */ React.createElement("div", { className: "stats-body" }, /* @__PURE__ */ React.createElement(StatsView, { rankedList: activeList, watchlist: activeWatchlist, isTV })))), tab === "watchlist" && /* @__PURE__ */ React.createElement("div", { className: "watchlist-section" }, /* @__PURE__ */ React.createElement(
      SearchBar,
      {
        onSelect: handleAddToWatchlist,
        rankedIds: activeWatchlistIds,
        localDb: isTV ? TV_DB : MOVIE_DB,
        searchFn: isTV ? searchTMDBTV : searchTMDB,
        placeholder: isTV ? "Search for a TV show to add to watchlist..." : "Search for a movie to add to watchlist...",
        customLabel: isTV ? "TV show" : "movie",
        dupeLabel: "Already on watchlist"
      }
    ), activeWatchlist.length === 0 ? /* @__PURE__ */ React.createElement("div", { className: "watchlist-empty" }, /* @__PURE__ */ React.createElement("p", null, "\u{1F4D6}"), /* @__PURE__ */ React.createElement("p", null, "No ", isTV ? "TV shows" : "movies", " on your watchlist yet."), /* @__PURE__ */ React.createElement("p", { style: { fontSize: "0.85rem", marginTop: 8 } }, "Search above to add some!")) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("h2", { style: { marginBottom: 16 } }, "Watchlist (", activeWatchlist.length, ")"), /* @__PURE__ */ React.createElement("div", { className: "watchlist-list" }, activeWatchlist.map((movie) => /* @__PURE__ */ React.createElement("div", { key: movie.id, className: "watchlist-item" }, /* @__PURE__ */ React.createElement(
      Poster,
      {
        poster: movie.poster,
        title: movie.title,
        className: movie.poster ? "ranked-poster" : "ranked-poster-ph poster-placeholder"
      }
    ), /* @__PURE__ */ React.createElement("div", { className: "ranked-item-info" }, /* @__PURE__ */ React.createElement("div", { className: "ranked-item-title" }, movie.title), /* @__PURE__ */ React.createElement("div", { className: "ranked-item-year" }, movie.year, movie.genre ? ` \xB7 ${movie.genre}` : "", /* @__PURE__ */ React.createElement(NytTag, { id: movie.id, isTV }))), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "watchlist-watched-btn",
        onClick: () => handleWatchedIt(movie),
        title: "Watched it \u2014 rank it now!"
      },
      "\u2714 Watched"
    ), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "watchlist-remove-btn",
        onClick: () => handleRemoveFromWatchlist(movie.id),
        title: "Remove from watchlist"
      },
      "\u2715"
    )))))), tab === "community" && /* @__PURE__ */ React.createElement(
      FeedTab,
      {
        ctx,
        user,
        account,
        library: { movies: rankedList, tvShows: tvRankedList },
        tools: { TrophyShelf, computeTrophies, computePersonalBadges, computeCompatibility, timeAgo },
        onMovieClick: handleActivityMovieClick,
        onInvite: () => setShowInvite(true),
        onSignIn: () => setAuthMode("signin"),
        onPickUsername: () => setPickUsername(""),
        seenAt,
        dismissed: dismissedFollowers,
        onDismissFollower: dismissFollower,
        onSeeFollowers: seeAllFollowers,
        adminPanel: user && user.uid === ADMIN_UID ? /* @__PURE__ */ React.createElement(AdminPanel, { db, ctx, loadProfiles: loadAllProfiles, deleteProfile }) : null
      }
    )), /* @__PURE__ */ React.createElement(
      ComparisonView,
      {
        session: activeSession,
        onChoice: handleChoice,
        onCancel: handleCancelSession,
        onWatchlist: handleAddToWatchlistFromComparison,
        onSkip: handleCantDecide,
        itemLabel: isTV ? "TV show" : "movie"
      }
    ), /* @__PURE__ */ React.createElement(
      MovieDetail,
      {
        movie: detailMovie,
        onClose: () => {
          setDetailMovie(null);
          setReviewFor(null);
        },
        onRerank: handleRerank,
        onRemove: handleRemove,
        rankedList: activeList,
        isTV,
        onShareCard: openShareCardFor,
        onToast: showToast,
        ctx,
        writeReview: !!detailMovie && reviewFor === detailMovie.id
      }
    ), /* @__PURE__ */ React.createElement(
      ShareCard,
      {
        item: shareCard,
        user,
        isPrivate,
        onClose: () => setShareCard(null),
        onToast: showToast,
        onMakePublic: isPrivate ? handleTogglePrivate : null
      }
    ), newcomerModal, socialModals, showBackups && user && /* @__PURE__ */ React.createElement(
      Backups,
      {
        uid: user.uid,
        onRestore: handleRestore,
        onClose: () => setShowBackups(false),
        onDelete: account.card === null ? () => {
          setShowBackups(false);
          setShowDelete(true);
        } : null
      }
    ), showImport && /* @__PURE__ */ React.createElement(
      LetterboxdImport,
      {
        onImport: handleLetterboxdImport,
        onClose: () => setShowImport(false),
        existingCount: rankedList.length
      }
    ), /* @__PURE__ */ React.createElement(
      Toast,
      {
        message: toast,
        actionLabel: justRanked ? "Share \u2197" : null,
        onAction: () => setShareCard(justRanked),
        secondLabel: justRanked && account.uid ? "Review" : null,
        onSecond: () => reviewJustRanked(justRanked)
      }
    ), /* @__PURE__ */ React.createElement(AppStoreLink, null), /* @__PURE__ */ React.createElement("footer", { style: { textAlign: "center", padding: "16px 0 20px", opacity: 0.5 } }, /* @__PURE__ */ React.createElement("div", { style: { color: "var(--text-muted)", fontSize: "12px", marginBottom: "8px" } }, "a website by Axel Hufford \xB7 ", /* @__PURE__ */ React.createElement("a", { href: "https://axelhufford.com", target: "_blank", rel: "noopener noreferrer", style: { color: "var(--text-muted)" } }, "axelhufford.com")), /* @__PURE__ */ React.createElement("a", { href: "https://www.themoviedb.org", target: "_blank", rel: "noopener noreferrer", style: { display: "inline-flex", alignItems: "center", gap: "8px", color: "var(--text-muted)", textDecoration: "none", fontSize: "12px" } }, /* @__PURE__ */ React.createElement("img", { src: "https://www.themoviedb.org/assets/v4/logos/v2/blue_square_1-5bdc75aaebeb75dc7ae79426ddd9be3b2be1e342510f8202baf6bffa71d7f5c4.svg", alt: "TMDB", style: { height: "16px" } }), "Data provided by TMDB"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: "12px", marginTop: "8px" } }, /* @__PURE__ */ React.createElement("a", { href: "/how-it-works", style: { color: "var(--text-muted)" } }, "How it works"), " \xB7 ", /* @__PURE__ */ React.createElement("a", { href: "/iphone", style: { color: "var(--text-muted)" } }, "iPhone app"), " \xB7 ", /* @__PURE__ */ React.createElement("a", { href: "/privacy", style: { color: "var(--text-muted)" } }, "Privacy"), " \xB7 ", /* @__PURE__ */ React.createElement("a", { href: "/support", style: { color: "var(--text-muted)" } }, "Support")), /* @__PURE__ */ React.createElement("div", { style: { color: "var(--text-muted)", fontSize: "11px", marginTop: "8px" } }, "This product uses the TMDB API but is not endorsed or certified by TMDB.")));
  }
  ReactDOM.createRoot(document.getElementById("root")).render(/* @__PURE__ */ React.createElement(App, null));
})();
//# sourceMappingURL=app.js.map

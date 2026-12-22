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
  function positionIn(session, current) {
    if (!session.done) return null;
    const key = (m) => String(m.id);
    const own = key(session.newMovie);
    const others = current.map(key).filter((id) => id !== own);
    const list = session.list.map(key), at = session.insertIndex;
    if (others.length === list.length && others.every((id, i) => id === list[i])) return at;
    const places2 = /* @__PURE__ */ new Map();
    others.forEach((id, i) => {
      if (!places2.has(id)) places2.set(id, i);
    });
    for (let i = at - 1; i >= 0; i--) if (places2.has(list[i])) return places2.get(list[i]) + 1;
    for (let i = at; i < list.length; i++) if (places2.has(list[i])) return places2.get(list[i]);
    return Math.min(at, others.length);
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
  var genreName = (name) => name === "Science Fiction" ? "Sci-Fi" : name;
  function counted(names) {
    const counts = /* @__PURE__ */ new Map();
    for (const name of names) counts.set(name, (counts.get(name) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }
  function computeStats(ranked, { isTV = false, watchlist = 0, nytSeen = 0 } = {}) {
    const label = (count) => (isTV ? "TV show" : "movie") + (count === 1 ? "" : "s");
    const total = ranked.length;
    const genres = counted(ranked.flatMap((m) => (m.genre || "Unknown").split(",").map((g) => genreName(g.trim()))));
    const decades = [...counted(ranked.map(decadeOf).filter(Boolean))].sort((a, b) => parseInt(b[0]) - parseInt(a[0]));
    const topGenre = genres.length ? genres[0][0] : "N/A";
    const insights = [];
    if (total > 0) {
      if (topGenre !== "Unknown") insights.push({ icon: "\u{1F3AC}", text: `Your #1 genre is ${topGenre} with ${genres[0][1]} ${label(genres[0][1])}` });
      if (decades.length) {
        const top = decades.reduce((a, b) => a[1] >= b[1] ? a : b);
        insights.push({ icon: "\u{1F4C5}", text: `Your biggest decade is the ${top[0]}` });
      }
      if (total >= 3 && new Set(ranked.slice(0, 3).map(decadeOf).filter(Boolean)).size === 3) {
        insights.push({ icon: "\u{1F31F}", text: "Your top 3 are all from different decades" });
      }
      const recent = ranked.filter((m) => yearOf(m) >= 2e3).length;
      insights.push({ icon: "\u{1F52E}", text: `${Math.round(recent / total * 100)}% of your list is from the 21st century` });
      if (nytSeen > 0) insights.push({ icon: "\u{1F4F0}", text: `You\u2019ve ranked ${nytSeen} of NYT\u2019s 100 best ${label()} of the century` });
      if (genres.length >= 5) insights.push({ icon: "\u{1F3AD}", text: `You\u2019ve explored ${genres.length} different genres` });
    }
    return { total, watchlist, topGenre, genres, decades, insights };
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
  function undoImport(ranked, { imported, before }) {
    const put = new Set(imported.map(String));
    const kept = ranked.filter((m) => !put.has(String(m.id)));
    if (!before) return kept;
    const had = new Set(before.map((m) => String(m.id)));
    const joined = mergeLists(null, ranked, before);
    return joined.filter((m) => had.has(String(m.id)) || !put.has(String(m.id)));
  }

  // src/core/tabs.mjs
  var keyOf2 = (item) => String(item.id);
  function gone(before, after) {
    const kept = new Set(after.map(keyOf2));
    return (before || []).map(keyOf2).filter((key) => !kept.has(key));
  }
  function joinTabs(base, mine, theirs) {
    return mergeLists(base, mine, theirs, gone(base, mine), gone(base, theirs));
  }

  // src/core/backups.mjs
  function backupDate(label, savedAt) {
    if (savedAt instanceof Date && !isNaN(savedAt)) return savedAt;
    const [day, time] = [label.slice(0, 10), label.slice(11)];
    return time ? /* @__PURE__ */ new Date(`${day}T${time.replace(/-/g, ":")}Z`) : /* @__PURE__ */ new Date(day + "T12:00:00");
  }
  var isBeforeRemoval = (label) => label.length > 10;
  function backupName(label, savedAt, locale, timeZone) {
    const date = backupDate(label, savedAt);
    const day = date.toLocaleDateString(locale, { month: "long", day: "numeric", year: "numeric", timeZone });
    return isBeforeRemoval(label) ? `${day}, ${date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", timeZone })}` : day;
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
  var WITH_THE = /* @__PURE__ */ new Set(["AE", "BS", "CD", "CF", "DO", "FK", "GB", "GM", "IM", "KM", "KY", "MH", "MP", "MV", "NL", "PH", "SB", "SC", "TC", "US", "VG", "VI"]);
  function countryName(region) {
    let name;
    try {
      name = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" }).of(region);
    } catch {
    }
    return name ? (WITH_THE.has(region) ? "the " : "") + name.replace(" SAR China", "") : "";
  }

  // src/core/browse.mjs
  var ENOUGH_TO_SUGGEST = 3;
  var ENOUGH = 20;
  var MOST_PAGES = 6;
  var FRESH_FOR = 60 * 60 * 1e3;
  function browseLists(isTV, year) {
    const type = isTV ? "tv" : "movie", date = isTV ? "first_air_date" : "primary_release_date";
    const genres = isTV ? [["Drama", 18], ["Comedy", 35], ["Animation", 16], ["Sci-Fi & Fantasy", 10765]] : [["Horror", 27], ["Animation", 16], ["Comedy", 35], ["Romance", 10749]];
    const since = year - 1, through = isTV ? 2005 : 1990;
    return [
      { key: "forYou", title: isTV ? "Shows You May Like" : "Movies You May Like" },
      { key: "popular", title: "Popular", path: type + "/popular", query: {} },
      { key: "acclaimed", title: "Critically Acclaimed", path: type + "/top_rated", query: {} },
      { key: "newReleases", title: "New Releases", path: "discover/" + type, query: { sort_by: "popularity.desc", [date + ".gte"]: since + "-01-01" }, since },
      ...genres.map(([title, id]) => ({ key: "genre" + id, title, path: "discover/" + type, query: { sort_by: "popularity.desc", with_genres: id }, genre: title })),
      { key: "classics", title: "Classics", path: "discover/" + type, query: { sort_by: "vote_count.desc", [date + ".lte"]: through + "-12-31" }, through }
    ];
  }
  function favorites(ranked) {
    if (ranked.length < ENOUGH_TO_SUGGEST) return [];
    return ranked.slice(0, 10).map((m) => m.id).filter((id) => /^\d+$/.test(String(id))).slice(0, 5);
  }
  function mixed(lists) {
    const seen2 = /* @__PURE__ */ new Set(), result = [];
    for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++) {
      for (const list of lists) {
        if (i < list.length && !seen2.has(list[i].id)) {
          seen2.add(list[i].id);
          result.push(list[i]);
        }
      }
    }
    return result;
  }
  function mostCommon(values, count) {
    const counts = /* @__PURE__ */ new Map();
    for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
    return new Set([...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, count).map((e) => e[0]));
  }
  function bundled(list, { catalog, popular, ranked }) {
    const year = (m) => parseInt(m.year);
    if (list.key === "forYou") {
      if (ranked.length < ENOUGH_TO_SUGGEST) return [];
      const liked = ranked.slice(0, Math.ceil(ranked.length / 2)), decade = (m) => Math.floor(year(m) / 10);
      const genres = mostCommon(liked.map((m) => m.genre).filter(Boolean), 3);
      const decades = mostCommon(liked.map(decade).filter((d) => !isNaN(d)), 3);
      return catalog.filter((m) => genres.has(m.genre) && decades.has(decade(m)));
    }
    if (list.key === "popular") {
      const byId2 = new Map(catalog.map((m) => [m.id, m]));
      return [...new Set(popular)].map((id) => byId2.get(id)).filter(Boolean);
    }
    if (list.since) return catalog.filter((m) => year(m) >= list.since);
    if (list.genre) return catalog.filter((m) => m.genre === list.genre);
    if (list.through) return catalog.filter((m) => year(m) <= list.through);
    return [];
  }
  function createBrowse({ isTV, year, catalog, popular, fetchPage, saved, now = Date.now }) {
    const lists = browseLists(isTV, year);
    const listeners = /* @__PURE__ */ new Set(), gettingMore = /* @__PURE__ */ new Set();
    let shelves = {}, offline = false, loadedAt = 0, favoritesNow = null, loading = null, version = 0;
    const old = saved && saved.get();
    if (old && old.shelves && now() - old.at < FRESH_FOR && now() >= old.at) {
      shelves = old.shelves;
      loadedAt = old.at;
    }
    const tell = () => {
      version++;
      listeners.forEach((f) => f());
    };
    const put = (key, shelf) => {
      shelves = { ...shelves, [key]: shelf };
      tell();
    };
    const unranked = (movies, ranked) => movies.filter((m) => !ranked.has(m.id)).length;
    function save() {
      if (!saved || !loadedAt) return;
      const { forYou, ...rest } = shelves;
      saved.set({ at: loadedAt, shelves: rest });
    }
    async function fill(list, ranked, liked) {
      if (!list.path) {
        const asked = await Promise.allSettled(liked.map((id) => fetchPage(`${isTV ? "tv" : "movie"}/${id}/recommendations`, {}, 1)));
        const found = asked.filter((a) => a.status === "fulfilled").map((a) => a.value.movies);
        if (liked.length && !found.length) throw asked[0].reason;
        return put(list.key, { movies: mixed(found), nextPage: null });
      }
      const isNew = !shelves[list.key];
      let movies = [];
      for (let page = 1; ; page++) {
        const next = await fetchPage(list.path, list.query, page).catch((e) => {
          if (page === 1) throw e;
          return null;
        });
        if (!next) return put(list.key, { movies, nextPage: page });
        movies = mixed([movies.concat(next.movies)]);
        const nextPage = page < next.totalPages ? page + 1 : null;
        const done = !nextPage || page >= MOST_PAGES || unranked(movies, ranked) >= ENOUGH;
        if (done || isNew) put(list.key, { movies, nextPage });
        if (done) return;
      }
    }
    async function fetchLists(wanted, rankedList, liked) {
      const ranked = new Set(rankedList.map((m) => m.id));
      let reached = false, failed = false;
      await Promise.all(wanted.map((list) => fill(list, ranked, liked).then(() => {
        if (list.path || liked.length) reached = true;
      }, () => {
        failed = true;
        if (!shelves[list.key]) {
          const own = bundled(list, { catalog, popular, ranked: rankedList }).filter((m) => !ranked.has(m.id)).slice(0, 200);
          put(list.key, { movies: own, nextPage: null });
        }
      })));
      if (reached || failed) offline = !reached;
      if (wanted.length === lists.length) loadedAt = failed ? 0 : now();
      favoritesNow = failed ? null : liked.join();
      save();
      tell();
    }
    return {
      lists,
      get shelves() {
        return shelves;
      },
      get offline() {
        return offline;
      },
      // Goes up with every change, for telling when to redraw.
      get version() {
        return version;
      },
      subscribe(f) {
        listeners.add(f);
        return () => {
          listeners.delete(f);
        };
      },
      // Gets lists that are missing or an hour old, and new suggestions when the top of
      // the ranking has changed.
      async load(ranked, force) {
        let waited = false;
        while (loading) {
          waited = true;
          await loading;
        }
        const fresh = loadedAt && now() - loadedAt < FRESH_FOR;
        const liked = favorites(ranked);
        const wanted = lists.filter((l) => force || !fresh && !waited || l.key === "forYou" && liked.join() !== favoritesNow);
        if (!wanted.length) return;
        loading = fetchLists(wanted, ranked, liked).finally(() => {
          loading = null;
        });
        await loading;
      },
      // Adds to a list someone has come to the end of.
      async loadMore(key, ranked) {
        const list = lists.find((l) => l.key === key);
        if (!list || !list.path || gettingMore.has(key)) return;
        gettingMore.add(key);
        tell();
        try {
          for (let i = 0; i < MOST_PAGES; i++) {
            const shelf = shelves[key], page = shelf && shelf.nextPage;
            if (!page) return;
            const next = await fetchPage(list.path, list.query, page);
            if (shelves[key] !== shelf) return;
            const movies = mixed([shelf.movies.concat(next.movies)]);
            put(key, { movies, nextPage: page < next.totalPages ? page + 1 : null });
            if (unranked(movies, ranked) > unranked(shelf.movies, ranked)) return;
          }
        } catch (e) {
        } finally {
          gettingMore.delete(key);
          save();
          tell();
        }
      },
      isGettingMore: (key) => gettingMore.has(key)
    };
  }

  // src/core/search.mjs
  var titleKey = (text2) => String(text2 || "").normalize("NFD").replace(/([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{Mn}+/gu, "$1").toLowerCase().replace(/ß/g, "ss").replace(/ς/g, "\u03C3").normalize("NFC");
  var known = /* @__PURE__ */ new WeakMap();
  function keysOf(titles) {
    if (!known.has(titles)) known.set(titles, titles.map((t) => titleKey(t.title)));
    return known.get(titles);
  }
  function searchTitles(query, titles, limit = 30) {
    const text2 = String(query || "").trim().normalize("NFC");
    if (Array.from(text2).length < 2) return [];
    const wanted = titleKey(text2), starts = [], contains = [];
    if (!wanted) return [];
    const keys = keysOf(titles);
    for (let i = 0; i < keys.length && starts.length < limit; i++) {
      const at = keys[i].indexOf(wanted);
      if (at === 0) starts.push(titles[i]);
      else if (at > 0) contains.push(titles[i]);
    }
    return [...starts, ...contains].slice(0, limit);
  }

  // src/core/share.mjs
  var SITE = "https://movirank.com";
  function rankingsLink({ username, uid, isPrivate, isTV }) {
    if (!uid || isPrivate) return SITE;
    const query = [username ? "" : "u=" + encodeURIComponent(uid), isTV ? "type=tv" : ""].filter(Boolean).join("&");
    return SITE + (username ? "/u/" + username : "/") + (query ? "?" + query : "");
  }
  function firstName(name) {
    return String(name || "").trim().split(/\s+/)[0];
  }
  function shareCaption(item, name, link) {
    const who = firstName(name);
    const year = item.movie.year ? ` (${item.movie.year})` : "";
    const body = `${item.movie.title}${year} just landed at #${item.rank} of ${item.total} in ${who ? who + "\u2019s" : "my"} ${item.isTV ? "show" : "movie"} ranking: ${item.score.toFixed(1)}/10.

Rank yours: ${link}`;
    const tags = item.isTV ? "#movirank #tvshows #ranking" : "#movirank #letterboxd #filmtwitter";
    const billed = body.length - link.length + 23 + tags.length + 2;
    return billed <= 280 ? body + "\n\n" + tags : body;
  }

  // src/core/title.mjs
  function parseTitle(data, { isTV, genres }) {
    const credits = data.credits || {};
    const names = (list) => (Array.isArray(list) ? list : []).map((p) => p && p.name).filter(Boolean);
    const genre = data.genres && data.genres[0];
    return {
      title: (isTV ? data.name : data.title) || "",
      year: String((isTV ? data.first_air_date : data.release_date) || "").slice(0, 4),
      genre: genre ? genres[genre.id] || genre.name : "Drama",
      poster: data.poster_path || null,
      rating: data.vote_average || null,
      overview: data.overview || "",
      // Directors of a movie, creators of a show.
      makers: names(isTV ? data.created_by : (credits.crew || []).filter((c) => c && c.job === "Director")),
      cast: names(credits.cast).slice(0, 5),
      runtime: [data.runtime, data.episode_run_time && data.episode_run_time[0]].find((n) => n > 0) || null,
      seasons: data.number_of_seasons > 0 ? data.number_of_seasons : null
    };
  }
  function runtimeText(minutes) {
    if (!minutes) return null;
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return [h ? h + "h" : "", m ? m + "m" : ""].filter(Boolean).join(" ");
  }
  function titleFacts(movie, detail) {
    const seasons = detail && detail.seasons;
    return [movie.year, movie.genre, detail && runtimeText(detail.runtime), seasons ? `${seasons} season${seasons === 1 ? "" : "s"}` : null].filter(Boolean).join(" \xB7 ");
  }

  // src/dialog.mjs
  var { useEffect, useRef } = React;
  var open = [];
  var bodyBefore;
  function usePopup(onClose, isOpen = true) {
    const box = useRef(null), close = useRef(onClose), before = useRef(null), was = useRef(false);
    close.current = onClose;
    if (isOpen && !was.current) before.current = document.activeElement;
    was.current = isOpen;
    useEffect(() => {
      if (!isOpen) return;
      const me = {}, opener = before.current;
      if (!open.length) {
        const { style } = document.body, bar = window.innerWidth - document.documentElement.clientWidth;
        bodyBefore = { overflow: style.overflow, paddingRight: style.paddingRight };
        style.overflow = "hidden";
        if (bar > 0) style.paddingRight = bar + "px";
      }
      open.push(me);
      if (box.current && !box.current.contains(document.activeElement)) box.current.focus({ preventScroll: true });
      function key(e) {
        if (open[open.length - 1] !== me || !box.current) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          if (close.current) close.current();
        } else if (e.key === "Tab") {
          const stops = [...box.current.querySelectorAll("a[href], button, input, select, textarea")].filter((el) => !el.disabled && el.getClientRects().length);
          const first = stops[0] || box.current, last = stops[stops.length - 1] || box.current, at = document.activeElement;
          const isOutside = !box.current.contains(at) || at === box.current;
          if (e.shiftKey ? at === first || isOutside : at === last || !box.current.contains(at)) {
            e.preventDefault();
            (e.shiftKey ? last : first).focus();
          }
        }
      }
      document.addEventListener("keydown", key, true);
      return () => {
        document.removeEventListener("keydown", key, true);
        open.splice(open.indexOf(me), 1);
        if (!open.length) Object.assign(document.body.style, bodyBefore);
        if (opener && opener.isConnected && opener.focus) opener.focus({ preventScroll: true });
      };
    }, [isOpen]);
    return box;
  }
  function useDialog(isOpen, onClose, label) {
    const ref = usePopup(onClose, isOpen), pressedOutside = useRef(false);
    return {
      // Only a press that also began outside: selecting text can end out here.
      backdrop: {
        onMouseDown: (e) => {
          pressedOutside.current = e.target === e.currentTarget;
        },
        onClick: (e) => {
          e.stopPropagation();
          if (e.target === e.currentTarget && pressedOutside.current && onClose) onClose();
        }
      },
      box: { ref, role: "dialog", "aria-modal": "true", "aria-label": label, tabIndex: -1 }
    };
  }

  // src/core/genres.mjs
  function titleGenres(title, known2) {
    if (Array.isArray(known2) && known2.length) return known2;
    return String(title && title.genre || "").split(",").map((s) => s.trim()).filter(Boolean);
  }
  function countGenres(list, known2) {
    const counts = /* @__PURE__ */ new Map();
    for (const title of list) {
      for (const name of new Set(titleGenres(title, known2(title.id)))) counts.set(name, (counts.get(name) || 0) + 1);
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
  var MAX_REMOVED = 5e3;
  var PATIENCE = 1e4;
  var emptyLibrary = () => ({ movies: [], tvShows: [], watchlist: [], tvWatchlist: [], isPrivate: false });
  var noRemovals = () => ({ movies: [], tvShows: [], watchlist: [], tvWatchlist: [] });
  var nobodys = () => ({ owner: null, base: null, removed: noRemovals(), backupDay: null });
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
    let saved = nobodys();
    let uid = null, ready = false, saving = false, savedRev = 0;
    let edits = noEdits(), quiet = false;
    let held;
    let timer = null, rewatch = null, patience = null, failures = 0, stopWatch = null, generation = 0;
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
    function leftElsewhere() {
      if (!saved.owner) return false;
      try {
        const stored = JSON.parse(storage.get(KEY));
        return !!stored && stored.owner !== saved.owner && (!!stored.cleared || !!putAwayFor(saved.owner));
      } catch {
        return false;
      }
    }
    function storeAway() {
      let copy = { saved, local };
      if (leftElsewhere()) {
        const theirs = putAwayFor(saved.owner);
        if (!theirs) return true;
        const merged = mergeProfiles(saved.base, local, { ...theirs.local, removed: theirs.saved.removed }, saved.removed);
        copy = { saved: { ...theirs.saved, removed: merged.removed }, local: toLibrary(merged) };
      }
      try {
        storage.set(KEY + "-" + saved.owner, JSON.stringify(copy));
      } catch (error) {
        status("blocked", error);
        return false;
      }
      return true;
    }
    function empty(cleared) {
      const stands = leftElsewhere();
      saved = cleared ? { ...nobodys(), cleared } : nobodys();
      edits = noEdits();
      const seen2 = local;
      local = emptyLibrary();
      if (!stands) persist();
      onLibrary(local, seen2, true, stands);
    }
    function dropCopy(owner) {
      const key = KEY + "-" + owner;
      try {
        if (storage.remove) storage.remove(key);
        else storage.set(key, "null");
      } catch {
      }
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
      saved = { ...nobodys(), ...theirs.saved, owner, removed: { ...noRemovals(), ...theirs.saved.removed } };
      if (saved.base) saved.base = toLibrary(saved.base);
    }
    function stop() {
      generation++;
      if (timer) timers.clear(timer);
      if (rewatch) timers.clear(rewatch);
      if (patience) timers.clear(patience);
      if (stopWatch) stopWatch();
      timer = rewatch = patience = stopWatch = null;
      uid = null;
      ready = saving = false;
      held = void 0;
      failures = 0;
      savedRev = 0;
    }
    return {
      // The lists as the user sees them, after any edit.
      update(next) {
        if (LISTS2.every((name) => local[name] === next[name]) && local.isPrivate === next.isPrivate) {
          quiet = false;
          return;
        }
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
          if (!storeAway()) return;
          const theirs = putAwayFor(nextUid);
          saved = { ...nobodys(), owner: nextUid };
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
        delete saved.cleared;
        persist();
        uid = nextUid;
        status("loading");
        watch(nextUid, 0);
        patience = timers.set(() => {
          patience = null;
          if (!ready) status("waiting");
        }, PATIENCE);
      },
      // The lists stay, unless another tab signed this account out on purpose or
      // cleared it. Then this tab lets go of them too.
      signOut() {
        stop();
        if (leftElsewhere() && storeAway()) empty();
      },
      // Signing out on purpose: this account's lists, unsaved edits and all, are put
      // away until it signs in here again, and the page starts empty. Lists that
      // belong to nobody stay. Returns false, changing nothing, if they can't be put
      // away (storage full or blocked).
      putAway() {
        stop();
        if (!saved.owner) return true;
        if (!storeAway()) return false;
        empty();
        return true;
      },
      // For an account that has been deleted: its lists go from this device. Lists
      // belonging to any other account, or to nobody, are left alone.
      forget(goneUid) {
        if (uid === goneUid) stop();
        dropCopy(goneUid);
        if (saved.owner !== goneUid) return false;
        empty(true);
        return true;
      },
      // For an account that was deleted on another device: its lists stay here and belong
      // to nobody, so the next account to sign in keeps them, like any ranked signed out.
      disown(goneUid) {
        if (uid === goneUid) stop();
        if (saved.owner !== goneUid) return false;
        dropCopy(goneUid);
        saved = nobodys();
        edits = noEdits();
        persist();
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
  var plainText = (text2) => String(text2).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/0/g, "o").replace(/[1!|]/g, "i").replace(/3/g, "e").replace(/[4@]/g, "a").replace(/[5$]/g, "s").replace(/7/g, "t");
  function hasBlockedWord(text2) {
    const plain = plainText(text2);
    const letters = plain.replace(/[^a-z]/g, "");
    const words = plain.split(/[^a-z]+/);
    return ANYWHERE.some((w) => letters.includes(w)) || ALONE.some((w) => letters === w || words.includes(w) || words.includes(w + "s"));
  }
  var isTypedIn = (id) => !/^(0|-?[1-9]\d*)$/.test(String(id));
  function shownToOthers(title) {
    if (!title || !isTypedIn(title.id) || !hasBlockedWord(title.title || "")) return title;
    return { ...title, title: "Hidden title", year: "", genre: "", poster: null, rating: null };
  }
  function safePhoto(address) {
    if (typeof address !== "string" || !/^https:\/\//i.test(address)) return null;
    try {
      const { href, hostname } = new URL(address);
      return hostname === "googleusercontent.com" || hostname.endsWith(".googleusercontent.com") ? href : null;
    } catch {
      return null;
    }
  }
  function usernameProblem(name) {
    if (name.length < 3) return "Use at least 3 characters.";
    if (name.length > 20) return "Use 20 characters or fewer.";
    if (!USERNAME.test(name)) return "Use only lowercase letters, numbers and underscores.";
    if (RESERVED.has(name)) return "That username isn\u2019t available.";
    if (hasBlockedWord(name)) return "That username isn\u2019t allowed.";
    return null;
  }
  function displayNameProblem(name) {
    const text2 = String(name).trim();
    if (!text2) return "Enter a name.";
    if (text2.length > 50) return "Use 50 characters or fewer.";
    if (hasBlockedWord(text2)) return "That name isn\u2019t allowed.";
    return null;
  }
  var cleanUsername = (text2) => String(text2).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/^@/, "").replace(/[\s.-]+/g, "_").replace(/[^a-z0-9_]/g, "").slice(0, 20);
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
  var byId = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  function friendsOfFriends(connections, me, following, hidden = /* @__PURE__ */ new Set()) {
    const via = /* @__PURE__ */ new Map();
    connections.forEach(({ follower, followee }) => {
      if (followee === me || following.has(followee) || hidden.has(followee)) return;
      if (!via.has(followee)) via.set(followee, /* @__PURE__ */ new Set());
      via.get(followee).add(follower);
    });
    return [...via].map(([uid, who]) => ({ uid, via: [...who] })).sort((a, b) => b.via.length - a.via.length || byId(a.uid, b.uid));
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
    }).filter((s) => s.shared > 0).sort((a, b) => b.score - a.score || byId(a.uid, b.uid));
  }
  function followBack(followers, me, following, hidden = /* @__PURE__ */ new Set()) {
    return [...followers].filter(([uid]) => uid !== me && !following.has(uid) && !hidden.has(uid)).sort((a, b) => b[1] - a[1] || byId(a[0], b[0])).map(([uid]) => uid);
  }
  function similarFollows(connections, me, following, hidden = /* @__PURE__ */ new Set(), least = 2) {
    const via = /* @__PURE__ */ new Map();
    connections.forEach(({ follower, followee }) => {
      if (follower === me || following.has(follower) || hidden.has(follower)) return;
      if (!via.has(follower)) via.set(follower, /* @__PURE__ */ new Set());
      via.get(follower).add(followee);
    });
    return [...via].map(([uid, who]) => ({ uid, via: [...who] })).filter((s) => s.via.length >= least).sort((a, b) => b.via.length - a.via.length || byId(a.uid, b.uid));
  }
  var DAY = 24 * 60 * 60 * 1e3;
  function newcomers(cards, me, following, hidden = /* @__PURE__ */ new Set(), now = Date.now(), days = 30) {
    return cards.filter((c) => !c.isPrivate && c.joined && c.joined <= now && now - c.joined <= days * DAY && c.uid !== me && !following.has(c.uid) && !hidden.has(c.uid)).sort((a, b) => b.joined - a.joined || byId(a.uid, b.uid)).map((c) => c.uid);
  }
  var KEY2 = 15;
  var KEYS = 100;
  function searchWords(text2) {
    return Array.from(String(text2 || "")).map((c) => c.toLowerCase()).join("").replace(/ς/g, "\u03C3").normalize("NFKD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  }
  function nameKeys(displayName, username) {
    const keys = /* @__PURE__ */ new Set();
    [...searchWords(displayName), ...searchWords(username)].forEach((word) => {
      const letters = Array.from(word);
      for (let n = 2; n <= Math.min(letters.length, KEY2); n++) keys.add(letters.slice(0, n).join(""));
    });
    return [...keys].slice(0, KEYS);
  }
  function searchKey(text2) {
    const words = searchWords(text2).map((w) => Array.from(w)).filter((w) => w.length >= 2);
    if (!words.length) return null;
    return words.reduce((a, b) => b.length > a.length ? b : a).slice(0, KEY2).join("");
  }
  function matchesSearch(text2, card) {
    const typed = searchWords(text2);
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
  function cleanReview(text2) {
    return String(text2 || "").replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/[ \t]+$/, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  var reviewLength = (text2) => [...cleanReview(text2)].length;
  var SLURS = ["nigger", "nigga", "faggot", "kike", "wetback", "tranny", "trannie", "raghead"];
  function hasSlur(text2) {
    const words = plainText(text2).split(/[^a-z]+/).filter(Boolean);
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
  function reviewProblem(text2) {
    const n = reviewLength(text2);
    if (n === 0) return "Write something first.";
    if (n > REVIEW_LIMIT) return `Keep it to ${REVIEW_LIMIT} characters. This is ${n}.`;
    if (hasSlur(text2)) return "Reviews can\u2019t include slurs.";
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

  // src/core/feed.mjs
  var missing = (value) => value === null || value === void 0;
  var text = (value) => typeof value === "string" ? value : "";
  function readTitle(movie) {
    return shownToOthers({
      id: movie.id,
      title: text(movie.title),
      year: Number.isInteger(movie.year) ? String(movie.year) : text(movie.year),
      genre: text(movie.genre),
      poster: typeof movie.poster === "string" ? movie.poster : null,
      rating: typeof movie.rating === "number" ? movie.rating : null
    });
  }
  function readPost(post) {
    if (!post || typeof post.uid !== "string" || typeof post.type !== "string") return null;
    if (![post.displayName, post.photoURL, post.text].every((v) => missing(v) || typeof v === "string")) return null;
    if (![post.rank, post.count].every((v) => missing(v) || Number.isInteger(v))) return null;
    if (![post.isTV, post.spoilers].every((v) => missing(v) || typeof v === "boolean")) return null;
    const { movie } = post;
    if (!missing(movie) && !(typeof movie === "object" && (Number.isInteger(movie.id) || typeof movie.id === "string"))) return null;
    if (post.type === "ranked" ? missing(movie) || missing(post.rank) : post.type === "review" ? missing(movie) || !post.text : post.type === "milestone" ? missing(post.count) : !["joined", "top10"].includes(post.type)) return null;
    return { ...post, displayName: post.displayName ?? "Someone", photoURL: safePhoto(post.photoURL), movie: missing(movie) ? null : readTitle(movie) };
  }

  // src/others.mjs
  function firstLetter(name) {
    const text2 = String(name || "").trim();
    if (!text2) return "?";
    if (typeof Intl !== "undefined" && Intl.Segmenter) return [...new Intl.Segmenter().segment(text2)][0].segment;
    return Array.from(text2)[0];
  }
  var listForOthers = (list) => (Array.isArray(list) ? list : []).filter((m) => !!m && (typeof m.id === "number" || typeof m.id === "string") && typeof m.title === "string").map(shownToOthers);
  function readablePost(post, me) {
    const read = readPost(post);
    return read && post.uid === me && post.movie ? { ...read, movie: post.movie } : read;
  }
  function suggestionNote(s, now = Date.now()) {
    if (s.kind === "back") return "Follows you";
    if (s.kind === "fresh") {
      const day = (t) => new Date(t).setHours(0, 0, 0, 0);
      const days = Math.round((day(now) - day(s.joined)) / 864e5);
      return days < 1 ? "Joined today" : days === 1 ? "Joined yesterday" : `Joined ${days} days ago`;
    }
    if (s.kind === "taste") return `${s.shared} shared ${s.shared === 1 ? "favorite" : "favorites"}`;
    const n = [...s.names].sort((a, b) => a.localeCompare(b));
    if (!n.length) return "";
    const rest = `${n[0]} and ${n.length - 1} others`;
    if (s.kind === "alike") return n.length === 1 ? `Follows ${n[0]}` : n.length === 2 ? `Follows ${n[0]} and ${n[1]} too` : `Follows ${rest} you follow`;
    return n.length === 1 ? `Followed by ${n[0]}` : n.length === 2 ? `Followed by ${n[0]} and ${n[1]}` : `Followed by ${rest}`;
  }

  // src/social.mjs
  var IN = 30;
  var PAGE = 200;
  var SERVER = { source: "server" };
  var refused = (e) => e.code === "permission-denied";
  function createSocial({ db: db2, firebase: firebase2 }) {
    const now = () => firebase2.firestore.FieldValue.serverTimestamp();
    const users = db2.collection("users"), usernames = db2.collection("usernames"), follows = db2.collection("follows");
    const blocks = db2.collection("blocks"), activity = db2.collection("activity"), profiles = db2.collection("profiles");
    const cards = /* @__PURE__ */ new Map();
    const FRESH = 5 * 60 * 1e3;
    const commit = (work) => db2.runTransaction(async (tx) => {
      work(tx);
    });
    const keep = (snap) => {
      const card = snap.exists ? { uid: snap.id, ...snap.data() } : null;
      cards.set(snap.id, { card, at: Date.now() });
      return card;
    };
    async function getCards(uids, { fresh = false } = {}) {
      const want = [...new Set(uids)].filter((uid) => fresh || !cards.has(uid) || Date.now() - cards.get(uid).at > FRESH);
      await Promise.all(chunks(want, IN).map(async (part) => {
        const snap = await users.where(firebase2.firestore.FieldPath.documentId(), "in", part).get(SERVER);
        part.forEach((uid) => cards.set(uid, { card: null, at: Date.now() }));
        snap.docs.forEach(keep);
      }));
      return new Map(uids.map((uid) => [uid, (cards.get(uid) || {}).card]).filter(([, card]) => card));
    }
    async function claimUsername(user, name, { displayName, library, isPrivate }) {
      let created = false, written = null;
      await db2.runTransaction(async (tx) => {
        const cardRef = users.doc(user.uid), profileRef = profiles.doc(user.uid);
        const [taken, card2, profile] = [await tx.get(usernames.doc(name)), await tx.get(cardRef), await tx.get(profileRef)];
        if (taken.exists && taken.data().uid !== user.uid) throw Object.assign(new Error("taken"), { code: "taken" });
        created = !profile.exists;
        const old = card2.exists ? card2.data().username : null;
        const hidden = profile.exists ? !!profile.data().isPrivate : !!isPrivate;
        const shown = (displayName || card2.exists && card2.data().displayName || user.displayName || name).trim().slice(0, 50);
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
        const fields = {
          username: name,
          displayName: shown,
          nameLower: shown.toLowerCase(),
          nameKeys: nameKeys(shown, name),
          photoURL: user.photoURL || null,
          ...cardFields(profile.exists ? profile.data() : library || {}, hidden),
          createdAt: card2.exists && card2.data().createdAt ? card2.data().createdAt : now()
        };
        written = { uid: user.uid, ...fields };
        tx.set(cardRef, fields);
        if (old && old !== name) tx.delete(usernames.doc(old));
      });
      cards.delete(user.uid);
      const card = await getCards([user.uid]).then((m) => m.get(user.uid), () => null);
      return { card: card || written, created };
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
      const snap = await usernames.doc(name).get(SERVER);
      return !snap.exists || snap.data().uid === uid;
    }
    async function uidFor(name) {
      if (!USERNAME.test(name)) return null;
      const snap = await usernames.doc(name).get(SERVER);
      return snap.exists ? snap.data().uid : null;
    }
    async function setDisplayName(uid, name, username) {
      const shown = name.trim();
      await commit((tx) => tx.update(users.doc(uid), { displayName: shown, nameLower: shown.toLowerCase(), nameKeys: nameKeys(shown, username) }));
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
      const watch = (query, key, take) => query.onSnapshot({ includeMetadataChanges: true }, (snap) => {
        if (seen2[key] ? !snap.docChanges().length : snap.metadata.fromCache) return;
        take(snap);
        seen2[key] = true;
        tell();
      }, onError);
      const stops = [
        watch(follows.where("follower", "==", uid), "out", (s) => split(s, "followee", "following", "requested")),
        watch(follows.where("followee", "==", uid), "in", (s) => split(s, "follower", "followers", "requests")),
        watch(blocks.where("blocker", "==", uid), "blocks", (s) => {
          state.blocked = new Set(s.docs.map((d) => d.data().blocked));
        })
      ];
      return () => stops.forEach((stop) => stop());
    }
    async function follow(me, uid) {
      const card = (await getCards([uid], { fresh: true })).get(uid);
      const write = (status) => commit((tx) => tx.set(follows.doc(me + "_" + uid), { follower: me, followee: uid, status, createdAt: now() }));
      const first = card && card.isPrivate ? "pending" : "active";
      try {
        await write(first);
        return first;
      } catch (e) {
        if (!refused(e)) throw e;
        const second = first === "active" ? "pending" : "active";
        await write(second);
        return second;
      }
    }
    const unfollow = (me, uid) => commit((tx) => tx.delete(follows.doc(me + "_" + uid)));
    const removeFollower = (me, uid) => commit((tx) => tx.delete(follows.doc(uid + "_" + me)));
    const approve = (me, uid) => commit((tx) => tx.update(follows.doc(uid + "_" + me), { status: "active" }));
    async function approveAll(me, uids) {
      for (const part of chunks(uids, 400)) {
        const batch = db2.batch();
        part.forEach((uid) => batch.update(follows.doc(uid + "_" + me), { status: "active" }));
        await batch.commit();
      }
    }
    async function block(me, uid, connections) {
      await commit((tx) => {
        tx.set(blocks.doc(me + "_" + uid), { blocker: me, blocked: uid, createdAt: now() });
        if (connections.following.has(uid) || connections.requested.has(uid)) tx.delete(follows.doc(me + "_" + uid));
        if (connections.followers.has(uid) || connections.requests.has(uid)) tx.delete(follows.doc(uid + "_" + me));
      });
      try {
        const group = db2.collectionGroup("likes");
        const found = await Promise.all([group.where("owner", "==", me).where("liker", "==", uid).get(SERVER), group.where("liker", "==", me).where("owner", "==", uid).get(SERVER)]);
        for (const part of chunks(found.flatMap((s) => s.docs), 400)) {
          await commit((tx) => part.forEach((d) => tx.delete(d.ref)));
        }
      } catch (e) {
        console.error("Couldn't clear likes after blocking:", e);
      }
    }
    const unblock = (me, uid) => commit((tx) => tx.delete(blocks.doc(me + "_" + uid)));
    const report = (me, uid, reason, details, post) => commit((tx) => tx.set(db2.collection("reports").doc(), {
      reporter: me,
      reported: uid,
      reason,
      details: (details || "").slice(0, 500),
      createdAt: now(),
      ...post ? { post } : {}
    }));
    async function people(uid, side) {
      try {
        const snap = await follows.where(side, "==", uid).where("status", "==", "active").limit(PAGE).get(SERVER);
        const other = side === "followee" ? "follower" : "followee";
        return snap.docs.map((d) => d.data()[other]);
      } catch (e) {
        if (refused(e)) return null;
        throw e;
      }
    }
    async function feed(uids, limit = 30, me = null) {
      let problem = null, worked = false;
      const read = async (query) => {
        try {
          const snap = await query.orderBy("timestamp", "desc").limit(limit).get(SERVER);
          worked = true;
          return snap.docs.map((d) => {
            const post = readablePost(d.data(), me);
            return post && { ...post, _id: d.id };
          }).filter(Boolean);
        } catch (e) {
          console.error("Part of the feed couldn't load:", e);
          problem = problem || e;
          return [];
        }
      };
      const [known2, ...open2] = await Promise.all([
        getCards(uids),
        ...chunks(uids, IN).map((part) => read(activity.where("uid", "in", part).where("visibility", "==", "public")))
      ]);
      const closed = uids.filter((uid) => known2.get(uid) && known2.get(uid).isPrivate);
      const shut = await Promise.all(closed.map((uid) => read(activity.where("uid", "==", uid))));
      if (problem && !worked) throw problem;
      const time = (e) => e.timestamp && e.timestamp.toMillis ? e.timestamp.toMillis() : 0;
      const byId2 = new Map([...open2, ...shut].flat().map((e) => [e._id, e]));
      return [...byId2.values()].sort((a, b) => time(b) - time(a)).slice(0, limit);
    }
    const likesOn = (id) => activity.doc(id).collection("likes");
    const likedAt = (d) => {
      const t = d.data({ serverTimestamps: "estimate" }).createdAt;
      return t && t.toMillis ? t.toMillis() : 0;
    };
    async function likes(postIds) {
      const got = await Promise.all(postIds.map((id) => likesOn(id).get(SERVER).then(
        (s) => [id, s.docs.map((d) => ({ liker: d.id, at: likedAt(d) }))],
        (e) => {
          console.error("Likes couldn't load:", e);
          return null;
        }
      )));
      return new Map(got.filter(Boolean));
    }
    const like = (me, post) => commit((tx) => tx.set(likesOn(post._id).doc(me), { liker: me, owner: post.uid, createdAt: now() }));
    const unlike = (me, post) => commit((tx) => tx.delete(likesOn(post._id).doc(me)));
    async function likesOnMine(me, limit = 50) {
      const snap = await db2.collectionGroup("likes").where("owner", "==", me).orderBy("createdAt", "desc").limit(limit).get(SERVER);
      const postOf = (d) => d.ref.parent.parent.id;
      const ids = [...new Set(snap.docs.map(postOf))];
      const posts = new Map(await Promise.all(ids.map((id) => activity.doc(id).get(SERVER).then(
        (s) => [id, s.exists ? { ...s.data(), _id: id } : null],
        (e) => {
          if (refused(e)) return [id, null];
          throw e;
        }
      ))));
      return snap.docs.map((d) => ({ liker: d.data().liker, post: posts.get(postOf(d)), at: likedAt(d) })).filter((l) => l.post);
    }
    const withTime = (d) => {
      const data = d.data({ serverTimestamps: "estimate" });
      return { ...data, _id: d.id, at: data.timestamp && data.timestamp.toMillis ? data.timestamp.toMillis() : 0 };
    };
    async function reviewsOf(titleId, isTV, me, following = []) {
      const of = activity.where("type", "==", "review").where("movie.id", "==", titleId).where("isTV", "==", !!isTV);
      const ask = (q) => q.get(SERVER).then((s) => s.docs.map(withTime).map((r) => readablePost(r, me)).filter(Boolean));
      const askOf = (uid) => ask(of.where("uid", "==", uid)).catch((e) => {
        if (refused(e)) return [];
        throw e;
      });
      const known2 = following.length ? await getCards(following) : /* @__PURE__ */ new Map();
      const closed = following.filter((uid) => known2.get(uid) && known2.get(uid).isPrivate);
      const parts = await Promise.all([ask(of.where("visibility", "==", "public").limit(100)), ...me ? [ask(of.where("uid", "==", me))] : [], ...closed.map(askOf)]);
      return parts.flat();
    }
    async function saveReview(me, { movie, isTV, rank, text: text2, spoilers, isPrivate, identity }, had) {
      const ref = activity.doc(reviewId(me, movie.id, isTV));
      const who = { displayName: identity.displayName, photoURL: identity.photoURL || null };
      const at = Number.isInteger(rank) ? rank : null;
      if (had) return commit((tx) => tx.update(ref, { text: text2, spoilers: !!spoilers, rank: at, editedAt: now(), ...who }));
      return commit((tx) => tx.set(ref, {
        uid: me,
        ...who,
        timestamp: now(),
        type: "review",
        movie: { id: movie.id, title: movie.title, poster: movie.poster || null },
        rank: at,
        count: null,
        isTV: !!isTV,
        visibility: isPrivate ? "followers" : "public",
        text: text2,
        spoilers: !!spoilers
      }));
    }
    async function moveReviewRanks(me, { movies, tvShows }) {
      const snap = await activity.where("uid", "==", me).where("type", "==", "review").get(SERVER);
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
    async function diary(uid, me, limit = 500) {
      const snap = await diaryOf(uid).orderBy("day", "desc").limit(limit).get(SERVER);
      const shown = (e) => uid === me ? e : { ...e, ...shownToOthers({ id: e.titleId, title: e.title, year: e.year, poster: e.poster }) };
      return snap.docs.map(asEntry).filter((e) => typeof e.title === "string" && typeof e.day === "string").map(shown);
    }
    async function watchesOfTitle(me, titleId, isTV) {
      const snap = await diaryOf(me).where("titleId", "==", titleId).where("isTV", "==", !!isTV).get(SERVER);
      return snap.docs.map(asEntry);
    }
    async function logWatch(me, { movie, isTV, day, rewatch }) {
      const ref = diaryOf(me).doc();
      await commit((tx) => tx.set(ref, { titleId: movie.id, isTV: !!isTV, title: movie.title || "", poster: movie.poster || null, year: String(movie.year || ""), day, rewatch: !!rewatch, at: now() }));
      return ref.id;
    }
    const changeWatch = (me, id, { day, rewatch }) => commit((tx) => tx.update(diaryOf(me).doc(id), { day, rewatch: !!rewatch }));
    const deleteWatch = (me, id) => commit((tx) => tx.delete(diaryOf(me).doc(id)));
    async function deleteReview(review) {
      const ref = activity.doc(review._id);
      const liked = await ref.collection("likes").get(SERVER);
      for (const part of chunks([...liked.docs.map((d) => d.ref), ref], 400)) await commit((tx) => part.forEach((doc) => tx.delete(doc)));
    }
    async function matchPostsToPrivacy(uid, isPrivate) {
      const wrong = isPrivate ? "public" : "followers";
      for (; ; ) {
        const snap = await activity.where("uid", "==", uid).where("visibility", "==", wrong).limit(200).get(SERVER);
        if (snap.empty) return;
        const batch = db2.batch();
        snap.docs.forEach((d) => batch.update(d.ref, { visibility: isPrivate ? "followers" : "public" }));
        await batch.commit();
      }
    }
    async function search(text2, limit = 12) {
      const q = text2.trim().toLowerCase().replace(/^@/, "");
      if (q.length < 2) return [];
      const starts = (field) => users.where(field, ">=", q).where(field, "<", q + "\uF8FF").limit(limit).get(SERVER);
      const key = searchKey(q);
      const byWord = key ? users.where("nameKeys", "array-contains", key).limit(limit * 3).get(SERVER).catch((e) => {
        console.error("Name search failed:", e);
        return { docs: [] };
      }) : { docs: [] };
      const [byUsername, byName2, byKeys] = await Promise.all([starts("username"), starts("nameLower"), byWord]);
      const found = /* @__PURE__ */ new Map();
      [...byUsername.docs, ...byName2.docs, ...byKeys.docs].forEach((d) => found.set(d.id, keep(d)));
      const rank = (c) => (c.username || "").startsWith(q) ? 0 : (c.nameLower || "").startsWith(q) ? 1 : 2;
      return [...found.values()].filter((c) => rank(c) < 2 || matchesSearch(q, c)).sort((a, b) => rank(a) - rank(b) || a.displayName.localeCompare(b.displayName)).slice(0, limit);
    }
    function suggestFollowBack(me, connections, hidden = /* @__PURE__ */ new Set()) {
      const known2 = /* @__PURE__ */ new Set([...connections.following.keys(), ...connections.requested.keys()]);
      return followBack(connections.followers, me, known2, /* @__PURE__ */ new Set([...hidden, ...connections.blocked])).map((uid) => ({ uid }));
    }
    async function suggestAlike(me, connections, limit = 12) {
      const mine = [...connections.following.keys()].slice(0, 15);
      const lists = await Promise.all(mine.map(async (uid) => (await people(uid, "followee").catch(() => null) || []).map((follower) => ({ follower, followee: uid }))));
      const known2 = /* @__PURE__ */ new Set([...connections.following.keys(), ...connections.requested.keys()]);
      const found = similarFollows(lists.flat(), me, known2, connections.blocked);
      const info = await getCards(found.slice(0, limit * 2).map((s) => s.uid));
      return found.filter((s) => info.get(s.uid) && !info.get(s.uid).isPrivate).slice(0, limit);
    }
    async function suggestFriends(me, connections, limit = 12) {
      const friends = [...connections.following.keys()].slice(0, 15);
      const lists = await Promise.all(friends.map(async (uid) => (await people(uid, "follower").catch(() => null) || []).map((followee) => ({ follower: uid, followee }))));
      const known2 = /* @__PURE__ */ new Set([...connections.following.keys(), ...connections.requested.keys()]);
      const found = friendsOfFriends(lists.flat(), me, known2, connections.blocked);
      const info = await getCards(found.slice(0, limit * 2).map((s) => s.uid));
      return found.filter((s) => info.get(s.uid) && !info.get(s.uid).isPrivate).slice(0, limit);
    }
    async function suggestTaste(me, library, connections, limit = 12) {
      const mine = topIds(library);
      if (mine.length < 3) return [];
      const snap = await users.where("isPrivate", "==", false).where("top", "array-contains-any", mine.slice(0, IN)).limit(60).get(SERVER);
      const known2 = /* @__PURE__ */ new Set([...connections.following.keys(), ...connections.requested.keys()]);
      return similarTaste(mine, snap.docs.map(keep), me, known2, connections.blocked).slice(0, limit);
    }
    async function suggestNew(me, connections, limit = 12) {
      const snap = await users.orderBy("createdAt", "desc").limit(60).get(SERVER);
      const joined = snap.docs.map(keep).map((c) => ({ ...c, joined: c.createdAt && c.createdAt.toMillis ? c.createdAt.toMillis() : 0 }));
      const when = new Map(joined.map((c) => [c.uid, c.joined]));
      const known2 = /* @__PURE__ */ new Set([...connections.following.keys(), ...connections.requested.keys()]);
      return newcomers(joined, me, known2, connections.blocked).slice(0, limit).map((uid) => ({ uid, joined: when.get(uid) }));
    }
    async function visibleProfiles(uids, { raw = false } = {}) {
      const got = await Promise.all(uids.map((uid) => profiles.doc(uid).get(SERVER).then((s) => s.exists ? { uid, ...s.data() } : null, (e) => {
        if (refused(e)) return null;
        throw e;
      })));
      return got.filter(Boolean).map((p) => raw ? p : { ...p, movies: listForOthers(p.movies), tvShows: listForOthers(p.tvShows) });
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
  var plural = (count, word) => count + " " + word + (count === 1 ? "" : "s");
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
    if (r) trophies.push({ emoji: "\u{1F3AC}", name: "Film Buff", winner: r.winner, detail: plural(r.val, "movie") });
    r = maxBy(function(p) {
      return p.tvShowCount || 0;
    }, 1);
    if (r) trophies.push({ emoji: "\u{1F4FA}", name: "Binge King", winner: r.winner, detail: plural(r.val, "TV show") });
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
    if (r) trophies.push({ emoji: "\u{1F579}\uFE0F", name: "\u201980s/\u201990s Kid", winner: r.winner, detail: Math.round(r.val) + "% \u201980s/\u201990s" });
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
    if (r && r.val > -Infinity) trophies.push({ emoji: "\u{1F3AF}", name: "Mainstream Maven", winner: r.winner, detail: r.val.toFixed(1) + " average on TMDB" });
    r = minBy(function(p) {
      var movies = (p.movies || []).slice(0, 10).filter(function(m) {
        return m.rating;
      });
      if (movies.length < 5) return null;
      return movies.reduce(function(sum, m) {
        return sum + m.rating;
      }, 0) / movies.length;
    }, 10);
    if (r) trophies.push({ emoji: "\u{1F50D}", name: "Hidden Gem Hunter", winner: r.winner, detail: r.val.toFixed(1) + " average on TMDB" });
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
    if (r) trophies.push({ emoji: "\u{1F4C5}", name: "Time Traveler", winner: r.winner, detail: r.val + "-year span" });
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
    if (crowdBest) trophies.push({ emoji: "\u{1F411}", name: "Crowd Pleaser", winner: crowdBest, detail: Math.round(crowdBestAvg) + "% average match" });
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
    if (loneBest) trophies.push({ emoji: "\u{1F43A}", name: "Lone Wolf", winner: loneBest, detail: Math.round(loneBestAvg) + "% average match" });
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
    "Film Buff": "Most movies ranked among the people you follow",
    "Binge King": "Most TV shows ranked among the people you follow",
    "Completionist": "Most movies and shows ranked in total",
    "Horror Fanatic": "Highest share of horror movies",
    "Comedy King": "Highest share of comedies",
    "Action Hero": "Highest share of action movies",
    "Sci-Fi Nerd": "Highest share of sci-fi movies",
    "Hopeless Romantic": "Highest share of romance movies",
    "Drama Lover": "Highest share of dramas",
    "Old Soul": "Highest share of movies from before 1980",
    "\u201980s/\u201990s Kid": "Highest share of movies from the 1980s and 1990s",
    "Modern Critic": "Highest share of movies from 2020 or later",
    "Mainstream Maven": "Highest average TMDB rating in their top 10 movies",
    "Hidden Gem Hunter": "Lowest average TMDB rating in their top 10 movies",
    "Globe Trotter": "Movies from the most genres",
    "Time Traveler": "Most years between their oldest and newest ranked movies",
    "Hottest Take": "Their #1 movie is ranked lowest by everyone else",
    "Crowd Pleaser": "Highest average match with everyone else here",
    "Lone Wolf": "Lowest average match with everyone else here",
    "The Contrarian": "Biggest gap between their place for a movie and everyone else\u2019s",
    "Taste Twins": "The two people with the highest match"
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
      { min: 1970, max: 1979, l: "\u201970s Rebel", e: "\u270C\uFE0F", era: "the 1970s" },
      { min: 1980, max: 1989, l: "\u201980s Kid", e: "\u{1F4FC}", era: "the 1980s" },
      { min: 1990, max: 1999, l: "\u201990s Kid", e: "\u{1F4C0}", era: "the 1990s" },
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
        if (pct >= 0.3) push(uid, g.l, g.e, pct, Math.round(pct * 100) + "% of their ranked TV shows are " + g.g);
      });
      DECADE_DEFS.forEach(function(d) {
        var pct = pctDecade(mv, d.min, d.max);
        if (pct >= 0.3) push(uid, d.l, d.e, pct, Math.round(pct * 100) + "% of their movies are from " + d.era);
      });
      var avg = top10Avg(mv);
      if (avg !== null) {
        push(uid, "Tastemaker", "\u{1F3C5}", avg, "Top 10 averages " + avg.toFixed(1) + " on TMDB");
        push(uid, "Hidden Gem Hunter", "\u{1F50D}", 10 - avg, "Top 10 averages " + avg.toFixed(1) + " on TMDB");
        var top5rated = mv.slice(0, 5).filter(function(m) {
          return m.rating;
        });
        if (top5rated.length >= 3) {
          var minR = Math.min.apply(null, top5rated.map(function(m) {
            return m.rating;
          }));
          push(uid, "All Killer", "\u{1F4BB}", minR, "Nothing in their top 5 is rated below " + minR.toFixed(1) + " on TMDB");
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
        if (dg >= 6) push(uid, "Genre Omnivore", "\u{1F30D}", dg, "Movies from " + dg + " different genres");
      }
      if (mv.length >= 10) {
        var dg2 = distinctGenreCount(mv);
        if (dg2 <= 2) push(uid, "Specialist", "\u{1F52C}", 10 - dg2, "Sticks to " + plural(dg2, "genre"));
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
        if (t5d.length >= 4 && uniqueD.length === 1) push(uid, "Decade Loyalist", "\u{1F4C6}", 1, "Top 5 movies are all from the " + t5d[0] + "s");
        if (t5g.length >= 5 && uniqueG.length >= 5) push(uid, "Wild Card", "\u{1F0CF}", 1, "Top 5 movies are from 5 different genres");
        if (t5l.length >= 5 && uniqueL.length === 1) push(uid, "Letter Locked", "\u{1F4DD}", 1, "Top 5 all start with \u201C" + t5l[0] + "\u201D");
        if (t5l.length >= 5 && uniqueL.length >= 5) push(uid, "Alphabet Soup", "\u{1F524}", 1, "Top 5 start with 5 different letters");
      }
      if (mv.length >= 5) {
        var atl = avgTitleLen(mv);
        if (atl !== null) {
          push(uid, "Long Titles", "\u{1F4D6}", atl, "Average title in their top 10 is " + Math.round(atl) + " characters");
          push(uid, "Short & Sweet", "\u26A1", -atl, "Average title in their top 10 is " + Math.round(atl) + " characters");
        }
      }
      if (total >= 100) push(uid, "Century Club", "\u{1F4DA}", total, total + " titles ranked");
      if (total >= 50) push(uid, "Half Century", "\u{1F4CA}", total, total + " titles ranked");
      if (total >= 25) push(uid, "Quarter Club", "\u{1F396}\uFE0F", total, total + " titles ranked");
      if (total >= 10) push(uid, "Starter Pack", "\u{1F516}", total, total + " titles ranked");
      if (total >= 5) push(uid, "Rising Ranker", "\u{1F4DD}", total, total + " titles ranked");
      if (total === 0) push(uid, "Fresh Face", "\u{1F331}", 0, "Nothing ranked yet");
      if (mv.length >= 10 && tv.length === 0) push(uid, "Pure Cinephile", "\u{1F3AC}", mv.length, mv.length + " movies, no shows");
      if (tv.length >= 10 && mv.length === 0) push(uid, "TV Evangelist", "\u{1F4FA}", tv.length, tv.length + " shows, no movies");
      if (mv.length >= 5 && tv.length >= 5) push(uid, "Dual Threat", "\u2694\uFE0F", Math.min(mv.length, tv.length), mv.length + " movies and " + tv.length + " shows ranked");
      if (total >= 15 && tv.length > 0 && mv.length / tv.length >= 3) push(uid, "Film First", "\u{1F535}", mv.length / tv.length, mv.length + " movies and " + plural(tv.length, "show") + " ranked");
      if (total >= 15 && mv.length > 0 && tv.length / mv.length >= 3) push(uid, "TV First", "\u{1F7E3}", tv.length / mv.length, tv.length + " shows and " + plural(mv.length, "movie") + " ranked");
      var wc = p.watchlistCount || 0;
      var twc = p.tvWatchlistCount || 0;
      if (wc > 0) push(uid, "Watchlist Hoarder", "\u{1F4CB}", wc, plural(wc, "movie") + " on their watchlist");
      if (twc > 0) push(uid, "Queue Master", "\u{1F4BC}", twc, plural(twc, "TV show") + " on their watchlist");
      if (total >= 5) {
        var compR = total / (total + wc + twc + 1);
        push(uid, "Completionist", "\u{1F3C1}", compR, total + " titles ranked, " + (wc + twc) + " on their watchlist");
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
        push(p.uid, "The Archaeologist", "\u{1F3FA}", 1e4 - mn, "Has the oldest ranked movie among the people you follow (" + mn + ")");
      if (mx === globalMaxYr && globalMaxYr > -Infinity)
        push(p.uid, "The Futurist", "\u{1F6F8}", mx, "Has the newest ranked movie among the people you follow (" + mx + ")");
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
      push(p.uid, "Crowd Pleaser", "\u{1F411}", avg, Math.round(avg) + "% average match");
      push(p.uid, "Lone Wolf", "\u{1F43A}", 100 - avg, Math.round(avg) + "% average match");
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
        push(p.uid, "Hottest Take", "\u{1F336}\uFE0F", avgR, "Their #1, \u201C" + p.movies[0].title + "\u201D, is ranked lower by others");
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
      if (bestMov) push(p.uid, "The Contrarian", "\u{1F4CF}", bestGap, "Ranks \u201C" + bestMov.title + "\u201D very differently from everyone else");
    });
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 3) return;
      var id1 = p.movies[0].id;
      var shared = allProfiles.some(function(o) {
        return o.uid !== p.uid && (o.movies || []).slice(0, 5).some(function(m) {
          return m.id === id1;
        });
      });
      if (!shared) push(p.uid, "#1 Defender", "\u{1F6E1}\uFE0F", 1, "\u201C" + p.movies[0].title + "\u201D is in nobody else\u2019s top 5");
    });
    allProfiles.forEach(function(p) {
      if (!p.movies || p.movies.length < 3) return;
      var id1 = p.movies[0].id;
      var cnt = allProfiles.filter(function(o) {
        return o.uid !== p.uid && (o.movies || []).slice(0, 10).some(function(m) {
          return m.id === id1;
        });
      }).length;
      if (cnt >= 1) push(p.uid, "Consensus Pick", "\u{1F91D}", cnt, "\u201C" + p.movies[0].title + "\u201D is in " + plural(cnt, "other top 10") + " among the people you follow");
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
      "\u201970s Rebel",
      "\u201980s Kid",
      "\u201990s Kid",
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
      } else if (top && parseInt(top.year) > 0) {
        var dec = Math.floor(parseInt(top.year) / 10) * 10;
        assigned[p.uid] = { emoji: "\u{1F4C5}", label: "Rooted in the " + dec + "s", tooltip: "Top pick from " + top.year };
      } else {
        assigned[p.uid] = { emoji: "\u{1F3AB}", label: "Getting Started", tooltip: "Building their list" };
      }
    });
    var result = /* @__PURE__ */ new Map();
    allProfiles.forEach(function(p) {
      result.set(p.uid, assigned[p.uid] || { emoji: "\u{1F331}", label: "Fresh Face", tooltip: "Nothing ranked yet" });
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
      let gone2 = false;
      try {
        gone2 = await steps.isErased();
      } catch {
      }
      if (!gone2) {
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
    const text2 = String(typed).trim().replace(/^@/, "");
    return username ? text2.toLowerCase() === username : text2 === "DELETE";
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
      const text2 = bits.map((b) => b ? 1 : 0).join("");
      for (let i = 0; i + 11 <= n; i++) {
        const s = text2.slice(i, i + 11);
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
  function qr(text2) {
    const bytes = [...new TextEncoder().encode(text2)];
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
    const tv = !!post.isTV, title = post.movie && shownToOthers(post.movie).title;
    if (post.type === "ranked" && title && Number.isInteger(post.rank)) return `your #${post.rank} ranking of ${title}`;
    if (post.type === "review" && title) return `your review of ${title}`;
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
  function seenBefore(entries, titleId, isTV) {
    return entries.some((e) => String(e.titleId) === String(titleId) && !!e.isTV === !!isTV);
  }

  // src/social-ui.jsx
  var { useState, useEffect: useEffect2, useRef: useRef2, useMemo, useCallback } = React;
  var EMPTY = { following: /* @__PURE__ */ new Map(), requested: /* @__PURE__ */ new Map(), followers: /* @__PURE__ */ new Map(), requests: /* @__PURE__ */ new Map(), blocked: /* @__PURE__ */ new Set(), ready: false };
  var SITE2 = "https://movirank.com";
  var profileLink = (card) => SITE2 + "/u/" + card.username;
  function useSocial(social2, user, online) {
    const uid = user ? user.uid : null;
    const [card, setCard] = useState(void 0);
    const [connections, setConnections] = useState(EMPTY);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const current = useRef2(uid);
    current.current = uid;
    const reloadCard = useCallback(async () => {
      if (!social2 || !uid) return;
      try {
        const got = (await social2.getCards([uid], { fresh: true })).get(uid) || null;
        if (current.current === uid) setCard(got);
      } catch (e) {
        console.error("The card couldn't be read again:", e);
      }
    }, [social2, uid]);
    useEffect2(() => {
      setCard(void 0);
      setConnections(EMPTY);
    }, [social2, uid]);
    useEffect2(() => {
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
    }, [social2, uid, attempt]);
    const retry = useCallback(() => setAttempt((n) => n + 1), []);
    useEffect2(() => {
      if (failed && online) retry();
    }, [online]);
    useEffect2(() => {
      if (!failed) return;
      window.addEventListener("online", retry);
      return () => window.removeEventListener("online", retry);
    }, [failed]);
    const mine = card && card.uid !== uid ? void 0 : card;
    return { uid, card: mine, connections, failed: failed && (mine === void 0 || !connections.ready), retry, setCard, reloadCard };
  }
  function Avatar({ person, size = 40, className = "person-avatar", letterClass = "person-avatar person-avatar-ph" }) {
    const photo = person ? safePhoto(person.photoURL) : null;
    const [failed, setFailed] = useState(null);
    const style = size ? { width: size, height: size } : null;
    return photo && failed !== photo ? /* @__PURE__ */ React.createElement("img", { src: photo, alt: "", className, style, referrerPolicy: "no-referrer", onError: () => setFailed(photo) }) : /* @__PURE__ */ React.createElement("div", { className: letterClass, style: size ? { ...style, fontSize: size * 0.42 } : null, "aria-hidden": "true" }, firstLetter(person && person.displayName));
  }
  function Dialog({ label, onClose, overlay = "import-overlay", className = "import-modal social-modal", children }) {
    const dialog = useDialog(true, onClose, label);
    return /* @__PURE__ */ React.createElement("div", { className: overlay, ...dialog.backdrop }, /* @__PURE__ */ React.createElement("div", { className, ...dialog.box }, children));
  }
  function Modal({ title, onClose, children, closeLabel = "Close" }) {
    return /* @__PURE__ */ React.createElement(Dialog, { label: title, onClose }, /* @__PURE__ */ React.createElement("h3", null, title), children, onClose && /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: onClose }, closeLabel)));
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
      if (!uid) return onSignIn(`Sign in to follow ${person.displayName}.`);
      if (needUsername()) return;
      if (state === "following" && person.isPrivate && !window.confirm(`Unfollow ${person.displayName}? You\u2019d need to ask again to see their rankings.`)) return;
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
    const open2 = () => ctx.onViewProfile(person.uid);
    return /* @__PURE__ */ React.createElement("div", { className: "person-row", role: "button", tabIndex: 0, onClick: open2, onKeyDown: (e) => {
      if (e.key === "Enter" && e.target === e.currentTarget) open2();
    } }, /* @__PURE__ */ React.createElement(Avatar, { person }), /* @__PURE__ */ React.createElement("div", { className: "person-info" }, /* @__PURE__ */ React.createElement("div", { className: "person-name" }, person.displayName, person.isPrivate && /* @__PURE__ */ React.createElement("span", { role: "img", "aria-label": "Private account", title: "Private account" }, " \u{1F512}")), /* @__PURE__ */ React.createElement("div", { className: "person-username" }, person.username ? "@" + person.username : "No username yet", note ? ` \xB7 ${note}` : ""), badge && /* @__PURE__ */ React.createElement(BadgeChip, { badge, name: person.uid === ctx.uid ? null : person.displayName })), score != null && /* @__PURE__ */ React.createElement(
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
    return `How alike ${name ? `your rankings and ${name}\u2019s` : "your rankings"} are. It looks at the movies and shows you\u2019ve both ranked: mostly whether you put them in similar places, and partly how many you have in common.`;
  }
  function MatchChip({ score, name, className, tipSide, children }) {
    const [open2, setOpen] = useState(false);
    const close = () => setOpen(false);
    const text2 = matchExplanation(name);
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        className: className + " has-tip",
        "aria-label": `${score}% match. ${text2}`,
        onClick: (e) => {
          e.stopPropagation();
          setOpen(true);
        },
        onKeyDown: (e) => e.stopPropagation()
      },
      children,
      /* @__PURE__ */ React.createElement("span", { className: "personal-badge-tip" + (tipSide === "right" ? " tip-right" : ""), role: "tooltip" }, text2)
    ), open2 && /* @__PURE__ */ React.createElement(Dialog, { label: `${score}% match`, onClose: close, overlay: "badge-modal-backdrop", className: "badge-modal" }, /* @__PURE__ */ React.createElement("button", { className: "badge-modal-close", "aria-label": "Close", onClick: close }, "\xD7"), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-emoji" }, score, "%"), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-label" }, "Match", name ? ` with ${name}` : ""), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-tooltip" }, text2), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-who", style: { marginTop: 12, marginBottom: 0 } }, "100% would be the same titles in the same order."), /* @__PURE__ */ React.createElement("button", { className: "badge-modal-action", onClick: close, autoFocus: true }, "Got it")));
  }
  function BadgeChip({ badge, name }) {
    const [open2, setOpen] = useState(false);
    const close = () => setOpen(false);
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
    ), open2 && /* @__PURE__ */ React.createElement(Dialog, { label: badge.label, onClose: close, overlay: "badge-modal-backdrop", className: "badge-modal" }, /* @__PURE__ */ React.createElement("button", { className: "badge-modal-close", "aria-label": "Close", onClick: close }, "\xD7"), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-emoji", "aria-hidden": "true" }, badge.emoji), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-label" }, badge.label), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-who" }, name ? `${name}\u2019s award` : "Your award", " among the people you follow"), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-tooltip" }, badge.tooltip), /* @__PURE__ */ React.createElement("button", { className: "badge-modal-action", onClick: close, autoFocus: true }, "Got it")));
  }
  function usePeople(ctx, uids) {
    const key = uids ? uids.join() : null;
    const [people, setPeople] = useState(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect2(() => {
      if (key === null) return;
      let on = true;
      setFailed(false);
      ctx.social.getCards(uids).then(
        (m) => {
          if (on) setPeople(uids.map((u) => m.get(u)).filter(Boolean));
        },
        (e) => {
          console.error("People couldn't load:", e);
          if (on) setFailed(true);
        }
      );
      return () => {
        on = false;
      };
    }, [key, attempt]);
    return { people, failed, retry: () => setAttempt((n) => n + 1) };
  }
  var byName = (a, b) => a.displayName.localeCompare(b.displayName) || (a.uid < b.uid ? -1 : 1);
  var Loading = () => /* @__PURE__ */ React.createElement("div", { className: "social-loading" }, /* @__PURE__ */ React.createElement("div", { className: "spinner" }));
  var Empty = ({ children }) => /* @__PURE__ */ React.createElement("div", { className: "community-empty" }, children);
  var Failed = ({ what, onRetry }) => /* @__PURE__ */ React.createElement("div", { className: "community-empty", role: "status" }, /* @__PURE__ */ React.createElement("p", null, "Couldn\u2019t load ", what, ". Check your connection and try again."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: onRetry }, "Try again"));
  function PeopleModal({ title, uids, ctx, onClose, sorted }) {
    const { people, failed, retry } = usePeople(ctx, uids);
    return /* @__PURE__ */ React.createElement(Modal, { title, onClose }, failed ? /* @__PURE__ */ React.createElement(Failed, { what: "these people", onRetry: retry }) : !people ? /* @__PURE__ */ React.createElement(Loading, null) : people.length === 0 ? /* @__PURE__ */ React.createElement("p", null, "Nobody yet.") : /* @__PURE__ */ React.createElement("div", { className: "person-list" }, (sorted ? [...people].sort(byName) : people).map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx: { ...ctx, onViewProfile: (u) => {
      onClose();
      ctx.onViewProfile(u);
    } } }))));
  }
  function UsernameField({ value, onChange, social: social2, uid, current, onState }) {
    const [state, setState] = useState({ text: "", ok: false });
    useEffect2(() => {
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
          if (on) set({ text: "Couldn\u2019t check. Try again in a moment.", ok: false });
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
    )), /* @__PURE__ */ React.createElement("small", { id: "username-state", role: "status", className: state.ok ? "ok" : "" }, state.text || "Use 3 to 20 letters, numbers or underscores."));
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
    useEffect2(() => {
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
        setError(e.code === "taken" ? "Someone just took that username. Try another." : "Couldn\u2019t save. Check your connection and try again.");
        setBusy(false);
      }
    }
    return /* @__PURE__ */ React.createElement(Modal, { title: "Pick a username", onClose: busy ? null : onLater, closeLabel: "Later" }, /* @__PURE__ */ React.createElement("p", null, reason || "It\u2019s how friends find and follow you. You can change it later."), /* @__PURE__ */ React.createElement(UsernameField, { value: name, onChange: setName, social: social2, uid: user.uid, onState: setOk }), /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Name"), /* @__PURE__ */ React.createElement("input", { className: "auth-input", value: shown, maxLength: 50, onChange: (e) => setShown(e.target.value) })), /* @__PURE__ */ React.createElement("fieldset", { className: "social-choice" }, /* @__PURE__ */ React.createElement("legend", null, "Who can see your rankings?"), /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("input", { type: "radio", name: "privacy", checked: !hidden, onChange: () => setChoice(false) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, "Everyone"), /* @__PURE__ */ React.createElement("small", null, "Anyone can follow you and see your lists and activity."))), /* @__PURE__ */ React.createElement("label", null, /* @__PURE__ */ React.createElement("input", { type: "radio", name: "privacy", checked: hidden, onChange: () => setChoice(true) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, "Followers you approve"), /* @__PURE__ */ React.createElement("small", null, "Only they see your lists and activity."))), /* @__PURE__ */ React.createElement("small", null, "Your name and photo are always visible. You can change this later.")), /* @__PURE__ */ React.createElement("p", null, /* @__PURE__ */ React.createElement("small", null, "Others see your name, username and photo. By saving you agree to ", /* @__PURE__ */ React.createElement("a", { href: "/support#rules", target: "_blank", rel: "noopener noreferrer" }, "Movirank\u2019s rules"), ": no harassment, hateful or sexual content, or pretending to be someone else. Accounts that break them are removed.")), error && /* @__PURE__ */ React.createElement("div", { className: "auth-error", role: "alert" }, error), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary social-wide", disabled: !ok || busy, onClick: save }, busy ? "Saving\u2026" : "Save"));
  }
  function AccountModal({ ctx, user, card, isPrivate, canTogglePrivate, onTogglePrivate, onInvite, onBackups, onDelete, onAddMethod, onClose, onToast, onCard }) {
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
        setError(e.code === "taken" ? "Someone just took that username. Try another." : "Couldn\u2019t save. Check your connection and try again.");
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
    return /* @__PURE__ */ React.createElement(Modal, { title: "Account", onClose }, /* @__PURE__ */ React.createElement(UsernameField, { value: name, onChange: setName, social: social2, uid: user.uid, current: card.username, onState: setOk }), /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Name"), /* @__PURE__ */ React.createElement("input", { className: "auth-input", value: shown, maxLength: 50, onChange: (e) => setShown(e.target.value) })), error && /* @__PURE__ */ React.createElement("div", { className: "auth-error", role: "alert" }, error), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary social-wide", disabled: !changed || !ok || busy, onClick: save }, busy ? "Saving\u2026" : "Save"), /* @__PURE__ */ React.createElement("label", { className: "social-switch" }, /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, "Private account"), /* @__PURE__ */ React.createElement("small", null, isPrivate ? "Only followers you approve see your lists and activity." : "Anyone can follow you and see your lists and activity.")), /* @__PURE__ */ React.createElement("input", { type: "checkbox", role: "switch", checked: isPrivate, disabled: !canTogglePrivate, onChange: onTogglePrivate })), /* @__PURE__ */ React.createElement("div", { className: "social-links" }, /* @__PURE__ */ React.createElement("button", { onClick: onInvite }, "Invite friends"), !methods.includes("apple.com") && /* @__PURE__ */ React.createElement("button", { onClick: () => add("apple") }, "Add Sign in with Apple"), !methods.includes("google.com") && /* @__PURE__ */ React.createElement("button", { onClick: () => add("google") }, "Add Google sign-in"), /* @__PURE__ */ React.createElement("button", { onClick: () => setView("blocked") }, "Blocked people", ctx.connections.blocked.size ? ` (${ctx.connections.blocked.size})` : ""), /* @__PURE__ */ React.createElement("button", { onClick: onBackups }, "Backups"), /* @__PURE__ */ React.createElement("button", { className: "social-danger", onClick: onDelete }, "Delete account")));
  }
  function BlockedModal({ ctx, onClose }) {
    const { people, failed, retry } = usePeople(ctx, [...ctx.connections.blocked].sort());
    return /* @__PURE__ */ React.createElement(Modal, { title: "Blocked people", onClose, closeLabel: "Back" }, /* @__PURE__ */ React.createElement("p", null, "They can\u2019t follow you or see your rankings while signed in, and aren\u2019t told."), failed ? /* @__PURE__ */ React.createElement(Failed, { what: "these people", onRetry: retry }) : !people ? /* @__PURE__ */ React.createElement(Loading, null) : people.length === 0 ? /* @__PURE__ */ React.createElement("p", null, "You haven\u2019t blocked anyone.") : /* @__PURE__ */ React.createElement("div", { className: "person-list" }, [...people].sort(byName).map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx }))));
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
    const message = `Follow me on Movirank, where I rank the movies and shows I\u2019ve seen: ${link}`;
    return /* @__PURE__ */ React.createElement(Modal, { title: "Invite friends", onClose }, /* @__PURE__ */ React.createElement("p", null, "They\u2019ll see your profile with a Follow button."), /* @__PURE__ */ React.createElement("svg", { className: "invite-qr", viewBox: `0 0 ${n} ${n}`, role: "img", "aria-label": `QR code for ${link}`, shapeRendering: "crispEdges" }, /* @__PURE__ */ React.createElement("rect", { width: n, height: n, fill: "#fff" }), /* @__PURE__ */ React.createElement("path", { d: path, fill: "#000" })), /* @__PURE__ */ React.createElement("div", { className: "invite-link" }, link.replace("https://", "")), /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: share }, "Share"), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: copy }, "Copy link")), /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("a", { className: "import-btn import-btn-secondary", href: `sms:?&body=${encodeURIComponent(message)}` }, "Text"), /* @__PURE__ */ React.createElement("a", { className: "import-btn import-btn-secondary", href: `mailto:?subject=${encodeURIComponent("Follow me on Movirank")}&body=${encodeURIComponent(message)}` }, "Email")));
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
    return /* @__PURE__ */ React.createElement(Modal, { title: "Have you used Movirank before?", onClose: busy ? null : onCancel, closeLabel: "Cancel" }, /* @__PURE__ */ React.createElement("p", null, "This Apple Account is new to Movirank. If you have an account here or in the app, sign in to it so your rankings stay together."), view === "ask" ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary social-wide", onClick: () => setView("join") }, "I already have an account"), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary social-wide", onClick: onStartNew }, "I\u2019m new here")) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary social-wide", disabled: busy, onClick: () => join() }, "Sign in with Google"), /* @__PURE__ */ React.createElement("form", { onSubmit: (e) => {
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
    return /* @__PURE__ */ React.createElement(Modal, { title: "You\u2019re signed in", onClose, closeLabel: "Not now" }, /* @__PURE__ */ React.createElement("p", null, "Add Apple to your account to sign in with it from now on."), error && /* @__PURE__ */ React.createElement("div", { className: "auth-error", role: "alert" }, error), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary social-wide", onClick: add }, "Add Sign in with Apple"));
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
    return /* @__PURE__ */ React.createElement(Modal, { title: "Delete your account?", onClose: busy ? null : onClose, closeLabel: "Cancel" }, /* @__PURE__ */ React.createElement("p", null, /* @__PURE__ */ React.createElement("b", null, "This can\u2019t be undone."), " It removes your ", counts.ranked > 0 && /* @__PURE__ */ React.createElement(React.Fragment, null, counts.ranked, " ranked ", counts.ranked === 1 ? "title" : "titles", ", your "), "watchlists, diary, backups, posts, reviews, likes, followers and who you follow", username ? /* @__PURE__ */ React.createElement(React.Fragment, null, ", and frees ", /* @__PURE__ */ React.createElement("b", null, "@", username)) : null, ". They go from this device too."), /* @__PURE__ */ React.createElement("p", null, "Copies on your other devices stay there until you clear them, but can\u2019t be uploaded again."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary social-wide", onClick: onSaveCopy, disabled: busy }, "Save a copy of my rankings first"), /* @__PURE__ */ React.createElement("form", { onSubmit: go }, /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Type ", /* @__PURE__ */ React.createElement("b", null, deletionPhrase(username)), " to confirm"), /* @__PURE__ */ React.createElement("input", { className: "auth-input", value: typed, onChange: (e) => setTyped(e.target.value), autoCapitalize: "none", autoCorrect: "off", autoComplete: "off", spellCheck: false, disabled: busy })), hasPassword ? /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Your password"), /* @__PURE__ */ React.createElement("input", { className: "auth-input", type: "password", autoComplete: "current-password", value: password, onChange: (e) => setPassword(e.target.value), disabled: busy })) : /* @__PURE__ */ React.createElement("p", null, /* @__PURE__ */ React.createElement("small", null, "You\u2019ll be asked to sign in with ", proof === "apple" ? "Apple" : "Google", " once more.")), error && /* @__PURE__ */ React.createElement("div", { className: "auth-error", role: "alert" }, error), /* @__PURE__ */ React.createElement("button", { type: "submit", className: "import-btn social-wide social-delete", disabled: !ready || busy }, busy ? "Deleting\u2026" : "Delete my account")));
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
        onToast("Thanks. We\u2019ll take a look.");
        onClose();
      } catch (e) {
        console.error(e);
        onToast("Couldn\u2019t send the report. Check your connection and try again.");
        setBusy(false);
      }
    }
    return /* @__PURE__ */ React.createElement(Modal, { title: `Report ${person.displayName}`, onClose, closeLabel: "Cancel" }, /* @__PURE__ */ React.createElement("fieldset", { className: "social-choice" }, /* @__PURE__ */ React.createElement("legend", null, "What\u2019s wrong?"), reasons.map(([id, text2]) => /* @__PURE__ */ React.createElement("label", { key: id }, /* @__PURE__ */ React.createElement("input", { type: "radio", name: "reason", checked: reason === id, onChange: () => setReason(id) }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, text2))))), /* @__PURE__ */ React.createElement("label", { className: "social-field" }, /* @__PURE__ */ React.createElement("span", null, "Anything else? (optional)"), /* @__PURE__ */ React.createElement("textarea", { className: "auth-input", rows: 3, maxLength: 500, value: details, onChange: (e) => setDetails(e.target.value) })), /* @__PURE__ */ React.createElement("p", null, "They aren\u2019t told. You can also block them."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary social-wide", disabled: busy, onClick: send }, "Send report"));
  }
  var confirmRemove = (p) => window.confirm(`Remove ${p.displayName} from your followers? They won\u2019t be told, and can follow you again.`);
  function ProfileHeader({ person, ctx, score, onToast }) {
    const [lists, setLists] = useState({ followers: void 0, following: void 0 });
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [open2, setOpen] = useState(null);
    const [menu, setMenu] = useState(false);
    const [reporting, setReporting] = useState(false);
    const { social: social2, uid, connections, act } = ctx;
    const iFollow = connections.following.has(person.uid);
    useEffect2(() => {
      let on = true;
      setFailed(false);
      if (!uid) return setLists({ followers: void 0, following: void 0 });
      Promise.all([social2.people(person.uid, "followee"), social2.people(person.uid, "follower")]).then(([followers, following]) => {
        if (on) setLists({ followers, following });
      }, (e) => {
        console.error(e);
        if (on) setFailed(true);
      });
      return () => {
        on = false;
      };
    }, [person.uid, uid, iFollow, attempt]);
    const menuBox = useRef2(null);
    useEffect2(() => {
      if (!menu) return;
      const close = (e) => {
        if (e.type === "keydown" ? e.key === "Escape" : !(menuBox.current && menuBox.current.contains(e.target))) setMenu(false);
      };
      document.addEventListener("keydown", close);
      document.addEventListener("click", close);
      return () => {
        document.removeEventListener("keydown", close);
        document.removeEventListener("click", close);
      };
    }, [menu]);
    const show = (side) => lists[side] ? setOpen(side) : setAttempt((n) => n + 1);
    const shut = (side) => !lists[side] && !(failed && lists[side] === void 0);
    const count = (list) => list === void 0 ? "\u2013" : list === null ? /* @__PURE__ */ React.createElement("span", { role: "img", "aria-label": "Only for approved followers" }, "\u{1F512}") : list.length >= 200 ? "200+" : list.length;
    const followsMe = connections.followers.has(person.uid);
    const blocked = connections.blocked.has(person.uid);
    return /* @__PURE__ */ React.createElement("div", { className: "profile-social" }, /* @__PURE__ */ React.createElement("div", { className: "person-username" }, "@", person.username, followsMe && /* @__PURE__ */ React.createElement("span", { className: "follows-you" }, "Follows you")), uid && /* @__PURE__ */ React.createElement("div", { className: "profile-counts" }, /* @__PURE__ */ React.createElement("button", { disabled: shut("followers"), onClick: () => show("followers") }, /* @__PURE__ */ React.createElement("b", null, count(lists.followers)), " ", lists.followers && lists.followers.length === 1 ? "follower" : "followers"), /* @__PURE__ */ React.createElement("button", { disabled: shut("following"), onClick: () => show("following") }, /* @__PURE__ */ React.createElement("b", null, count(lists.following)), " following"), score != null && /* @__PURE__ */ React.createElement(MatchChip, { score, name: person.displayName, className: "profile-match" }, /* @__PURE__ */ React.createElement("b", null, score, "%"), " match")), /* @__PURE__ */ React.createElement("div", { ref: menuBox }, /* @__PURE__ */ React.createElement("div", { className: "profile-actions" }, /* @__PURE__ */ React.createElement(FollowButton, { person, ctx }), uid && uid !== person.uid && /* @__PURE__ */ React.createElement("button", { className: "follow-btn", "aria-haspopup": "menu", "aria-expanded": menu, "aria-label": "More", onClick: () => setMenu((m) => !m) }, "\u2022\u2022\u2022")), menu && /* @__PURE__ */ React.createElement("div", { className: "social-links profile-menu", role: "menu" }, followsMe && /* @__PURE__ */ React.createElement("button", { role: "menuitem", onClick: () => {
      setMenu(false);
      if (confirmRemove(person)) act.removeFollower(person);
    } }, "Remove follower"), /* @__PURE__ */ React.createElement("button", { role: "menuitem", onClick: () => {
      setMenu(false);
      if (blocked) act.unblock(person);
      else if (window.confirm(`Block ${person.displayName}? You\u2019ll stop following each other, and they won\u2019t be told.`)) act.block(person);
    } }, blocked ? "Unblock" : "Block"), /* @__PURE__ */ React.createElement("button", { role: "menuitem", onClick: () => {
      setMenu(false);
      setReporting(true);
    } }, "Report"))), open2 && /* @__PURE__ */ React.createElement(PeopleModal, { title: open2 === "followers" ? "Followers" : "Following", uids: lists[open2], sorted: true, ctx, onClose: () => setOpen(null) }), reporting && /* @__PURE__ */ React.createElement(ReportModal, { person, ctx, onClose: () => setReporting(false), onToast }));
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
  var unsavedReviews = /* @__PURE__ */ new Set();
  var mayLeaveReview = (inside) => ![...unsavedReviews].some((box) => box.closest(inside)) || confirmDiscard();
  var confirmDiscard = () => window.confirm("Discard your review? What you\u2019ve written won\u2019t be saved.");
  function ReviewEditor({ review, onSave, onCancel }) {
    const [text2, setText] = useState(review ? review.text : "");
    const [spoilers, setSpoilers] = useState(review ? !!review.spoilers : false);
    const [busy, setBusy] = useState(false);
    const n = reviewLength(text2);
    const problem = reviewProblem(text2);
    const box = useRef2(null);
    const changed = cleanReview(text2) !== (review ? cleanReview(review.text) : "");
    useEffect2(() => {
      if (!changed) return;
      const words = box.current;
      unsavedReviews.add(words);
      const ask = (e) => {
        e.preventDefault();
        e.returnValue = "";
      };
      window.addEventListener("beforeunload", ask);
      return () => {
        unsavedReviews.delete(words);
        window.removeEventListener("beforeunload", ask);
      };
    }, [changed]);
    async function save() {
      if (problem) return;
      setBusy(true);
      if (!await onSave(cleanReview(text2), spoilers)) setBusy(false);
    }
    return /* @__PURE__ */ React.createElement("div", { className: "review-editor" }, /* @__PURE__ */ React.createElement(
      "textarea",
      {
        ref: box,
        className: "auth-input",
        rows: 4,
        autoFocus: true,
        value: text2,
        onChange: (e) => setText(e.target.value),
        placeholder: "What did you think?",
        "aria-label": "Your review"
      }
    ), /* @__PURE__ */ React.createElement("div", { className: "review-editor-row" }, /* @__PURE__ */ React.createElement("label", { className: "review-spoiler-check" }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: spoilers, onChange: (e) => setSpoilers(e.target.checked) }), " Has spoilers"), /* @__PURE__ */ React.createElement("span", { className: "review-count" + (n > REVIEW_LIMIT ? " over" : "") }, n, "/", REVIEW_LIMIT)), n > 0 && n <= REVIEW_LIMIT && problem && /* @__PURE__ */ React.createElement("p", { className: "review-problem", role: "alert" }, problem), /* @__PURE__ */ React.createElement("div", { className: "review-editor-row" }, /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", onClick: () => {
      if (!changed || confirmDiscard()) onCancel();
    }, disabled: busy }, "Cancel"), /* @__PURE__ */ React.createElement("button", { className: "title-page-btn primary", onClick: save, disabled: busy || !!problem }, busy ? "Saving\u2026" : review ? "Save" : "Post review")));
  }
  function TitleReviews({ ctx, movie, isTV, myRank, startWriting, timeAgo: timeAgo2 }) {
    const following = useMemo(() => [...ctx.connections.following.keys()].sort(), [ctx.connections.following]);
    const [reviews, setReviews] = useState(null);
    const [writing, setWriting] = useState(!!startWriting);
    const [reporting, setReporting] = useState(null);
    const [again, setAgain] = useState(0);
    const [failed, setFailed] = useState(false);
    useEffect2(() => {
      if (!ctx.social || !movie) return;
      let on = true;
      setFailed(false);
      ctx.social.reviewsOf(movie.id, isTV, ctx.uid, following).then((r) => {
        if (on) setReviews(r);
      }, (e) => {
        console.error("Reviews couldn't load:", e);
        if (on) setFailed(true);
      });
      return () => {
        on = false;
      };
    }, [movie && movie.id, isTV, ctx.uid, following.join(), again]);
    useEffect2(() => {
      if (startWriting) setWriting(true);
    }, [startWriting]);
    const shown = useMemo(() => titleReviews(reviews || [], ctx.uid, new Set(following), ctx.connections.blocked), [reviews, following, ctx.connections.blocked, ctx.uid]);
    const authors = usePeople(ctx, reviews ? [...new Set(shown.map((r) => r.uid))] : null);
    const { people } = authors;
    if (!ctx.social || !movie) return null;
    const mine = shown.find((r) => r.uid === ctx.uid) || null;
    const canWrite = !!ctx.uid && myRank != null;
    const named = new Map((people || []).map((p) => [p.uid, p]));
    const others = shown.filter((r) => r.uid !== ctx.uid && named.has(r.uid));
    const count = others.length + (mine ? 1 : 0);
    const writable = !!reviews && (canWrite || !!mine);
    if (reviews && people && !others.length && !mine && !canWrite) return null;
    async function save(text2, spoilers) {
      if (ctx.needUsername()) return false;
      try {
        await ctx.social.saveReview(ctx.uid, { movie, isTV, rank: myRank, text: text2, spoilers, isPrivate: ctx.isPrivate, identity: ctx.identity() }, mine);
        setWriting(false);
        setAgain((a) => a + 1);
        ctx.toast(mine ? "Review saved" : "Review posted");
        return true;
      } catch (e) {
        console.error(e);
        ctx.toast("Couldn\u2019t save the review. Check your connection and try again.");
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
        ctx.toast("Couldn\u2019t delete the review. Check your connection and try again.");
      }
    }
    const head = (r, person) => /* @__PURE__ */ React.createElement("div", { className: "review-head" }, r.uid === ctx.uid ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(Avatar, { person, size: 28 }), /* @__PURE__ */ React.createElement("span", { className: "review-name" }, "You")) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("button", { className: "feed-avatar", "aria-label": `See ${person.displayName}\u2019s profile`, onClick: () => ctx.onViewProfile(r.uid) }, /* @__PURE__ */ React.createElement(Avatar, { person, size: 28 })), /* @__PURE__ */ React.createElement("button", { className: "review-name", onClick: () => ctx.onViewProfile(r.uid) }, person.displayName)), Number.isInteger(r.rank) && /* @__PURE__ */ React.createElement("span", { className: "review-rank" }, r.uid === ctx.uid ? "rank" : "ranks", " it #", r.rank), /* @__PURE__ */ React.createElement("span", { className: "activity-time" }, timeAgo2(r.at), r.editedAt ? " \xB7 edited" : ""));
    return /* @__PURE__ */ React.createElement("section", { className: "reviews", "aria-label": "Reviews" }, /* @__PURE__ */ React.createElement("h3", { className: "reviews-title" }, "Reviews", people && count > 0 ? ` (${count})` : ""), writing && writable ? /* @__PURE__ */ React.createElement(ReviewEditor, { key: mine ? "edit" : "new", review: mine, onSave: save, onCancel: () => setWriting(false) }) : mine ? /* @__PURE__ */ React.createElement("div", { className: "review mine" }, head(mine, { ...ctx.identity(), uid: ctx.uid }), /* @__PURE__ */ React.createElement(ReviewText, { review: mine, mine: true }), mine.spoilers && /* @__PURE__ */ React.createElement("div", { className: "review-rank" }, "Marked as having spoilers"), /* @__PURE__ */ React.createElement("div", { className: "review-actions" }, /* @__PURE__ */ React.createElement("button", { onClick: () => setWriting(true) }, "Edit"), /* @__PURE__ */ React.createElement("button", { onClick: remove }, "Delete"))) : writable ? /* @__PURE__ */ React.createElement("button", { className: "title-page-btn review-write", onClick: () => {
      if (!ctx.needUsername()) setWriting(true);
    } }, "Write a review") : null, failed || authors.failed ? /* @__PURE__ */ React.createElement(Failed, { what: "reviews", onRetry: () => {
      setAgain((a) => a + 1);
      authors.retry();
    } }) : !reviews || !people ? /* @__PURE__ */ React.createElement(Loading, null) : others.map((r) => /* @__PURE__ */ React.createElement("div", { key: r._id, className: "review" }, head(r, named.get(r.uid)), /* @__PURE__ */ React.createElement(ReviewText, { review: r }), ctx.uid && /* @__PURE__ */ React.createElement("div", { className: "review-actions" }, /* @__PURE__ */ React.createElement("button", { onClick: () => setReporting(r) }, "Report")))), reporting && named.get(reporting.uid) && /* @__PURE__ */ React.createElement(ReportModal, { person: named.get(reporting.uid), post: reporting, ctx, onClose: () => setReporting(null), onToast: ctx.toast }));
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
  function TitleDiary({ ctx, movie, isTV }) {
    const [watches, setWatches] = useState(null);
    const [failed, setFailed] = useState(false);
    const [editing, setEditing] = useState(null);
    const [again, setAgain] = useState(0);
    const signedIn = !!(ctx.social && ctx.uid);
    useEffect2(() => {
      if (!signedIn || !movie) return;
      let on = true;
      setFailed(false);
      ctx.social.watchesOfTitle(ctx.uid, movie.id, isTV).then(
        (w) => {
          if (on) setWatches(sortDiary(w));
        },
        (e) => {
          console.error("Diary couldn't load:", e);
          if (on) setFailed(true);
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
        ctx.toast("Couldn\u2019t update your diary. Check your connection and try again.");
        return false;
      }
    }
    const list = watches || [];
    return /* @__PURE__ */ React.createElement("section", { className: "diary", "aria-label": "Diary" }, /* @__PURE__ */ React.createElement("div", { className: "diary-head" }, /* @__PURE__ */ React.createElement("h3", { className: "reviews-title" }, "Diary"), watches && editing === null && /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", onClick: () => setEditing("new") }, "Log a watch")), editing === "new" && /* @__PURE__ */ React.createElement(
      WatchForm,
      {
        rewatch: seenBefore(list, movie.id, isTV),
        onCancel: () => setEditing(null),
        onSave: (w) => act(() => ctx.social.logWatch(ctx.uid, { movie, isTV, ...w }), "Added to your diary")
      }
    ), failed ? /* @__PURE__ */ React.createElement(Failed, { what: "your diary", onRetry: () => setAgain((a) => a + 1) }) : !watches && /* @__PURE__ */ React.createElement(Loading, null), watches && !list.length && editing !== "new" && /* @__PURE__ */ React.createElement("p", { className: "diary-empty" }, "Keep track of when you watched it."), list.map((w) => editing && editing._id === w._id ? /* @__PURE__ */ React.createElement(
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
    const [attempt, setAttempt] = useState(0);
    useEffect2(() => {
      if (!ctx.social) return;
      let on = true;
      setEntries(null);
      setFailed(false);
      ctx.social.diary(uid, ctx.uid).then((e) => {
        if (on) setEntries(e);
      }, (e) => {
        console.error("Diary couldn't load:", e);
        if (on) setFailed(true);
      });
      return () => {
        on = false;
      };
    }, [uid, ctx.uid, attempt]);
    if (failed) return /* @__PURE__ */ React.createElement(Failed, { what: "the diary", onRetry: () => setAttempt((n) => n + 1) });
    if (!entries) return /* @__PURE__ */ React.createElement(Loading, null);
    if (!entries.length) return /* @__PURE__ */ React.createElement("p", { className: "diary-empty" }, uid === ctx.uid ? "Nothing logged yet. Log a watch from any title\u2019s page." : "Nothing logged yet.");
    return /* @__PURE__ */ React.createElement("div", { className: "diary-list" }, diaryMonths(entries).map((m) => ({ ...m, name: (/* @__PURE__ */ new Date(m.month + "-01T12:00:00")).toLocaleDateString(void 0, { month: "long", year: "numeric" }) })).map((m) => /* @__PURE__ */ React.createElement("section", { key: m.month, "aria-label": m.name }, /* @__PURE__ */ React.createElement("h3", { className: "diary-month" }, m.name), m.entries.map((e) => {
      const date = /* @__PURE__ */ new Date(e.day + "T12:00:00");
      const movie = { id: e.titleId, title: e.title, year: e.year, poster: e.poster };
      return /* @__PURE__ */ React.createElement("button", { key: e._id, className: "diary-row", onClick: () => onMovieClick(movie, !!e.isTV) }, /* @__PURE__ */ React.createElement("span", { className: "diary-date" }, /* @__PURE__ */ React.createElement("strong", null, date.getDate()), /* @__PURE__ */ React.createElement("small", null, date.toLocaleDateString(void 0, { weekday: "short" }))), e.poster ? /* @__PURE__ */ React.createElement("img", { src: "https://image.tmdb.org/t/p/w92" + e.poster, alt: "", className: "activity-poster" }) : /* @__PURE__ */ React.createElement("span", { className: "activity-poster diary-noposter" }), /* @__PURE__ */ React.createElement("span", { className: "diary-title" }, /* @__PURE__ */ React.createElement("strong", null, e.title), /* @__PURE__ */ React.createElement("small", null, [e.year, e.isTV ? "TV" : "", e.rewatch ? "Rewatch" : ""].filter(Boolean).join(" \xB7 "))));
    }))));
  }
  function Likes({ ev, likers, ctx, onToggle, onShow }) {
    const mine = ev.uid === ctx.uid;
    const liked = likers.includes(ctx.uid);
    const n = likers.length;
    return /* @__PURE__ */ React.createElement("div", { className: "like-group" + (mine ? " mine" : ""), onClick: (e) => e.stopPropagation() }, !mine && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "like-btn" + (liked ? " liked" : ""),
        "aria-pressed": liked,
        "aria-label": "Like",
        title: liked ? "Unlike" : "Like",
        onClick: () => onToggle(ev, liked)
      },
      liked ? "\u2665" : "\u2661"
    ), n > 0 && /* @__PURE__ */ React.createElement("button", { className: "like-count", "aria-label": `${n} ${n === 1 ? "like" : "likes"}. See who liked it.`, onClick: () => onShow(ev) }, mine && "\u2665 ", n));
  }
  function FeedPost({ ev, person, ctx, onMovieClick, timeAgo: timeAgo2, likes }) {
    const label = ev.isTV ? "TV show" : "movie";
    const who = person && person.displayName || ev.displayName || "Someone";
    const name = /* @__PURE__ */ React.createElement("strong", null, who);
    const ending2 = (n) => n % 100 >= 11 && n % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
    const text2 = ev.type === "ranked" && ev.movie ? /* @__PURE__ */ React.createElement(React.Fragment, null, name, " ranked ", /* @__PURE__ */ React.createElement("strong", null, ev.movie.title), " at #", ev.rank, ev.isTV ? " (TV)" : "") : ev.type === "top10" ? /* @__PURE__ */ React.createElement(React.Fragment, null, name, "\u2019s top 10 ", ev.isTV ? "TV shows" : "movies", " changed") : ev.type === "milestone" ? /* @__PURE__ */ React.createElement(React.Fragment, null, "\u{1F389} ", name, " ranked their ", ev.count, ending2(ev.count), " ", label) : ev.type === "joined" ? /* @__PURE__ */ React.createElement(React.Fragment, null, name, " joined Movirank") : ev.type === "review" && ev.movie ? /* @__PURE__ */ React.createElement(React.Fragment, null, name, " reviewed ", /* @__PURE__ */ React.createElement("strong", null, ev.movie.title), ev.isTV ? " (TV)" : "", Number.isInteger(ev.rank) ? /* @__PURE__ */ React.createElement("span", { className: "review-rank" }, " \xB7 ranks it #", ev.rank) : null) : null;
    if (!text2) return null;
    const aboutTitle = (ev.type === "ranked" || ev.type === "review") && ev.movie;
    const open2 = aboutTitle ? () => onMovieClick(ev.movie, !!ev.isTV) : () => ctx.onViewProfile(ev.uid);
    return /* @__PURE__ */ React.createElement("div", { className: "activity-item clickable", role: "button", tabIndex: 0, onClick: open2, onKeyDown: (e) => {
      if (e.key === "Enter" && e.target === e.currentTarget) open2();
    } }, /* @__PURE__ */ React.createElement("button", { className: "feed-avatar", "aria-label": `See ${who}\u2019s profile`, onClick: (e) => {
      e.stopPropagation();
      ctx.onViewProfile(ev.uid);
    } }, /* @__PURE__ */ React.createElement(Avatar, { person: person || ev, size: 34 })), /* @__PURE__ */ React.createElement("div", { className: "activity-text" }, text2, ev.type === "review" && /* @__PURE__ */ React.createElement(ReviewText, { review: ev, mine: ev.uid === ctx.uid })), aboutTitle && ev.movie.poster && /* @__PURE__ */ React.createElement("img", { src: "https://image.tmdb.org/t/p/w92" + ev.movie.poster, alt: "", className: "activity-poster" }), /* @__PURE__ */ React.createElement("div", { className: "activity-time" }, timeAgo2(ev.timestamp)), likes ? /* @__PURE__ */ React.createElement(Likes, { ev, ctx, ...likes }) : /* @__PURE__ */ React.createElement("div", { className: "like-group" }));
  }
  function Feed({ ctx, onMovieClick, timeAgo: timeAgo2, onFind, onLoaded }) {
    const { social: social2, uid, connections } = ctx;
    const uids = useMemo(() => [...connections.following.keys(), uid].sort(), [connections.following, uid]);
    const key = uids.join();
    const [posts, setPosts] = useState(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [people, setPeople] = useState(/* @__PURE__ */ new Map());
    const [shown, setShown] = useState(20);
    const [likes, setLikes] = useState(/* @__PURE__ */ new Map());
    const [showing, setShowing] = useState(null);
    useEffect2(() => {
      if (!connections.ready) return;
      let on = true;
      setFailed(false);
      social2.feed(uids, 60, uid).then(async (p) => {
        const cards = await social2.getCards([...new Set(p.map((e) => e.uid))]);
        if (on) {
          setPeople(cards);
          setPosts(p);
        }
      }).catch((e) => {
        console.error("Feed couldn't load:", e);
        if (on) setFailed(true);
      }).finally(() => {
        if (on && onLoaded) onLoaded();
      });
      return () => {
        on = false;
      };
    }, [key, connections.ready, attempt]);
    useEffect2(() => {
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
    const sending = useRef2(/* @__PURE__ */ new Set());
    async function toggle(ev, liked) {
      if (ctx.needUsername() || sending.current.has(ev._id)) return;
      sending.current.add(ev._id);
      const before = likes.get(ev._id) || [];
      const after = liked ? before.filter((l) => l.liker !== uid) : [...before, { liker: uid, at: Date.now() }];
      setLikes((m) => new Map(m).set(ev._id, after));
      try {
        await (liked ? social2.unlike(uid, ev) : social2.like(uid, ev));
      } catch (e) {
        console.error(e);
        setLikes((m) => new Map(m).set(ev._id, before));
        ctx.toast(liked ? "Couldn\u2019t take the like back. Try again." : "Couldn\u2019t like that. Check your connection and try again.");
      }
      sending.current.delete(ev._id);
    }
    if (failed) return /* @__PURE__ */ React.createElement(Failed, { what: "your feed", onRetry: () => setAttempt((n) => n + 1) });
    if (!posts) return /* @__PURE__ */ React.createElement(Loading, null);
    const list = posts.filter((p) => p.uid === uid || connections.following.has(p.uid));
    const others = list.filter((p) => p.uid !== uid);
    const likersOf = (ev) => visibleLikers(likes.get(ev._id) || [], connections.blocked);
    return /* @__PURE__ */ React.createElement(React.Fragment, null, connections.following.size === 0 && /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "Follow people to see what they\u2019re ranking."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: onFind }, "Find people")), connections.following.size > 0 && others.length === 0 && /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "Nothing yet from the people you follow.")), /* @__PURE__ */ React.createElement("div", { className: "activity-feed" }, list.slice(0, shown).map((ev) => /* @__PURE__ */ React.createElement(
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
    )), list.length > shown && /* @__PURE__ */ React.createElement("button", { className: "activity-more", onClick: () => setShown((s) => s + 20) }, "Show more")), showing && /* @__PURE__ */ React.createElement(PeopleModal, { title: "Liked by", uids: likersOf(showing), ctx, onClose: () => setShowing(null) }));
  }
  function useActivity(ctx, on) {
    const uid = on ? ctx.uid : null;
    const [found, setFound] = useState(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect2(() => {
      if (!uid) return;
      let on2 = true;
      ctx.social.likesOnMine(uid).then((likes2) => {
        if (on2) {
          setFound({ uid, likes: likes2 });
          setFailed(false);
        }
      }, (e) => {
        console.error("Activity couldn't load:", e);
        if (on2) setFailed(true);
      });
      return () => {
        on2 = false;
      };
    }, [uid, attempt]);
    const likes = found && found.uid === uid ? found.likes : null;
    const items = useMemo(
      () => activityItems(likes || [], ctx.connections.followers, uid, ctx.connections.blocked),
      [likes, ctx.connections.followers, ctx.connections.blocked, uid]
    );
    const key = uid ? "movi-activity-seen-" + uid : null;
    const [seen2, setSeen] = useState({ at: Infinity, before: Infinity });
    useEffect2(() => {
      if (!key) return setSeen({ at: Infinity, before: Infinity });
      let at = 0;
      try {
        at = Number(localStorage.getItem(key)) || 0;
      } catch {
      }
      if (!at) {
        at = Date.now();
        try {
          localStorage.setItem(key, String(at));
        } catch {
        }
      }
      setSeen({ at, before: at });
    }, [key]);
    const reload = useCallback(() => {
      setFailed(false);
      setAttempt((n) => n + 1);
    }, []);
    function look() {
      const now = Math.max(Date.now(), ...items.map((i) => i.at));
      try {
        localStorage.setItem(key, String(now));
      } catch {
      }
      setSeen((s) => ({ at: now, before: s.at }));
      reload();
    }
    const ready = likes !== null && ctx.connections.ready;
    return {
      items,
      ready,
      failed,
      reload,
      look,
      since: seen2.before,
      fresh: ready ? unseen(items, seen2.at) : 0,
      freshLikes: ready ? unseen(items.filter((i) => i.kind === "like"), seen2.at) : 0
    };
  }
  function Activity({ ctx, activity, onMovieClick, timeAgo: timeAgo2 }) {
    const { since } = activity;
    const { people, failed, retry } = usePeople(ctx, activity.ready ? [...new Set(activity.items.map((i) => i.uid))] : null);
    if (activity.failed || failed) return /* @__PURE__ */ React.createElement(Failed, { what: "your activity", onRetry: () => {
      activity.reload();
      retry();
    } });
    if (!activity.ready || !people) return /* @__PURE__ */ React.createElement(Loading, null);
    const named = new Map(people.map((p) => [p.uid, p]));
    const items = activity.items.filter((i) => named.has(i.uid));
    if (!items.length) return /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "When people like your posts or follow you, you\u2019ll see it here."));
    return /* @__PURE__ */ React.createElement("div", { className: "activity-feed" }, items.map((i) => {
      const person = named.get(i.uid);
      const post = i.post;
      const aboutTitle = i.kind === "like" && (post.type === "ranked" || post.type === "review") && post.movie;
      const open2 = aboutTitle ? () => onMovieClick(post.movie, !!post.isTV) : () => ctx.onViewProfile(i.uid);
      return /* @__PURE__ */ React.createElement(
        "div",
        {
          key: i.kind + i.uid + (post ? post._id : ""),
          className: "activity-item clickable" + (i.at > since ? " unseen" : ""),
          role: "button",
          tabIndex: 0,
          onClick: open2,
          onKeyDown: (e) => {
            if (e.key === "Enter" && e.target === e.currentTarget) open2();
          }
        },
        /* @__PURE__ */ React.createElement("button", { className: "feed-avatar", "aria-label": `See ${person.displayName}\u2019s profile`, onClick: (e) => {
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
    const { requests } = ctx.connections;
    const uids = [...requests].sort((a, b) => b[1] - a[1]).map(([u]) => u);
    const { people, failed, retry } = usePeople(ctx, uids);
    const [busy, setBusy] = useState(false);
    if (!uids.length) return null;
    async function answer(e, work) {
      e.stopPropagation();
      setBusy(true);
      await work();
      setBusy(false);
    }
    return /* @__PURE__ */ React.createElement("div", { className: "social-card" }, /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, "Follow requests"), failed ? /* @__PURE__ */ React.createElement(Failed, { what: "these people", onRetry: retry }) : !people ? /* @__PURE__ */ React.createElement(Loading, null) : people.filter((p) => requests.has(p.uid)).map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx, actions: /* @__PURE__ */ React.createElement("div", { className: "person-actions" }, /* @__PURE__ */ React.createElement("button", { className: "follow-btn small primary", "aria-label": `Approve ${p.displayName}`, disabled: busy, onClick: (e) => answer(e, () => ctx.act.approve(p)) }, "Approve"), /* @__PURE__ */ React.createElement("button", { className: "follow-btn small", "aria-label": `Decline ${p.displayName}`, disabled: busy, onClick: (e) => answer(e, () => ctx.act.removeFollower(p, true)) }, "Decline")) })));
  }
  function NewFollowers({ ctx, since, dismissed, onDismiss }) {
    const uids = [...ctx.connections.followers].filter(([u, at]) => at > since && !(dismissed[u] >= at)).sort((a, b) => b[1] - a[1]).map(([u]) => u).slice(0, 5);
    const { people, failed, retry } = usePeople(ctx, uids);
    if (!uids.length || !people && !failed) return null;
    const shown = failed ? [] : people.filter((p) => uids.includes(p.uid));
    if (!shown.length && !failed) return null;
    return /* @__PURE__ */ React.createElement("div", { className: "social-card" }, /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, "New followers"), failed && /* @__PURE__ */ React.createElement(Failed, { what: "these people", onRetry: retry }), shown.map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx, actions: /* @__PURE__ */ React.createElement("div", { className: "person-actions" }, /* @__PURE__ */ React.createElement(FollowButton, { person: p, ctx, small: true }), /* @__PURE__ */ React.createElement(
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
    const { people, failed, retry } = usePeople(ctx, connections.ready ? uids : null);
    if (failed) return /* @__PURE__ */ React.createElement(Failed, { what: "your followers", onRetry: retry });
    if (!connections.ready || uids.length && !people) return /* @__PURE__ */ React.createElement(Loading, null);
    if (!uids.length) return /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "No followers yet. Invite friends to follow you."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: onFind }, "Find people"));
    return /* @__PURE__ */ React.createElement("div", { className: "social-card" }, people.filter((p) => connections.followers.has(p.uid)).map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx, actions: /* @__PURE__ */ React.createElement("div", { className: "person-actions" }, /* @__PURE__ */ React.createElement(FollowButton, { person: p, ctx, small: true }), /* @__PURE__ */ React.createElement("button", { className: "follow-btn small", "aria-label": `Remove ${p.displayName}`, onClick: (e) => {
      e.stopPropagation();
      if (confirmRemove(p)) act.removeFollower(p);
    } }, "Remove")) })));
  }
  function Following({ ctx, myMovies, myTv, watchlistCounts, me, tools, onFind }) {
    const { social: social2, connections } = ctx;
    const uids = useMemo(() => [...connections.following.keys()], [connections.following]);
    const { people, failed, retry } = usePeople(ctx, connections.ready ? uids : null);
    const [profiles, setProfiles] = useState(null);
    const key = uids.join();
    useEffect2(() => {
      let on = true;
      social2.visibleProfiles(uids.slice(0, 50)).then(
        (p) => {
          if (on) setProfiles(p);
        },
        // Only the match percentages and awards are missing.
        (e) => {
          console.error("Rankings couldn't load:", e);
        }
      );
      return () => {
        on = false;
      };
    }, [key]);
    const extra = useMemo(() => {
      if (!profiles || !people) return null;
      const named = new Map(people.map((p) => [p.uid, p]));
      const all = [
        ...profiles.map((p) => ({ ...p, displayName: named.has(p.uid) ? named.get(p.uid).displayName : p.displayName })),
        { uid: ctx.uid, ...me, movies: myMovies, tvShows: myTv, movieCount: myMovies.length, tvShowCount: myTv.length, ...watchlistCounts }
      ];
      return {
        trophies: tools.computeTrophies(all),
        badges: tools.computePersonalBadges(all),
        scores: new Map(profiles.map((p) => [p.uid, tools.computeCompatibility(myMovies, myTv, p.movies || [], p.tvShows || [])]))
      };
    }, [profiles, people, myMovies, myTv]);
    if (failed) return /* @__PURE__ */ React.createElement(Failed, { what: "the people you follow", onRetry: retry });
    if (!connections.ready || !people) return /* @__PURE__ */ React.createElement(Loading, null);
    if (!people.length) return /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "You aren\u2019t following anyone yet."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: onFind }, "Find people"));
    const score = (p) => extra && extra.scores.get(p.uid) != null ? extra.scores.get(p.uid) : null;
    const sorted = [...people].sort((a, b) => (score(b) ?? -1) - (score(a) ?? -1) || byName(a, b));
    return /* @__PURE__ */ React.createElement(React.Fragment, null, extra && /* @__PURE__ */ React.createElement(tools.TrophyShelf, { title: "Awards among people you follow", trophies: extra.trophies, uid: ctx.uid, onViewProfile: ctx.onViewProfile }), /* @__PURE__ */ React.createElement("div", { className: "person-list" }, sorted.map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx, score: score(p), badge: extra && extra.badges.get(p.uid) }))));
  }
  var SUGGESTED = ["back", "friends", "alike", "taste", "fresh"];
  var keptSuggestions = null;
  function useSuggestions(ctx, library, start) {
    const { social: social2, uid, connections } = ctx;
    const [found, setFound] = useState(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect2(() => {
      if (!connections.ready || !start || found) return;
      setFailed(false);
      const kept = keptSuggestions;
      if (kept && kept.uid === uid && Date.now() - kept.at < 5 * 60 * 1e3) {
        const known2 = (s) => connections.following.has(s.uid) || connections.requested.has(s.uid);
        setFound(Object.fromEntries(SUGGESTED.map((kind) => [kind, kept.found[kind].filter((s) => !known2(s))])));
        return;
      }
      let on = true;
      let problem = null;
      const safe = (promise, what) => promise.catch((e) => {
        console.error(`${what} suggestions couldn't load:`, e);
        problem = e;
        return [];
      });
      Promise.all([
        social2.suggestFollowBack(uid, connections).slice(0, 30),
        safe(social2.suggestFriends(uid, connections), "Friends of friends"),
        safe(social2.suggestAlike(uid, connections), "Similar follows"),
        safe(social2.suggestTaste(uid, library, connections), "Similar taste"),
        safe(social2.suggestNew(uid, connections), "New account")
      ]).then(async (lists) => {
        if (problem && !lists.flat().length) throw problem;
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
        if (on) setFailed(true);
      });
      return () => {
        on = false;
      };
    }, [connections.ready, start, attempt]);
    return { found, failed, retry: () => setAttempt((n) => n + 1) };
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
        title: "Don\u2019t suggest",
        onClick: (e) => {
          e.stopPropagation();
          onHide(s.uid);
        }
      },
      "\xD7"
    )) })), /* @__PURE__ */ React.createElement("button", { className: "activity-more", onClick: onSeeAll }, "See more people"));
  }
  var SUGGESTION_LABELS = { back: "Follows you", friends: "Friends of friends", alike: "Follows the same people", taste: "Similar taste", fresh: "New on Movirank" };
  function FindPeople({ ctx, suggestions, suggestionsFailed, onRetrySuggestions, shows, onInvite }) {
    const { social: social2, uid, connections } = ctx;
    const [text2, setText] = useState("");
    const [found, setFound] = useState(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect2(() => {
      setFailed(false);
      if (text2.trim().length < 2) return setFound(null);
      let on = true;
      const t = setTimeout(() => social2.search(text2).then((r) => {
        if (on) setFound(r);
      }, (e) => {
        console.error("Search failed:", e);
        if (on) setFailed(true);
      }), 300);
      return () => {
        on = false;
        clearTimeout(t);
      };
    }, [text2, attempt]);
    const visible = (p) => p.uid !== uid && !connections.blocked.has(p.uid);
    const sections = suggestions && SUGGESTED.map((kind) => [kind, suggestions[kind].filter(shows)]).filter(([, list]) => list.length);
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "find-row" }, /* @__PURE__ */ React.createElement("input", { className: "auth-input", type: "search", placeholder: "Name or @username", "aria-label": "Search for people", value: text2, onChange: (e) => setText(e.target.value) }), /* @__PURE__ */ React.createElement("button", { className: "follow-btn primary", onClick: onInvite }, "Invite")), failed ? /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "Couldn\u2019t search. Check your connection and try again."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: () => setAttempt((n) => n + 1) }, "Try again")) : found ? found.filter(visible).length ? /* @__PURE__ */ React.createElement("div", { className: "person-list" }, found.filter(visible).map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: p, ctx }))) : /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "No one found. Check the spelling, or invite them.")) : /* @__PURE__ */ React.createElement(React.Fragment, null, suggestionsFailed ? /* @__PURE__ */ React.createElement(Failed, { what: "suggestions", onRetry: onRetrySuggestions }) : !sections ? /* @__PURE__ */ React.createElement(Loading, null) : sections.length ? sections.map(([kind, list]) => /* @__PURE__ */ React.createElement(React.Fragment, { key: kind }, /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, SUGGESTION_LABELS[kind]), /* @__PURE__ */ React.createElement("div", { className: "person-list" }, list.map((s) => /* @__PURE__ */ React.createElement(PersonRow, { key: s.uid, person: s.person, ctx, note: kind === "back" ? null : suggestionNote(s) }))))) : /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "No suggestions yet. Search for friends, or invite them."))));
  }
  function FeedTab({ ctx, user, account, library, tools, activity, onMovieClick, onInvite, onSignIn, onPickUsername, seenAt, dismissed, onDismissFollower, onSeeFollowers, adminPanel }) {
    const [view, setView] = useState("feed");
    const [feedLoaded, setFeedLoaded] = useState(false);
    const { found: suggestions, failed: suggestionsFailed, retry: retrySuggestions } = useSuggestions(ctx, library, feedLoaded || view !== "feed");
    useEffect2(() => {
      if (ctx.uid) activity.reload();
    }, []);
    const hiddenKey = ctx.uid ? "movi-hidden-suggestions-" + ctx.uid : null;
    const [hidden, setHidden] = useState(() => /* @__PURE__ */ new Set());
    useEffect2(() => {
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
    const open2 = (id) => {
      setView(id);
      if (id === "followers") onSeeFollowers();
      if (id === "activity") activity.look();
    };
    if (!user) return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "Sign in to follow friends and see what they\u2019re ranking."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: () => onSignIn("Sign in to follow friends and see what they\u2019re ranking.") }, "Sign in")));
    if (account.failed) return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, /* @__PURE__ */ React.createElement(Failed, { what: "your feed", onRetry: account.retry }));
    if (account.card === void 0) return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, /* @__PURE__ */ React.createElement(Loading, null));
    if (account.card === null) return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, /* @__PURE__ */ React.createElement(Empty, null, /* @__PURE__ */ React.createElement("p", null, "Pick a username to follow friends and be found."), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: onPickUsername }, "Pick a username")));
    const n = ctx.connections;
    const fresh = view !== "activity" ? activity.fresh : 0;
    const tabs = [["feed", "Feed"], ["activity", /* @__PURE__ */ React.createElement(React.Fragment, null, "Activity", fresh > 0 && /* @__PURE__ */ React.createElement("span", { className: "tab-count", "aria-label": `, ${fresh} new` }, fresh))], ["following", `Following${n.ready ? ` (${n.following.size})` : ""}`], ["followers", `Followers${n.ready ? ` (${n.followers.size})` : ""}`], ["find", "Find people"]];
    return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, /* @__PURE__ */ React.createElement("div", { className: "profile-subtabs", role: "tablist" }, tabs.map(([id, label]) => /* @__PURE__ */ React.createElement("button", { key: id, role: "tab", "aria-selected": view === id, className: "profile-subtab" + (view === id ? " active" : ""), onClick: () => open2(id) }, label))), view === "feed" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(Requests, { ctx }), /* @__PURE__ */ React.createElement(NewFollowers, { ctx, since: seenAt, dismissed, onDismiss: onDismissFollower }), /* @__PURE__ */ React.createElement(SuggestedForYou, { ctx, suggestions, shows: inFeed, onHide: hide, onSeeAll: () => setView("find") }), /* @__PURE__ */ React.createElement(Feed, { ctx, onMovieClick, timeAgo: tools.timeAgo, onFind: () => setView("find"), onLoaded: () => setFeedLoaded(true) })), view === "activity" && /* @__PURE__ */ React.createElement(Activity, { ctx, activity, onMovieClick, timeAgo: tools.timeAgo }), view === "following" && /* @__PURE__ */ React.createElement(Following, { ctx, myMovies: library.movies, myTv: library.tvShows, watchlistCounts: { watchlistCount: library.watchlist.length, tvWatchlistCount: library.tvWatchlist.length }, me: account.card, tools, onFind: () => setView("find") }), view === "followers" && /* @__PURE__ */ React.createElement(Followers, { ctx, onFind: () => setView("find") }), view === "find" && /* @__PURE__ */ React.createElement(FindPeople, { ctx, suggestions, suggestionsFailed, onRetrySuggestions: retrySuggestions, shows, onInvite }), adminPanel);
  }
  var REASON_TEXT = { ...Object.fromEntries(REASONS), review: "What a review says" };
  var reportedAt = (r) => r.createdAt && r.createdAt.toMillis ? r.createdAt.toMillis() : 0;
  function ReportRow({ report, person, db: db2, ctx, timeAgo: timeAgo2, onDone }) {
    const [review, setReview] = useState(report.post ? void 0 : null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    useEffect2(() => {
      if (!report.post) return;
      db2.collection("activity").doc(report.post).get({ source: "server" }).then((d) => setReview(d.exists ? { _id: d.id, ...d.data() } : null), (e) => {
        console.error(e);
        setFailed(true);
      });
    }, [report.post]);
    async function remove(e) {
      e.stopPropagation();
      if (!window.confirm(`Delete ${review.displayName || "this person"}\u2019s review of ${review.movie && review.movie.title}? Its likes go with it.`)) return;
      setBusy(true);
      try {
        await ctx.social.deleteReview(review);
        setReview(null);
      } catch (err) {
        console.error(err);
        window.alert("Couldn\u2019t delete the review. Check your connection and try again.");
      }
      setBusy(false);
    }
    const done = (e) => {
      e.stopPropagation();
      db2.collection("reports").doc(report.id).delete().then(onDone, (err) => {
        console.error(err);
        window.alert("Couldn\u2019t close the report. Check your connection and try again.");
      });
    };
    return /* @__PURE__ */ React.createElement(
      "div",
      {
        className: "person-row report-row",
        role: "button",
        tabIndex: 0,
        onClick: () => ctx.onViewProfile(report.reported),
        onKeyDown: (e) => {
          if (e.key === "Enter" && e.target === e.currentTarget) ctx.onViewProfile(report.reported);
        }
      },
      /* @__PURE__ */ React.createElement("div", { className: "person-info" }, /* @__PURE__ */ React.createElement("div", { className: "person-name" }, person ? person.displayName : "Someone without a card", person && person.username && /* @__PURE__ */ React.createElement("span", { className: "person-username" }, " @", person.username)), /* @__PURE__ */ React.createElement("div", { className: "person-username" }, REASON_TEXT[report.reason] || report.reason, reportedAt(report) ? " \xB7 " + timeAgo2(report.createdAt) : ""), /* @__PURE__ */ React.createElement("div", { className: "person-username" }, report.details || "No details"), report.post && (failed ? /* @__PURE__ */ React.createElement("div", { className: "person-username" }, "Couldn\u2019t load the review.") : review === void 0 ? /* @__PURE__ */ React.createElement("div", { className: "person-username" }, "Loading the review\u2026") : review === null ? /* @__PURE__ */ React.createElement("div", { className: "person-username" }, "The review is gone.") : /* @__PURE__ */ React.createElement("div", { className: "report-review" }, /* @__PURE__ */ React.createElement("div", { className: "person-username" }, "Review of ", review.movie && review.movie.title, review.spoilers ? " \xB7 marked as spoilers" : ""), /* @__PURE__ */ React.createElement("p", { className: "review-text" }, review.text)))),
      /* @__PURE__ */ React.createElement("div", { className: "report-actions" }, review && /* @__PURE__ */ React.createElement("button", { className: "follow-btn small", disabled: busy, onClick: remove }, "Delete review"), /* @__PURE__ */ React.createElement("button", { className: "follow-btn small", onClick: done }, "Done"))
    );
  }
  function AdminPanel({ db: db2, ctx, timeAgo: timeAgo2, loadProfiles, deleteProfile: deleteProfile2 }) {
    const [open2, setOpen] = useState(false);
    const [reports, setReports] = useState(null);
    const [profiles, setProfiles] = useState(null);
    const [failed, setFailed] = useState({ reports: false, profiles: false });
    const [attempt, setAttempt] = useState(0);
    useEffect2(() => {
      if (!open2) return;
      setFailed({ reports: false, profiles: false });
      const fail = (what) => (e) => {
        console.error(e);
        setFailed((f) => ({ ...f, [what]: true }));
      };
      const cardsOf = (uids) => ctx.social.getCards([...new Set(uids)]).catch(() => /* @__PURE__ */ new Map());
      db2.collection("reports").get({ source: "server" }).then(async (s) => {
        const list = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => reportedAt(b) - reportedAt(a));
        const cards = await cardsOf(list.map((r) => r.reported));
        setReports(list.map((r) => ({ ...r, person: cards.get(r.reported) })));
      }).catch(fail("reports"));
      loadProfiles().then(async (list) => {
        const cards = await cardsOf(list.map((p) => p.uid));
        setProfiles(list.map((p) => ({ ...p, username: cards.get(p.uid) ? cards.get(p.uid).username : null })));
      }).catch(fail("profiles"));
    }, [open2, attempt]);
    const retry = () => setAttempt((n) => n + 1);
    function remove(p) {
      if (!window.confirm(`Delete ${p.displayName || "this user"}\u2019s profile?`)) return;
      deleteProfile2(p.uid).then(
        () => setProfiles((list) => list.filter((x) => x.uid !== p.uid)),
        (e) => {
          console.error(e);
          window.alert("Couldn\u2019t delete the profile. Check your connection and try again.");
        }
      );
    }
    const person = (p) => ({ uid: p.uid, displayName: p.displayName || "Anonymous", username: p.username, photoURL: p.photoURL, isPrivate: p.isPrivate });
    return /* @__PURE__ */ React.createElement("div", { className: "social-card" }, /* @__PURE__ */ React.createElement("button", { className: "activity-more", "aria-expanded": open2, onClick: () => setOpen((o) => !o) }, "Admin"), open2 && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, "Reports"), failed.reports ? /* @__PURE__ */ React.createElement(Failed, { what: "reports", onRetry: retry }) : !reports ? /* @__PURE__ */ React.createElement(Loading, null) : reports.length === 0 ? /* @__PURE__ */ React.createElement("p", { className: "person-username" }, "None.") : reports.map((r) => /* @__PURE__ */ React.createElement(ReportRow, { key: r.id, report: r, person: r.person, db: db2, ctx, timeAgo: timeAgo2, onDone: () => setReports((list) => list.filter((x) => x.id !== r.id)) })), /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, "Everyone"), failed.profiles ? /* @__PURE__ */ React.createElement(Failed, { what: "profiles", onRetry: retry }) : !profiles ? /* @__PURE__ */ React.createElement(Loading, null) : profiles.map((p) => /* @__PURE__ */ React.createElement(PersonRow, { key: p.uid, person: person(p), ctx, actions: p.uid === ctx.uid ? /* @__PURE__ */ React.createElement("span", null) : /* @__PURE__ */ React.createElement("button", { className: "follow-btn small", onClick: (e) => {
      e.stopPropagation();
      remove(p);
    } }, "Delete") }))));
  }

  // src/app.jsx
  var { useState: useState2, useEffect: useEffect3, useRef: useRef3, useMemo: useMemo2, useCallback: useCallback2 } = React;
  var browserStore = {
    get(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    },
    remove(key) {
      try {
        localStorage.removeItem(key);
      } catch {
      }
    }
  };
  var LIST_KEYS = { movies: "movi-ranked-list", tvShows: "movi-tv-ranked-list", watchlist: "movi-watchlist", tvWatchlist: "movi-tv-watchlist" };
  function parseList(text2) {
    try {
      const list = JSON.parse(text2);
      return Array.isArray(list) ? list.filter((m) => m && m.id != null) : null;
    } catch {
      return null;
    }
  }
  function storedOwner() {
    try {
      return JSON.parse(browserStore.get("movi-sync")).owner;
    } catch {
      return void 0;
    }
  }
  var IMPORT_KEY = "movi-import-backup";
  function readImport() {
    try {
      const record = JSON.parse(browserStore.get(IMPORT_KEY));
      return record && record.uid && Array.isArray(record.imported) ? record : null;
    } catch {
      return null;
    }
  }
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
  var GENRE_MAP = { 28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary", 18: "Drama", 10751: "Family", 14: "Fantasy", 36: "History", 27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance", 878: "Sci-Fi", 10770: "TV Movie", 53: "Thriller", 10752: "War", 37: "Western" };
  var TV_GENRE_MAP = { 10759: "Action & Adventure", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary", 18: "Drama", 10751: "Family", 10762: "Kids", 9648: "Mystery", 10763: "News", 10764: "Reality", 10765: "Sci-Fi & Fantasy", 10766: "Soap", 10767: "Talk", 10768: "War & Politics", 37: "Western" };
  var seen = /* @__PURE__ */ new Set();
  var MOVIE_DB = MOVIE_DATA.map(([id, title, year, genre, poster]) => ({ id, title, year: String(year), genre, poster })).filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
  var tvSeen = /* @__PURE__ */ new Set();
  var TV_DB = (typeof TV_DATA !== "undefined" ? TV_DATA : []).map(([id, title, year, genre, poster]) => ({ id, title, year: String(year), genre, poster })).filter((m) => {
    if (tvSeen.has(m.id)) return false;
    tvSeen.add(m.id);
    return true;
  });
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
  async function askTMDB(path, query) {
    const params = new URLSearchParams({ api_key: TMDB_API_KEY, language: "en-US", ...query });
    const resp = await fetch(`https://api.themoviedb.org/3/${path}?${params}`);
    if (!resp.ok) throw Object.assign(new Error("TMDB " + resp.status), { status: resp.status });
    return resp.json();
  }
  function titlesFrom(results, isTV) {
    const genres = isTV ? TV_GENRE_MAP : GENRE_MAP;
    return (results || []).filter((m) => m && (isTV ? m.name : m.title)).map((m) => ({
      id: m.id,
      title: isTV ? m.name : m.title,
      year: ((isTV ? m.first_air_date : m.release_date) || "").slice(0, 4),
      genre: m.genre_ids && genres[m.genre_ids[0]] || "Drama",
      poster: m.poster_path || null,
      rating: m.vote_average || null
    }));
  }
  async function searchTMDB(query, isTV) {
    const data = await askTMDB(isTV ? "search/tv" : "search/movie", { query, include_adult: false, page: 1 });
    return titlesFrom(data.results, isTV);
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
      onToast("Link copied");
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
  function truncateToWidth(ctx, text2, maxW) {
    if (ctx.measureText(text2).width <= maxW) return text2;
    var lo = 0, hi = text2.length;
    while (lo < hi) {
      var mid = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(text2.slice(0, mid) + "\u2026").width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return text2.slice(0, lo).replace(/\s+$/, "") + "\u2026";
  }
  function wrapText(ctx, text2, maxW, maxLines) {
    var words = String(text2 == null ? "" : text2).split(/\s+/).filter(Boolean);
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
  function fitText(ctx, text2, maxW, maxLines, sizes, weight, family) {
    for (var i = 0; i < sizes.length; i++) {
      ctx.font = weight + " " + sizes[i] + "px " + family;
      var lines = wrapText(ctx, text2, maxW, maxLines);
      var clipped = lines.some(function(l) {
        return l.slice(-1) === "\u2026";
      });
      if (!clipped) return { size: sizes[i], lines };
    }
    var small = sizes[sizes.length - 1];
    ctx.font = weight + " " + small + "px " + family;
    return { size: small, lines: wrapText(ctx, text2, maxW, maxLines) };
  }
  function trackedWidth(ctx, text2, tracking) {
    var w = 0;
    for (var i = 0; i < text2.length; i++) w += ctx.measureText(text2[i]).width + tracking;
    return w - (text2.length ? tracking : 0);
  }
  function drawTracked(ctx, text2, cx, y, tracking, align) {
    var total = trackedWidth(ctx, text2, tracking);
    var x = align === "left" ? cx : align === "right" ? cx - total : cx - total / 2;
    var prev = ctx.textAlign;
    ctx.textAlign = "left";
    for (var i = 0; i < text2.length; i++) {
      ctx.fillText(text2[i], x, y);
      x += ctx.measureText(text2[i]).width + tracking;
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
        document.fonts.load('italic 500 28px "Fraunces"', glyphs + SHARE_TAGLINE + SHARE_TAGLINE_TV + "My first ranked show movie TV \u2019s ranking \xB7 ranked" + digits),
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
    var first = firstName(opts.displayName);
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
  async function extractLetterboxdRatings(file) {
    let bytes;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      throw new Error("That file couldn\u2019t be read.");
    }
    let text2;
    if (bytes[0] === 80 && bytes[1] === 75) {
      let zip, name;
      try {
        zip = await JSZip.loadAsync(bytes);
      } catch (e) {
        console.error("Couldn't open the ZIP file:", e);
        throw new Error("This ZIP file is damaged.");
      }
      name = ratingsFileName(Object.keys(zip.files));
      if (!name) throw new Error("This ZIP file has no ratings.csv. Is it Letterboxd\u2019s export?");
      try {
        text2 = await zip.files[name].async("string");
      } catch {
        throw new Error("This ZIP file is damaged.");
      }
    } else {
      text2 = new TextDecoder().decode(bytes);
    }
    let entries;
    try {
      entries = parseLetterboxdRatings(text2);
    } catch (e) {
      throw new Error(e.message === "CSV file is empty" ? "There are no ratings in this file." : "This doesn\u2019t look like Letterboxd\u2019s ratings.");
    }
    if (!entries.length) throw new Error("There are no rated movies in this file.");
    return entries;
  }
  async function searchTMDBFor(title, year) {
    const url = `${TMDB_SEARCH_URL}?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(title)}&include_adult=false&language=en-US&page=1${year ? `&year=${year}` : ""}`;
    for (let attempt = 0; ; attempt++) {
      try {
        const resp = await fetch(url);
        if (resp.ok) return (await resp.json()).results || [];
        if ([400, 404, 422].includes(resp.status)) return [];
        throw new Error("TMDB answered " + resp.status);
      } catch (e) {
        if (attempt === 2) throw e;
        await new Promise((r) => setTimeout(r, 700 * 2 ** attempt));
      }
    }
  }
  async function lookupTMDB(title, year) {
    for (const y of year ? [year, ""] : [""]) {
      const m = (await searchTMDBFor(title, y))[0];
      if (!m) continue;
      const baseGenre = m.genre_ids && m.genre_ids.length ? GENRE_MAP[m.genre_ids[0]] || "Drama" : "Drama";
      return { id: m.id, title: m.title, year: m.release_date ? m.release_date.slice(0, 4) : "", genre: baseGenre, poster: m.poster_path || null, rating: m.vote_average || null };
    }
    return null;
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
  async function adminSaveProfile(uid, movies, tvShows, before) {
    const toSave = (m) => ({ id: m.id, title: m.title, year: m.year, genre: m.genre, poster: m.poster, rating: m.rating || null });
    const gone2 = (was, now) => {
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
    const goneMovies = gone2(before.movies, movies), goneShows = gone2(before.tvShows, tvShows);
    if (goneMovies.length) fields["removed.movies"] = arrayUnion(...goneMovies);
    if (goneShows.length) fields["removed.tvShows"] = arrayUnion(...goneShows);
    const ref = db.collection("profiles").doc(uid);
    await db.runTransaction(async (tx) => {
      const now = await tx.get(ref);
      if (!now.exists || (now.data().rev || 0) !== (before.rev || 0)) throw Object.assign(new Error("changed"), { code: "changed" });
      tx.update(ref, fields);
    });
  }
  var deleteProfile = (uid) => db.runTransaction(async (tx) => {
    tx.delete(db.collection("profiles").doc(uid));
  });
  async function loadAllProfiles() {
    const snap = await db.collection("profiles").orderBy("updatedAt", "desc").limit(200).get({ source: "server" });
    return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  }
  var POPULAR_MOVIE_IDS = [278, 155, 13, 550, 27205, 603, 680, 329, 597, 98, 862, 8587, 12, 105, 76341, 157336, 872585, 361743, 545611, 496243, 475557, 346698, 693134, 533535, 402431, 299534, 299536, 24428, 1726, 118340, 284054, 293660, 263115, 324857, 634649, 414906, 109445, 277834, 354912, 301528, 10681, 585, 38, 37799, 106646, 562, 949, 807, 274, 769, 500, 115, 578, 694, 348, 679, 62, 85, 10193, 14160, 9806, 2062, 244786, 1124, 77, 6977, 24, 73, 7345, 210577, 335984, 78, 37165, 68718, 16869, 424, 424694, 332562, 419430, 530915, 374720, 313369];
  var POPULAR_TV_IDS = [1396, 1399, 66732, 1418, 60735, 456, 1402, 1668, 63174, 71446, 82856, 76479, 1100, 95557, 84958, 2316, 94997, 93405, 60574, 62560, 87108, 85552, 100088, 114472, 71712, 44217, 1405, 63926, 31917, 67744, 69478, 32726, 4614, 1434, 2190, 1622, 246, 84773, 1395, 1104, 2382, 72879, 61889, 96677, 2734, 61175, 4607, 68507, 75006, 71789];
  var browseLists2 = {};
  function browseFor(isTV) {
    const key = isTV ? "tv" : "movie";
    if (!browseLists2[key]) {
      const place = "movi-browse-" + key;
      browseLists2[key] = createBrowse({
        isTV,
        year: (/* @__PURE__ */ new Date()).getFullYear(),
        catalog: isTV ? TV_DB : MOVIE_DB,
        popular: isTV ? POPULAR_TV_IDS : POPULAR_MOVIE_IDS,
        // Titles without a poster are left out of these lists, but not out of a search.
        fetchPage: (path, query, page) => askTMDB(path, { ...query, page }).then((data) => ({ movies: titlesFrom(data.results, isTV).filter((m) => m.poster), totalPages: data.total_pages || 1 })),
        saved: {
          get() {
            try {
              return JSON.parse(sessionStorage.getItem(place));
            } catch (e) {
              return null;
            }
          },
          set(value) {
            try {
              sessionStorage.setItem(place, JSON.stringify(value));
            } catch (e) {
            }
          }
        }
      });
    }
    return browseLists2[key];
  }
  function NytTag({ id, isTV }) {
    var rank = nytRankFor(id, isTV);
    if (!rank) return null;
    return /* @__PURE__ */ React.createElement(React.Fragment, null, " \xB7 ", /* @__PURE__ */ React.createElement("span", { className: "nyt-tag", title: "#" + rank + " on NYT\u2019s " + NYT_LIST_INFO[isTV ? "tv" : "movie"].name }, "NYT #", rank));
  }
  function NytProgress({ list, rankedIds, watchlistIds, isTV }) {
    var seen2 = 0, want = 0;
    list.forEach(function(m) {
      if (rankedIds.has(m.id)) seen2++;
      else if (watchlistIds && watchlistIds.has(m.id)) want++;
    });
    var info = NYT_LIST_INFO[isTV ? "tv" : "movie"];
    return /* @__PURE__ */ React.createElement("div", { className: "nyt-progress" }, /* @__PURE__ */ React.createElement("div", { className: "nyt-progress-text" }, /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("strong", null, seen2), " of ", list.length, " ranked", want > 0 ? " \xB7 " + want + " on your watchlist" : ""), /* @__PURE__ */ React.createElement("a", { className: "nyt-source", href: info.url, target: "_blank", rel: "noopener noreferrer" }, "NYT list \u2197")), /* @__PURE__ */ React.createElement(
      "div",
      {
        className: "nyt-progress-bar",
        role: "progressbar",
        "aria-label": "Ranked from NYT\u2019s " + info.name,
        "aria-valuemin": "0",
        "aria-valuemax": list.length,
        "aria-valuenow": seen2
      },
      /* @__PURE__ */ React.createElement("div", { className: "nyt-progress-fill", style: { width: (list.length ? seen2 / list.length * 100 : 0) + "%" } })
    ));
  }
  function Recommendations({ onSelect, onOpen, rankedIds, watchlistIds, rankedList, isTV }) {
    const browse = browseFor(isTV);
    React.useSyncExternalStore(browse.subscribe, () => browse.version);
    const [expandedKey, setExpandedKey] = useState2(null);
    const ROW_STEP = 20;
    const [rowLimits, setRowLimits] = useState2({});
    const limitOf = (key) => rowLimits[key] || ROW_STEP;
    const gridRef = useRef3(null);
    useEffect3(() => {
      browse.load(rankedList);
    }, [browse, favorites(rankedList).join()]);
    const nytList = isTV ? NYT_TV : NYT_MOVIES;
    const nyt = nytList.length ? [{ key: "nyt", title: isTV ? "NYT\u2019s 100 Best TV Shows" : "NYT\u2019s 100 Best Movies", movies: nytList, nyt: true }] : [];
    const rows = nyt.concat(browse.lists.filter((list) => list.key !== "forYou" || rankedList.length >= ENOUGH_TO_SUGGEST).map((list) => {
      const shelf = browse.shelves[list.key];
      return {
        key: list.key,
        title: list.title,
        movies: shelf ? shelf.movies.filter((m) => !rankedIds.has(m.id)) : null,
        hasMore: !!shelf && !!shelf.nextPage,
        isLoading: browse.isGettingMore(list.key)
      };
    }).filter((row2) => !row2.movies || row2.movies.length || row2.hasMore));
    const expanded = expandedKey && rows.find((row2) => row2.key === expandedKey && row2.movies) || null;
    const dialog = useDialog(!!expanded, () => setExpandedKey(null), expanded && expanded.title);
    const loadMore = (key) => browse.loadMore(key, rankedIds);
    const shown = expanded ? expanded.movies.length : 0;
    useEffect3(() => {
      const grid = gridRef.current;
      if (expandedKey && grid && grid.scrollHeight <= grid.clientHeight + 300) loadMore(expandedKey);
    }, [expandedKey, shown]);
    function card(m, row2) {
      const isRanked = rankedIds.has(m.id), isWaiting = watchlistIds.has(m.id);
      const nytRank = row2.nyt ? nytRankFor(m.id, isTV) : null;
      return /* @__PURE__ */ React.createElement(
        "button",
        {
          key: m.id,
          type: "button",
          className: "rec-card" + (isRanked ? " ranked" : ""),
          "aria-label": `${isRanked ? "" : "Rank "}${m.title}${m.year ? ", " + m.year : ""}${isRanked ? ", ranked" : isWaiting ? ", on your watchlist" : ""}`,
          onClick: () => {
            setExpandedKey(null);
            if (isRanked) onOpen(m);
            else onSelect(m);
          }
        },
        nytRank && /* @__PURE__ */ React.createElement("span", { className: "rec-card-nyt-rank" }, nytRank),
        isRanked && /* @__PURE__ */ React.createElement("span", { className: "rec-card-badge" }, "Ranked"),
        isWaiting && !isRanked && /* @__PURE__ */ React.createElement("span", { className: "rec-card-badge" }, "\u2605"),
        /* @__PURE__ */ React.createElement(
          Poster,
          {
            poster: m.poster,
            title: m.title,
            style: { width: "100%", height: "auto", aspectRatio: "2/3", borderRadius: 8 }
          }
        ),
        /* @__PURE__ */ React.createElement("span", { className: "rec-card-title" }, m.title),
        /* @__PURE__ */ React.createElement("span", { className: "rec-card-year" }, m.year)
      );
    }
    function scrolledRow(e, row2) {
      const el = e.currentTarget;
      if (el.scrollLeft + el.clientWidth < el.scrollWidth - 300) return;
      if (limitOf(row2.key) < row2.movies.length) setRowLimits((prev) => ({ ...prev, [row2.key]: limitOf(row2.key) + ROW_STEP }));
      else loadMore(row2.key);
    }
    return /* @__PURE__ */ React.createElement("div", { className: "recs-section" }, browse.offline && /* @__PURE__ */ React.createElement("p", { className: "recs-offline", role: "status" }, "Couldn\u2019t reach TMDB, so these are titles saved on Movirank. ", /* @__PURE__ */ React.createElement("button", { type: "button", onClick: () => browse.load(rankedList, true) }, "Try again")), rows.map((row2) => /* @__PURE__ */ React.createElement("section", { key: row2.key, className: "recs-category", "aria-label": row2.title }, /* @__PURE__ */ React.createElement("h2", { className: "recs-category-heading" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "recs-category-title", disabled: !row2.movies, onClick: () => {
      setExpandedKey(row2.key);
    } }, row2.title, " ", /* @__PURE__ */ React.createElement("span", { className: "expand-hint" }, "See all \u203A"))), row2.nyt && /* @__PURE__ */ React.createElement(NytProgress, { list: row2.movies, rankedIds, watchlistIds, isTV }), /* @__PURE__ */ React.createElement("div", { className: "recs-row", "aria-busy": !row2.movies, onScroll: row2.movies ? (e) => scrolledRow(e, row2) : void 0 }, row2.movies ? row2.movies.slice(0, limitOf(row2.key)).map((m) => card(m, row2)) : Array.from({ length: 8 }, (_, i) => /* @__PURE__ */ React.createElement("div", { key: i, className: "rec-card rec-card-loading", "aria-hidden": "true" }, /* @__PURE__ */ React.createElement("div", { className: "poster-placeholder" }))), row2.isLoading && /* @__PURE__ */ React.createElement("div", { className: "recs-row-loader" }, /* @__PURE__ */ React.createElement("div", { className: "recs-spinner" }))))), expanded && /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-overlay", ...dialog.backdrop }, /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-modal", ...dialog.box }, /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-header" }, /* @__PURE__ */ React.createElement("h2", null, expanded.title), /* @__PURE__ */ React.createElement("button", { type: "button", className: "expanded-cat-close", "aria-label": "Close", onClick: () => setExpandedKey(null) }, "\xD7")), expanded.nyt && /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-sub" }, /* @__PURE__ */ React.createElement(NytProgress, { list: expanded.movies, rankedIds, watchlistIds, isTV })), /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-grid", ref: gridRef, onScroll: (e) => {
      const el = e.currentTarget;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 300) loadMore(expanded.key);
    } }, expanded.movies.map((m) => card(m, expanded)), expanded.isLoading && /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-loader" }, /* @__PURE__ */ React.createElement("div", { className: "recs-spinner" })), !expanded.isLoading && !expanded.hasMore && /* @__PURE__ */ React.createElement("div", { className: "expanded-cat-end" }, "That\u2019s all.")))));
  }
  function SearchBar({ onSelect, onBookmark, onRerank, rankedIds, watchlistIds, isTV, forWatchlist }) {
    const [query, setQuery] = useState2("");
    const [open2, setOpen] = useState2(false);
    const [online, setOnline] = useState2({ query: "", titles: [], failed: false });
    const containerRef = useRef3(null);
    const noun = isTV ? "TV show" : "movie";
    const text2 = query.trim();
    const isLong = [...text2].length >= 2;
    const own = useMemo2(() => searchTitles(text2, isTV ? TV_DB : MOVIE_DB), [text2, isTV]);
    useEffect3(() => {
      if (!isLong) return;
      let live = true;
      const timer = setTimeout(() => {
        searchTMDB(text2, isTV).then((titles) => ({ titles, failed: false }), (e) => {
          console.error("TMDB search error:", e);
          return { titles: [], failed: true };
        }).then((answer) => {
          if (live) setOnline({ query: text2, ...answer });
        });
      }, 350);
      return () => {
        live = false;
        clearTimeout(timer);
      };
    }, [text2, isTV]);
    const answered = isLong && online.query === text2;
    const results = useMemo2(() => mixed([own.concat(answered ? online.titles : [])]), [own, answered, online]);
    useEffect3(() => {
      function handleClick(e) {
        if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false);
      }
      document.addEventListener("mousedown", handleClick);
      return () => document.removeEventListener("mousedown", handleClick);
    }, []);
    function choose(movie) {
      setQuery("");
      setOpen(false);
      if (!forWatchlist && rankedIds.has(movie.id)) onRerank(movie);
      else onSelect(movie);
    }
    const label = forWatchlist ? `Search for a ${noun} to add` : `Search for a ${noun} to rank`;
    return /* @__PURE__ */ React.createElement(
      "div",
      {
        className: "search-section",
        ref: containerRef,
        onKeyDown: (e) => {
          if (e.key === "Escape") setOpen(false);
        },
        onBlur: (e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }
      },
      /* @__PURE__ */ React.createElement(
        "input",
        {
          className: "search-input",
          type: "text",
          placeholder: label,
          "aria-label": label,
          autoComplete: "off",
          value: query,
          onChange: (e) => {
            setQuery(e.target.value);
            setOpen(true);
          },
          onFocus: () => setOpen(true)
        }
      ),
      open2 && text2 && /* @__PURE__ */ React.createElement("div", { className: "search-results" }, results.map((m) => {
        const isRanked = rankedIds.has(m.id), isWaiting = watchlistIds.has(m.id);
        const isDone = forWatchlist && (isRanked || isWaiting);
        const state = forWatchlist ? isRanked ? "Ranked" : isWaiting ? "Added" : null : isRanked ? "Re-rank" : null;
        return /* @__PURE__ */ React.createElement("div", { key: m.id, className: "search-item" + (isDone ? " done" : "") }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "search-item-pick", disabled: isDone, onClick: () => choose(m) }, /* @__PURE__ */ React.createElement(Poster, { poster: m.poster, title: m.title, className: "search-item-poster" }), /* @__PURE__ */ React.createElement("span", { className: "search-item-info" }, /* @__PURE__ */ React.createElement("span", { className: "search-item-title" }, m.title), /* @__PURE__ */ React.createElement("span", { className: "search-item-year" }, [m.year, m.genre].filter(Boolean).join(" \xB7 "))), state && /* @__PURE__ */ React.createElement("span", { className: "search-item-dupe" + (isDone ? "" : " rerank") }, state)), onBookmark && !isRanked && /* @__PURE__ */ React.createElement(
          "button",
          {
            type: "button",
            className: `bookmark-btn ${isWaiting ? "bookmarked" : ""}`,
            disabled: isWaiting,
            onClick: () => onBookmark(m),
            title: isWaiting ? "On your watchlist" : "Add to watchlist",
            "aria-label": isWaiting ? `${m.title} is on your watchlist` : `Add ${m.title} to watchlist`
          },
          isWaiting ? "\u2605" : "\u2606"
        ));
      }), isLong && !answered && /* @__PURE__ */ React.createElement("div", { className: "search-note", role: "status" }, "Searching TMDB\u2026"), answered && online.failed && /* @__PURE__ */ React.createElement("div", { className: "search-note", role: "status" }, "Couldn\u2019t search TMDB. Check your connection and try again."), answered && !online.failed && !results.length && /* @__PURE__ */ React.createElement("div", { className: "search-note", role: "status" }, "Nothing called \u201C", text2, "\u201D on TMDB."), (answered || !isLong) && /* @__PURE__ */ React.createElement("button", { type: "button", className: "search-add-custom", onClick: () => choose({ id: "custom_" + Date.now(), title: text2, year: "", genre: "", poster: null }) }, /* @__PURE__ */ React.createElement("span", { className: "search-add-icon" }, "+"), /* @__PURE__ */ React.createElement("span", null, "Add \u201C", text2, "\u201D as your own ", noun)))
    );
  }
  function ConfirmBox({ title, children, yes, onYes, onNo }) {
    const box = usePopup(onNo);
    return /* @__PURE__ */ React.createElement("div", { className: "confirm-overlay" }, /* @__PURE__ */ React.createElement("div", { className: "confirm-box", ref: box, tabIndex: -1, role: "alertdialog", "aria-modal": "true", "aria-label": title }, /* @__PURE__ */ React.createElement("h3", null, title), children && /* @__PURE__ */ React.createElement("p", null, children), /* @__PURE__ */ React.createElement("div", { className: "confirm-btns" }, /* @__PURE__ */ React.createElement("button", { className: "confirm-yes", onClick: onYes }, yes), /* @__PURE__ */ React.createElement("button", { className: "confirm-no", onClick: onNo }, "Cancel"))));
  }
  function ComparisonCard({ movie, onClick, score, state }) {
    return /* @__PURE__ */ React.createElement("button", { type: "button", className: "comparison-card" + (state ? " is-" + state : ""), onClick, "aria-label": `I prefer ${movie.title}` }, /* @__PURE__ */ React.createElement(Poster, { poster: movie.poster, title: movie.title, size: "lg" }), /* @__PURE__ */ React.createElement("span", { className: "comparison-card-info" }, /* @__PURE__ */ React.createElement("span", { className: "comparison-card-title" }, movie.title), /* @__PURE__ */ React.createElement("span", { className: "comparison-card-year" }, [movie.year, movie.genre].filter(Boolean).join(" \xB7 "), score !== void 0 && /* @__PURE__ */ React.createElement("span", { className: `score-badge ${scoreClass(score)}`, style: { marginLeft: 8, fontSize: "0.7rem", padding: "2px 6px" } }, score.toFixed(1))), /* @__PURE__ */ React.createElement("span", { className: "comparison-label" }, "I prefer this")));
  }
  function ComparisonView({ session, onChoice, onCancel, onWatchlist }) {
    if (!session || session.done) return null;
    return /* @__PURE__ */ React.createElement(Matchup, { session, onChoice, onCancel, onWatchlist });
  }
  function Matchup({ session, onChoice, onCancel, onWatchlist }) {
    const { newMovie, compareMovie, step, maxSteps } = session;
    const [picked, setPicked] = useState2(null);
    const settling = useRef3(null);
    const choice = useRef3(onChoice);
    choice.current = onChoice;
    function settle() {
      clearTimeout(settling.current);
      settling.current = null;
    }
    useEffect3(() => settle, [step, newMovie.id]);
    const box = usePopup(() => {
      settle();
      onCancel();
    });
    function choose(preferNew) {
      if (settling.current) return;
      setPicked({ step, preferNew });
      settling.current = setTimeout(() => {
        settling.current = null;
        choice.current(preferNew);
      }, 200);
    }
    const stateOf = (isNew) => !picked || picked.step !== step ? null : picked.preferNew === isNew ? "winning" : "losing";
    let compareScore;
    if (session.phase === 1) {
      const globalMid = globalIndexOf(session.list, session.genreList[session.mid]);
      compareScore = globalMid >= 0 ? getScore(globalMid, session.list.length) : void 0;
    } else {
      compareScore = getScore(session.mid, session.list.length);
    }
    const total = Math.max(maxSteps, 1), current = Math.min(step + 1, total);
    return /* @__PURE__ */ React.createElement("div", { className: "comparison-overlay" }, /* @__PURE__ */ React.createElement("div", { className: "comparison-box", ref: box, tabIndex: -1, role: "dialog", "aria-modal": "true", "aria-label": "Which do you prefer?" }, /* @__PURE__ */ React.createElement("div", { className: "comparison-title" }, "Which do you ", /* @__PURE__ */ React.createElement("em", null, "prefer?")), /* @__PURE__ */ React.createElement("div", { className: "comparison-strip", "aria-hidden": "true" }, Array.from({ length: total }, (_, i) => /* @__PURE__ */ React.createElement("span", { key: i, className: "comparison-strip-cell" + (i < step ? " filled" : "") + (i === current - 1 ? " current" : "") }))), /* @__PURE__ */ React.createElement("div", { className: "comparison-strip-text", role: "status" }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, current, " of ", total), /* @__PURE__ */ React.createElement("span", { className: "visually-hidden" }, "Matchup ", current, " of ", total, ": ", newMovie.title, " or ", compareMovie.title)), /* @__PURE__ */ React.createElement("div", { className: "comparison-cards" }, /* @__PURE__ */ React.createElement(ComparisonCard, { movie: newMovie, onClick: () => choose(true), state: stateOf(true) }), /* @__PURE__ */ React.createElement(ComparisonCard, { movie: compareMovie, onClick: () => choose(false), score: compareScore, state: stateOf(false) })), /* @__PURE__ */ React.createElement("div", { className: "comparison-others" }, onWatchlist && /* @__PURE__ */ React.createElement("button", { className: "comparison-cancel", onClick: () => {
      settle();
      onWatchlist();
    }, style: { borderColor: "var(--gold)", color: "var(--gold)" } }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u2606 "), "Add to watchlist"), /* @__PURE__ */ React.createElement("button", { className: "comparison-cancel", onClick: () => choose(Math.random() < 0.5), style: { borderColor: "var(--accent)", color: "var(--accent-text)" } }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u{1F3B2} "), "Can\u2019t decide"), /* @__PURE__ */ React.createElement("button", { className: "comparison-cancel", onClick: () => {
      settle();
      onCancel();
    } }, "Cancel"))));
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
    useEffect3(function() {
      var missing2 = list.map((m) => m.id).filter((id) => /^\d+$/.test(String(id))).filter((id) => !genreBook[genreKey(id, isTV)] && !genreAsking.has(genreKey(id, isTV)));
      if (!missing2.length) return;
      missing2.forEach((id) => genreAsking.add(genreKey(id, isTV)));
      var queue = missing2.slice(), stopped = false, got = 0;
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
        missing2.forEach((id) => genreAsking.delete(genreKey(id, isTV)));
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
    const known2 = useCallback2((id) => genreBook[genreKey(id, isTV)], [isTV]);
    return [known2, found];
  }
  function RankedList({ list, onRemove, onClear, onShare, onShareCard, onMove, readOnly, user, onAddMovie, onBookmark, rankedIds, watchlistIds, itemLabel, onMovieClick, isPrivate, onTogglePrivate, canTogglePrivate = true, onImport, importToUndo, onUndoImport, loading }) {
    const [confirmClear, setConfirmClear] = useState2(false);
    const [confirmUndo, setConfirmUndo] = useState2(false);
    const [chosenGenre, setGenreFilter] = useState2(null);
    const [said, setSaid] = useState2("");
    const [dragIndex, setDragIndex] = useState2(null);
    const [overIndex, setOverIndex] = useState2(null);
    const [rankShowAll, setRankShowAll] = useState2(false);
    const RANK_INITIAL_LIMIT = 50;
    const listRef = useRef3(null);
    const isDraggingRef = useRef3(false);
    const startPosRef = useRef3({ x: 0, y: 0, index: null });
    const refocusRef = useRef3(null);
    const cloneRef = useRef3(null);
    const scrollIntervalRef = useRef3(null);
    const itemRectsRef = useRef3([]);
    const lastClientYRef = useRef3(0);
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
    const genreFilter = genres.length > 1 && genres.some((g) => g.name === chosenGenre) ? chosenGenre : null;
    useEffect3(() => {
      if (chosenGenre && !genreFilter) setGenreFilter(null);
    }, [chosenGenre, genreFilter]);
    const filteredList = useMemo2(
      () => genreFilter ? list.filter((m) => titleGenres(m, knownGenres(m.id)).includes(genreFilter)) : list,
      [list, genreFilter, knownGenres, genresFound]
    );
    useEffect3(() => {
      setGenreFilter(null);
    }, [isTV]);
    const displayList = !rankShowAll && filteredList.length > RANK_INITIAL_LIMIT ? filteredList.slice(0, RANK_INITIAL_LIMIT) : filteredList;
    const hasMoreRanked = filteredList.length > RANK_INITIAL_LIMIT && !rankShowAll;
    useEffect3(() => {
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
    function measureRows() {
      const listTop = listRef.current.getBoundingClientRect().top;
      itemRectsRef.current = Array.from(listRef.current.querySelectorAll(".ranked-item")).map((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top - listTop + listRef.current.scrollTop, height: r.height };
      });
    }
    function computeOverIndex(clientY) {
      if (!listRef.current) return null;
      if (listRef.current.children.length !== itemRectsRef.current.length) measureRows();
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
        } else return;
        setOverIndex(computeOverIndex(y));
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
      startPosRef.current = { x: e.clientX, y: e.clientY, index, id: displayList[index].id };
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
        if (listRef.current) measureRows();
        var items2 = listRef.current.querySelectorAll(".ranked-item");
        var srcEl = items2[sp.index];
        if (srcEl) {
          var rect = srcEl.getBoundingClientRect();
          var clone = srcEl.cloneNode(true);
          clone.style.cssText = "position:fixed;z-index:9999;pointer-events:none;width:" + rect.width + "px;left:" + rect.left + "px;top:" + rect.top + "px;opacity:0.92;box-shadow:0 8px 32px rgba(0,0,0,0.35);transform:scale(1.02);border-radius:14px;transition:none;background:var(--surface);border:1px solid var(--accent);";
          clone.setAttribute("aria-hidden", "true");
          (listRef.current.closest(".app-theme") || document.body).appendChild(clone);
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
      if (isDraggingRef.current && startPosRef.current.index !== null) {
        moveTo(filteredList.findIndex((m) => m.id === startPosRef.current.id), computeOverIndex(e.clientY));
      }
      removeClone();
      stopAutoScroll();
      setDragIndex(null);
      setOverIndex(null);
      isDraggingRef.current = false;
      startPosRef.current = { x: 0, y: 0, index: null };
    }
    function moveTo(from, to) {
      if (from === -1 || to === null || !onMove) return false;
      const move = wholeListMove([from], to, filteredList.map((m) => indexMap.get(m.id)));
      if (!move) return false;
      const [source] = move.source, target = move.destination;
      onMove(list[source].id, target < list.length ? list[target].id : null);
      setSaid(`${list[source].title} is now number ${target > source ? target : target + 1}.`);
      return true;
    }
    function handleMoveKey(e, index) {
      const down = e.key === "ArrowDown";
      if (!down && e.key !== "ArrowUp") return;
      e.preventDefault();
      if (!moveTo(index, down ? index + 2 : index - 1)) return;
      refocusRef.current = filteredList[index].id;
      if (down && index === displayList.length - 1) setRankShowAll(true);
    }
    useEffect3(() => {
      if (refocusRef.current === null || !listRef.current) return;
      const at = displayList.findIndex((m) => m.id === refocusRef.current);
      const handle = at >= 0 && listRef.current.children[at].querySelector(".drag-handle");
      refocusRef.current = null;
      if (handle) handle.focus();
    }, [list, rankShowAll]);
    function handleDragCancel(e) {
      removeClone();
      stopAutoScroll();
      setDragIndex(null);
      setOverIndex(null);
      isDraggingRef.current = false;
      startPosRef.current = { x: 0, y: 0, index: null };
    }
    const noun = itemLabel || "movie";
    const heading = readOnly || onAddMovie ? "Ranking" : "My Ranking";
    const undoButton = importToUndo && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: () => setConfirmUndo(true), style: { background: "var(--surface2)" } }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u21A9"), " Undo import");
    const count = importToUndo ? importToUndo.imported.length : 0;
    const undoQuestion = confirmUndo && importToUndo && /* @__PURE__ */ React.createElement(ConfirmBox, { title: "Undo the import?", yes: "Undo import", onYes: () => {
      setConfirmUndo(false);
      onUndoImport();
    }, onNo: () => setConfirmUndo(false) }, importToUndo.before ? "The ranking it replaced comes back. Anything you\u2019ve ranked since stays." : count === 1 ? "Takes the movie it added off your ranking again." : `Takes the ${count} movies it added off your ranking again.`);
    if (total === 0 && !readOnly) {
      return /* @__PURE__ */ React.createElement("div", { className: "ranked-section" }, /* @__PURE__ */ React.createElement("div", { className: "ranked-header" }, /* @__PURE__ */ React.createElement("h2", null, heading)), /* @__PURE__ */ React.createElement("div", { className: "ranked-empty" }, /* @__PURE__ */ React.createElement("p", { "aria-hidden": "true" }, isTV ? "\u{1F4FA}" : "\u{1F3AC}"), loading ? /* @__PURE__ */ React.createElement("p", null, "Loading your ranking\u2026") : /* @__PURE__ */ React.createElement("p", null, "Nothing ranked yet. Choose a ", noun, " you\u2019ve seen to start your list."), user && !loading && (onImport || importToUndo) && /* @__PURE__ */ React.createElement("div", { className: "ranked-empty-btns" }, onImport && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: onImport }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u{1F4E5}"), " Import from Letterboxd"), undoButton)), undoQuestion);
    }
    if (total === 0 && readOnly) {
      return /* @__PURE__ */ React.createElement("div", { className: "ranked-section" }, /* @__PURE__ */ React.createElement("div", { className: "ranked-empty" }, /* @__PURE__ */ React.createElement("p", null, itemLabel === "TV show" ? "\u{1F4FA}" : "\u{1F3AC}"), /* @__PURE__ */ React.createElement("p", null, "No ", itemLabel || "movie", "s ranked yet.")));
    }
    return /* @__PURE__ */ React.createElement("div", { className: "ranked-section" }, /* @__PURE__ */ React.createElement("div", { className: "ranked-header" }, /* @__PURE__ */ React.createElement("h2", null, heading, " (", genreFilter ? `${filteredList.length} of ${total} \xB7 ${genreFilter}` : total, ")"), !readOnly && /* @__PURE__ */ React.createElement("div", { className: "ranked-header-btns" }, user && onTogglePrivate && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: `private-toggle ${isPrivate ? "active" : ""}`,
        onClick: onTogglePrivate,
        disabled: !canTogglePrivate,
        "aria-label": isPrivate ? "Private account. Make it public" : "Public account. Make it private",
        title: isPrivate ? "Make your account public" : "Make your account private"
      },
      /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, isPrivate ? "\u{1F512}" : "\u{1F513}"),
      " ",
      isPrivate ? "Private" : "Public"
    ), user && onImport && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: onImport, title: "Import from Letterboxd" }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u{1F4E5}"), " Import"), undoButton, user && onShare && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: onShare }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u{1F517}"), " Share"), onShareCard && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: () => onShareCard(list[0]) }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u{1F4E3}"), " Share card"), /* @__PURE__ */ React.createElement("button", { className: "clear-btn", onClick: () => setConfirmClear(true) }, "Clear all"))), genres.length > 1 && /* @__PURE__ */ React.createElement("div", { className: "genre-pills" }, /* @__PURE__ */ React.createElement("button", { className: "genre-pill" + (!genreFilter ? " active" : ""), "aria-pressed": !genreFilter, onClick: () => setGenreFilter(null) }, "All"), genres.map(({ name: g }) => /* @__PURE__ */ React.createElement("button", { key: g, className: "genre-pill" + (genreFilter === g ? " active" : ""), "aria-pressed": genreFilter === g, onClick: () => setGenreFilter(genreFilter === g ? null : g) }, g))), /* @__PURE__ */ React.createElement("div", { className: "ranked-list" + (dragIndex !== null ? " is-dragging" : ""), ref: listRef }, displayList.map((movie, displayIdx) => {
      var i = indexMap.has(movie.id) ? indexMap.get(movie.id) : list.indexOf(movie);
      const score = getScore(i, total);
      var itemClass = "ranked-item";
      if (dragIndex === displayIdx) itemClass += " dragging-source";
      if (i === 0) itemClass += " is-first";
      if (overIndex === displayIdx && overIndex !== dragIndex && overIndex !== dragIndex + 1) itemClass += " drop-before";
      if (overIndex === displayList.length && displayIdx === overIndex - 1 && dragIndex !== displayIdx) itemClass += " drop-after";
      const Row = onMovieClick ? "button" : "div";
      return /* @__PURE__ */ React.createElement("div", { key: movie.id, className: itemClass, style: { "--score-scale": Math.max(0.04, Math.min(1, score / 10)) } }, /* @__PURE__ */ React.createElement(
        Row,
        {
          className: "ranked-item-tap",
          onClick: onMovieClick && (() => onMovieClick(movie)),
          "aria-label": onMovieClick && `Number ${i + 1}, ${movie.title}, score ${score.toFixed(1)}`
        },
        /* @__PURE__ */ React.createElement("span", { className: "rank-number" }, i + 1),
        /* @__PURE__ */ React.createElement(
          Poster,
          {
            poster: movie.poster,
            title: movie.title,
            className: movie.poster ? "ranked-poster" : "ranked-poster-ph poster-placeholder"
          }
        ),
        /* @__PURE__ */ React.createElement("span", { className: "ranked-item-info" }, /* @__PURE__ */ React.createElement("span", { className: "ranked-item-title" }, movie.title), /* @__PURE__ */ React.createElement("span", { className: "ranked-item-year" }, [movie.year, movie.genre].filter(Boolean).join(" \xB7 "), /* @__PURE__ */ React.createElement(NytTag, { id: movie.id, isTV }))),
        /* @__PURE__ */ React.createElement("span", { className: `score-badge ${scoreClass(score)}` }, score.toFixed(1))
      ), !readOnly && onMove && /* @__PURE__ */ React.createElement(
        "button",
        {
          className: "drag-handle",
          onPointerDown: (e) => handleDragStart(e, displayIdx),
          onPointerMove: handleDragMove,
          onPointerUp: handleDragEnd,
          onPointerCancel: handleDragCancel,
          onKeyDown: (e) => handleMoveKey(e, displayIdx),
          "aria-label": `Move ${movie.title} with the up and down arrow keys`,
          title: "Drag to reorder"
        },
        "\u2807"
      ), !readOnly && /* @__PURE__ */ React.createElement("button", { className: "remove-btn", onClick: () => onRemove(movie.id), title: "Remove", "aria-label": `Remove ${movie.title}` }, "\u2715"), onBookmark && /* @__PURE__ */ React.createElement(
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
    })), hasMoreRanked && /* @__PURE__ */ React.createElement("button", { className: "show-more-ranked", onClick: () => setRankShowAll(true) }, "Show all ", filteredList.length, " ", noun, "s ", /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u25BC")), rankShowAll && filteredList.length > RANK_INITIAL_LIMIT && /* @__PURE__ */ React.createElement("button", { className: "show-more-ranked", onClick: () => setRankShowAll(false) }, "Show less ", /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u25B2")), /* @__PURE__ */ React.createElement("div", { className: "visually-hidden", role: "status" }, said), confirmClear && /* @__PURE__ */ React.createElement(
      ConfirmBox,
      {
        title: total === 1 ? `Remove your only ranked ${noun}?` : `Remove all ${total} ${noun}s from your ranking?`,
        yes: "Clear all",
        onYes: () => {
          onClear();
          setConfirmClear(false);
        },
        onNo: () => setConfirmClear(false)
      }
    ), undoQuestion);
  }
  var movieCount = (n) => `${n} ${n === 1 ? "movie" : "movies"}`;
  function LetterboxdImport({ onImport, onClose, ranked }) {
    const [step, setStep] = useState2("upload");
    const [problem, setProblem] = useState2("");
    const [progress, setProgress] = useState2({ current: 0, total: 0 });
    const [films, setFilms] = useState2([]);
    const [showFailed, setShowFailed] = useState2(false);
    const live = useRef3(true);
    useEffect3(() => {
      live.current = true;
      return () => {
        live.current = false;
      };
    }, []);
    const box = usePopup(step === "matching" ? null : onClose);
    function handleFile(e) {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      setProblem("");
      extractLetterboxdRatings(file).then(
        (entries) => {
          const seen2 = /* @__PURE__ */ new Set(), once = entries.filter((e2) => !seen2.has(e2.title + "|" + e2.year) && seen2.add(e2.title + "|" + e2.year));
          if (live.current) return match(once.map((entry) => ({ entry })));
        },
        (err) => {
          if (live.current) setProblem(err.message);
        }
      );
    }
    async function match(all) {
      const queue = all.map((film, i) => i).filter((i) => all[i].movie === void 0);
      let done = all.length - queue.length, lost = 0;
      const next = all.slice();
      setStep("matching");
      setProgress({ current: done, total: all.length });
      async function lookUp() {
        while (queue.length && lost < 4 && live.current) {
          const i = queue.shift(), { entry } = next[i];
          try {
            next[i] = { entry, movie: await lookupTMDB(entry.title, entry.year) };
            lost = 0;
          } catch (e) {
            console.error("Lookup failed:", e);
            lost++;
          }
          if (live.current) setProgress({ current: ++done, total: all.length });
        }
      }
      await Promise.all([1, 2, 3, 4].map(lookUp));
      if (!live.current) return;
      setFilms(next);
      setStep("results");
    }
    const found = orderMatches(films.filter((f) => f.movie).map((f) => ({ movie: f.movie, lbRating: f.entry.lbRating })));
    const missed = films.filter((f) => f.movie === null).map(({ entry }) => entry.title + (entry.year ? ` (${entry.year})` : ""));
    const unasked = films.filter((f) => f.movie === void 0).length;
    const has = new Set(ranked.map((m) => String(m.id))), gets = new Set(found.map((m) => String(m.movie.id)));
    const added = found.filter((m) => !has.has(String(m.movie.id))).length, already = found.length - added;
    const leaving = ranked.filter((m) => !gets.has(String(m.id))).length;
    let content;
    if (step === "upload") {
      content = /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("h3", null, "Import from Letterboxd"), /* @__PURE__ */ React.createElement("p", null, "Bring in the movies you\u2019ve rated on Letterboxd. Each is placed by its stars among what you\u2019ve ranked: five stars near the top, half a star near the bottom."), /* @__PURE__ */ React.createElement("p", null, "On Letterboxd\u2019s website, signed in, open Settings, then Data, and export your data. Then choose the ZIP file here. ", /* @__PURE__ */ React.createElement("a", { href: "https://letterboxd.com/settings/data/", target: "_blank", rel: "noopener noreferrer" }, "Open Letterboxd\u2019s data page")), problem && /* @__PURE__ */ React.createElement("p", { className: "auth-error", role: "alert" }, problem), /* @__PURE__ */ React.createElement("label", { className: "import-file-input" }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u{1F4C1}"), " Choose file", /* @__PURE__ */ React.createElement("input", { type: "file", className: "visually-hidden", accept: ".zip,.csv,.txt", onChange: handleFile })), /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-cancel", onClick: onClose }, "Cancel")));
    } else if (step === "matching") {
      content = /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("h3", null, "Finding your movies\u2026"), /* @__PURE__ */ React.createElement("div", { className: "import-progress-bar", "aria-hidden": "true" }, /* @__PURE__ */ React.createElement("div", { className: "import-progress-fill", style: { width: (progress.total ? progress.current / progress.total * 100 : 0) + "%" } })), /* @__PURE__ */ React.createElement("div", { className: "import-status" }, progress.current, " of ", progress.total), /* @__PURE__ */ React.createElement("div", { className: "import-status" }, "Keep this page open until it\u2019s done."));
    } else if (step === "replace") {
      content = /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("h3", null, "Replace your ranking?"), /* @__PURE__ */ React.createElement("p", null, leaving === 0 ? "" : leaving === 1 ? "1 movie you\u2019ve ranked leaves. " : `${leaving} movies you\u2019ve ranked leave. `, found.length === 1 ? "The 1 movie from Letterboxd becomes your ranking." : `The ${found.length} movies from Letterboxd become your ranking, in the order of their stars.`, " You can undo this for a day."), /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: () => onImport(found, "replace") }, "Replace all"), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-cancel", onClick: () => setStep("results") }, "Cancel")));
    } else {
      content = /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("h3", null, found.length ? "Found your movies" : "Import from Letterboxd"), /* @__PURE__ */ React.createElement("div", { className: "import-results" }, !found.length && unasked > 0 ? null : found.length ? /* @__PURE__ */ React.createElement("div", { className: "import-success" }, "Found ", films.length - missed.length - unasked, " of ", movieCount(films.length), " on TMDB.") : /* @__PURE__ */ React.createElement("p", null, "None of the movies in this file could be found on TMDB."), unasked > 0 && /* @__PURE__ */ React.createElement("p", { role: "alert" }, !found.length ? "Couldn\u2019t reach TMDB." : `Couldn\u2019t look up ${movieCount(unasked)}.`, " Check your connection and try again."), missed.length > 0 && found.length > 0 && /* @__PURE__ */ React.createElement("button", { className: "import-failed-toggle", "aria-expanded": showFailed, onClick: () => setShowFailed(!showFailed) }, showFailed ? "Hide" : "Show", " the ", missed.length, " not found"), missed.length > 0 && (showFailed || !found.length) && /* @__PURE__ */ React.createElement("div", { className: "import-failed-list" }, missed.map((name, i) => /* @__PURE__ */ React.createElement("div", { key: i }, name))), found.length > 0 && ranked.length > 0 && /* @__PURE__ */ React.createElement("p", null, added === 0 ? "All of them are already in your ranking." : /* @__PURE__ */ React.createElement(React.Fragment, null, "Merge adds ", added === 1 ? "1 new movie" : `${added} new movies`, ".", already === 1 ? " 1 you\u2019ve ranked already stays where it is." : already > 1 ? ` ${already} you\u2019ve ranked already stay where they are.` : ""))), /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, unasked > 0 && /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: () => match(films) }, "Try again"), added > 0 && /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-primary", onClick: () => onImport(found, "merge") }, ranked.length ? "Merge" : `Import ${movieCount(added)}`), found.length > 0 && ranked.length > 0 && !unasked && /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: () => setStep("replace") }, "Replace all"), !found.length && !unasked && /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: () => setStep("upload") }, "Choose another file"), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-cancel", onClick: onClose }, "Cancel")));
    }
    return (
      // A click beside the window closes it only while there's nothing to lose.
      /* @__PURE__ */ React.createElement("div", { className: "import-overlay", onClick: step === "upload" ? onClose : void 0 }, /* @__PURE__ */ React.createElement("div", { className: "import-modal", ref: box, tabIndex: -1, role: "dialog", "aria-modal": "true", "aria-label": "Import from Letterboxd", onClick: (e) => e.stopPropagation() }, /* @__PURE__ */ React.createElement(React.Fragment, { key: step }, content)))
    );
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
  function TrophyShelf({ title, trophies, uid, onViewProfile }) {
    const [selected, setSelected] = useState2(null);
    if (!trophies || trophies.length === 0) return null;
    const open2 = selected === null ? null : trophies[selected];
    const winners = (t) => [t.winner, t.winner2].filter(Boolean);
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { className: "trophy-section-title" }, "\u{1F3C6} ", title), open2 && /* @__PURE__ */ React.createElement("div", { className: "trophy-explainer", role: "status" }, /* @__PURE__ */ React.createElement("button", { className: "trophy-explainer-close", "aria-label": "Close", onClick: () => setSelected(null) }, "\xD7"), /* @__PURE__ */ React.createElement("strong", null, open2.emoji, " ", open2.name), ": ", TROPHY_DESCRIPTIONS[open2.name] || "", ". ", open2.detail, ".", /* @__PURE__ */ React.createElement("div", { className: "trophy-explainer-people" }, winners(open2).filter((p) => p.uid !== uid).map((p) => /* @__PURE__ */ React.createElement("button", { key: p.uid, onClick: () => onViewProfile(p.uid) }, "See ", p.displayName || "their profile")))), /* @__PURE__ */ React.createElement("div", { className: "trophy-shelf" }, trophies.map((t, i) => /* @__PURE__ */ React.createElement(
      "button",
      {
        key: t.name,
        className: "trophy-card" + (selected === i ? " trophy-card-selected" : ""),
        "aria-expanded": selected === i,
        onClick: () => setSelected(selected === i ? null : i)
      },
      /* @__PURE__ */ React.createElement("span", { className: "trophy-emoji", "aria-hidden": "true" }, t.emoji),
      /* @__PURE__ */ React.createElement("span", { className: "trophy-name" }, t.name),
      /* @__PURE__ */ React.createElement("span", { className: "trophy-winner-row" }, winners(t).map((p) => /* @__PURE__ */ React.createElement(Avatar, { key: p.uid, person: p, size: null, className: "trophy-avatar", letterClass: "trophy-avatar-ph" })), /* @__PURE__ */ React.createElement("span", { className: "trophy-winner-name" }, t.winner2 ? winners(t).map((p) => (p.displayName || "Someone").split(" ")[0]).join(" & ") : t.winner.displayName || "Someone")),
      /* @__PURE__ */ React.createElement("span", { className: "trophy-detail" }, t.detail)
    ))));
  }
  function ProfileView({ uid, onBack, onAddMovie, onBookmark, rankedIds, tvRankedIds, watchlistIds, tvWatchlistIds, defaultTab, isAdmin, onTabChange, onMovieClick, ctx, myMovies, myTv, onToast, onReady }) {
    const [profile, setProfile] = useState2(null);
    const [card, setCard] = useState2(null);
    const [loading, setLoading] = useState2(true);
    const [failed, setFailed] = useState2(false);
    const [attempt, setAttempt] = useState2(0);
    const [profileTab, setProfileTab] = useState2(defaultTab || "movies");
    const [editedMovies, setEditedMovies] = useState2(null);
    const [editedTv, setEditedTv] = useState2(null);
    const [saving, setSaving] = useState2(false);
    const connected = ctx.connections.following.has(uid);
    useEffect3(() => {
      let on = true;
      setFailed(false);
      Promise.all([
        // An admin's changes are saved from these, so they get the titles as stored.
        social.visibleProfiles([uid], { raw: isAdmin }).then((list) => list[0] && { ...list[0], raw: isAdmin }),
        social.getCards([uid], { fresh: true }).then((m) => m.get(uid) || null)
      ]).then(([p, c]) => {
        if (!on) return;
        setProfile(p || null);
        setCard(c);
        setEditedMovies(p ? p.movies || [] : null);
        setEditedTv(p ? p.tvShows || [] : null);
        setLoading(false);
      }, (e) => {
        console.error("Profile couldn't load:", e);
        if (on) {
          setFailed(true);
          setLoading(false);
        }
      });
      return () => {
        on = false;
      };
    }, [uid, connected, ctx.uid, isAdmin, attempt]);
    useEffect3(() => {
      if (!loading) onReady(card);
    }, [loading, card]);
    const name = card && card.displayName || profile && profile.displayName || null;
    useEffect3(() => {
      if (!name) return;
      const previous = document.title;
      document.title = name + (card && card.username ? ` (@${card.username})` : "") + " \xB7 Movirank";
      return () => {
        document.title = previous;
      };
    }, [name, card && card.username]);
    if (loading) {
      return /* @__PURE__ */ React.createElement("div", { style: { textAlign: "center", padding: 60 } }, /* @__PURE__ */ React.createElement("div", { className: "spinner" }), /* @__PURE__ */ React.createElement("p", { style: { color: "var(--text-muted)", marginTop: 12 } }, "Loading rankings\u2026"));
    }
    if (failed) {
      return /* @__PURE__ */ React.createElement("div", { style: { textAlign: "center", padding: 60 }, role: "status" }, /* @__PURE__ */ React.createElement("p", { style: { color: "var(--text-muted)" } }, "Couldn\u2019t load this profile. Check your connection and try again."), /* @__PURE__ */ React.createElement("button", { className: "profile-back", onClick: () => {
        setLoading(true);
        setAttempt((n) => n + 1);
      } }, "Try again"), " ", /* @__PURE__ */ React.createElement("button", { className: "profile-back", onClick: onBack }, "\u2190 Back"));
    }
    const blocked = ctx.connections.blocked.has(uid);
    const heading = /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(Avatar, { person: { displayName: name, photoURL: card ? card.photoURL : profile && profile.photoURL }, size: null, className: "profile-avatar", letterClass: "profile-avatar-ph" }), /* @__PURE__ */ React.createElement("h1", { className: "profile-name" }, name || "Someone"));
    if (card && (!profile || blocked)) {
      return /* @__PURE__ */ React.createElement("div", { className: "profile-banner" }, heading, /* @__PURE__ */ React.createElement(ProfileHeader, { person: card, ctx, onToast }), /* @__PURE__ */ React.createElement("p", { className: "profile-locked" }, blocked ? "You blocked this person." : !card.isPrivate ? "These rankings aren\u2019t available." : /* @__PURE__ */ React.createElement(React.Fragment, null, "\u{1F512} This account is private. ", ctx.connections.requested.has(uid) ? "Your request is waiting for approval." : "Only followers they approve can see their rankings.")), /* @__PURE__ */ React.createElement("button", { className: "profile-back", onClick: onBack }, "\u2190 Back"));
    }
    if (!profile) {
      return /* @__PURE__ */ React.createElement("div", { style: { textAlign: "center", padding: 60 } }, /* @__PURE__ */ React.createElement("p", { style: { color: "var(--text-muted)" } }, "Profile not found."), /* @__PURE__ */ React.createElement("button", { className: "profile-back", onClick: onBack }, "\u2190 Back"));
    }
    const editable = isAdmin && !!profile.raw;
    const movieList = editable && editedMovies ? editedMovies : profile.movies || [];
    const tvList = editable && editedTv ? editedTv : profile.tvShows || [];
    const activeList = profileTab === "movies" ? movieList : tvList;
    const activeIds = profileTab === "movies" ? rankedIds : tvRankedIds;
    const activeWlIds = profileTab === "movies" ? watchlistIds : tvWatchlistIds;
    const counts = [
      movieList.length > 0 && `${movieList.length} ${movieList.length === 1 ? "movie" : "movies"}`,
      tvList.length > 0 && `${tvList.length} ${tvList.length === 1 ? "show" : "shows"}`
    ].filter(Boolean);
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
      try {
        await adminSaveProfile(uid, editedMovies || [], editedTv || [], profile);
        setAttempt((n) => n + 1);
      } catch (e) {
        console.error("Admin save failed:", e);
        onToast(e.code === "changed" ? "Their lists have changed since. Reload the page and try again." : "Couldn\u2019t save. Check your connection and try again.", 5e3);
      }
      setSaving(false);
    }
    const hasChanges = editable && (JSON.stringify(editedMovies) !== JSON.stringify(profile.movies || []) || JSON.stringify(editedTv) !== JSON.stringify(profile.tvShows || []));
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { className: "profile-banner" }, heading, card && /* @__PURE__ */ React.createElement(
      ProfileHeader,
      {
        person: card,
        ctx,
        onToast,
        score: ctx.uid && ctx.uid !== uid ? computeCompatibility(myMovies, myTv, movieList, tvList) : null
      }
    ), isAdmin && /* @__PURE__ */ React.createElement("div", { style: { color: "var(--gold)", fontSize: "0.75rem", fontWeight: 600, marginBottom: 4 } }, "ADMIN MODE", profile.isPrivate ? " \u{1F512} Private" : ""), counts.length > 0 && /* @__PURE__ */ React.createElement("div", { className: "profile-count" }, counts.join(" \xB7 "), " ranked"), /* @__PURE__ */ React.createElement("div", { className: "profile-subtabs", role: "tablist" }, [["movies", `Movies (${movieList.length})`], ["tv", `TV Shows (${tvList.length})`], ["diary", "Diary"]].map(([id, label]) => /* @__PURE__ */ React.createElement(
      "button",
      {
        key: id,
        role: "tab",
        "aria-selected": profileTab === id,
        className: `profile-subtab ${profileTab === id ? "active" : ""}`,
        onClick: () => {
          setProfileTab(id);
          if (id !== "diary") onTabChange(id);
        }
      },
      label
    ))), hasChanges && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "profile-back",
        onClick: handleAdminSave,
        style: { background: "#2e7d32", marginRight: 8 },
        disabled: saving
      },
      saving ? "Saving\u2026" : "Save changes"
    ), /* @__PURE__ */ React.createElement("button", { className: "profile-back", onClick: onBack }, "\u2190 Back")), profileTab === "diary" ? /* @__PURE__ */ React.createElement(DiaryList, { ctx, uid, onMovieClick: (movie, tv) => {
      onTabChange(tv ? "tv" : "movies");
      onMovieClick(movie);
    } }) : editable ? /* @__PURE__ */ React.createElement(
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
    const field = (label, value, set, props) => /* @__PURE__ */ React.createElement("input", { className: "auth-input", placeholder: label, "aria-label": label, value, onChange: (e) => set(e.target.value), ...props });
    if (!user && authMode === "signin") {
      return /* @__PURE__ */ React.createElement("form", { className: "auth-form", onSubmit: (e) => {
        e.preventDefault();
        onEmailSignIn();
      } }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "auth-back", onClick: () => setAuthMode(null) }, "\u2190 Back"), /* @__PURE__ */ React.createElement("h3", null, "Sign in"), authError && /* @__PURE__ */ React.createElement("div", { className: "auth-error", role: "alert" }, authError), field("Email", authEmail, setAuthEmail, { type: "email", name: "email", autoComplete: "username" }), field("Password", authPassword, setAuthPassword, { type: "password", name: "password", autoComplete: "current-password" }), /* @__PURE__ */ React.createElement("button", { type: "submit", className: "auth-form-submit" }, "Sign in"), /* @__PURE__ */ React.createElement("div", { className: "auth-form-footer" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "auth-link", onClick: onForgotPassword }, "Forgot password?")), /* @__PURE__ */ React.createElement("div", { className: "auth-form-footer" }, "Don\u2019t have an account?", " ", /* @__PURE__ */ React.createElement("button", { type: "button", className: "auth-link", onClick: () => setAuthMode("signup") }, "Create account")));
    }
    if (!user && authMode === "signup") {
      return /* @__PURE__ */ React.createElement("form", { className: "auth-form", onSubmit: (e) => {
        e.preventDefault();
        onEmailSignUp();
      } }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "auth-back", onClick: () => setAuthMode(null) }, "\u2190 Back"), /* @__PURE__ */ React.createElement("h3", null, "Create account"), authError && /* @__PURE__ */ React.createElement("div", { className: "auth-error", role: "alert" }, authError), field("Name", authDisplayName, setAuthDisplayName, { type: "text", name: "name", autoComplete: "name", maxLength: 50 }), field("Email", authEmail, setAuthEmail, { type: "email", name: "email", autoComplete: "username" }), field("Password (at least 6 characters)", authPassword, setAuthPassword, { type: "password", name: "password", autoComplete: "new-password" }), /* @__PURE__ */ React.createElement("button", { type: "submit", className: "auth-form-submit" }, "Create account"), /* @__PURE__ */ React.createElement("div", { className: "auth-form-footer" }, "Already have an account?", " ", /* @__PURE__ */ React.createElement("button", { type: "button", className: "auth-link", onClick: () => setAuthMode("signin") }, "Sign in")));
    }
    if (!user) {
      return /* @__PURE__ */ React.createElement("div", { className: "auth-bar", style: { flexDirection: "column", alignItems: "stretch", gap: "8px" } }, hint && /* @__PURE__ */ React.createElement("p", { className: "auth-hint" }, hint), /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-signin", onClick: onSignIn }, "Sign in with Google"), /* @__PURE__ */ React.createElement(AppleButton, { onClick: onAppleSignIn }), /* @__PURE__ */ React.createElement("div", { className: "auth-divider" }, "or"), /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-email", onClick: () => setAuthMode("signin") }, "Sign in with email"));
    }
    const shownAs = user.displayName || (user.email && !user.email.endsWith("@privaterelay.appleid.com") ? user.email : "Signed in with Apple");
    return /* @__PURE__ */ React.createElement("div", { className: "auth-bar" }, /* @__PURE__ */ React.createElement("div", { className: "auth-sync" }, /* @__PURE__ */ React.createElement("span", { className: "auth-sync-dot" + (syncStatus === "synced" ? "" : " pending") }), " ", { synced: "Synced", saving: "Saving\u2026", loading: "Syncing\u2026", blocked: "Sync off" }[syncStatus] || "Waiting to sync"), /* @__PURE__ */ React.createElement("div", { className: "auth-user" }, /* @__PURE__ */ React.createElement(Avatar, { person: { displayName: card ? card.displayName : shownAs, photoURL: user.photoURL }, size: null, className: "auth-avatar", letterClass: "auth-avatar-placeholder" }), /* @__PURE__ */ React.createElement("span", { className: "auth-name" }, card ? card.displayName : shownAs, card && /* @__PURE__ */ React.createElement("small", { className: "person-username" }, " @", card.username))), card !== void 0 && /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-signout", onClick: card ? onAccount : onRestore }, card ? "Account" : "Backups"), /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-signout", onClick: onSignOut }, "Sign out"));
  }
  function Backups({ uid, busy, onRestore, onDelete, onClose }) {
    const [items, setItems] = useState2(null);
    const [failed, setFailed] = useState2(false);
    const [restoring, setRestoring] = useState2(null);
    const box = usePopup(onClose);
    const load = useCallback2(() => {
      let live = true;
      setFailed(false);
      cloud.listBackups(uid).then((all) => {
        if (live) setItems(all);
      }, (e) => {
        console.error("Failed to load backups:", e);
        if (live) setFailed(true);
      });
      return () => {
        live = false;
      };
    }, [uid]);
    useEffect3(load, [load]);
    const nameOf = ({ label, data }) => backupName(label, data.savedAt && data.savedAt.toDate ? data.savedAt.toDate() : null);
    const holds = ({ movies = [], tvShows = [] }) => [
      movies.length && movieCount(movies.length),
      tvShows.length && `${tvShows.length} ${tvShows.length === 1 ? "show" : "shows"}`
    ].filter(Boolean).join(", ") || "Nothing ranked";
    return /* @__PURE__ */ React.createElement("div", { className: "import-overlay", onClick: onClose }, /* @__PURE__ */ React.createElement("div", { className: "import-modal", ref: box, tabIndex: -1, role: "dialog", "aria-modal": "true", "aria-label": "Backups", onClick: (e) => e.stopPropagation() }, /* @__PURE__ */ React.createElement("h3", null, "Backups"), /* @__PURE__ */ React.createElement("p", null, "A copy of your rankings is kept each day you use Movirank, and before a big removal such as Clear all. Restoring brings back missing titles and that copy\u2019s order. Anything you\u2019ve ranked since stays."), failed && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("p", { role: "alert" }, "Couldn\u2019t load your backups. Check your connection and try again."), /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: load }, "Try again"))), !failed && !items && /* @__PURE__ */ React.createElement("div", { className: "spinner" }), items && items.length === 0 && /* @__PURE__ */ React.createElement("p", null, "No backups yet."), items && items.map((item) => /* @__PURE__ */ React.createElement("div", { key: item.label, className: "backup-row" }, /* @__PURE__ */ React.createElement("span", null, nameOf(item), isBeforeRemoval(item.label) ? ", before a big removal" : "", /* @__PURE__ */ React.createElement("small", null, holds(item.data))), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", disabled: busy, "aria-label": `Restore ${nameOf(item)}`, onClick: () => setRestoring(item) }, "Restore"))), /* @__PURE__ */ React.createElement("div", { className: "import-btns" }, /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: onClose }, "Close")), onDelete && /* @__PURE__ */ React.createElement("div", { className: "social-links" }, /* @__PURE__ */ React.createElement("button", { className: "social-danger", onClick: onDelete }, "Delete account"))), restoring && /* @__PURE__ */ React.createElement("div", { onClick: (e) => e.stopPropagation() }, /* @__PURE__ */ React.createElement(ConfirmBox, { title: `Restore ${nameOf(restoring)}?`, yes: "Restore", onYes: () => onRestore(restoring.data), onNo: () => setRestoring(null) }, "Missing titles come back, and your lists take that copy\u2019s order. Nothing you\u2019ve ranked since is removed.")));
  }
  function StatsView({ rankedList, watchlist, isTV }) {
    const total = rankedList.length;
    if (total === 0) {
      return /* @__PURE__ */ React.createElement("div", { className: "stats-empty" }, "Rank some ", isTV ? "TV shows" : "movies", " to see your stats.");
    }
    const nytSeen = rankedList.filter((m) => nytRankFor(m.id, isTV)).length;
    const { watchlist: wlCount, topGenre, genres: genreSorted, decades: decadeSorted, insights } = computeStats(rankedList, { isTV, watchlist: (watchlist || []).length, nytSeen });
    const maxGenre = genreSorted[0] ? genreSorted[0][1] : 1;
    const maxDecade = decadeSorted.length ? Math.max(...decadeSorted.map((d) => d[1])) : 1;
    return /* @__PURE__ */ React.createElement("div", { className: "stats-content" }, /* @__PURE__ */ React.createElement("div", { className: "stats-cards" }, /* @__PURE__ */ React.createElement("div", { className: "stats-card" }, /* @__PURE__ */ React.createElement("div", { className: "stats-card-number" }, total), /* @__PURE__ */ React.createElement("div", { className: "stats-card-label" }, isTV ? "TV show" : "movie", total === 1 ? "" : "s", " ranked")), /* @__PURE__ */ React.createElement("div", { className: "stats-card" }, /* @__PURE__ */ React.createElement("div", { className: "stats-card-number" }, wlCount), /* @__PURE__ */ React.createElement("div", { className: "stats-card-label" }, "on your watchlist")), /* @__PURE__ */ React.createElement("div", { className: "stats-card" }, /* @__PURE__ */ React.createElement("div", { className: "stats-card-number stats-card-word" }, topGenre), /* @__PURE__ */ React.createElement("div", { className: "stats-card-label" }, "top genre")), /* @__PURE__ */ React.createElement("div", { className: "stats-card" }, /* @__PURE__ */ React.createElement("div", { className: "stats-card-number" }, genreSorted.length), /* @__PURE__ */ React.createElement("div", { className: "stats-card-label" }, genreSorted.length === 1 ? "genre" : "genres"))), /* @__PURE__ */ React.createElement("h4", { className: "stats-section-title" }, "Genres"), /* @__PURE__ */ React.createElement("div", { className: "stats-bar-chart" }, genreSorted.slice(0, 10).map(([genre, count]) => /* @__PURE__ */ React.createElement("div", { className: "stats-bar-row", key: genre }, /* @__PURE__ */ React.createElement("div", { className: "stats-bar-label" }, genre), /* @__PURE__ */ React.createElement("div", { className: "stats-bar-track" }, /* @__PURE__ */ React.createElement("div", { className: "stats-bar-fill", style: {
      width: Math.round(count / maxGenre * 100) + "%"
    } })), /* @__PURE__ */ React.createElement("div", { className: "stats-bar-count" }, count)))), /* @__PURE__ */ React.createElement("h4", { className: "stats-section-title" }, "By decade"), /* @__PURE__ */ React.createElement("div", { className: "stats-bar-chart" }, decadeSorted.map(([decade, count]) => /* @__PURE__ */ React.createElement("div", { className: "stats-bar-row", key: decade }, /* @__PURE__ */ React.createElement("div", { className: "stats-bar-label" }, decade), /* @__PURE__ */ React.createElement("div", { className: "stats-bar-track" }, /* @__PURE__ */ React.createElement("div", { className: "stats-bar-fill", style: {
      width: Math.round(count / maxDecade * 100) + "%"
    } })), /* @__PURE__ */ React.createElement("div", { className: "stats-bar-count" }, count)))), insights.length > 0 && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("h4", { className: "stats-section-title" }, "Insights"), /* @__PURE__ */ React.createElement("div", { className: "stats-insights" }, insights.map((ins, i) => /* @__PURE__ */ React.createElement("div", { className: "stats-insight", key: i }, /* @__PURE__ */ React.createElement("span", { className: "stats-insight-icon", "aria-hidden": "true" }, ins.icon), /* @__PURE__ */ React.createElement("span", null, ins.text))))));
  }
  function Toast({ message, actionLabel, onAction, secondLabel, onSecond }) {
    return /* @__PURE__ */ React.createElement("div", { role: "status" }, message && /* @__PURE__ */ React.createElement("div", { className: "toast" }, /* @__PURE__ */ React.createElement("span", { className: "toast-text" }, message), (actionLabel || secondLabel) && /* @__PURE__ */ React.createElement("span", { className: "toast-actions" }, actionLabel && onAction && /* @__PURE__ */ React.createElement("button", { className: "toast-action", onClick: onAction }, actionLabel), secondLabel && onSecond && /* @__PURE__ */ React.createElement("button", { className: "toast-action", onClick: onSecond }, secondLabel))));
  }
  function ShareCard({ item, user, card, isPrivate, onClose, onToast, onMakePublic }) {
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
    var blobRef = useRef3(null);
    var canvasRef = useRef3(null);
    var canShareFiles = typeof navigator !== "undefined" && !!navigator.canShare && !!navigator.share;
    var canCopyImage = typeof ClipboardItem !== "undefined" && typeof navigator !== "undefined" && !!navigator.clipboard && !!navigator.clipboard.write;
    var name = card ? card.displayName : null;
    var dialog = useDialog(!!item, onClose, "Share your ranking");
    useEffect3(function() {
      try {
        localStorage.setItem("movi-share-format", format);
      } catch (e) {
      }
    }, [format]);
    useEffect3(function() {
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
        displayName: name,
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
          setError("Couldn\u2019t build the card. Check your connection and try again.");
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
        setError("Couldn\u2019t build the card. Check your connection and try again.");
        setBusy(false);
      });
      return function() {
        cancelled = true;
        if (url) URL.revokeObjectURL(url);
      };
    }, [item, format, name]);
    if (!item) return null;
    var link = rankingsLink({ username: card && card.username, uid: user && user.uid, isPrivate, isTV: item.isTV });
    var caption = shareCaption(item, name, link);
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
        onToast("Caption copied");
      }).catch(function() {
        onToast("Couldn\u2019t copy the caption. Select it below and copy it by hand.");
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
      onToast("Image saved and caption copied. Post it from Instagram on your phone.", 5e3);
    }
    function handleX() {
      if (shareFile()) return;
      downloadImage();
      copyCaptionSilently();
      window.open("https://x.com/intent/post?text=" + encodeURIComponent(caption), "_blank", "noopener");
      onToast("Image saved. Add it to your post on X.", 5e3);
    }
    function handleCopyImage() {
      if (!canvasRef.current) return;
      var png = new Promise(function(res) {
        canvasRef.current.toBlob(res, "image/png");
      });
      navigator.clipboard.write([new ClipboardItem({ "image/png": png })]).then(function() {
        onToast("Image copied");
      }).catch(function() {
        onToast("Couldn\u2019t copy the image. Save it instead.");
      });
    }
    return /* @__PURE__ */ React.createElement("div", { className: "sharecard-overlay", ...dialog.backdrop }, /* @__PURE__ */ React.createElement("div", { className: "sharecard-modal", ...dialog.box }, /* @__PURE__ */ React.createElement("button", { className: "sharecard-close", onClick: onClose, "aria-label": "Close" }, "\xD7"), /* @__PURE__ */ React.createElement("h3", { className: "sharecard-title" }, "Share your ranking"), /* @__PURE__ */ React.createElement("div", { className: "sharecard-formats" }, /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "sharecard-pill" + (format === "feed" ? " active" : ""),
        "aria-pressed": format === "feed",
        onClick: function() {
          setFormat("feed");
        }
      },
      "Feed 4:5"
    ), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "sharecard-pill" + (format === "story" ? " active" : ""),
        "aria-pressed": format === "story",
        onClick: function() {
          setFormat("story");
        }
      },
      "Story 9:16"
    )), /* @__PURE__ */ React.createElement("div", { className: "sharecard-preview" + (format === "story" ? " story" : "") }, error ? /* @__PURE__ */ React.createElement("div", { className: "sharecard-status", role: "alert" }, error) : previewUrl ? /* @__PURE__ */ React.createElement("img", { src: previewUrl, alt: "Card: " + item.movie.title + ", number " + item.rank + " of " + item.total + ", score " + item.score.toFixed(1) }) : /* @__PURE__ */ React.createElement("div", { className: "sharecard-status" }, "Building your card\u2026")), user && isPrivate && /* @__PURE__ */ React.createElement("div", { className: "sharecard-note" }, "Your account is private, so the caption links to movirank.com instead of your list.", onMakePublic && /* @__PURE__ */ React.createElement("button", { className: "sharecard-note-btn", onClick: onMakePublic }, "Make public")), !user && /* @__PURE__ */ React.createElement("div", { className: "sharecard-note" }, "Sign in to link people straight to your own list."), /* @__PURE__ */ React.createElement("div", { className: "sharecard-actions" }, canShareFiles && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "sharecard-btn primary",
        disabled: busy || !previewUrl,
        onClick: function() {
          if (!shareFile()) handleInstagram();
        }
      },
      /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u2934"),
      " Share"
    ), /* @__PURE__ */ React.createElement("button", { className: "sharecard-btn ig", disabled: busy || !previewUrl, onClick: handleInstagram }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u{1F4F7}"), " ", canShareFiles ? "Instagram" : "Save for Instagram"), /* @__PURE__ */ React.createElement("button", { className: "sharecard-btn", disabled: busy || !previewUrl, onClick: handleX }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u{1D54F}"), " Post on X"), /* @__PURE__ */ React.createElement("button", { className: "sharecard-btn", disabled: busy || !previewUrl, onClick: downloadImage }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u2B07"), " Save image"), canCopyImage && /* @__PURE__ */ React.createElement("button", { className: "sharecard-btn", disabled: busy || !previewUrl, onClick: handleCopyImage }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u{1F5BC}"), " Copy image"), /* @__PURE__ */ React.createElement("button", { className: "sharecard-btn", onClick: copyCaption }, /* @__PURE__ */ React.createElement("span", { "aria-hidden": "true" }, "\u{1F4CB}"), " Copy caption")), /* @__PURE__ */ React.createElement("div", { className: "sharecard-caption" }, caption)));
  }
  function useTmdbDetail(id, isTV) {
    const [state, setState] = useState2({ detail: null, loading: id != null, failed: false, missing: false });
    const [again, setAgain] = useState2(0);
    useEffect3(function() {
      const canAsk = id != null && !!TMDB_API_KEY && !isCustomTitle(id);
      setState({ detail: null, loading: canAsk, failed: false, missing: false });
      if (!canAsk) return;
      let live = true;
      askTMDB(`${isTV ? "tv" : "movie"}/${id}`, { append_to_response: "credits,watch/providers" }).then((data) => {
        const region = watchRegion(navigator.language);
        const detail = {
          ...parseTitle(data, { isTV, genres: isTV ? TV_GENRE_MAP : GENRE_MAP }),
          region,
          watch: watchOptions(data["watch/providers"] && data["watch/providers"].results, region)
        };
        if (live) setState({ detail, loading: false, failed: false, missing: false });
      }).catch((e) => {
        if (live) setState({ detail: null, loading: false, failed: e.status !== 404, missing: e.status === 404 });
      });
      return function() {
        live = false;
      };
    }, [id, isTV, again]);
    return { ...state, retry: () => setAgain((n) => n + 1) };
  }
  function WhereToWatch({ options, region }) {
    if (!options) return null;
    var country = countryName(region);
    var heading = country ? "Where to watch in " + country : "Where to watch";
    var rows = [["Stream", options.stream], ["Free", options.free], ["Rent or buy", options.buy]];
    return /* @__PURE__ */ React.createElement("section", { className: "watch", "aria-label": heading }, /* @__PURE__ */ React.createElement("h3", { className: "watch-heading" }, heading), rows.map(function(r) {
      if (!r[1].length) return null;
      return /* @__PURE__ */ React.createElement("div", { className: "watch-row", key: r[0] }, /* @__PURE__ */ React.createElement("span", { className: "movie-detail-meta-label" }, r[0]), /* @__PURE__ */ React.createElement("div", { className: "watch-logos" }, r[1].slice(0, 12).map(function(p) {
        return p.logo ? /* @__PURE__ */ React.createElement("img", { key: p.id, className: "watch-logo", src: "https://image.tmdb.org/t/p/w92" + p.logo, alt: p.name, title: p.name, loading: "lazy" }) : /* @__PURE__ */ React.createElement("span", { key: p.id, className: "watch-logo watch-logo-name" }, p.name);
      })));
    }), /* @__PURE__ */ React.createElement("div", { className: "watch-credit" }, options.link && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("a", { href: options.link, target: "_blank", rel: "noopener noreferrer" }, "Prices and links on TMDB"), " \xB7 "), "Streaming data from JustWatch"));
  }
  function wholeTitle(movie, detail, isTV) {
    if (movie.genre || isCustomTitle(movie.id)) return movie;
    if (detail) return { id: movie.id, title: detail.title || movie.title, year: detail.year, genre: detail.genre, poster: detail.poster || movie.poster || null, rating: detail.rating };
    return (isTV ? TV_DB : MOVIE_DB).find((m) => m.id === movie.id) || null;
  }
  function TitleStanding({ id, isTV, detail, rankIndex, total }) {
    var score = rankIndex >= 0 ? getScore(rankIndex, total) : null;
    var nytRank = nytRankFor(id, isTV);
    return /* @__PURE__ */ React.createElement(React.Fragment, null, detail && detail.rating && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-rating" }, /* @__PURE__ */ React.createElement("span", { className: "tmdb-star", "aria-hidden": "true" }, "\u2605"), " ", detail.rating.toFixed(1), "/10 on TMDB"), score !== null && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-rank" }, /* @__PURE__ */ React.createElement("strong", null, "#", rankIndex + 1), " of ", total, " in your ranking", " \xB7 ", /* @__PURE__ */ React.createElement("span", { className: scoreClass(score) }, /* @__PURE__ */ React.createElement("strong", null, score.toFixed(1)))), nytRank && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-nyt" }, "#", nytRank, " on NYT\u2019s ", NYT_LIST_INFO[isTV ? "tv" : "movie"].name));
  }
  function TitleAbout({ tmdb, isTV, overviewClass }) {
    var detail = tmdb.detail;
    if (tmdb.loading) return /* @__PURE__ */ React.createElement("div", { className: "movie-detail-loading", role: "status" }, "Loading details\u2026");
    if (tmdb.failed) {
      return /* @__PURE__ */ React.createElement("div", { className: "movie-detail-loading", role: "status" }, "Couldn\u2019t load the description. Check your connection and try again.", /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("button", { type: "button", className: "title-page-btn", onClick: tmdb.retry }, "Try again")));
    }
    if (!detail) return null;
    return /* @__PURE__ */ React.createElement(React.Fragment, null, detail.overview && /* @__PURE__ */ React.createElement("p", { className: overviewClass }, detail.overview), (detail.makers.length > 0 || detail.cast.length > 0) && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta" }, detail.makers.length > 0 && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta-row" }, /* @__PURE__ */ React.createElement("span", { className: "movie-detail-meta-label" }, isTV ? "Created by" : detail.makers.length > 1 ? "Directors" : "Director"), detail.makers.join(", ")), detail.cast.length > 0 && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta-row" }, /* @__PURE__ */ React.createElement("span", { className: "movie-detail-meta-label" }, "Cast"), detail.cast.join(", "))), /* @__PURE__ */ React.createElement(WhereToWatch, { options: detail.watch, region: detail.region }));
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
    if (!movie && detail && detail.title) movie = wholeTitle({ id }, detail, isTV);
    var pageTitle = movie ? movie.title + (movie.year ? " (" + movie.year + ")" : "") + " \xB7 Movirank" : null;
    useEffect3(function() {
      if (!pageTitle) return;
      var previous = document.title;
      document.title = pageTitle;
      return function() {
        document.title = previous;
      };
    }, [pageTitle]);
    if (!movie) {
      return /* @__PURE__ */ React.createElement("main", { className: "title-page" }, /* @__PURE__ */ React.createElement("button", { className: "title-page-back", onClick: onHome }, "\u2190 Back to Movirank"), /* @__PURE__ */ React.createElement("div", { className: "title-page-status", role: "status" }, tmdb.loading ? "Loading\u2026" : tmdb.failed ? "Couldn\u2019t load this title. Check your connection and try again." : "We couldn\u2019t find that title.", tmdb.failed && /* @__PURE__ */ React.createElement("p", null, /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", onClick: tmdb.retry }, "Try again"))));
    }
    var onWatchlistAlready = watchlistIds.has(id);
    return /* @__PURE__ */ React.createElement("main", { className: "title-page" }, /* @__PURE__ */ React.createElement("button", { className: "title-page-back", onClick: onHome }, "\u2190 Back to Movirank"), /* @__PURE__ */ React.createElement("article", { className: "title-page-card" }, /* @__PURE__ */ React.createElement(Poster, { poster: movie.poster || detail && detail.poster, title: movie.title, size: "xl", className: "title-page-poster" }), /* @__PURE__ */ React.createElement("div", { className: "title-page-info" }, /* @__PURE__ */ React.createElement("h1", { className: "title-page-title" }, movie.title), /* @__PURE__ */ React.createElement("div", { className: "title-page-facts" }, titleFacts(movie, detail)), /* @__PURE__ */ React.createElement(TitleStanding, { id, isTV, detail, rankIndex, total: rankedList.length }), /* @__PURE__ */ React.createElement(TitleAbout, { tmdb, isTV, overviewClass: "title-page-overview" }), /* @__PURE__ */ React.createElement("div", { className: "title-page-actions" }, isRanked ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("button", { className: "title-page-btn primary", onClick: function() {
      onShareCard(movie, isTV);
    } }, "Share card"), /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", onClick: function() {
      onRerank(movie);
    } }, "Re-rank")) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("button", { className: "title-page-btn primary", onClick: function() {
      onRank(movie);
    } }, "Rank it"), /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", disabled: onWatchlistAlready, onClick: function() {
      onWatchlist(movie);
    } }, onWatchlistAlready ? "On your watchlist" : "Add to watchlist")), /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", onClick: function() {
      copyTitleLink(id, isTV, onToast);
    } }, "Copy link")))), ctx && /* @__PURE__ */ React.createElement(TitleDiary, { ctx, movie, isTV }), ctx && /* @__PURE__ */ React.createElement(TitleReviews, { ctx, movie, isTV, myRank: isRanked ? rankIndex + 1 : null, timeAgo }));
  }
  function MovieDetail({ movie: opened, onClose, onRank, onWatchlist, onRerank, onRemove, rankedList, watchlistIds, isTV, onShareCard, onToast, ctx, writeReview }) {
    var tmdb = useTmdbDetail(opened ? opened.id : null, isTV);
    var draft = useRef3(null);
    function close() {
      var box = draft.current;
      if (box && box.isConnected && box.value.trim() && !window.confirm("Discard your review?")) return;
      draft.current = null;
      onClose();
    }
    var dialog = useDialog(!!opened, close, opened ? opened.title : "");
    if (!opened) return null;
    var detail = tmdb.detail;
    var rankIndex = rankedList.findIndex(function(m) {
      return m.id === opened.id;
    });
    var isRanked = rankIndex >= 0;
    var whole = isRanked ? rankedList[rankIndex] : wholeTitle(opened, detail, isTV);
    var movie = whole || opened;
    var poster = movie.poster || detail && detail.poster;
    var onWatchlistAlready = watchlistIds.has(movie.id);
    return /* @__PURE__ */ React.createElement("div", { className: "movie-detail-overlay", ...dialog.backdrop }, /* @__PURE__ */ React.createElement(
      "div",
      {
        className: "movie-detail-box",
        ...dialog.box,
        onInput: (e) => {
          if (e.target.closest(".review-editor") && e.target.tagName === "TEXTAREA") draft.current = e.target;
        }
      },
      /* @__PURE__ */ React.createElement("button", { className: "movie-detail-close", "aria-label": "Close", onClick: close }, "\u2715"),
      /* @__PURE__ */ React.createElement(Poster, { poster, title: movie.title, className: "movie-detail-poster" }),
      /* @__PURE__ */ React.createElement("div", { className: "movie-detail-info" }, /* @__PURE__ */ React.createElement("h2", { className: "movie-detail-title" }, movie.title), /* @__PURE__ */ React.createElement("div", { className: "movie-detail-year" }, titleFacts(movie, detail)), /* @__PURE__ */ React.createElement(TitleStanding, { id: movie.id, isTV, detail, rankIndex, total: rankedList.length }), /* @__PURE__ */ React.createElement(TitleAbout, { tmdb, isTV, overviewClass: "movie-detail-overview" })),
      !isCustomTitle(movie.id) && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-links" }, /* @__PURE__ */ React.createElement("a", { href: titlePath(movie.id, isTV) }, "Open page"), /* @__PURE__ */ React.createElement("button", { onClick: function() {
        copyTitleLink(movie.id, isTV, onToast);
      } }, "Copy link")),
      isRanked ? /* @__PURE__ */ React.createElement("div", { className: "movie-detail-actions" }, /* @__PURE__ */ React.createElement("button", { className: "movie-detail-sharecard", onClick: function() {
        onShareCard(movie, isTV);
        onClose();
      } }, "Share card"), /* @__PURE__ */ React.createElement("button", { className: "movie-detail-rerank", onClick: function() {
        onRerank(movie);
        onClose();
      } }, "Re-rank"), /* @__PURE__ */ React.createElement("button", { className: "movie-detail-remove", onClick: function() {
        if (!window.confirm("Remove " + movie.title + "? It leaves your ranking. You can rank it again later.")) return;
        onRemove(movie.id);
        onClose();
      } }, "Remove")) : /* @__PURE__ */ React.createElement("div", { className: "movie-detail-actions" }, /* @__PURE__ */ React.createElement("button", { className: "movie-detail-rerank", disabled: !whole, onClick: function() {
        onRank(whole);
        onClose();
      } }, "Rank it"), /* @__PURE__ */ React.createElement("button", { className: "movie-detail-sharecard", disabled: !whole || onWatchlistAlready, onClick: function() {
        onWatchlist(whole);
      } }, onWatchlistAlready ? "On your watchlist" : "Add to watchlist")),
      ctx && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-reviews" }, /* @__PURE__ */ React.createElement(TitleDiary, { key: "d" + (isTV ? "t" : "m") + movie.id, ctx, movie, isTV }), /* @__PURE__ */ React.createElement(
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
      ))
    ));
  }
  function SiteHeader({ isTV, onHome, isHeading, children }) {
    const Wordmark = isHeading ? "h1" : "div";
    const frame = (n, active) => /* @__PURE__ */ React.createElement("span", { className: "logo-frame" + (active ? " active" : "") }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, n), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" }));
    return /* @__PURE__ */ React.createElement("div", { className: "header" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "logo-strip", onClick: onHome, "aria-label": "Movirank home" }, frame(3), frame(1, true), frame(2)), /* @__PURE__ */ React.createElement(Wordmark, { className: "logo-wordmark" }, "Movirank"), /* @__PURE__ */ React.createElement("div", { className: "logo-tv-sub" }, "Television"), /* @__PURE__ */ React.createElement("p", null, children), /* @__PURE__ */ React.createElement(AppStoreBadge, null));
  }
  function Footer() {
    return /* @__PURE__ */ React.createElement("footer", { className: "site-footer" }, /* @__PURE__ */ React.createElement("div", null, "a website by Axel Hufford \xB7 ", /* @__PURE__ */ React.createElement("a", { href: "https://axelhufford.com", target: "_blank", rel: "noopener noreferrer" }, "axelhufford.com")), /* @__PURE__ */ React.createElement("a", { className: "site-footer-tmdb", href: "https://www.themoviedb.org", target: "_blank", rel: "noopener noreferrer" }, /* @__PURE__ */ React.createElement("img", { src: "https://www.themoviedb.org/assets/v4/logos/v2/blue_square_1-5bdc75aaebeb75dc7ae79426ddd9be3b2be1e342510f8202baf6bffa71d7f5c4.svg", alt: "TMDB" }), "Data provided by TMDB"), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("a", { href: "/how-it-works" }, "How it works"), " \xB7 ", /* @__PURE__ */ React.createElement("a", { href: "/iphone" }, "iPhone app"), " \xB7 ", /* @__PURE__ */ React.createElement("a", { href: "/privacy" }, "Privacy"), " \xB7 ", /* @__PURE__ */ React.createElement("a", { href: "/support" }, "Support")), /* @__PURE__ */ React.createElement("small", null, "This product uses the TMDB API but is not endorsed or certified by TMDB."));
  }
  function ThemeToggle({ nightMode, onToggle }) {
    var label = nightMode ? "Switch to light mode" : "Switch to dark mode";
    return /* @__PURE__ */ React.createElement("button", { className: "theme-toggle", onClick: onToggle, title: label, "aria-label": label }, nightMode ? /* @__PURE__ */ React.createElement("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("circle", { cx: "12", cy: "12", r: "4" }), /* @__PURE__ */ React.createElement("path", { d: "M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" })) : /* @__PURE__ */ React.createElement("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" })));
  }
  var SIGNED_IN = "Signed in. Your rankings will be saved to your account.";
  function App() {
    const [titleRoute, setTitleRoute] = useState2(readTitleRoute);
    const [mode, setMode] = useState2(() => {
      if (titleRoute) return titleRoute.isTV ? "tv" : "movies";
      const params = new URLSearchParams(window.location.search);
      return params.get("type") === "tv" ? "tv" : "movies";
    });
    const [nightMode, setNightMode] = useState2(() => browserStore.get("movi-theme") === "dark");
    const [isPrivate, setIsPrivate] = useState2(() => browserStore.get("movi-private") === "true");
    const storedTexts = useRef3(null);
    if (!storedTexts.current) storedTexts.current = Object.fromEntries(Object.entries(LIST_KEYS).map(([name, key]) => [name, browserStore.get(key)]));
    const firstList = (name) => () => parseList(storedTexts.current[name]) || [];
    const [rankedList, setRankedList] = useState2(firstList("movies"));
    const [tvRankedList, setTvRankedList] = useState2(firstList("tvShows"));
    const [watchlist, setWatchlist] = useState2(firstList("watchlist"));
    const [tvWatchlist, setTvWatchlist] = useState2(firstList("tvWatchlist"));
    const setList = { movies: setRankedList, tvShows: setTvRankedList, watchlist: setWatchlist, tvWatchlist: setTvWatchlist };
    const [session, setSession] = useState2(null);
    const [tvSession, setTvSession] = useState2(null);
    const [toast, setToast] = useState2("");
    const [justRanked, setJustRanked] = useState2(null);
    const [shareCard, setShareCard] = useState2(null);
    const [detailMovie, setDetailMovie] = useState2(null);
    const [reviewFor, setReviewFor] = useState2(null);
    const [showImport, setShowImport] = useState2(false);
    const [lastImport, setLastImport] = useState2(readImport);
    const [removing, setRemoving] = useState2(null);
    const [goingPublic, setGoingPublic] = useState2(false);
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
    const [finding, setFinding] = useState2(null);
    const [askedToSignIn, setAskedToSignIn] = useState2(null);
    const [showAccount, setShowAccount] = useState2(false);
    const [showInvite, setShowInvite] = useState2(false);
    const [pickUsername, setPickUsername] = useState2(null);
    const [syncStatus, setSyncStatus] = useState2("synced");
    const account = useSocial(social, user, syncStatus === "synced");
    myCard = account.card || null;
    const { connections } = account;
    const seenKey = user ? "movi-seen-follows-" + user.uid : null;
    const [seenAt, setSeenAt] = useState2(Infinity);
    const [countedAt, setCountedAt] = useState2(0);
    const [statsOpen, setStatsOpen] = useState2(false);
    const syncHandlers = useRef3({});
    const [sync] = useState2(() => db && createSync({
      backend: cloud,
      storage: {
        get: (k) => localStorage.getItem(k),
        set: (k, v) => localStorage.setItem(k, v),
        remove: (k) => localStorage.removeItem(k)
      },
      library: { movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist, isPrivate },
      // `seen` is what the engine last knew. An edit React has queued since
      // then is kept, moved onto the new list. `replace` is a different
      // account's lists, which share nothing with what was here.
      onLibrary: (next, seen2, replace, stands) => {
        if (replace) return changeLists(next, stands);
        const apply = (set, name) => set((prev) => rebaseList(seen2[name], prev, next[name], sync.removedIds()[name]));
        apply(setRankedList, "movies");
        apply(setTvRankedList, "tvShows");
        apply(setWatchlist, "watchlist");
        apply(setTvWatchlist, "tvWatchlist");
        setIsPrivate((prev) => prev === seen2.isPrivate ? next.isPrivate : prev);
      },
      onSaved: (info) => writeActivity(auth.currentUser, info),
      onStatus: (state, error) => syncHandlers.current.status(state, error)
    }));
    const toastTimerRef = useRef3(null);
    function recordRemoved(name, ids) {
      if (sync) sync.removed(name, ids);
    }
    const idsNotIn = (list, kept) => {
      const keep = new Set(kept.map((m) => m.id));
      return list.filter((m) => !keep.has(m.id)).map((m) => m.id);
    };
    const tellFailed = (e) => {
      console.error(e);
      showToast("That didn\u2019t work. Check your connection and try again.");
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
      if (account.card === null) setPickUsername("Pick a username so people know who\u2019s following them.");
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
      onSignIn: askToSignIn,
      onViewProfile: handleViewProfile,
      identity,
      isPrivate
    };
    const activity = useActivity(ctx, !!account.card);
    useEffect3(() => {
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
    useEffect3(() => {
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
    const feedCount = connections.requests.size + newFollowers + activity.freshLikes;
    useEffect3(() => {
      if (account.card !== null || !user || syncStatus !== "synced") return;
      try {
        if (sessionStorage.getItem("movi-username-later") === user.uid) return;
      } catch {
      }
      setPickUsername("");
    }, [account.card, user, syncStatus]);
    const settledRef = useRef3("");
    useEffect3(() => {
      if (!user || account.card === void 0 || !connections.ready || syncStatus !== "synced" || sync.pending()) return;
      const key = user.uid + isPrivate;
      const library = { movies: rankedList, tvShows: tvRankedList };
      if (account.card) social.refreshCard(account.card, library, isPrivate).then((changed) => {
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
    useEffect3(() => {
      if (!user || !account.card || syncStatus !== "synced" || sync.pending()) return;
      const timer = setTimeout(() => {
        social.moveReviewRanks(user.uid, { movies: rankedList, tvShows: tvRankedList }).catch((e) => console.error("Review ranks not updated:", e));
      }, 4e3);
      return () => clearTimeout(timer);
    }, [user, account.card, syncStatus, rankedList, tvRankedList]);
    const isTV = titleRoute && !viewingUid ? titleRoute.isTV : mode === "tv";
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
    useEffect3(() => {
      document.body.style.background = "";
      document.body.style.backgroundColor = nightMode ? isTV ? "#0D120F" : "#0F0E0D" : isTV ? "#EEF0E5" : "#F5EFE4";
    }, [isTV, nightMode]);
    function toggleNightMode() {
      const next = !nightMode;
      browserStore.set("movi-theme", next ? "dark" : "light");
      setNightMode(next);
    }
    async function backfillRatings(list, setList2, type) {
      const needsCleanup = list.some((m) => m.genre && m.genre.includes("Critically Acclaimed"));
      if (needsCleanup) {
        setList2((prev) => prev.map(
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
      setList2((prev) => prev.map((m) => {
        if (m.rating != null) return m;
        const r = ratingMap[m.id];
        return { ...m, rating: r };
      }));
    }
    useEffect3(() => {
      if (titleRoute) window.history.replaceState({}, "", titlePath(titleRoute.id, titleRoute.isTV));
    }, []);
    function readProfileAddress(state) {
      const uid = state && state.profile || new URLSearchParams(window.location.search).get("u");
      const name = uid ? null : readUserRoute();
      setViewingUid(FIREBASE_READY && uid ? uid : null);
      setFinding(null);
      if (FIREBASE_READY && name) findProfile(name);
    }
    const findingRef = useRef3(null);
    function findProfile(name) {
      const mine = findingRef.current = {};
      setFinding({ name, failed: false });
      social.uidFor(name).then((uid) => {
        if (findingRef.current !== mine || readUserRoute() !== name) return;
        setFinding(null);
        if (uid) return setViewingUid(uid);
        showToast(`There\u2019s no @${name} on Movirank.`, 4e3);
        handleGoHome();
      }, (e) => {
        console.error("Username couldn't be looked up:", e);
        if (findingRef.current === mine) setFinding({ name, failed: true });
      });
    }
    useEffect3(() => {
      readProfileAddress(window.history.state);
      if (new URLSearchParams(window.location.search).get("type") === "tv") setMode("tv");
    }, []);
    const scrollTo = useRef3(null);
    useEffect3(() => {
      const moved = (e) => {
        const state = e.state || {}, route = readTitleRoute();
        setDetailMovie(null);
        setReviewFor(null);
        setTitleRoute((had) => had && route && had.id === route.id && had.isTV === route.isTV ? had : route);
        if (state.mode) setMode(state.mode);
        else if (route) setMode(route.isTV ? "tv" : "movies");
        scrollTo.current = state.scroll || 0;
        readProfileAddress(state);
      };
      window.addEventListener("popstate", moved);
      return () => window.removeEventListener("popstate", moved);
    }, []);
    const ownProfile = !!user && viewingUid === user.uid;
    const viewing = !!finding || !!viewingUid && !ownProfile;
    useEffect3(() => {
      if (ownProfile) leaveProfile();
    }, [ownProfile]);
    React.useLayoutEffect(() => {
      if (viewing) window.scrollTo(0, 0);
      else if (scrollTo.current !== null) {
        window.scrollTo(0, scrollTo.current);
        scrollTo.current = null;
      }
    }, [viewing, viewingUid]);
    const listsShown = useRef3(false);
    if (!viewing) listsShown.current = true;
    const backfilledFor = useRef3(null);
    syncHandlers.current.status = (state, error) => {
      setSyncStatus(state);
      if (state === "waiting") {
        if (error) {
          console.error("Sync is waiting:", error);
          stopIfDeleted();
        }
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
    useEffect3(() => {
      if (!auth) return;
      return auth.onAuthStateChanged(authChanged);
    }, []);
    const holdRef = useRef3((() => {
      try {
        return sessionStorage.getItem("movi-apple-redirect") === "1";
      } catch {
        return false;
      }
    })());
    const [undecided, setUndecided] = useState2(null);
    const lastUid = useRef3(void 0);
    function authChanged(signedIn) {
      if (holdRef.current) return;
      const waits = !!signedIn && signedIn.uid === browserStore.get("movi-undecided-account");
      setUndecided(waits ? signedIn : null);
      const firebaseUser = waits ? null : signedIn;
      setAuthLoading(false);
      const uid = firebaseUser ? firebaseUser.uid : null;
      if (lastUid.current === uid) return;
      lastUid.current = uid;
      setUser(firebaseUser);
      [setShowAccount, setShowInvite, setShowBackups, setShowDelete, setAddApple].forEach((set) => set(false));
      setPickUsername(null);
      if (firebaseUser) {
        setAuthMode(null);
        setAskedToSignIn(null);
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
    useEffect3(() => {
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
    useEffect3(() => {
      if (!auth) return;
      auth.getRedirectResult().then((result) => {
        if (result && result.user) {
          if (holdRef.current) noteNewcomer(result);
          else showToast(SIGNED_IN);
        }
      }).catch((e) => {
        console.error("Redirect sign-in error:", e);
        if (holdRef.current) showToast(signInProblem(e, "Apple"), 8e3);
      }).finally(() => {
        if (!holdRef.current) return;
        sessionStorage.removeItem("movi-apple-redirect");
        holdRef.current = false;
        authChanged(auth.currentUser);
      });
    }, []);
    const listsNow = useRef3(null);
    listsNow.current = { movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist };
    const looseTexts = useRef3({});
    const saveWarned = useRef3(false);
    function takeList(name, mine, next) {
      const kept = new Set(next.map((m) => String(m.id)));
      const gone2 = mine.filter((m) => !kept.has(String(m.id))).map((m) => m.id);
      if (gone2.length) recordRemoved(name, gone2);
      if (sync) sync.quietly();
      setList[name]((prev) => prev === mine ? next : joinTabs(mine, prev, next));
    }
    function saveList(name, list) {
      const key = LIST_KEYS[name], before = storedTexts.current[name], stored = browserStore.get(key);
      let text2 = JSON.stringify(list);
      if (text2 === (before ?? "[]") && !looseTexts.current[name]) return;
      if (lastUid.current) looseTexts.current[name] = true;
      else {
        const theirs = stored !== before && parseList(stored);
        if (theirs) {
          const joined = joinTabs(looseTexts.current[name] ? null : parseList(before), list, theirs);
          const joinedText = JSON.stringify(joined);
          if (joinedText !== text2) takeList(name, list, joined);
          text2 = joinedText;
        }
        looseTexts.current[name] = false;
      }
      if (browserStore.set(key, text2)) {
        storedTexts.current[name] = text2;
        saveWarned.current = false;
      } else if (!saveWarned.current) {
        saveWarned.current = true;
        showToast("Couldn\u2019t save your latest change. Check that this browser has free space.", 6e3);
      }
    }
    useEffect3(() => {
      saveList("movies", rankedList);
    }, [rankedList]);
    useEffect3(() => {
      saveList("tvShows", tvRankedList);
    }, [tvRankedList]);
    useEffect3(() => {
      saveList("watchlist", watchlist);
    }, [watchlist]);
    useEffect3(() => {
      saveList("tvWatchlist", tvWatchlist);
    }, [tvWatchlist]);
    useEffect3(() => {
      browserStore.set("movi-private", isPrivate ? "true" : "false");
    }, [isPrivate]);
    function changeLists(next, stands) {
      Object.entries(LIST_KEYS).forEach(([name, key]) => {
        const text2 = stands ? browserStore.get(key) : JSON.stringify(next[name]);
        if (!stands) browserStore.set(key, text2);
        storedTexts.current[name] = text2;
        looseTexts.current[name] = false;
        setList[name](stands ? parseList(text2) || [] : next[name]);
      });
      if (stands) sync.quietly();
      setIsPrivate(stands ? browserStore.get("movi-private") === "true" : next.isPrivate);
      setSession(null);
      setTvSession(null);
      setDetailMovie(null);
      setRemoving(null);
      setGoingPublic(false);
      setShowImport(false);
      if (stands && !lastUid.current) showToast("You signed out in another tab.");
    }
    const otherTab = useRef3(null);
    otherTab.current = (e) => {
      if (e.key === IMPORT_KEY) return setLastImport(readImport());
      if (lastUid.current) return;
      if (e.key === "movi-sync") return sync && sync.signOut();
      const name = Object.keys(LIST_KEYS).find((n) => LIST_KEYS[n] === e.key);
      const theirs = name && parseList(e.newValue);
      if (!theirs || (storedOwner() ?? null) !== (sync ? sync._state().saved.owner : null)) return;
      const mine = listsNow.current[name];
      const next = joinTabs(e.oldValue === null ? [] : parseList(e.oldValue), mine, theirs);
      if (browserStore.get(e.key) === e.newValue) {
        storedTexts.current[name] = e.newValue;
        looseTexts.current[name] = false;
      }
      if (JSON.stringify(next) !== JSON.stringify(mine)) takeList(name, mine, next);
    };
    useEffect3(() => {
      const heard = (e) => otherTab.current(e);
      const woken = () => {
        if (document.visibilityState === "visible" && lastUid.current === null) otherTab.current({ key: "movi-sync" });
      };
      window.addEventListener("storage", heard);
      window.addEventListener("pageshow", woken);
      document.addEventListener("visibilitychange", woken);
      return () => {
        window.removeEventListener("storage", heard);
        window.removeEventListener("pageshow", woken);
        document.removeEventListener("visibilitychange", woken);
      };
    }, []);
    const hasImported = lastImport && new Set(lastImport.imported.map(String));
    const importToUndo = lastImport && user && lastImport.uid === user.uid && Date.now() - lastImport.at < 864e5 && (lastImport.before || rankedList.some((m) => hasImported.has(String(m.id)))) ? lastImport : null;
    function keepImport(record) {
      setLastImport(record);
      browserStore.remove("movi-import-backup-time");
      if (!record || !browserStore.set(IMPORT_KEY, JSON.stringify(record))) browserStore.remove(IMPORT_KEY);
    }
    function undoLastImport() {
      if (!importToUndo) return;
      const next = undoImport(rankedList, importToUndo);
      recordRemoved("movies", idsNotIn(rankedList, next));
      if (sync) sync.quietly();
      setRankedList(next);
      const there = new Set([...next, ...watchlist].map((m) => String(m.id)));
      const back = (importToUndo.watch || []).filter((m) => !there.has(String(m.id)));
      if (back.length) setWatchlist((prev) => [...prev, ...back]);
      keepImport(null);
      showToast("Import undone.");
    }
    function handleLetterboxdImport(matches, mode2) {
      const replace = mode2 === "replace";
      const { list: next, added } = replace ? { list: orderMatches(matches).map((m) => m.movie), added: null } : mergeImported(rankedList, matches);
      const put = added || next;
      setShowImport(false);
      if (!user) return;
      if (!put.length) return showToast("All of them are already in your ranking.");
      const ranked = new Set(next.map((m) => String(m.id)));
      const watch = watchlist.filter((m) => ranked.has(String(m.id)));
      keepImport({ uid: user.uid, at: Date.now(), imported: put.map((m) => m.id), watch, ...replace ? { before: rankedList } : {} });
      if (replace) recordRemoved("movies", idsNotIn(rankedList, next));
      setRankedList(next);
      if (watch.length) {
        recordRemoved("watchlist", watch.map((m) => m.id));
        setWatchlist((prev) => prev.filter((m) => !ranked.has(String(m.id))));
      }
      showToast(replace ? `Your ranking is now the ${movieCount(next.length)} from Letterboxd.` : `Added ${movieCount(put.length)} to your ranking.`);
    }
    function handleRestore(data) {
      const merge = (set, name) => set((prev) => mergeLists(null, prev, data[name] || []));
      const missing2 = (now, then) => idsNotIn(then || [], now).length;
      const back = missing2(rankedList, data.movies) + missing2(tvRankedList, data.tvShows);
      sync.quietly();
      merge(setRankedList, "movies");
      merge(setTvRankedList, "tvShows");
      setShowBackups(false);
      showToast(back ? `Brought back ${back} ${back === 1 ? "title" : "titles"}.` : "Order restored. No titles were missing.", 4e3);
    }
    const canTogglePrivate = !user || syncStatus === "synced" || syncStatus === "saving";
    function handleTogglePrivate() {
      if (!canTogglePrivate) return showToast("Couldn\u2019t reach your account. Check your connection and try again.");
      if (isPrivate) setGoingPublic(true);
      else setPrivacy(true);
    }
    function setPrivacy(next) {
      setIsPrivate(next);
      showToast(next ? "Your account is private." : "Your account is public.");
    }
    function showToast(msg, ms, share) {
      setToast(msg);
      setJustRanked(share || null);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setToast("");
        setJustRanked(null);
      }, ms || 4e3);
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
        showToast("Rank it first to make a share card.");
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
    const CLOSED_WINDOW = ["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled"];
    const signInProblem = (e, method) => e.code === "auth/account-exists-with-different-credential" ? `You already have a Movirank account with that email. Sign in the way you did before, then add ${method} under Account.` : e.code === "auth/network-request-failed" ? getAuthErrorMessage(e.code) : `Couldn\u2019t sign in with ${method}. Please try again.`;
    function askToSignIn(text2) {
      setAuthMode(null);
      setAskedToSignIn({ text: text2 });
    }
    const authBox = useRef3(null);
    useEffect3(() => {
      if (!askedToSignIn || !authBox.current) return;
      authBox.current.scrollIntoView({ block: "center" });
      const first = authBox.current.querySelector("button");
      if (first) first.focus({ preventScroll: true });
    }, [askedToSignIn]);
    async function handleSignIn() {
      if (!auth) return;
      try {
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        try {
          await auth.signInWithPopup(provider);
          showToast(SIGNED_IN);
        } catch (popupErr) {
          if (popupErr.code !== "auth/popup-blocked") throw popupErr;
          await auth.signInWithRedirect(provider);
        }
      } catch (e) {
        if (CLOSED_WINDOW.includes(e.code)) return;
        console.error("Sign-in error:", e);
        showToast(signInProblem(e, "Google"), 8e3);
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
        if (CLOSED_WINDOW.includes(e.code)) return;
        console.error("Apple sign-in error:", e);
        showToast(signInProblem(e, "Apple"), 8e3);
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
        if (CLOSED_WINDOW.includes(e.code)) throw new Error("");
        throw new Error(e.code === "auth/popup-blocked" ? "Your browser blocked the Google window. Allow popups for this site and try again." : getAuthErrorMessage(e.code));
      }
      if (outcome === "not-found") throw new Error("That account isn\u2019t on Movirank yet. Choose another, or start new.");
      if (outcome === "in-use") showToast("This Apple Account has been used on Movirank since, so you\u2019re signed in with it.", 8e3);
      return outcome === "joined";
    }
    async function handleAddMethod(kind) {
      try {
        await auth.currentUser.linkWithPopup(kind === "apple" ? appleProvider() : new firebase.auth.GoogleAuthProvider());
        showToast(`You can now sign in with ${kind === "apple" ? "Apple" : "Google"}.`);
        return true;
      } catch (e) {
        if (CLOSED_WINDOW.includes(e.code)) return false;
        console.error("Couldn't add a way to sign in:", e);
        throw new Error(["auth/credential-already-in-use", "auth/email-already-in-use"].includes(e.code) ? "That already belongs to another Movirank account, so it can\u2019t be added to this one." : e.code === "auth/popup-blocked" ? "Your browser blocked the window. Allow popups for this site and try again." : "Couldn\u2019t add it. Please try again.");
      }
    }
    async function handleSignOut() {
      if (!auth) return;
      if (sync) await Promise.race([sync.flush(), new Promise((r) => setTimeout(r, 3e3))]);
      await auth.signOut();
      ["movi-import-backup", "movi-import-backup-time"].forEach((k) => localStorage.removeItem(k));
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
          sync.forget(uid);
          const kept = readImport();
          if (!kept || kept.uid === uid) keepImport(null);
          ["movi-seen-follows-", "movi-dismissed-follows-", "movi-hidden-suggestions-", "movi-activity-seen-"].forEach((k) => browserStore.remove(k + uid));
        }
      };
    }
    const deletingRef = useRef3(false);
    async function afterDeletion(outcome, here) {
      setShowDelete(false);
      if (outcome === "deleted") return showToast(here ? "Your account has been deleted." : "This account has been deleted. Any rankings still on this device are yours to keep or clear.", 8e3);
      await auth.signOut().catch(() => {
      });
      showToast(here ? "Your account\u2019s rankings have been deleted. Sign in once more to finish." : "This account has been deleted. The rankings on this device are still here. If you were deleting it, sign in once more to finish.", 12e3);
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
            "auth/wrong-password": "That password isn\u2019t right.",
            "auth/invalid-credential": "That password isn\u2019t right.",
            "auth/invalid-login-credentials": "That password isn\u2019t right.",
            "auth/user-mismatch": `That\u2019s a different ${provider} account. Choose the one you use here.`,
            "auth/popup-closed-by-user": `Sign in with ${provider} to continue. Nothing was deleted.`,
            "auth/cancelled-popup-request": `Sign in with ${provider} to continue. Nothing was deleted.`,
            "auth/user-cancelled": `Sign in with ${provider} to continue. Nothing was deleted.`,
            "auth/popup-blocked": `Your browser blocked the ${provider} window. Allow popups for this site and try again.`,
            "auth/too-many-requests": "Too many attempts. Please try again later."
          }[e.code];
          throw new Error(why || "Couldn\u2019t confirm it\u2019s you. Check your connection and try again. Nothing was deleted.");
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
        throw new Error("Couldn\u2019t finish. Your rankings are still here. Check your connection and try again.");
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
      if (outcome === "active") return;
      sync.disown(target.uid);
      afterDeletion(outcome, false);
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
        "auth/user-not-found": "Incorrect email or password.",
        "auth/wrong-password": "Incorrect email or password.",
        "auth/invalid-credential": "Incorrect email or password.",
        "auth/invalid-login-credentials": "Incorrect email or password.",
        "auth/network-request-failed": "Couldn\u2019t connect. Check your connection and try again.",
        "auth/too-many-requests": "Too many attempts. Please try again later."
      };
      return msgs[code] || "Something went wrong. Please try again.";
    }
    async function handleEmailSignIn() {
      if (!auth) return;
      setAuthError("");
      if (!authEmail || !authPassword) {
        setAuthError("Enter your email and password.");
        return;
      }
      try {
        const methods = await auth.fetchSignInMethodsForEmail(authEmail);
        if (methods.length > 0 && !methods.includes("password") && methods.includes("google.com")) {
          setAuthError("This email signs in with Google. Go back and choose Sign in with Google.");
          return;
        }
        await auth.signInWithEmailAndPassword(authEmail, authPassword);
        setAuthMode(null);
        setAuthEmail("");
        setAuthPassword("");
        showToast(SIGNED_IN);
      } catch (e) {
        setAuthError(getAuthErrorMessage(e.code));
      }
    }
    async function handleEmailSignUp() {
      if (!auth) return;
      setAuthError("");
      if (!authDisplayName.trim()) {
        setAuthError("Enter your name.");
        return;
      }
      if (!authEmail || !authPassword) {
        setAuthError("Enter your email and password.");
        return;
      }
      try {
        const methods = await auth.fetchSignInMethodsForEmail(authEmail);
        if (methods.length > 0) {
          if (methods.includes("google.com")) {
            setAuthError("An account with this email already exists. Go back and choose Sign in with Google.");
          } else {
            setAuthError("An account with this email already exists. Sign in instead.");
          }
          return;
        }
        await holding(async () => {
          const made = (await auth.createUserWithEmailAndPassword(authEmail, authPassword)).user;
          await made.updateProfile({ displayName: authDisplayName.trim() }).catch((e) => console.error("The name wasn't saved:", e));
        });
        setAuthMode(null);
        setAuthEmail("");
        setAuthPassword("");
        setAuthDisplayName("");
        showToast("Account created. Your rankings will be saved to it.");
      } catch (e) {
        setAuthError(getAuthErrorMessage(e.code));
      }
    }
    function handleShare() {
      if (!user) {
        showToast("Sign in to share your ranking.");
        return;
      }
      const url = rankingsLink({ username: account.card && account.card.username, uid: user.uid, isTV });
      const failed = () => showToast("Your link: " + url, 8e3);
      if (!navigator.clipboard) {
        failed();
        return;
      }
      navigator.clipboard.writeText(url).then(() => showToast("Link copied"), failed);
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
        showToast(`${movie.title} is already on your watchlist.`);
        return;
      }
      if (targetRankedIds.has(movie.id)) {
        showToast(`${movie.title} is already ranked.`);
        return;
      }
      if (forceType && forceType !== mode) {
        setMode(forceType);
      }
      targetSetWl((prev) => [...prev, movie]);
      showToast(`${movie.title} added to your watchlist.`);
    }
    function handleRemoveFromWatchlist(movie) {
      recordRemoved(isTV ? "tvWatchlist" : "watchlist", [movie.id]);
      setActiveWatchlist((prev) => prev.filter((m) => m.id !== movie.id));
      showToast(`${movie.title} removed from your watchlist.`);
    }
    function removeFromWatchlistById(id, useTV) {
      const setWl = useTV ? setTvWatchlist : setWatchlist;
      if ((useTV ? tvWatchlistIds : watchlistIds).has(id)) recordRemoved(useTV ? "tvWatchlist" : "watchlist", [id]);
      setWl((prev) => prev.filter((m) => m.id !== id));
    }
    function handleSelectMovie(movie, forceType) {
      const useTV = forceType ? forceType === "tv" : isTV;
      const targetList = useTV ? tvRankedList : rankedList;
      const targetSetList = useTV ? setTvRankedList : setRankedList;
      const targetIds = useTV ? tvRankedIds : rankedIds;
      const targetSetSession = useTV ? setTvSession : setSession;
      if (targetIds.has(movie.id)) {
        removeFromWatchlistById(movie.id, useTV);
        showToast(`${movie.title} is already in your ranking.`);
        return;
      }
      if (forceType && forceType !== mode) {
        setMode(forceType);
      }
      const s = createSession(movie, targetList);
      s._isTV = useTV;
      if (s.done) finishRanking(s);
      else targetSetSession(s);
    }
    function finishRanking(s) {
      const useTV = s._isTV, title = s.newMovie;
      const now = useTV ? tvRankedList : rankedList;
      const had = now.find((m) => String(m.id) === String(title.id));
      const index = positionIn(s, now);
      const next = now.filter((m) => String(m.id) !== String(title.id));
      next.splice(index, 0, had || title);
      (useTV ? setTvRankedList : setRankedList)(next);
      removeFromWatchlistById(title.id, useTV);
      showToast(`${title.title} ${had ? "re-ranked" : "ranked"} #${index + 1} (${getScore(index, next.length).toFixed(1)}).`, 6e3, rankPayload(had || title, next, index, useTV));
    }
    function handleRerank(movie) {
      const useTV = isTV;
      const others = (useTV ? tvRankedList : rankedList).filter((m) => m.id !== movie.id);
      if (others.length === 0) {
        showToast(`That\u2019s your only ranked ${useTV ? "TV show" : "movie"}.`);
        return;
      }
      const s = createSession(movie, others);
      s._isTV = useTV;
      if (s.done) finishRanking(s);
      else (useTV ? setTvSession : setSession)(s);
    }
    function handleCancelSession() {
      setJustRanked(null);
      setActiveSession(null);
    }
    function handleChoice(preferNew) {
      if (!activeSession) return;
      const sessionIsTV = activeSession._isTV !== void 0 ? activeSession._isTV : isTV;
      const choiceSetSession = sessionIsTV ? setTvSession : setSession;
      const next = recordChoice(activeSession, preferNew);
      next._isTV = sessionIsTV;
      if (next.done) {
        finishRanking(next);
        choiceSetSession(null);
      } else {
        choiceSetSession(next);
      }
    }
    function handleRemove(id) {
      const title = activeList.find((m) => m.id === id);
      if (title) setRemoving({ title, isTV });
    }
    function removeRanked({ title, isTV: fromTV }) {
      setRemoving(null);
      recordRemoved(fromTV ? "tvShows" : "movies", [title.id]);
      (fromTV ? setTvRankedList : setRankedList)((prev) => prev.filter((m) => m.id !== title.id));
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
    function closeDetail() {
      if (!mayLeaveReview(".movie-detail-box")) return;
      setDetailMovie(null);
      setReviewFor(null);
    }
    function handleViewProfile(uid) {
      if (detailMovie && !mayLeaveReview(".movie-detail-box")) return;
      setDetailMovie(null);
      setReviewFor(null);
      setShowAccount(false);
      if (user && uid === user.uid) return handleGoHome();
      if (uid === viewingUid) return;
      window.history.replaceState({ ...window.history.state, scroll: window.scrollY, mode }, "");
      window.history.pushState({ profile: uid, pushed: true }, "", "/?u=" + encodeURIComponent(uid));
      scrollTo.current = null;
      setFinding(null);
      setViewingUid(uid);
    }
    function profileReady(card) {
      if (card && card.username && new URLSearchParams(window.location.search).get("u") === card.uid) {
        window.history.replaceState(window.history.state, "", "/u/" + card.username);
      }
      if (scrollTo.current) window.scrollTo(0, scrollTo.current);
      scrollTo.current = null;
    }
    function handleBackFromProfile() {
      if (window.history.state && window.history.state.pushed) window.history.back();
      else leaveProfile();
    }
    function leaveProfile() {
      scrollTo.current = 0;
      setViewingUid(null);
      setFinding(null);
      const url = new URL(window.location);
      if (url.pathname.startsWith("/u/")) url.pathname = "/";
      ["u", "user", "type"].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState({}, "", url);
    }
    function handleGoHome() {
      if (titleRoute && !mayLeaveReview(".title-page")) return;
      if (titleRoute) setMode(isTV ? "tv" : "movies");
      setTitleRoute(null);
      setTab("rank");
      leaveProfile();
      const url = new URL(window.location);
      url.pathname = "/";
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
          showToast(`You\u2019re @${card.username}`);
        },
        onLater: () => {
          try {
            sessionStorage.setItem("movi-username-later", user.uid);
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
        canTogglePrivate,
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
    ), showInvite && account.card && /* @__PURE__ */ React.createElement(InviteModal, { card: account.card, onToast: showToast, onClose: () => setShowInvite(false) }), showBackups && /* @__PURE__ */ React.createElement(
      Backups,
      {
        uid: user.uid,
        busy: syncStatus === "loading",
        onRestore: handleRestore,
        onClose: () => setShowBackups(false),
        onDelete: account.card === null ? () => {
          setShowBackups(false);
          setShowDelete(true);
        } : null
      }
    ));
    const waitingRequests = connections.requests.size;
    const questions = /* @__PURE__ */ React.createElement(React.Fragment, null, removing && /* @__PURE__ */ React.createElement(ConfirmBox, { title: `Remove ${removing.title.title}?`, yes: "Remove", onYes: () => removeRanked(removing), onNo: () => setRemoving(null) }, "It leaves your ranking. You can rank it again later."), goingPublic && user && /* @__PURE__ */ React.createElement(ConfirmBox, { title: "Make your account public?", yes: "Make public", onYes: () => {
      setGoingPublic(false);
      setPrivacy(false);
    }, onNo: () => setGoingPublic(false) }, "Anyone will be able to see your lists and activity", waitingRequests === 0 ? "." : waitingRequests === 1 ? ", and the request waiting will be approved." : `, and the ${waitingRequests} requests waiting will be approved.`));
    const sessionId = activeSession && activeSession.newMovie.id;
    const matchup = /* @__PURE__ */ React.createElement(
      ComparisonView,
      {
        session: activeSession,
        onChoice: handleChoice,
        onCancel: handleCancelSession,
        onWatchlist: activeSession && !activeIds.has(sessionId) && !activeWatchlistIds.has(sessionId) ? handleAddToWatchlistFromComparison : null
      }
    );
    return /* @__PURE__ */ React.createElement("div", { className: `app-theme ${isTV ? "tv-mode" : ""} ${nightMode ? "night-mode" : ""}` }, /* @__PURE__ */ React.createElement(ThemeToggle, { nightMode, onToggle: toggleNightMode }), /* @__PURE__ */ React.createElement(SiteHeader, { isTV, onHome: handleGoHome, isHeading: !titleRoute && !viewing }, "Every ", isTV ? "TV show" : "movie", " ranked, one matchup at a time."), !titleRoute && !viewing && /* @__PURE__ */ React.createElement("div", { className: "mode-toggle" }, /* @__PURE__ */ React.createElement("button", { className: `mode-btn ${!isTV ? "active" : ""}`, "aria-pressed": !isTV, onClick: () => setMode("movies") }, "Movies"), /* @__PURE__ */ React.createElement("button", { className: `mode-btn ${isTV ? "active" : ""}`, "aria-pressed": isTV, onClick: () => setMode("tv") }, "TV Shows")), /* @__PURE__ */ React.createElement("div", { ref: authBox }, /* @__PURE__ */ React.createElement(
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
        hint: askedToSignIn ? askedToSignIn.text : activeList.length > 0 ? "Sign in to save your rankings to your account and share them with friends." : null
      }
    )), viewing && (finding ? /* @__PURE__ */ React.createElement("div", { style: { textAlign: "center", padding: 60 }, role: "status" }, finding.failed ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("p", { style: { color: "var(--text-muted)" } }, "Couldn\u2019t load this profile. Check your connection and try again."), /* @__PURE__ */ React.createElement("button", { className: "profile-back", onClick: () => findProfile(finding.name) }, "Try again"), " ", /* @__PURE__ */ React.createElement("button", { className: "profile-back", onClick: handleBackFromProfile }, "\u2190 Back")) : /* @__PURE__ */ React.createElement("div", { className: "spinner" })) : /* @__PURE__ */ React.createElement(
      ProfileView,
      {
        key: viewingUid,
        uid: viewingUid,
        onBack: handleBackFromProfile,
        onReady: profileReady,
        onAddMovie: handleSelectMovie,
        onBookmark: handleAddToWatchlist,
        rankedIds,
        tvRankedIds,
        watchlistIds,
        tvWatchlistIds,
        defaultTab: isTV ? "tv" : "movies",
        isAdmin: !!user && user.uid === ADMIN_UID,
        onTabChange: (tab2) => setMode(tab2 === "tv" ? "tv" : "movies"),
        onMovieClick: setDetailMovie,
        ctx,
        myMovies: rankedList,
        myTv: tvRankedList,
        onToast: showToast
      }
    )), listsShown.current && /* @__PURE__ */ React.createElement("div", { style: { display: viewing ? "none" : void 0 } }, titleRoute && /* @__PURE__ */ React.createElement(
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
    ), !titleRoute && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "nav-tabs" }, /* @__PURE__ */ React.createElement("button", { className: `nav-tab ${tab === "rank" ? "active" : ""}`, "aria-current": tab === "rank" ? "page" : void 0, onClick: () => setTab("rank") }, "My Ranking"), /* @__PURE__ */ React.createElement("button", { className: `nav-tab ${tab === "watchlist" ? "active" : ""}`, "aria-current": tab === "watchlist" ? "page" : void 0, onClick: () => setTab("watchlist") }, "Watchlist ", activeWatchlist.length > 0 ? `(${activeWatchlist.length})` : ""), FIREBASE_READY && /* @__PURE__ */ React.createElement("button", { className: `nav-tab ${tab === "community" ? "active" : ""}`, "aria-current": tab === "community" ? "page" : void 0, onClick: openFeed }, "Feed", feedCount > 0 && /* @__PURE__ */ React.createElement("span", { className: "nav-count", "aria-label": `${feedCount} new` }, feedCount))), tab === "rank" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(
      SearchBar,
      {
        key: "search" + isTV,
        isTV,
        onSelect: handleSelectMovie,
        onBookmark: handleAddToWatchlist,
        onRerank: handleRerank,
        rankedIds: activeIds,
        watchlistIds: activeWatchlistIds
      }
    ), /* @__PURE__ */ React.createElement(
      Recommendations,
      {
        key: "lists" + isTV,
        isTV,
        onSelect: handleSelectMovie,
        onOpen: setDetailMovie,
        rankedIds: activeIds,
        watchlistIds: activeWatchlistIds,
        rankedList: activeList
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
        canTogglePrivate,
        loading: !!user && syncStatus === "loading",
        onImport: !isTV ? () => setShowImport(true) : void 0,
        importToUndo: !isTV ? importToUndo : null,
        onUndoImport: undoLastImport,
        itemLabel: isTV ? "TV show" : "movie"
      }
    ), activeList.length > 0 && /* @__PURE__ */ React.createElement("div", { className: `stats-accordion ${statsOpen ? "open" : ""}` }, /* @__PURE__ */ React.createElement("h3", null, /* @__PURE__ */ React.createElement("button", { type: "button", className: "stats-accordion-header", "aria-expanded": statsOpen, "aria-controls": "stats", onClick: () => setStatsOpen((o) => !o) }, "Stats", /* @__PURE__ */ React.createElement("span", { className: "stats-chevron", "aria-hidden": "true" }, "\u25BC"))), /* @__PURE__ */ React.createElement("div", { className: "stats-body", id: "stats" }, /* @__PURE__ */ React.createElement(StatsView, { rankedList: activeList, watchlist: activeWatchlist, isTV })))), tab === "watchlist" && /* @__PURE__ */ React.createElement("div", { className: "watchlist-section" }, /* @__PURE__ */ React.createElement(
      SearchBar,
      {
        key: "add" + isTV,
        isTV,
        forWatchlist: true,
        onSelect: handleAddToWatchlist,
        rankedIds: activeIds,
        watchlistIds: activeWatchlistIds
      }
    ), activeWatchlist.length === 0 ? /* @__PURE__ */ React.createElement("div", { className: "watchlist-empty" }, /* @__PURE__ */ React.createElement("p", null, "\u{1F4D6}"), /* @__PURE__ */ React.createElement("p", null, "Nothing on your watchlist"), /* @__PURE__ */ React.createElement("p", { style: { fontSize: "0.85rem", marginTop: 8 } }, "Search above for a ", isTV ? "TV show" : "movie", " you want to see.")) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "ranked-header" }, /* @__PURE__ */ React.createElement("h2", null, "Watchlist (", activeWatchlist.length, ")")), /* @__PURE__ */ React.createElement("p", { className: "watchlist-intro" }, isTV ? "TV shows" : "Movies", " you want to see. Once you\u2019ve seen one, rank it."), /* @__PURE__ */ React.createElement("div", { className: "watchlist-list" }, [...activeWatchlist].reverse().map((movie) => /* @__PURE__ */ React.createElement("div", { key: movie.id, className: "watchlist-item" }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "watchlist-open", onClick: () => setDetailMovie(movie) }, /* @__PURE__ */ React.createElement(
      Poster,
      {
        poster: movie.poster,
        title: movie.title,
        className: movie.poster ? "ranked-poster" : "ranked-poster-ph poster-placeholder"
      }
    ), /* @__PURE__ */ React.createElement("span", { className: "ranked-item-info" }, /* @__PURE__ */ React.createElement("span", { className: "ranked-item-title" }, movie.title), /* @__PURE__ */ React.createElement("span", { className: "ranked-item-year" }, [movie.year, movie.genre].filter(Boolean).join(" \xB7 "), /* @__PURE__ */ React.createElement(NytTag, { id: movie.id, isTV })))), /* @__PURE__ */ React.createElement("button", { className: "watchlist-rank-btn", "aria-label": `Rank ${movie.title}`, onClick: () => handleSelectMovie(movie) }, "Rank it"), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "watchlist-remove-btn",
        onClick: () => handleRemoveFromWatchlist(movie),
        title: "Remove from watchlist",
        "aria-label": `Remove ${movie.title} from your watchlist`
      },
      "\u2715"
    )))))), tab === "community" && /* @__PURE__ */ React.createElement(
      FeedTab,
      {
        key: account.uid || "out",
        ctx,
        user,
        account,
        activity,
        library: { movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist },
        tools: { TrophyShelf, computeTrophies, computePersonalBadges, computeCompatibility, timeAgo },
        onMovieClick: handleActivityMovieClick,
        onInvite: () => setShowInvite(true),
        onSignIn: askToSignIn,
        onPickUsername: () => setPickUsername(""),
        seenAt,
        dismissed: dismissedFollowers,
        onDismissFollower: dismissFollower,
        onSeeFollowers: seeAllFollowers,
        adminPanel: user && user.uid === ADMIN_UID ? /* @__PURE__ */ React.createElement(AdminPanel, { db, ctx, timeAgo, loadProfiles: loadAllProfiles, deleteProfile }) : null
      }
    ))), matchup, /* @__PURE__ */ React.createElement(
      MovieDetail,
      {
        movie: detailMovie,
        onClose: closeDetail,
        onRank: handleSelectMovie,
        onWatchlist: handleAddToWatchlist,
        onRerank: handleRerank,
        onRemove: handleRemove,
        rankedList: activeList,
        watchlistIds: activeWatchlistIds,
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
        card: account.card,
        isPrivate,
        onClose: () => setShareCard(null),
        onToast: showToast,
        onMakePublic: isPrivate ? handleTogglePrivate : null
      }
    ), newcomerModal, socialModals, questions, showImport && /* @__PURE__ */ React.createElement(
      LetterboxdImport,
      {
        onImport: handleLetterboxdImport,
        onClose: () => setShowImport(false),
        ranked: rankedList
      }
    ), /* @__PURE__ */ React.createElement(
      Toast,
      {
        message: toast,
        actionLabel: justRanked ? "Share" : null,
        onAction: () => setShareCard(justRanked),
        secondLabel: justRanked && account.uid ? "Review" : null,
        onSecond: () => reviewJustRanked(justRanked)
      }
    ), /* @__PURE__ */ React.createElement(AppStoreLink, null), /* @__PURE__ */ React.createElement(Footer, null));
  }
  ReactDOM.createRoot(document.getElementById("root")).render(/* @__PURE__ */ React.createElement(App, null));
})();
//# sourceMappingURL=app.js.map

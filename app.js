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
          let theirs = null;
          try {
            theirs = JSON.parse(storage.get(KEY + "-" + nextUid));
          } catch {
          }
          saved = { owner: nextUid, base: null, removed: noRemovals(), backupDay: null };
          if (theirs && theirs.saved) {
            saved = { ...saved, ...theirs.saved, owner: nextUid, removed: { ...noRemovals(), ...theirs.saved.removed } };
            if (saved.base) saved.base = toLibrary(saved.base);
          }
          const seen2 = local;
          edits = noEdits();
          local = theirs && theirs.local ? toLibrary(theirs.local) : emptyLibrary();
          onLibrary(local, seen2, true);
        }
        if (!saved.owner) saved.removed = noRemovals();
        saved.owner = nextUid;
        persist();
        uid = nextUid;
        status("loading");
        watch(nextUid, 0);
      },
      signOut: stop,
      library: () => local,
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

  // src/cloud.mjs
  var KEEP_BACKUPS = 30;
  function createCloud({ db: db2, firebase: firebase2, identity }) {
    const profile = (uid) => db2.collection("profiles").doc(uid);
    const backups = (uid) => profile(uid).collection("backups");
    return {
      watch(uid, onProfile, onError) {
        return profile(uid).onSnapshot({ includeMetadataChanges: true }, (snap) => {
          if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
          onProfile(snap.exists ? snap.data() : null);
        }, onError);
      },
      transact(uid, update) {
        return db2.runTransaction(async (tx) => {
          const snap = await tx.get(profile(uid));
          const fields = update(snap.exists ? snap.data() : null);
          if (!fields) return;
          tx.set(profile(uid), {
            ...identity(),
            ...fields,
            updatedAt: firebase2.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
        });
      },
      // Labels are dates, or dates with a time, so they sort oldest first. The
      // rules refuse to overwrite a copy, so the first with a label stands.
      async backup(uid, data, label) {
        const existing = await backups(uid).doc(label).get({ source: "server" });
        if (!existing.exists) {
          await backups(uid).doc(label).set({ ...data, savedAt: firebase2.firestore.FieldValue.serverTimestamp() });
        }
        const all = await backups(uid).get({ source: "server" });
        const old = all.docs.map((d) => d.id).sort().slice(0, -KEEP_BACKUPS);
        await Promise.all(old.map((id) => backups(uid).doc(id).delete()));
      },
      async listBackups(uid) {
        const all = await backups(uid).get({ source: "server" });
        return all.docs.map((d) => ({ label: d.id, data: d.data() })).sort((a, b) => b.label.localeCompare(a.label));
      }
    };
  }

  // src/app.jsx
  var { useState, useEffect, useRef, useMemo, useCallback } = React;
  var FIREBASE_READY = typeof FIREBASE_CONFIG !== "undefined" && FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.apiKey !== "YOUR_API_KEY_HERE";
  var db = null;
  var auth = null;
  if (FIREBASE_READY) {
    firebase.initializeApp(FIREBASE_CONFIG);
    auth = firebase.auth();
    db = firebase.firestore();
  }
  var ADMIN_UID = "lF7taXh4NETa3h2UPZI6SGnWWcj2";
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
        document.fonts.load('800 60px "Fraunces"', "Movi1" + digits),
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
    drawTracked(ctx, "Movi", L.w / 2, L.wordmarkY, L.wordmarkTrack, "center");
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
  async function extractLetterboxdRatings(file) {
    let csvText;
    if (file.name.endsWith(".zip")) {
      const zip = await JSZip.loadAsync(file);
      const csvFile = Object.keys(zip.files).find((f) => f.toLowerCase().endsWith("ratings.csv"));
      if (!csvFile) throw new Error("No ratings.csv found in ZIP");
      csvText = await zip.files[csvFile].async("string");
    } else {
      csvText = await file.text();
    }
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
      if (!cols.length) continue;
      const name = (cols[nameIdx] || "").trim();
      const year = yearIdx !== -1 ? (cols[yearIdx] || "").trim() : "";
      const rating = parseFloat(cols[ratingIdx] || "0");
      if (name && !isNaN(rating) && rating > 0) {
        entries.push({ title: name, year, lbRating: rating });
      }
    }
    entries.sort((a, b) => b.lbRating - a.lbRating);
    return entries;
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
  var cloud = db && createCloud({
    db,
    firebase,
    identity: () => ({
      displayName: auth.currentUser && auth.currentUser.displayName || "Anonymous",
      photoURL: auth.currentUser && auth.currentUser.photoURL || null
    })
  });
  function writeActivity(user, { edits, library, created }) {
    if (!user || library.isPrivate) return;
    if (Date.now() - _lastActivityWrite < 3e4) return;
    const event = (fields) => writeActivityEvent({
      uid: user.uid,
      displayName: user.displayName || "Anonymous",
      photoURL: user.photoURL || null,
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
  async function loadActivityFeed(limit) {
    if (!db) return [];
    try {
      var snap = await db.collection("activity").orderBy("timestamp", "desc").limit(limit || 20).get();
      return snap.docs.map(function(d) {
        var data = d.data();
        data._id = d.id;
        return data;
      });
    } catch (e) {
      console.error("Failed to load activity feed:", e);
      return [];
    }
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
  async function loadCommunityProfiles() {
    if (!db) return [];
    try {
      const snap = await db.collection("profiles").orderBy("updatedAt", "desc").limit(50).get();
      const all = snap.docs.map((d) => ({ uid: d.id, ...d.data() })).filter((p) => (p.movieCount || 0) > 0 || (p.tvShowCount || 0) > 0);
      const byName = /* @__PURE__ */ new Map();
      all.forEach((p) => {
        const name = (p.displayName || "").toLowerCase().trim();
        const existing = byName.get(name);
        const total = (p.movieCount || 0) + (p.tvShowCount || 0);
        const existingTotal = existing ? (existing.movieCount || 0) + (existing.tvShowCount || 0) : 0;
        if (!existing || total > existingTotal) {
          byName.set(name, p);
        }
      });
      return Array.from(byName.values());
    } catch (e) {
      console.error("Failed to load community:", e);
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
    const [tmdbCats, setTmdbCats] = useState({});
    const [expandedCat, setExpandedCat] = useState(null);
    const rankedCountRef = useRef(0);
    const endpointsRef = useRef({});
    useEffect(() => {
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
    useEffect(function() {
      function handleKey(e) {
        if (e.key === "Escape") setExpandedCat(null);
      }
      document.addEventListener("keydown", handleKey);
      return function() {
        document.removeEventListener("keydown", handleKey);
      };
    }, []);
    var loadThrottleRef = useRef({});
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
    const categories = useMemo(() => {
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
    var [rowLimits, setRowLimits] = useState({});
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
    const [query, setQuery] = useState("");
    const [open, setOpen] = useState(false);
    const [tmdbResults, setTmdbResults] = useState([]);
    const [searching, setSearching] = useState(false);
    const containerRef = useRef(null);
    const debounceRef = useRef(null);
    const localResults = useMemo(() => {
      if (!query.trim()) return [];
      const q = query.toLowerCase();
      return (localDb || MOVIE_DB).filter(
        (m) => m.title.toLowerCase().includes(q) || m.year.includes(q) || m.genre.toLowerCase().includes(q)
      ).slice(0, 10);
    }, [query, localDb]);
    const activeFn = searchFn || searchTMDB;
    useEffect(() => {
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
    const results = useMemo(() => {
      const localIds = new Set(localResults.map((m) => m.id));
      const extra = tmdbResults.filter((m) => !localIds.has(m.id));
      return [...localResults, ...extra].slice(0, 15);
    }, [localResults, tmdbResults]);
    useEffect(() => {
      setOpen(results.length > 0 || query.trim().length > 0);
    }, [results, query]);
    useEffect(() => {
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
    const [picked, setPicked] = useState(null);
    useEffect(() => {
      setPicked(null);
    }, [session && session.step, session && session.newMovie && session.newMovie.id]);
    useEffect(() => {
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
  function RankedList({ list, onRemove, onClear, onShare, onShareCard, onMove, readOnly, user, onAddMovie, onBookmark, rankedIds, watchlistIds, itemLabel, onMovieClick, isPrivate, onTogglePrivate, onImport, onUndoImport }) {
    const [confirmClear, setConfirmClear] = useState(false);
    const [confirmUndo, setConfirmUndo] = useState(false);
    const [genreFilter, setGenreFilter] = useState(null);
    const [dragIndex, setDragIndex] = useState(null);
    const [overIndex, setOverIndex] = useState(null);
    const [rankShowAll, setRankShowAll] = useState(false);
    const RANK_INITIAL_LIMIT = 50;
    const listRef = useRef(null);
    const isDraggingRef = useRef(false);
    const startPosRef = useRef({ x: 0, y: 0, index: null });
    const cloneRef = useRef(null);
    const scrollIntervalRef = useRef(null);
    const itemRectsRef = useRef([]);
    const lastClientYRef = useRef(0);
    const total = list.length;
    const indexMap = useMemo(() => {
      var m = /* @__PURE__ */ new Map();
      list.forEach(function(movie, idx) {
        m.set(movie.id, idx);
      });
      return m;
    }, [list]);
    const genres = useMemo(() => [...new Set(list.map((m) => m.genre).filter(Boolean))].sort(), [list]);
    const filteredList = genreFilter ? list.filter((m) => m.genre === genreFilter) : list;
    const displayList = !rankShowAll && filteredList.length > RANK_INITIAL_LIMIT ? filteredList.slice(0, RANK_INITIAL_LIMIT) : filteredList;
    const hasMoreRanked = filteredList.length > RANK_INITIAL_LIMIT && !rankShowAll;
    useEffect(() => {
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
        if (toDisplay !== null && toDisplay !== fromDisplay && toDisplay !== fromDisplay + 1) {
          var draggedId = displayList[fromDisplay].id;
          var beforeId = null;
          if (toDisplay < displayList.length) {
            var idx = toDisplay;
            if (idx === fromDisplay) idx++;
            if (idx < displayList.length) {
              beforeId = displayList[idx].id;
            }
          } else if (displayList.length < filteredList.length) {
            beforeId = filteredList[displayList.length].id;
          }
          onMove(draggedId, beforeId);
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
    return /* @__PURE__ */ React.createElement("div", { className: "ranked-section" }, /* @__PURE__ */ React.createElement("div", { className: "ranked-header" }, /* @__PURE__ */ React.createElement("h2", null, readOnly ? "Rankings" : "Your Rankings", " (", genreFilter ? `${filteredList.length} of ${total} \xB7 ${genreFilter}` : total, ")"), !readOnly && /* @__PURE__ */ React.createElement("div", { className: "ranked-header-btns" }, user && onTogglePrivate && /* @__PURE__ */ React.createElement("button", { className: `private-toggle ${isPrivate ? "active" : ""}`, onClick: onTogglePrivate }, isPrivate ? "\u{1F512}" : "\u{1F513}"), user && onImport && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: onImport }, /* @__PURE__ */ React.createElement("span", null, "\u{1F4E5}"), " Import"), user && onUndoImport && localStorage.getItem("movi-import-backup") && Date.now() - parseInt(localStorage.getItem("movi-import-backup-time") || "0") < 864e5 && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: () => setConfirmUndo(true), style: { background: "var(--surface2)" } }, /* @__PURE__ */ React.createElement("span", null, "\u21A9"), " Undo Import"), user && onShare && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: onShare }, /* @__PURE__ */ React.createElement("span", null, "\u{1F517}"), " Share"), onShareCard && list.length > 0 && /* @__PURE__ */ React.createElement("button", { className: "share-btn", onClick: () => onShareCard(list[0]) }, /* @__PURE__ */ React.createElement("span", null, "\u{1F4E3}"), " Card"), /* @__PURE__ */ React.createElement("button", { className: "clear-btn", onClick: () => setConfirmClear(true) }, "Clear All"))), genres.length > 1 && /* @__PURE__ */ React.createElement("div", { className: "genre-pills" }, /* @__PURE__ */ React.createElement("button", { className: "genre-pill" + (!genreFilter ? " active" : ""), onClick: () => setGenreFilter(null) }, "All"), genres.map((g) => /* @__PURE__ */ React.createElement("button", { key: g, className: "genre-pill" + (genreFilter === g ? " active" : ""), onClick: () => setGenreFilter(genreFilter === g ? null : g) }, g))), /* @__PURE__ */ React.createElement("div", { className: "ranked-list" + (dragIndex !== null ? " is-dragging" : ""), ref: listRef }, displayList.map((movie, displayIdx) => {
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
    const [step, setStep] = useState("upload");
    const [progress, setProgress] = useState({ current: 0, total: 0 });
    const [matched, setMatched] = useState([]);
    const [failed, setFailed] = useState([]);
    const [showFailed, setShowFailed] = useState(false);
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
  function ActivityFeed({ onMovieClick }) {
    const [events, setEvents] = useState([]);
    const [expanded, setExpanded] = useState(false);
    const [loading, setLoading] = useState(true);
    useEffect(function() {
      loadActivityFeed(20).then(function(feed) {
        setEvents(feed);
        setLoading(false);
      });
    }, []);
    if (loading || events.length === 0) return null;
    var visible = expanded ? events : events.slice(0, 5);
    function renderEvent(ev) {
      var text = "";
      var label = ev.isTV ? "TV show" : "movie";
      if (ev.type === "ranked" && ev.movie) {
        text = React.createElement(
          "span",
          null,
          React.createElement("strong", null, ev.displayName),
          " ranked ",
          React.createElement("strong", null, ev.movie.title),
          " at #" + ev.rank + (ev.isTV ? " (TV)" : "")
        );
      } else if (ev.type === "top10") {
        text = React.createElement(
          "span",
          null,
          React.createElement("strong", null, ev.displayName),
          "\u2019s top 10 " + (ev.isTV ? "TV shows" : "movies") + " changed"
        );
      } else if (ev.type === "milestone") {
        text = React.createElement(
          "span",
          null,
          "\u{1F389} ",
          React.createElement("strong", null, ev.displayName),
          " ranked their " + ev.count + (ev.count === 1 ? "st" : ev.count === 2 ? "nd" : ev.count === 3 ? "rd" : "th") + " " + label + "!"
        );
      } else if (ev.type === "joined") {
        text = React.createElement(
          "span",
          null,
          React.createElement("strong", null, ev.displayName),
          " joined MOVI!"
        );
      }
      var clickable = ev.type === "ranked" && ev.movie && !!onMovieClick;
      return React.createElement(
        "div",
        {
          key: ev._id,
          className: "activity-item" + (clickable ? " clickable" : ""),
          onClick: clickable ? function() {
            onMovieClick(ev.movie, !!ev.isTV);
          } : void 0,
          title: clickable ? "See where you ranked " + ev.movie.title : void 0
        },
        ev.photoURL ? React.createElement("img", { src: ev.photoURL, className: "activity-avatar", referrerPolicy: "no-referrer" }) : React.createElement("div", { className: "activity-avatar-ph" }, (ev.displayName || "?")[0]),
        React.createElement("div", { className: "activity-text" }, text),
        ev.type === "ranked" && ev.movie && ev.movie.poster ? React.createElement("img", { src: "https://image.tmdb.org/t/p/w92" + ev.movie.poster, className: "activity-poster" }) : null,
        React.createElement("div", { className: "activity-time" }, timeAgo(ev.timestamp))
      );
    }
    return React.createElement(
      "div",
      { className: "activity-feed" },
      React.createElement("div", { className: "activity-feed-title" }, "Recent Activity"),
      visible.map(renderEvent),
      !expanded && events.length > 5 ? React.createElement("button", { className: "activity-more", onClick: function() {
        setExpanded(true);
      } }, "Show more") : null,
      expanded && events.length > 5 ? React.createElement("button", { className: "activity-more", onClick: function() {
        setExpanded(false);
      } }, "Show less") : null
    );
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
        var idx = -1;
        for (var k = 0; k < other.movies.length; k++) {
          if (other.movies[k].id === top1Id) {
            idx = k;
            break;
          }
        }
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
          for (var k = 0; k < other.movies.length; k++) {
            if (other.movies[k].id === m.id) {
              otherNorms.push(k / (other.movies.length - 1));
              break;
            }
          }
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
        for (var k = 0; k < o.movies.length; k++) {
          if (o.movies[k].id === id1) {
            ranks.push(k / Math.max(o.movies.length - 1, 1));
            break;
          }
        }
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
          for (var k = 0; k < o.movies.length; k++) {
            if (o.movies[k].id === m.id) {
              others.push(k / Math.max(o.movies.length - 1, 1));
              break;
            }
          }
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
  function TrophyShelf({ trophies, onViewProfile }) {
    const [selected, setSelected] = useState(null);
    if (!trophies || trophies.length === 0) return null;
    function renderAvatar(p) {
      if (!p) return null;
      return p.photoURL ? React.createElement("img", { src: p.photoURL, className: "trophy-avatar", referrerPolicy: "no-referrer" }) : React.createElement("div", { className: "trophy-avatar-ph" }, (p.displayName || "?")[0]);
    }
    return React.createElement(
      "div",
      null,
      React.createElement("div", { className: "trophy-section-title" }, "\u{1F3C6} Community Awards"),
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
  function CommunityView({ onViewProfile, currentUid, currentDisplayName, currentPhotoURL, isAdmin, myMovies, myTv, onMovieClick }) {
    const [profiles, setProfiles] = useState([]);
    const [me, setMe] = useState(null);
    const [trophies, setTrophies] = useState([]);
    const [badges, setBadges] = useState(/* @__PURE__ */ new Map());
    const [loading, setLoading] = useState(true);
    const [showExplainer, setShowExplainer] = useState(false);
    const [badgeModal, setBadgeModal] = useState(null);
    useEffect(() => {
      loadCommunityProfiles().then((p) => {
        setTrophies(computeTrophies(p.filter((pr) => !pr.isPrivate)));
        let mine = currentUid ? p.find((pr) => pr.uid === currentUid) : null;
        if (!mine && currentUid && (myMovies && myMovies.length > 0 || myTv && myTv.length > 0)) {
          mine = {
            uid: currentUid,
            displayName: currentDisplayName || "You",
            photoURL: currentPhotoURL || null,
            movies: myMovies || [],
            tvShows: myTv || [],
            movieCount: (myMovies || []).length,
            tvShowCount: (myTv || []).length
          };
        }
        setMe(mine || null);
        const allForBadges = mine && !p.find((pr) => pr.uid === currentUid) ? [...p, mine] : p;
        setBadges(computePersonalBadges(allForBadges));
        let filtered = p.filter((pr) => pr.uid !== currentUid);
        const hasMyRankings = myMovies && myMovies.length > 0 || myTv && myTv.length > 0;
        if (hasMyRankings) {
          filtered = filtered.map((pr) => ({
            ...pr,
            compatibility: computeCompatibility(myMovies || [], myTv || [], pr.movies || [], pr.tvShows || [])
          }));
          filtered.sort((a, b) => {
            if (a.compatibility !== null && b.compatibility !== null) return b.compatibility - a.compatibility;
            if (a.compatibility !== null) return -1;
            if (b.compatibility !== null) return 1;
            return 0;
          });
        }
        setProfiles(filtered);
        setLoading(false);
      });
    }, [currentUid, currentDisplayName, currentPhotoURL, myMovies, myTv]);
    function renderCard(p, opts) {
      opts = opts || {};
      const isYou = !!opts.isYou;
      const badge = badges.get(p.uid);
      return /* @__PURE__ */ React.createElement("div", { key: p.uid, className: "community-card" + (isYou ? " community-card-you" : ""), onClick: () => onViewProfile(p.uid) }, p.photoURL ? /* @__PURE__ */ React.createElement("img", { src: p.photoURL, alt: "", className: "community-card-avatar", referrerPolicy: "no-referrer" }) : /* @__PURE__ */ React.createElement("div", { className: "community-card-avatar-ph" }, (p.displayName || "?")[0]), /* @__PURE__ */ React.createElement("div", { className: "community-card-info" }, /* @__PURE__ */ React.createElement("div", { className: "community-card-name-row" }, /* @__PURE__ */ React.createElement("span", { className: "community-card-name" }, p.displayName || "Anonymous", isAdmin && p.isPrivate ? " \u{1F512}" : ""), isYou && /* @__PURE__ */ React.createElement("span", { className: "community-you-tag" }, "You")), /* @__PURE__ */ React.createElement("div", { className: "community-card-meta" }, (p.movieCount || 0) > 0 && `${p.movieCount} movies`, (p.movieCount || 0) > 0 && (p.tvShowCount || 0) > 0 && " \xB7 ", (p.tvShowCount || 0) > 0 && `${p.tvShowCount} shows`, (p.movieCount || 0) === 0 && (p.tvShowCount || 0) === 0 && "No rankings yet", " ranked"), badge && /* @__PURE__ */ React.createElement(
        "div",
        {
          className: "personal-badge",
          title: badge.tooltip,
          onClick: (e) => {
            e.stopPropagation();
            setBadgeModal({ ...badge, ownerName: p.displayName || "Anonymous", isYou });
          }
        },
        /* @__PURE__ */ React.createElement("span", { className: "personal-badge-emoji" }, badge.emoji),
        /* @__PURE__ */ React.createElement("span", { className: "personal-badge-label" }, badge.label)
      ), p.movies && p.movies.length > 0 && (!p.isPrivate || isAdmin || isYou) && /* @__PURE__ */ React.createElement("div", { className: "community-card-top" }, p.movies.slice(0, 5).map((m) => /* @__PURE__ */ React.createElement(
        Poster,
        {
          key: m.id,
          poster: m.poster,
          title: m.title,
          style: { width: 28, height: 42, borderRadius: 4 }
        }
      )))), !isYou && p.compatibility !== void 0 && p.compatibility !== null && /* @__PURE__ */ React.createElement(
        "div",
        {
          className: `compatibility-badge ${p.compatibility >= 70 ? "compatibility-high" : p.compatibility >= 40 ? "compatibility-mid" : "compatibility-low"}`,
          onClick: (e) => {
            e.stopPropagation();
            setShowExplainer((prev) => !prev);
          }
        },
        p.compatibility,
        "%"
      ), !isYou && p.compatibility === null && (myMovies && myMovies.length > 0 || myTv && myTv.length > 0) && /* @__PURE__ */ React.createElement(
        "div",
        {
          className: "compatibility-badge compatibility-low",
          onClick: (e) => {
            e.stopPropagation();
            setShowExplainer((prev) => !prev);
          }
        },
        "\u2014"
      ), /* @__PURE__ */ React.createElement("div", { className: "community-card-arrow" }, "\u203A"), !isYou && isAdmin && /* @__PURE__ */ React.createElement(
        "button",
        {
          className: "community-delete-btn",
          onClick: (e) => {
            e.stopPropagation();
            if (confirm(`Delete ${p.displayName || "this user"}'s profile?`)) {
              deleteProfile(p.uid).then(() => {
                setProfiles((prev) => prev.filter((pr) => pr.uid !== p.uid));
              });
            }
          },
          title: "Delete profile"
        },
        "\u{1F5D1}"
      ));
    }
    if (!FIREBASE_READY) {
      return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, /* @__PURE__ */ React.createElement("div", { className: "community-empty" }, /* @__PURE__ */ React.createElement("p", { style: { fontSize: "2rem", marginBottom: 10 } }, "\u{1F465}"), /* @__PURE__ */ React.createElement("p", null, "Set up Firebase to see other users' rankings."), /* @__PURE__ */ React.createElement("p", { style: { fontSize: "0.8rem", marginTop: 8 } }, "See firebase-config.js for instructions.")));
    }
    if (loading) {
      return /* @__PURE__ */ React.createElement("div", { className: "community-section", style: { textAlign: "center", padding: 40 } }, /* @__PURE__ */ React.createElement("div", { className: "spinner" }), /* @__PURE__ */ React.createElement("p", { style: { color: "var(--text-muted)", marginTop: 12, fontSize: "0.85rem" } }, "Loading community..."));
    }
    if (profiles.length === 0 && !me) {
      return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, /* @__PURE__ */ React.createElement("div", { className: "community-empty" }, /* @__PURE__ */ React.createElement("p", { style: { fontSize: "2rem", marginBottom: 10 } }, "\u{1F465}"), /* @__PURE__ */ React.createElement("p", null, "No other users yet. Share your link with friends!")));
    }
    return /* @__PURE__ */ React.createElement("div", { className: "community-section" }, showExplainer && /* @__PURE__ */ React.createElement("div", { className: "compat-explainer" }, /* @__PURE__ */ React.createElement("button", { className: "compat-explainer-close", onClick: () => setShowExplainer(false) }, "\xD7"), "Compatibility % is based on how many movies you have in common and how similarly you ranked them. Higher % = more similar taste!"), /* @__PURE__ */ React.createElement(TrophyShelf, { trophies, onViewProfile }), /* @__PURE__ */ React.createElement(ActivityFeed, { onMovieClick }), me && /* @__PURE__ */ React.createElement("div", { className: "community-you-block" }, /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, "Your Profile"), renderCard(me, { isYou: true })), profiles.length > 0 && /* @__PURE__ */ React.createElement(React.Fragment, null, me && /* @__PURE__ */ React.createElement("div", { className: "community-section-label" }, "Community"), /* @__PURE__ */ React.createElement("div", { className: "community-list" }, profiles.map((p) => renderCard(p)))), badgeModal && /* @__PURE__ */ React.createElement("div", { className: "badge-modal-backdrop", onClick: () => setBadgeModal(null) }, /* @__PURE__ */ React.createElement("div", { className: "badge-modal", onClick: (e) => e.stopPropagation() }, /* @__PURE__ */ React.createElement("button", { className: "badge-modal-close", onClick: () => setBadgeModal(null) }, "\xD7"), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-emoji" }, badgeModal.emoji), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-label" }, badgeModal.label), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-who" }, badgeModal.isYou ? "Your trophy" : badgeModal.ownerName + "'s trophy"), /* @__PURE__ */ React.createElement("div", { className: "badge-modal-tooltip" }, badgeModal.tooltip), /* @__PURE__ */ React.createElement("button", { className: "badge-modal-action", onClick: () => setBadgeModal(null) }, "Got it"))));
  }
  function ProfileView({ uid, onBack, onAddMovie, onBookmark, rankedIds, tvRankedIds, watchlistIds, tvWatchlistIds, defaultTab, isAdmin, onTabChange, onMovieClick }) {
    const [profile, setProfile] = useState(null);
    const [loading, setLoading] = useState(true);
    const [profileTab, setProfileTab] = useState(defaultTab || "movies");
    const [editedMovies, setEditedMovies] = useState(null);
    const [editedTv, setEditedTv] = useState(null);
    const [saving, setSaving] = useState(false);
    useEffect(() => {
      loadProfile(uid).then((p) => {
        setProfile(p);
        if (p) {
          setEditedMovies(p.movies || []);
          setEditedTv(p.tvShows || []);
        }
        setLoading(false);
      });
    }, [uid]);
    if (loading) {
      return /* @__PURE__ */ React.createElement("div", { style: { textAlign: "center", padding: 60 } }, /* @__PURE__ */ React.createElement("div", { className: "spinner" }), /* @__PURE__ */ React.createElement("p", { style: { color: "var(--text-muted)", marginTop: 12 } }, "Loading rankings..."));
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
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { className: "profile-banner" }, profile.photoURL ? /* @__PURE__ */ React.createElement("img", { src: profile.photoURL, alt: "", className: "profile-avatar", referrerPolicy: "no-referrer" }) : /* @__PURE__ */ React.createElement("div", { className: "profile-avatar-ph" }, (profile.displayName || "?")[0]), /* @__PURE__ */ React.createElement("div", { className: "profile-name" }, profile.displayName || "Anonymous"), isAdmin && /* @__PURE__ */ React.createElement("div", { style: { color: "var(--gold)", fontSize: "0.75rem", fontWeight: 600, marginBottom: 4 } }, "ADMIN MODE", profile.isPrivate ? " \u{1F512} Private" : ""), /* @__PURE__ */ React.createElement("div", { className: "profile-count" }, movieList.length > 0 && `${movieList.length} movies`, movieList.length > 0 && tvList.length > 0 && " \xB7 ", tvList.length > 0 && `${tvList.length} shows`, " ranked"), /* @__PURE__ */ React.createElement("div", { className: "profile-subtabs" }, /* @__PURE__ */ React.createElement(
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
    )), hasChanges && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "profile-back",
        onClick: handleAdminSave,
        style: { background: "#2e7d32", marginRight: 8 },
        disabled: saving
      },
      saving ? "Saving..." : "Save Changes"
    ), /* @__PURE__ */ React.createElement("button", { className: "profile-back", onClick: onBack }, "\u2190 Back")), isAdmin ? /* @__PURE__ */ React.createElement(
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
    ) : profile.isPrivate ? /* @__PURE__ */ React.createElement("div", { style: { textAlign: "center", padding: "60px 20px", color: "var(--text-muted)" } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: "2.5rem", marginBottom: 12 } }, "\u{1F512}"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: "1rem", fontWeight: 600, marginBottom: 6 } }, "Rankings are private"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: "0.8rem" } }, "This user has chosen to keep their rankings hidden.")) : /* @__PURE__ */ React.createElement(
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
  function AuthBar({
    user,
    syncStatus,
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
    onEmailSignUp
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
      ), /* @__PURE__ */ React.createElement("button", { className: "auth-form-submit", onClick: onEmailSignIn }, "Sign In"), /* @__PURE__ */ React.createElement("div", { className: "auth-form-footer" }, "Don't have an account?", " ", /* @__PURE__ */ React.createElement("button", { className: "auth-link", onClick: () => setAuthMode("signup") }, "Sign up")));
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
      return /* @__PURE__ */ React.createElement("div", { className: "auth-bar", style: { flexDirection: "column", alignItems: "stretch", gap: "8px" } }, /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-signin", onClick: onSignIn }, "Sign in with Google"), /* @__PURE__ */ React.createElement("div", { className: "auth-divider" }, "or"), /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-email", onClick: () => setAuthMode("signin") }, "Sign in with Email"));
    }
    return /* @__PURE__ */ React.createElement("div", { className: "auth-bar" }, /* @__PURE__ */ React.createElement("div", { className: "auth-sync" }, /* @__PURE__ */ React.createElement("span", { className: "auth-sync-dot" + (syncStatus === "synced" ? "" : " pending") }), " ", { synced: "Synced", saving: "Saving\u2026", loading: "Syncing\u2026", blocked: "Sync off" }[syncStatus] || "Waiting to sync"), /* @__PURE__ */ React.createElement("div", { className: "auth-user" }, user.photoURL ? /* @__PURE__ */ React.createElement("img", { src: user.photoURL, alt: "", className: "auth-avatar", referrerPolicy: "no-referrer" }) : /* @__PURE__ */ React.createElement("div", { className: "auth-avatar-placeholder" }, (user.displayName || "?")[0]), /* @__PURE__ */ React.createElement("span", { className: "auth-name" }, user.displayName)), /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-signout", onClick: onRestore }, "Backups"), /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-signout", onClick: onSignOut }, "Sign Out"));
  }
  function Backups({ uid, onRestore, onClose }) {
    const [items, setItems] = useState(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      cloud.listBackups(uid).then(setItems, (e) => {
        console.error("Failed to load backups:", e);
        setFailed(true);
      });
    }, [uid]);
    return /* @__PURE__ */ React.createElement("div", { className: "import-overlay", onClick: onClose }, /* @__PURE__ */ React.createElement("div", { className: "import-modal", onClick: (e) => e.stopPropagation() }, /* @__PURE__ */ React.createElement("h3", null, "Backups"), /* @__PURE__ */ React.createElement("p", null, "A copy of your rankings is kept each day you use Movi, and before a big removal such as Clear All. Restoring brings back missing titles and that copy's order. Anything you've ranked since stays."), failed && /* @__PURE__ */ React.createElement("p", null, "Backups couldn't be loaded."), !failed && !items && /* @__PURE__ */ React.createElement("div", { className: "spinner" }), items && items.length === 0 && /* @__PURE__ */ React.createElement("p", null, "No backups yet."), items && items.map(({ label, data }) => /* @__PURE__ */ React.createElement("div", { key: label, className: "backup-row" }, /* @__PURE__ */ React.createElement("span", null, (/* @__PURE__ */ new Date(label.slice(0, 10) + "T12:00:00")).toLocaleDateString(void 0, { month: "long", day: "numeric", year: "numeric" }), label.length > 10 ? ", before a big removal" : "", /* @__PURE__ */ React.createElement("small", null, (data.movies || []).length, " movies, ", (data.tvShows || []).length, " shows")), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: () => onRestore(data) }, "Restore"))), /* @__PURE__ */ React.createElement("button", { className: "import-btn import-btn-secondary", onClick: onClose }, "Close")));
  }
  function StatsView({ rankedList, watchlist, isTV }) {
    const itemLabel = isTV ? "shows" : "movies";
    const total = rankedList.length;
    const wlCount = (watchlist || []).length;
    if (total === 0) {
      return /* @__PURE__ */ React.createElement("div", { className: "stats-empty" }, "Rank some ", itemLabel, " to see your stats!");
    }
    const genreCounts = {};
    rankedList.forEach((m) => {
      const genres = (m.genre || "Unknown").split(",").map((g) => g.trim());
      genres.forEach((g) => {
        genreCounts[g] = (genreCounts[g] || 0) + 1;
      });
    });
    const genreSorted = Object.entries(genreCounts).sort((a, b) => b[1] - a[1]);
    const maxGenre = genreSorted[0] ? genreSorted[0][1] : 1;
    const topGenre = genreSorted[0] ? genreSorted[0][0] : "N/A";
    const decadeCounts = {};
    rankedList.forEach((m) => {
      const yr = parseInt(m.year);
      if (!isNaN(yr)) {
        const decade = Math.floor(yr / 10) * 10 + "s";
        decadeCounts[decade] = (decadeCounts[decade] || 0) + 1;
      }
    });
    const decadeSorted = Object.entries(decadeCounts).sort((a, b) => {
      return parseInt(b[0]) - parseInt(a[0]);
    });
    const maxDecade = decadeSorted.length ? Math.max(...decadeSorted.map((d) => d[1])) : 1;
    const insights = [];
    if (genreSorted.length > 0) {
      insights.push({ icon: "\u{1F3AC}", text: `Your #1 genre is ${topGenre} with ${genreSorted[0][1]} ${itemLabel}` });
    }
    if (decadeSorted.length > 0) {
      const topDecade = decadeSorted.reduce((a, b) => a[1] >= b[1] ? a : b);
      insights.push({ icon: "\u{1F4C5}", text: `Most of your ${itemLabel} are from the ${topDecade[0]}` });
    }
    if (rankedList.length >= 3) {
      const top3decades = new Set(rankedList.slice(0, 3).map((m) => {
        const yr = parseInt(m.year);
        return isNaN(yr) ? null : Math.floor(yr / 10) * 10 + "s";
      }).filter(Boolean));
      if (top3decades.size === 3) {
        insights.push({ icon: "\u{1F31F}", text: "Your top 3 are all from different decades!" });
      }
    }
    const c21 = rankedList.filter((m) => parseInt(m.year) >= 2e3).length;
    const pct = Math.round(c21 / total * 100);
    insights.push({ icon: "\u{1F52E}", text: `${pct}% of your list is from the 21st century` });
    const nytSeen = rankedList.filter((m) => nytRankFor(m.id, isTV)).length;
    if (nytSeen > 0) {
      insights.push({ icon: "\u{1F4F0}", text: `You've ranked ${nytSeen} of NYT's 100 best ${isTV ? "TV shows" : "movies"} of the century` });
    }
    if (genreSorted.length >= 5) {
      insights.push({ icon: "\u{1F3AD}", text: `You've explored ${genreSorted.length} different genres` });
    }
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
  function Toast({ message, actionLabel, onAction }) {
    if (!message) return null;
    return /* @__PURE__ */ React.createElement("div", { className: "toast" }, /* @__PURE__ */ React.createElement("span", null, message), actionLabel && onAction && /* @__PURE__ */ React.createElement("button", { className: "toast-action", onClick: onAction }, actionLabel));
  }
  function ShareCard({ item, user, isPrivate, onClose, onToast, onMakePublic }) {
    var [format, setFormat] = useState(function() {
      try {
        return localStorage.getItem("movi-share-format") === "story" ? "story" : "feed";
      } catch (e) {
        return "feed";
      }
    });
    var [previewUrl, setPreviewUrl] = useState(null);
    var [busy, setBusy] = useState(false);
    var [error, setError] = useState(null);
    var blobRef = useRef(null);
    var canvasRef = useRef(null);
    var canShareFiles = typeof navigator !== "undefined" && !!navigator.canShare && !!navigator.share;
    var canCopyImage = typeof ClipboardItem !== "undefined" && typeof navigator !== "undefined" && !!navigator.clipboard && !!navigator.clipboard.write;
    useEffect(function() {
      function onKey(e) {
        if (e.key === "Escape") onClose();
      }
      if (item) document.addEventListener("keydown", onKey);
      return function() {
        document.removeEventListener("keydown", onKey);
      };
    }, [item, onClose]);
    useEffect(function() {
      try {
        localStorage.setItem("movi-share-format", format);
      } catch (e) {
      }
    }, [format]);
    useEffect(function() {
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
    var [detail, setDetail] = useState(null);
    var [loading, setLoading] = useState(id != null);
    var [failed, setFailed] = useState(false);
    useEffect(function() {
      setDetail(null);
      setFailed(false);
      if (id == null || !TMDB_API_KEY || isCustomTitle(id)) {
        setLoading(false);
        return;
      }
      var cancelled = false;
      setLoading(true);
      var type = isTV ? "tv" : "movie";
      var detailUrl = "https://api.themoviedb.org/3/" + type + "/" + id + "?api_key=" + TMDB_API_KEY + "&language=en-US&append_to_response=credits";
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
          seasons: data.number_of_seasons || null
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
  function TitlePage({ id, isTV, rankedList, watchlistIds, onRank, onWatchlist, onRerank, onShareCard, onToast, onHome }) {
    var catalogEntry = useMemo(function() {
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
    var pageTitle = movie ? movie.title + (movie.year ? " (" + movie.year + ")" : "") + " \xB7 Movi" : null;
    useEffect(function() {
      if (!pageTitle) return;
      var previous = document.title;
      document.title = pageTitle;
      return function() {
        document.title = previous;
      };
    }, [pageTitle]);
    if (!movie) {
      return /* @__PURE__ */ React.createElement("main", { className: "title-page" }, /* @__PURE__ */ React.createElement("button", { className: "title-page-back", onClick: onHome }, "\u2190 Back to Movi"), /* @__PURE__ */ React.createElement("div", { className: "title-page-status" }, tmdb.loading ? "Loading\u2026" : "We couldn\u2019t find that title."));
    }
    var score = isRanked ? getScore(rankIndex, rankedList.length) : null;
    var nytRank = nytRankFor(id, isTV);
    var onWatchlistAlready = watchlistIds.has(id);
    return /* @__PURE__ */ React.createElement("main", { className: "title-page" }, /* @__PURE__ */ React.createElement("button", { className: "title-page-back", onClick: onHome }, "\u2190 Back to Movi"), /* @__PURE__ */ React.createElement("article", { className: "title-page-card" }, /* @__PURE__ */ React.createElement(Poster, { poster: movie.poster, title: movie.title, size: "xl", className: "title-page-poster" }), /* @__PURE__ */ React.createElement("div", { className: "title-page-info" }, /* @__PURE__ */ React.createElement("h1", { className: "title-page-title" }, movie.title), /* @__PURE__ */ React.createElement("div", { className: "title-page-facts" }, [
      movie.year,
      movie.genre,
      detail && detail.runtime ? `${detail.runtime}m` : null,
      detail && detail.seasons ? `${detail.seasons} season${detail.seasons > 1 ? "s" : ""}` : null
    ].filter(Boolean).join(" \xB7 ")), detail && detail.tmdbRating && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-rating" }, /* @__PURE__ */ React.createElement("span", { className: "tmdb-star" }, "\u2605"), " ", detail.tmdbRating.toFixed(1), "/10"), isRanked && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-rank" }, "Ranked ", /* @__PURE__ */ React.createElement("strong", null, "#", rankIndex + 1), " of ", rankedList.length, " \xB7 ", /* @__PURE__ */ React.createElement("span", { className: scoreClass(score) }, /* @__PURE__ */ React.createElement("strong", null, score.toFixed(1)))), nytRank && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-nyt" }, "#", nytRank, " on NYT\u2019s ", NYT_LIST_INFO[isTV ? "tv" : "movie"].name), tmdb.loading && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-loading" }, "Loading details..."), detail && detail.overview && /* @__PURE__ */ React.createElement("p", { className: "title-page-overview" }, detail.overview), detail && (detail.director || detail.cast.length > 0) && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta" }, detail.director && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta-row" }, /* @__PURE__ */ React.createElement("span", { className: "movie-detail-meta-label" }, isTV ? "Created by" : "Director"), detail.director), detail.cast.length > 0 && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta-row" }, /* @__PURE__ */ React.createElement("span", { className: "movie-detail-meta-label" }, "Cast"), detail.cast.join(", "))), /* @__PURE__ */ React.createElement("div", { className: "title-page-actions" }, isRanked ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("button", { className: "title-page-btn primary", onClick: function() {
      onShareCard(movie, isTV);
    } }, "Share card"), /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", onClick: function() {
      onRerank(movie);
    } }, "Re-rank")) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("button", { className: "title-page-btn primary", onClick: function() {
      onRank(movie);
    } }, "Rank it"), /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", disabled: onWatchlistAlready, onClick: function() {
      onWatchlist(movie);
    } }, onWatchlistAlready ? "On your watchlist" : "Add to watchlist")), /* @__PURE__ */ React.createElement("button", { className: "title-page-btn", onClick: function() {
      copyTitleLink(id, isTV, onToast);
    } }, "Copy link")))));
  }
  function MovieDetail({ movie, onClose, onRerank, onRemove, rankedList, isTV, onShareCard, onToast }) {
    var tmdb = useTmdbDetail(movie ? movie.id : null, isTV);
    var tmdbDetail = tmdb.detail;
    var detailLoading = tmdb.loading;
    useEffect(function() {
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
    ].filter(Boolean).join(" \xB7 ")), tmdbDetail && tmdbDetail.tmdbRating && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-rating" }, /* @__PURE__ */ React.createElement("span", { className: "tmdb-star" }, "\u2605"), " ", tmdbDetail.tmdbRating.toFixed(1), "/10"), isRanked && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-rank" }, "Ranked ", /* @__PURE__ */ React.createElement("strong", null, "#", rankIndex + 1), " of ", rankedList.length, " \xB7 ", /* @__PURE__ */ React.createElement("span", { className: scoreClass(score) }, /* @__PURE__ */ React.createElement("strong", null, score.toFixed(1)))), nytRankFor(movie.id, isTV) && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-nyt" }, "#", nytRankFor(movie.id, isTV), " on NYT\u2019s ", NYT_LIST_INFO[isTV ? "tv" : "movie"].name), detailLoading && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-loading" }, "Loading details..."), tmdbDetail && tmdbDetail.overview && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-overview" }, tmdbDetail.overview), tmdbDetail && (tmdbDetail.director || tmdbDetail.cast.length > 0) && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta" }, tmdbDetail.director && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta-row" }, /* @__PURE__ */ React.createElement("span", { className: "movie-detail-meta-label" }, isTV ? "Created by" : "Director"), tmdbDetail.director), tmdbDetail.cast.length > 0 && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-meta-row" }, /* @__PURE__ */ React.createElement("span", { className: "movie-detail-meta-label" }, "Cast"), tmdbDetail.cast.join(", ")))), !isCustomTitle(movie.id) && /* @__PURE__ */ React.createElement("div", { className: "movie-detail-links" }, /* @__PURE__ */ React.createElement("a", { href: titlePath(movie.id, isTV) }, "Open page"), /* @__PURE__ */ React.createElement("button", { onClick: function() {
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
    } }, "Remove"))));
  }
  function ThemeToggle({ nightMode, onToggle }) {
    var label = nightMode ? "Switch to light mode" : "Switch to dark mode";
    return /* @__PURE__ */ React.createElement("button", { className: "theme-toggle", onClick: onToggle, title: label, "aria-label": label }, nightMode ? /* @__PURE__ */ React.createElement("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("circle", { cx: "12", cy: "12", r: "4" }), /* @__PURE__ */ React.createElement("path", { d: "M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" })) : /* @__PURE__ */ React.createElement("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" })));
  }
  function App() {
    const [titleRoute, setTitleRoute] = useState(readTitleRoute);
    const [mode, setMode] = useState(() => {
      if (titleRoute) return titleRoute.isTV ? "tv" : "movies";
      const params = new URLSearchParams(window.location.search);
      return params.get("type") === "tv" ? "tv" : "movies";
    });
    const [nightMode, setNightMode] = useState(() => localStorage.getItem("movi-theme") === "dark");
    const [isPrivate, setIsPrivate] = useState(() => localStorage.getItem("movi-private") === "true");
    const [rankedList, setRankedList] = useState(() => {
      try {
        return JSON.parse(localStorage.getItem("movi-ranked-list")) || [];
      } catch {
        return [];
      }
    });
    const [tvRankedList, setTvRankedList] = useState(() => {
      try {
        return JSON.parse(localStorage.getItem("movi-tv-ranked-list")) || [];
      } catch {
        return [];
      }
    });
    const [watchlist, setWatchlist] = useState(() => {
      try {
        return JSON.parse(localStorage.getItem("movi-watchlist")) || [];
      } catch {
        return [];
      }
    });
    const [tvWatchlist, setTvWatchlist] = useState(() => {
      try {
        return JSON.parse(localStorage.getItem("movi-tv-watchlist")) || [];
      } catch {
        return [];
      }
    });
    const [session, setSession] = useState(null);
    const [tvSession, setTvSession] = useState(null);
    const [toast, setToast] = useState("");
    const [justRanked, setJustRanked] = useState(null);
    const [shareCard, setShareCard] = useState(null);
    const [detailMovie, setDetailMovie] = useState(null);
    const [showImport, setShowImport] = useState(false);
    const [showBackups, setShowBackups] = useState(false);
    const [user, setUser] = useState(null);
    const [authLoading, setAuthLoading] = useState(FIREBASE_READY);
    const [authMode, setAuthMode] = useState(null);
    const [authEmail, setAuthEmail] = useState("");
    const [authPassword, setAuthPassword] = useState("");
    const [authDisplayName, setAuthDisplayName] = useState("");
    const [authError, setAuthError] = useState("");
    const [tab, setTab] = useState("rank");
    const [viewingUid, setViewingUid] = useState(null);
    const [statsOpen, setStatsOpen] = useState(false);
    const [syncStatus, setSyncStatus] = useState("synced");
    const syncHandlers = useRef({});
    const [sync] = useState(() => db && createSync({
      backend: cloud,
      storage: { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v) },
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
    const toastTimerRef = useRef(null);
    function recordRemoved(name, ids) {
      if (sync) sync.removed(name, ids);
    }
    const idsNotIn = (list, kept) => {
      const keep = new Set(kept.map((m) => m.id));
      return list.filter((m) => !keep.has(m.id)).map((m) => m.id);
    };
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
    useEffect(() => {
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
    useEffect(() => {
      if (titleRoute) window.history.replaceState({}, "", titlePath(titleRoute.id, titleRoute.isTV));
    }, []);
    useEffect(() => {
      const params = new URLSearchParams(window.location.search);
      const sharedUid = params.get("u");
      if (sharedUid && FIREBASE_READY) {
        setViewingUid(sharedUid);
      }
      if (params.get("type") === "tv") setMode("tv");
    }, []);
    const backfilledFor = useRef(null);
    syncHandlers.current.status = (state, error) => {
      setSyncStatus(state);
      if (state === "waiting") {
        console.error("Sync is waiting:", error);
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
    useEffect(() => {
      if (!auth) return;
      return auth.onAuthStateChanged((firebaseUser) => {
        setUser(firebaseUser);
        setAuthLoading(false);
        if (firebaseUser) {
          sync.signIn(firebaseUser.uid);
        } else {
          sync.signOut();
          backfilledFor.current = null;
          const library = sync.library();
          backfillRatings(library.movies, setRankedList, "movie");
          backfillRatings(library.tvShows, setTvRankedList, "tv");
        }
      });
    }, []);
    React.useLayoutEffect(() => {
      if (sync) sync.update({ movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist, isPrivate });
    }, [rankedList, tvRankedList, watchlist, tvWatchlist, isPrivate]);
    useEffect(() => {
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
    useEffect(() => {
      if (!auth) return;
      auth.getRedirectResult().then((result) => {
        if (result && result.user) {
          showToast("Signed in! Your rankings will sync to the cloud.");
        }
      }).catch((e) => console.error("Redirect sign-in error:", e));
    }, []);
    useEffect(() => {
      localStorage.setItem("movi-ranked-list", JSON.stringify(rankedList));
    }, [rankedList]);
    useEffect(() => {
      localStorage.setItem("movi-tv-ranked-list", JSON.stringify(tvRankedList));
    }, [tvRankedList]);
    useEffect(() => {
      localStorage.setItem("movi-watchlist", JSON.stringify(watchlist));
    }, [watchlist]);
    useEffect(() => {
      localStorage.setItem("movi-tv-watchlist", JSON.stringify(tvWatchlist));
    }, [tvWatchlist]);
    useEffect(() => {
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
        const existingIds = new Set(rankedList.map((m) => m.id));
        const newMovies = moviesWithRatings.filter((m) => !existingIds.has(m.id));
        if (newMovies.length === 0) {
          showToast("All movies already in your rankings!");
          setShowImport(false);
          return;
        }
        const originalLen = rankedList.length;
        const originalScores = rankedList.map((m, i) => ({
          movie: m,
          score: getScore(i, originalLen)
        }));
        const newEntries = newMovies.map((m) => ({
          movie: { id: m.id, title: m.title, year: m.year, genre: m.genre, poster: m.poster, rating: m.rating },
          score: m._lbRating * 2
          // Map 0.5-5.0 to 1.0-10.0
        }));
        const all = originalScores.concat(newEntries);
        all.sort((a, b) => b.score - a.score);
        let merged = all.map((e) => e.movie);
        setRankedList(merged);
        showToast(`Merged ${newMovies.length} new movies from Letterboxd!`);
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
    async function handleSignOut() {
      if (!auth) return;
      if (sync) await Promise.race([sync.flush(), new Promise((r) => setTimeout(r, 3e3))]);
      await auth.signOut();
      showToast("Signed out.");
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
      let url = SHARE_SITE_URL + "/?u=" + user.uid;
      if (isTV) url += "&type=tv";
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
      url.searchParams.delete("u");
      url.searchParams.delete("type");
      window.history.replaceState({}, "", url);
    }
    function handleGoHome() {
      setViewingUid(null);
      setTitleRoute(null);
      setTab("rank");
      const url = new URL(window.location);
      url.pathname = "/";
      url.searchParams.delete("u");
      url.searchParams.delete("type");
      window.history.replaceState({}, "", url);
    }
    if (viewingUid && FIREBASE_READY) {
      if (user && viewingUid === user.uid) {
        handleBackFromProfile();
      } else {
        return /* @__PURE__ */ React.createElement("div", { className: `app-theme ${isTV ? "tv-mode" : ""} ${nightMode ? "night-mode" : ""}` }, /* @__PURE__ */ React.createElement(ThemeToggle, { nightMode, onToggle: toggleNightMode }), /* @__PURE__ */ React.createElement("div", { className: "header" }, /* @__PURE__ */ React.createElement("div", { className: "logo-strip", onClick: handleGoHome }, /* @__PURE__ */ React.createElement("div", { className: "logo-frame" }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, "3"), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" })), /* @__PURE__ */ React.createElement("div", { className: "logo-frame active" }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, "1"), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" })), /* @__PURE__ */ React.createElement("div", { className: "logo-frame" }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, "2"), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" }))), /* @__PURE__ */ React.createElement("div", { className: "logo-wordmark" }, "Movi"), /* @__PURE__ */ React.createElement("div", { className: "logo-tv-sub" }, "Television"), /* @__PURE__ */ React.createElement("p", null, isTV ? "TV show" : "Movie", " rankings")), /* @__PURE__ */ React.createElement(
          AuthBar,
          {
            user,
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
            onEmailSignUp: handleEmailSignUp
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
            onMovieClick: setDetailMovie
          }
        ), /* @__PURE__ */ React.createElement(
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
            onClose: () => setDetailMovie(null),
            onRerank: handleRerank,
            onRemove: handleRemove,
            rankedList: activeList,
            isTV,
            onShareCard: openShareCardFor,
            onToast: showToast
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
            onAction: () => setShareCard(justRanked)
          }
        ), /* @__PURE__ */ React.createElement("footer", { style: { textAlign: "center", padding: "40px 0 20px", opacity: 0.5 } }, /* @__PURE__ */ React.createElement("div", { style: { color: "var(--text-muted)", fontSize: "12px", marginBottom: "8px" } }, "a website by Axel Hufford \xB7 ", /* @__PURE__ */ React.createElement("a", { href: "https://axelhufford.com", target: "_blank", rel: "noopener noreferrer", style: { color: "var(--text-muted)" } }, "axelhufford.com")), /* @__PURE__ */ React.createElement("a", { href: "https://www.themoviedb.org", target: "_blank", rel: "noopener noreferrer", style: { display: "inline-flex", alignItems: "center", gap: "8px", color: "var(--text-muted)", textDecoration: "none", fontSize: "12px" } }, /* @__PURE__ */ React.createElement("img", { src: "https://www.themoviedb.org/assets/v4/logos/v2/blue_square_1-5bdc75aaebeb75dc7ae79426ddd9be3b2be1e342510f8202baf6bffa71d7f5c4.svg", alt: "TMDB", style: { height: "16px" } }), "Data provided by TMDB")));
      }
    }
    return /* @__PURE__ */ React.createElement("div", { className: `app-theme ${isTV ? "tv-mode" : ""} ${nightMode ? "night-mode" : ""}` }, /* @__PURE__ */ React.createElement(ThemeToggle, { nightMode, onToggle: toggleNightMode }), /* @__PURE__ */ React.createElement("div", { className: "header" }, /* @__PURE__ */ React.createElement("div", { className: "logo-strip", onClick: handleGoHome }, /* @__PURE__ */ React.createElement("div", { className: "logo-frame" }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, "3"), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" })), /* @__PURE__ */ React.createElement("div", { className: "logo-frame active" }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, "1"), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" })), /* @__PURE__ */ React.createElement("div", { className: "logo-frame" }, /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-top" }), /* @__PURE__ */ React.createElement("span", { className: "frame-num" }, "2"), /* @__PURE__ */ React.createElement("span", { className: "sprocket sprocket-bot" }))), titleRoute ? /* @__PURE__ */ React.createElement("div", { className: "logo-wordmark" }, "Movi") : /* @__PURE__ */ React.createElement("h1", { className: "logo-wordmark" }, "Movi"), /* @__PURE__ */ React.createElement("div", { className: "logo-tv-sub" }, "Television"), /* @__PURE__ */ React.createElement("p", null, "Every ", isTV ? "TV show" : "movie", " ranked, one matchup at a time.")), !titleRoute && /* @__PURE__ */ React.createElement("div", { className: "mode-toggle" }, /* @__PURE__ */ React.createElement("button", { className: `mode-btn ${!isTV ? "active" : ""}`, onClick: () => setMode("movies") }, "Movies"), /* @__PURE__ */ React.createElement("button", { className: `mode-btn ${isTV ? "active" : ""}`, onClick: () => setMode("tv") }, "TV Shows")), /* @__PURE__ */ React.createElement(
      AuthBar,
      {
        user,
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
        onEmailSignUp: handleEmailSignUp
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
        onHome: handleGoHome
      }
    ), !titleRoute && /* @__PURE__ */ React.createElement(React.Fragment, null, FIREBASE_READY && !user && !authLoading && !authMode && activeList.length > 0 && /* @__PURE__ */ React.createElement("div", { className: "signin-prompt" }, /* @__PURE__ */ React.createElement("p", null, "Sign in to save your rankings to the cloud and share them with friends."), /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-signin", onClick: handleSignIn }, "Sign in with Google"), /* @__PURE__ */ React.createElement("div", { className: "auth-divider", style: { margin: "8px 0" } }, "or"), /* @__PURE__ */ React.createElement("button", { className: "auth-btn auth-btn-email", onClick: () => setAuthMode("signin") }, "Sign in with Email")), /* @__PURE__ */ React.createElement("div", { className: "nav-tabs" }, /* @__PURE__ */ React.createElement("button", { className: `nav-tab ${tab === "rank" ? "active" : ""}`, onClick: () => setTab("rank") }, "My Rankings"), /* @__PURE__ */ React.createElement("button", { className: `nav-tab ${tab === "watchlist" ? "active" : ""}`, onClick: () => setTab("watchlist") }, "Watchlist ", activeWatchlist.length > 0 ? `(${activeWatchlist.length})` : ""), FIREBASE_READY && /* @__PURE__ */ React.createElement("button", { className: `nav-tab ${tab === "community" ? "active" : ""}`, onClick: () => setTab("community") }, "Community")), tab === "rank" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(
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
      CommunityView,
      {
        onViewProfile: handleViewProfile,
        currentUid: user ? user.uid : null,
        currentDisplayName: user ? user.displayName : null,
        currentPhotoURL: user ? user.photoURL : null,
        isAdmin: user && user.uid === ADMIN_UID,
        myMovies: rankedList,
        myTv: tvRankedList,
        onMovieClick: handleActivityMovieClick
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
        onClose: () => setDetailMovie(null),
        onRerank: handleRerank,
        onRemove: handleRemove,
        rankedList: activeList,
        isTV,
        onShareCard: openShareCardFor,
        onToast: showToast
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
    ), showBackups && user && /* @__PURE__ */ React.createElement(Backups, { uid: user.uid, onRestore: handleRestore, onClose: () => setShowBackups(false) }), showImport && /* @__PURE__ */ React.createElement(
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
        onAction: () => setShareCard(justRanked)
      }
    ), /* @__PURE__ */ React.createElement("footer", { style: { textAlign: "center", padding: "40px 0 20px", opacity: 0.5 } }, /* @__PURE__ */ React.createElement("div", { style: { color: "var(--text-muted)", fontSize: "12px", marginBottom: "8px" } }, "a website by Axel Hufford \xB7 ", /* @__PURE__ */ React.createElement("a", { href: "https://axelhufford.com", target: "_blank", rel: "noopener noreferrer", style: { color: "var(--text-muted)" } }, "axelhufford.com")), /* @__PURE__ */ React.createElement("a", { href: "https://www.themoviedb.org", target: "_blank", rel: "noopener noreferrer", style: { display: "inline-flex", alignItems: "center", gap: "8px", color: "var(--text-muted)", textDecoration: "none", fontSize: "12px" } }, /* @__PURE__ */ React.createElement("img", { src: "https://www.themoviedb.org/assets/v4/logos/v2/blue_square_1-5bdc75aaebeb75dc7ae79426ddd9be3b2be1e342510f8202baf6bffa71d7f5c4.svg", alt: "TMDB", style: { height: "16px" } }), "Data provided by TMDB")));
  }
  ReactDOM.createRoot(document.getElementById("root")).render(/* @__PURE__ */ React.createElement(App, null));
})();
//# sourceMappingURL=app.js.map

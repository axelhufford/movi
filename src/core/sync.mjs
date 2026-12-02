// ─── Sync engine ────────────────────────────────────────────
// Keeps this device's lists and the cloud profile in step using mergeProfiles.
// Knows nothing about React or Firebase: `backend` talks to the cloud and
// `storage` remembers what was last synced.
//
// backend.watch(uid, onProfile, onError) -> stop
//     onProfile(profile | null) with server-confirmed data only.
// backend.transact(uid, update) -> Promise
//     update(profile | null) returns fields to merge into the profile, or null
//     for no write. May be called more than once; only the last call counts.
// backend.backup(uid, profile, label) -> Promise   keeps a copy; may fail. An
//     existing copy with that label stands.
import { mergeLists, mergeProfiles } from "./merge.mjs";

export const LISTS = ["movies", "tvShows", "watchlist", "tvWatchlist"];
const COUNTS = { movies: "movieCount", tvShows: "tvShowCount", watchlist: "watchlistCount", tvWatchlist: "tvWatchlistCount" };
const KEY = "movi-sync";
const BULK = 5; // taking off this many titles at once gets its own backup
const MAX_REMOVED = 1000; // per list; the oldest records go first

export const emptyLibrary = () => ({ movies: [], tvShows: [], watchlist: [], tvWatchlist: [], isPrivate: false });
const noRemovals = () => ({ movies: [], tvShows: [], watchlist: [], tvWatchlist: [] });

// The fields a title is stored with.
export const storedTitle = m => ({
  id: m.id, title: m.title ?? "", year: m.year ?? "", genre: m.genre ?? "", poster: m.poster ?? null, rating: m.rating || null,
});

function toLibrary(source) {
  const library = { isPrivate: !!source.isPrivate };
  LISTS.forEach(name => { library[name] = (source[name] || []).map(storedTitle); });
  return library;
}

const sameList = (a, b) => JSON.stringify(a.map(storedTitle)) === JSON.stringify(b.map(storedTitle));
const isEmpty = library => LISTS.every(name => library[name].length === 0);

// Moves edits made since `seen` onto `next`, for when something changed while a
// sync was under way.
export function rebaseList(seen, current, next, removed) {
  return current === seen ? next : mergeLists(seen, current, next, removed, notIn(seen, next));
}

export function rebaseLibrary(seen, current, next, removed) {
  const out = { isPrivate: current.isPrivate !== seen.isPrivate ? current.isPrivate : next.isPrivate };
  LISTS.forEach(name => { out[name] = rebaseList(seen[name], current[name], next[name], removed[name]); });
  return out;
}

// What the user did here, for announcing. Titles that arrive from another device
// or are put back by a sync are never in it.
const noEdits = () => ({ added: { movies: [], tvShows: [] }, top10: { movies: false, tvShows: false } });
const top10 = list => list.slice(0, 10).map(m => m.id).join();

function noteEdits(edits, before, after) {
  ["movies", "tvShows"].forEach(name => {
    if (before[name] === after[name]) return;
    const had = new Set(before[name].map(m => String(m.id))), has = new Set(after[name].map(m => String(m.id)));
    edits.added[name] = [...edits.added[name].filter(id => has.has(id)), ...[...has].filter(id => !had.has(id) && !edits.added[name].includes(id))];
    if (before[name].length >= 10 && top10(before[name]) !== top10(after[name])) edits.top10[name] = true;
  });
}

function joinEdits(a, b) {
  const out = noEdits();
  ["movies", "tvShows"].forEach(name => {
    out.added[name] = [...new Set([...a.added[name], ...b.added[name]])];
    out.top10[name] = a.top10[name] || b.top10[name];
  });
  return out;
}

const anyEdits = e => ["movies", "tvShows"].some(name => e.added[name].length || e.top10[name]);

// Titles the sync itself took out: those removals are real.
function notIn(before, after) {
  const kept = new Set(after.map(m => String(m.id)));
  return before.map(m => String(m.id)).filter(id => !kept.has(id));
}

// Wrapped because browsers throw when setTimeout is called as a method of
// anything but window.
const browserTimers = { set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id) };

export function createSync({ backend, storage, library, onLibrary, onSaved, onStatus, delay = 1500, retry = n => Math.min(60000, 2000 * 2 ** n), timers = browserTimers }) {
  let local = library;
  let saved = { owner: null, base: null, removed: noRemovals(), backupDay: null };
  let uid = null, ready = false, saving = false, savedRev = 0;
  let edits = noEdits(), quiet = false;
  let held;               // newest profile seen while saving; undefined = none
  let timer = null, rewatch = null, failures = 0, stopWatch = null, generation = 0;

  try {
    const stored = JSON.parse(storage.get(KEY));
    // Unreadable or odd: start over with no base, which keeps every title.
    if (stored && typeof stored === "object") {
      saved = { ...saved, ...stored, removed: { ...noRemovals(), ...stored.removed } };
      if (saved.base) saved.base = toLibrary(saved.base);
    }
  } catch { /* as above */ }

  const persist = () => { try { storage.set(KEY, JSON.stringify(saved)); } catch { /* full or blocked: next load has no base */ } };
  const status = (state, error) => onStatus && onStatus(state, error);

  function setLocal(next) {
    if (LISTS.every(name => sameList(local[name], next[name])) && local.isPrivate === next.isPrivate) return;
    // Lists that didn't change keep their identity.
    const seen = local;
    local = { isPrivate: next.isPrivate };
    LISTS.forEach(name => { local[name] = sameList(seen[name], next[name]) ? seen[name] : next[name]; });
    onLibrary(local, seen);
  }

  function schedule(ms) {
    if (!uid || !ready) return;
    if (timer) timers.clear(timer);
    timer = timers.set(() => { timer = null; save(); }, ms);
  }

  function absorb(profile) {
    if (profile && (profile.rev || 0) < savedRev) return; // older than our own save
    ready = true;
    if (!profile) {
      savedRev = 0;
      if (!isEmpty(local)) schedule(delay); else status("synced");
      return;
    }
    const merged = mergeProfiles(saved.base, local, profile, saved.removed);
    saved.base = toLibrary(profile);
    setLocal(toLibrary(merged));
    persist();
    if (differs(merged, profile)) schedule(delay); else status("synced");
  }

  function differs(merged, profile) {
    if (!!merged.isPrivate !== !!profile.isPrivate) return true;
    if (LISTS.some(name => !sameList(merged[name], profile[name] || []))) return true;
    return LISTS.some(name => {
      const recorded = new Set(((profile.removed || {})[name] || []).map(String));
      return saved.removed[name].some(id => merged.removed[name].includes(String(id)) && !recorded.has(String(id)));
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
      await backend.transact(owner, profile => {
        merged = mergeProfiles(base, sent, profile, removed);
        created = !profile;
        wrote = !profile || differs(merged, profile);
        rev = (profile && profile.rev || 0) + (wrote ? 1 : 0);
        if (!wrote) return null;
        const fields = { isPrivate: merged.isPrivate, rev, removed: {} };
        LISTS.forEach(name => {
          fields[name] = merged[name].map(storedTitle);
          fields[COUNTS[name]] = merged[name].length;
          fields.removed[name] = merged.removed[name].slice(-MAX_REMOVED);
        });
        return fields;
      });
      if (mine !== generation) return; // signed out or switched meanwhile
      failures = 0;
      savedRev = rev;
      // Removals made while saving still have to be sent.
      const later = noRemovals();
      LISTS.forEach(name => { later[name] = saved.removed[name].filter(id => !removed[name].includes(id)); });
      const now = local;
      const next = toLibrary(merged);
      saved.removed = later;
      saved.base = next;
      setLocal(now === sent ? next : rebaseLibrary(sent, now, next, later));
      persist();
      if (onSaved && (created || anyEdits(sentEdits))) onSaved({ edits: sentEdits, library: next, created });
      status("synced");
      // Edits made while saving go in the next save.
      if (now !== sent || LISTS.some(name => later[name].length)) schedule(delay);
    } catch (error) {
      if (mine !== generation) return;
      edits = joinEdits(sentEdits, edits);
      // Two devices saving at once look like a refusal to the slower one. That
      // sorts itself out on the first retry, so it isn't worth a warning.
      if (failures > 0) status("waiting", error);
      schedule(retry(failures++));
    } finally {
      if (mine === generation) {
        saving = false;
        const waiting = held;
        held = undefined;
        if (waiting !== undefined) absorb(waiting);
      }
    }
  }

  // Listeners end on an error, so start a new one after a pause.
  function watch(owner, attempt) {
    const mine = generation;
    stopWatch = backend.watch(owner, profile => {
      if (mine !== generation) return;
      attempt = 0;
      const day = new Date().toISOString().slice(0, 10);
      if (profile && saved.backupDay !== day) {
        Promise.resolve(backend.backup(owner, profile, day)).then(() => {
          if (mine === generation) { saved.backupDay = day; persist(); }
        }, () => { /* tried again with the next profile */ });
      }
      if (saving) held = profile; else absorb(profile);
    }, error => {
      if (mine !== generation) return;
      status("waiting", error);
      rewatch = timers.set(() => { if (mine === generation) watch(owner, attempt + 1); }, retry(attempt));
    });
  }

  // An account's lists as they were put away on this browser, if they were.
  function putAwayFor(owner) {
    try {
      const theirs = JSON.parse(storage.get(KEY + "-" + owner));
      return theirs && typeof theirs === "object" && theirs.saved ? theirs : null;
    } catch { return null; }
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
    uid = null; ready = saving = false; held = undefined; failures = 0; savedRev = 0;
  }

  return {
    // The lists as the user sees them, after any edit.
    update(next) {
      if (LISTS.every(name => local[name] === next[name]) && local.isPrivate === next.isPrivate) return;
      if (!quiet) noteEdits(edits, local, next);
      quiet = false;
      local = { isPrivate: !!next.isPrivate };
      LISTS.forEach(name => { local[name] = next[name]; });
      schedule(delay);
    },

    // The next edit isn't news, e.g. restoring a backup.
    quietly() { quiet = true; },

    // Call for every title the user takes off a list. Nothing else removes one.
    removed(name, ids) {
      const add = ids.map(String).filter(id => !saved.removed[name].includes(id));
      if (!add.length) return;
      if (uid && add.length >= BULK) {
        // As the lists were a moment ago, down to the second.
        const copy = { ...toLibrary(local) };
        LISTS.forEach(list => { copy[COUNTS[list]] = copy[list].length; });
        Promise.resolve(backend.backup(uid, copy, new Date().toISOString().slice(0, 19).replace(/:/g, "-"))).catch(() => {});
      }
      saved.removed = { ...saved.removed, [name]: [...saved.removed[name], ...add] };
      persist();
    },
    removedIds: () => saved.removed,

    signIn(nextUid) {
      if (uid === nextUid) return;
      stop();
      if (saved.owner && saved.owner !== nextUid) {
        // These lists are another account's. Put them away, unsaved edits and
        // all, rather than mixing them into this one.
        try { storage.set(KEY + "-" + saved.owner, JSON.stringify({ saved, local })); } catch (error) {
          status("blocked", error);
          return;
        }
        const theirs = putAwayFor(nextUid);
        saved = { owner: nextUid, base: null, removed: noRemovals(), backupDay: null };
        if (theirs) takeBack(theirs, nextUid);
        const seen = local;
        edits = noEdits();
        local = theirs && theirs.local ? toLibrary(theirs.local) : emptyLibrary();
        onLibrary(local, seen, true);
      } else if (!saved.owner) {
        const theirs = putAwayFor(nextUid);
        if (theirs) {
          // Back from being put away at sign-out. Anything ranked here since joins
          // in: kept, every title of both, in the account's order.
          takeBack(theirs, nextUid);
          const seen = local, kept = toLibrary(theirs.local || emptyLibrary());
          local = isEmpty(seen) ? kept : toLibrary(mergeProfiles(null, seen, kept, noRemovals()));
          onLibrary(local, seen, true);
        } else {
          // Removals from before this browser had an account were from a list the
          // account never saw; they say nothing about the account's own titles.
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
      try { storage.set(KEY + "-" + saved.owner, JSON.stringify({ saved, local })); } catch (error) {
        status("blocked", error);
        return false;
      }
      saved = { owner: null, base: null, removed: noRemovals(), backupDay: null };
      edits = noEdits();
      const seen = local;
      local = emptyLibrary();
      persist();
      onLibrary(local, seen, true);
      return true;
    },

    // For an account that has been deleted: its lists go from this device. Lists
    // belonging to any other account, or to nobody, are left alone.
    forget(goneUid) {
      if (uid === goneUid) stop();
      const key = KEY + "-" + goneUid;
      try { if (storage.remove) storage.remove(key); else storage.set(key, "null"); } catch { /* blocked: nothing was kept either */ }
      if (saved.owner !== goneUid) return false;
      saved = { owner: null, base: null, removed: noRemovals(), backupDay: null };
      edits = noEdits();
      const seen = local;
      local = emptyLibrary();
      persist();
      onLibrary(local, seen, true);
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

    _state: () => ({ local, saved, ready, saving, pending: !!timer }),
  };
}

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
const MAX_REMOVED = 5000; // per list; the oldest records go first
const PATIENCE = 10000; // how long to wait for the account's lists before saying so

export const emptyLibrary = () => ({ movies: [], tvShows: [], watchlist: [], tvWatchlist: [], isPrivate: false });
const noRemovals = () => ({ movies: [], tvShows: [], watchlist: [], tvWatchlist: [] });
const nobodys = () => ({ owner: null, base: null, removed: noRemovals(), backupDay: null });

// The fields a title is stored with.
export const storedTitle = m => ({
  id: m.id, title: m.title ?? "", year: m.year ?? "", genre: m.genre ?? "", poster: m.poster ?? null, rating: m.rating || null,
});

function toLibrary(source) {
  const library = { isPrivate: !!source.isPrivate };
  LISTS.forEach(name => { library[name] = (source[name] || []).map(storedTitle); });
  return library;
}

export const sameList = (a, b) => JSON.stringify(a.map(storedTitle)) === JSON.stringify(b.map(storedTitle));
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
// `topWas` is the top 10 from before it first changed.
const noEdits = () => ({ added: { movies: [], tvShows: [] }, top10: { movies: false, tvShows: false }, topWas: { movies: null, tvShows: null } });
const top10 = list => list.slice(0, 10).map(m => m.id).join();

function noteEdits(edits, before, after) {
  ["movies", "tvShows"].forEach(name => {
    if (before[name] === after[name]) return;
    const had = new Set(before[name].map(m => String(m.id))), has = new Set(after[name].map(m => String(m.id)));
    edits.added[name] = [...edits.added[name].filter(id => has.has(id)), ...[...has].filter(id => !had.has(id) && !edits.added[name].includes(id))];
    if (before[name].length >= 10 && top10(before[name]) !== top10(after[name])) {
      if (!edits.top10[name]) edits.topWas[name] = top10(before[name]);
      edits.top10[name] = true;
    }
  });
}

// Undone before it was saved, as an import can be: no longer news.
function dropUndone(edits, lists) {
  ["movies", "tvShows"].forEach(name => {
    const has = new Set(lists[name].map(m => String(m.id)));
    edits.added[name] = edits.added[name].filter(id => has.has(id));
    if (edits.top10[name] && edits.topWas[name] === top10(lists[name])) { edits.top10[name] = false; edits.topWas[name] = null; }
  });
}

function joinEdits(a, b) {
  const out = noEdits();
  ["movies", "tvShows"].forEach(name => {
    out.added[name] = [...new Set([...a.added[name], ...b.added[name]])];
    out.top10[name] = a.top10[name] || b.top10[name];
    out.topWas[name] = a.top10[name] ? a.topWas[name] : b.topWas[name];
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
  let saved = nobodys();
  let uid = null, ready = false, saving = false, savedRev = 0;
  let edits = noEdits(), quiet = false;
  let noted = true; // whether the browser had room for `saved`, so that what it holds is news
  let held;               // newest profile seen while saving; undefined = none
  let timer = null, rewatch = null, patience = null, failures = 0, stopWatch = null, generation = 0;

  // Unreadable or odd: start over with no base, which keeps every title.
  function readSaved() {
    try {
      const stored = JSON.parse(storage.get(KEY));
      if (!stored || typeof stored !== "object") return nobodys();
      return { ...nobodys(), ...stored, removed: { ...noRemovals(), ...stored.removed }, base: stored.base ? toLibrary(stored.base) : null };
    } catch { return nobodys(); }
  }
  saved = readSaved();

  // Not once another tab has put this account's lists away: they'd seem to be back.
  const persist = () => {
    if (uid && leftElsewhere()) return;
    try { storage.set(KEY, JSON.stringify(saved)); noted = true; } catch { noted = !!saved.owner && readSaved().owner === saved.owner; /* full or blocked: next load has no base */ }
  };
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
      dropUndone(edits, local);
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

  // Whether another tab of this browser has put this account's lists away, or cleared
  // them because it was deleted, while this tab still had them. Either way the browser
  // may hold someone else's by now.
  function leftElsewhere() {
    if (!saved.owner) return false;
    try {
      const stored = JSON.parse(storage.get(KEY));
      return !!stored && stored.owner !== saved.owner && (!!stored.owner || !!stored.cleared || !!putAwayFor(saved.owner));
    } catch { return false; }
  }

  // The same, when a tab saved at that very moment and so put the account's name back over
  // the sign-out. Browsers take a little while to pass on what a tab has stored. The copy
  // is marked from signing out on purpose until signing in again, so the two disagree.
  function wroteOver() {
    if (!saved.owner) return false;
    try {
      const stored = JSON.parse(storage.get(KEY)), copy = putAwayFor(saved.owner);
      return !!stored && stored.owner === saved.owner && !!copy && !!copy.out;
    } catch { return false; }
  }

  // Signed in again: its lists are in use here, and the copy is only a copy.
  function unmark(owner) {
    const copy = putAwayFor(owner);
    if (!copy || !copy.out) return;
    delete copy.out;
    try { storage.set(KEY + "-" + owner, JSON.stringify(copy)); } catch { /* blocked: no copy could be made either */ }
  }

  // Another tab found that this account was deleted elsewhere, and let its lists go: they
  // are nobody's here too, so the next account to sign in keeps them.
  function letGoElsewhere() {
    if (!saved.owner || !noted) return;
    try {
      const stored = JSON.parse(storage.get(KEY));
      if (!stored || stored.owner !== null || stored.cleared || putAwayFor(saved.owner)) return;
    } catch { return; }
    saved = nobodys();
    edits = noEdits();
  }

  // Puts this account's lists away until it signs in here again. If another tab
  // already did, edits made only in this one join them. False if there's no room.
  function storeAway() {
    let copy = { saved, local };
    const theirs = leftElsewhere() || wroteOver() ? putAwayFor(saved.owner) : null;
    if (!theirs && leftElsewhere() && readSaved().cleared) return true; // so there is nothing to keep
    if (theirs) {
      // What this tab knew the account to have, and the copy lacks, was taken off there.
      // If this tab only knew of a newer title, the account still has it to give back.
      const pending = { ...noRemovals(), ...theirs.saved.removed }, removed = {};
      LISTS.forEach(name => { removed[name] = [...pending[name], ...notIn(saved.base ? saved.base[name] || [] : [], theirs.local[name] || [])]; });
      const merged = mergeProfiles(saved.base, local, { ...theirs.local, removed }, saved.removed);
      LISTS.forEach(name => {
        const real = new Set([...pending[name], ...saved.removed[name]].map(String));
        merged.removed[name] = merged.removed[name].filter(id => real.has(String(id)));
      });
      copy = { saved: { ...theirs.saved, removed: merged.removed }, local: toLibrary(merged) };
    }
    copy.out = true; // see wroteOver
    try { storage.set(KEY + "-" + saved.owner, JSON.stringify(copy)); } catch (error) {
      status("blocked", error);
      return false;
    }
    return true;
  }

  // Shows empty lists that belong to nobody. What another tab has stored since stands,
  // though not an account's own titles saved over its sign-out: those are put away.
  function empty(cleared, over = false) {
    const told = leftElsewhere(), stands = told || over, away = over && putAwayFor(saved.owner);
    saved = { ...nobodys(), brought: broughtSoFar(), ...(cleared ? { cleared } : {}) };
    edits = noEdits();
    const seen = local;
    local = emptyLibrary();
    if (!told) persist();
    onLibrary(local, seen, true, stands, away ? away.local : null);
  }

  // Every title ranked here signed out that an account has taken in since. A tab that was
  // asleep may still show them as nobody's: see ownChanges in app.jsx.
  function broughtSoFar(more = {}) {
    const then = readSaved().brought || {}, mine = saved.brought || {}, all = {};
    LISTS.forEach(name => { all[name] = [...new Set([...(then[name] || []), ...(mine[name] || []), ...(more[name] || [])].map(String))]; });
    return all;
  }

  function dropCopy(owner) {
    const key = KEY + "-" + owner;
    try { if (storage.remove) storage.remove(key); else storage.set(key, "null"); } catch { /* blocked: nothing was kept either */ }
  }

  // An account's lists as they were put away on this browser, if they were.
  function putAwayFor(owner) {
    try {
      const theirs = JSON.parse(storage.get(KEY + "-" + owner));
      return theirs && typeof theirs === "object" && theirs.saved ? theirs : null;
    } catch { return null; }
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
    uid = null; ready = saving = false; held = undefined; failures = 0; savedRev = 0;
  }

  return {
    // The lists as the user sees them, after any edit.
    update(next) {
      if (LISTS.every(name => local[name] === next[name]) && local.isPrivate === next.isPrivate) {
        quiet = false; // nothing changed, so the next edit is news again
        return;
      }
      if (quiet) dropUndone(edits, next); else noteEdits(edits, local, next);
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
      // Nobody's note never goes over an account's: this tab missed it signing in. See adopt.
      if (saved.owner || !readSaved().owner) persist();
    },
    removedIds: () => saved.removed,

    signIn(nextUid) {
      if (uid === nextUid) return;
      stop();
      letGoElsewhere();
      if (saved.owner && saved.owner !== nextUid) {
        // These lists are another account's. Put them away, unsaved edits and
        // all, rather than mixing them into this one.
        if (!storeAway()) return;
        const theirs = putAwayFor(nextUid), brought = broughtSoFar();
        saved = { ...nobodys(), owner: nextUid };
        if (theirs) takeBack(theirs, nextUid);
        saved.brought = brought;
        const seen = local;
        edits = noEdits();
        local = theirs && theirs.local ? toLibrary(theirs.local) : emptyLibrary();
        onLibrary(local, seen, true);
      } else if (!saved.owner) {
        const theirs = putAwayFor(nextUid), here = {};
        LISTS.forEach(name => { here[name] = [...local[name].map(m => m.id), ...saved.removed[name]]; });
        const brought = broughtSoFar(here);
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
        saved.brought = brought;
      }
      saved.owner = nextUid;
      unmark(nextUid);
      delete saved.cleared;
      persist();
      uid = nextUid;
      status("loading");
      watch(nextUid, 0);
      // With no connection the listener just stays quiet.
      patience = timers.set(() => { patience = null; if (!ready) status("waiting"); }, PATIENCE);
    },

    // The lists stay, unless another tab signed this account out on purpose or
    // cleared it. Then this tab lets go of them too.
    signOut() {
      stop();
      letGoElsewhere();
      const over = wroteOver();
      if ((over || leftElsewhere()) && storeAway()) empty(false, over);
    },

    // Signing out on purpose: this account's lists, unsaved edits and all, are put
    // away until it signs in here again, and the page starts empty. Lists that
    // belong to nobody stay. Returns false, changing nothing, if they can't be put
    // away (storage full or blocked).
    putAway() {
      stop();
      if (!saved.owner) return true;
      const over = wroteOver();
      if (!storeAway()) return false;
      empty(false, over);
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

    // For a signed-out tab that missed an account signing in, in another one: the lists
    // this browser holds are that account's, and from now on this tab knows it.
    adopt(lists) {
      if (uid || saved.owner) return;
      saved = readSaved();
      noted = true;
      edits = noEdits();
      local = toLibrary(lists);
    },

    // Notes whose lists these are, if there wasn't room to before. False if there still isn't.
    noteOwner() {
      if (saved.owner && !noted) persist();
      return !saved.owner || noted;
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

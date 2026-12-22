import test from "node:test";
import assert from "node:assert/strict";
import { joinPutAway } from "../src/tabs.mjs";
import { createSync } from "../src/core/sync.mjs";

const title = id => ({ id, title: "T" + id, year: "", genre: "", poster: null, rating: 1 });
const lists = (movies, more = {}) => ({ movies: movies.map(title), tvShows: [], watchlist: [], tvWatchlist: [], isPrivate: false, ...more });
const none = { movies: [], tvShows: [], watchlist: [], tvWatchlist: [] };
const copy = (base, local, removed = {}) => ({ saved: { owner: "ann", base: base && lists(base), removed: { ...none, ...removed }, backupDay: null }, local: lists(local) });
const ids = list => list.map(m => m.id);

test("two tabs' copies join: nothing lost, nothing twice, the order kept", () => {
  const joined = joinPutAway(copy([1, 2, 3], [1, 9, 2, 3]), copy([1, 2, 3], [1, 2, 3, 8]));
  assert.deepEqual(ids(joined.local.movies), [1, 9, 2, 3, 8]);
  assert.equal(joined.saved.owner, "ann");
});

test("a title taken off in either tab stays off, and is still sent", () => {
  const joined = joinPutAway(copy([1, 2, 3, 4], [1, 3, 4], { movies: ["2"] }), copy([1, 2, 3, 4], [1, 2, 4], { movies: ["3"] }));
  assert.deepEqual(ids(joined.local.movies), [1, 4]);
  assert.deepEqual([...joined.saved.removed.movies].sort(), ["2", "3"]);
});

test("one that is only missing is kept", () => {
  assert.deepEqual(ids(joinPutAway(copy([1, 2], []), copy([1, 2], [1, 2])).local.movies), [1, 2]);
  assert.deepEqual(ids(joinPutAway(copy(null, [1]), copy(null, [2])).local.movies).sort(), [1, 2]);
});

test("the joined copy is what the account gets back when it signs in again", () => {
  const store = new Map([["movi-sync-ann", JSON.stringify(joinPutAway(copy([1, 2], [1, 2, 5]), copy([1, 2], [6, 1, 2])))]]);
  let shown;
  const sync = createSync({
    backend: { watch: () => () => {}, transact: async () => {}, backup: async () => {} },
    storage: { get: k => store.get(k) ?? null, set: (k, v) => store.set(k, v), remove: k => store.delete(k) },
    library: lists([]), onLibrary: next => { shown = next; }, timers: { set: () => 1, clear() {} },
  });
  sync.signIn("ann");
  assert.deepEqual(ids(shown.movies), [6, 1, 2, 5]);
});

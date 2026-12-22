import test from "node:test";
import assert from "node:assert/strict";
import { joinPutAway, joinTabs } from "../src/core/tabs.mjs";
import { backupName } from "../src/core/backups.mjs";

const asList = ids => ids.map(id => ({ id, title: "T" + id, year: "2000", genre: "Drama", poster: null, rating: null }));
const ids = list => list.map(m => m.id);
const join = (base, mine, theirs) => ids(joinTabs(base && asList(base), asList(mine), asList(theirs)));

test("tabs keep each other's titles", () => {
  assert.deepEqual(join([1, 2], [1, 2, 3], [4, 1, 2]), [4, 1, 2, 3]);
  assert.deepEqual(join([1, 2, 3], [1, 2, 3], [3, 1, 2]), [3, 1, 2], "a move made there");
  assert.deepEqual(join([1, 2, 3], [1, 2, 3], [1, 3]), [1, 3], "a removal made there");
  assert.deepEqual(join([1, 2, 3], [1, 2, 3, 4], []), [4], "cleared there, one ranked here");
  assert.deepEqual(join([1, 2, 3], [1, 3], [1, 2, 3, 4]), [1, 3, 4], "a removal made here");
  assert.deepEqual(join([1, 2], [9, 1, 2], [9, 1, 2]), [9, 1, 2], "already heard");
  assert.deepEqual(join([], [7], [8]).sort(), [7, 8]);
  assert.deepEqual(join(null, [1, 2], [2, 3]).sort(), [1, 2, 3], "nothing in common known: keep everything");
});

test("signing out in one tab keeps what only another tab had changed", () => {
  const library = movies => ({ movies: asList(movies), tvShows: [], watchlist: asList([70]), tvWatchlist: [], isPrivate: true });
  const none = { movies: [], tvShows: [], watchlist: [], tvWatchlist: [] };
  const theirs = { saved: { owner: "ann", base: library([1, 2, 3]), removed: { ...none, movies: ["2"] }, backupDay: "2026-12-01" }, local: library([1, 3, 4]) };
  const mine = { saved: { owner: "ann", base: library([1, 2, 3]), removed: { ...none, movies: ["3"], watchlist: ["70"] } }, local: { ...library([1, 2, 5]), watchlist: [] }, ready: false };
  const joined = joinPutAway(theirs, mine);
  assert.deepEqual(ids(joined.local.movies).sort(), [1, 4, 5]);
  assert.deepEqual(joined.local.watchlist, []);
  assert.deepEqual([...joined.saved.removed.movies].sort(), ["2", "3"]);
  assert.deepEqual(joined.saved.removed.watchlist, ["70"]);
  assert.equal(joined.local.isPrivate, true);
  assert.deepEqual(joined.saved.base, theirs.saved.base);
  // Nothing changed here: as the other tab left it.
  assert.deepEqual(joinPutAway(theirs, { saved: { ...mine.saved, removed: none }, local: library([1, 2, 3]) }).local, theirs.local);
});

test("a backup shows the day it was made here", () => {
  const evening = new Date("2026-12-05T03:15:00Z"), name = (label, savedAt) => backupName(label, savedAt, "en-US", "America/New_York").replace(/\u202f/g, " ");
  assert.equal(name("2026-12-05", evening), "December 4, 2026");
  assert.equal(name("2026-12-05T03-15-00", evening), "December 4, 2026, 10:15 PM");
  assert.equal(name("2026-12-05T03-15-00", null), "December 4, 2026, 10:15 PM");
});

import test from "node:test";
import assert from "node:assert/strict";
import { joinTabs, markOf } from "../src/core/tabs.mjs";
import { backupNames } from "../src/core/backups.mjs";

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

test("a mark fits only the list it was made for", () => {
  const one = JSON.stringify(asList([1, 2, 3])), other = JSON.stringify(asList([1, 3, 2]));
  assert.equal(markOf(one), markOf(JSON.stringify(asList([1, 2, 3]))));
  assert.notEqual(markOf(one), markOf(other));
  assert.notEqual(markOf(one), markOf("[]"));
});

test("a backup shows the day it was made here", () => {
  const evening = new Date("2026-12-05T03:15:00Z"), names = (...copies) => [...backupNames(copies, "en-US", "America/New_York").values()].map(n => n.replace(/\u202f/g, " "));
  const name = (label, savedAt) => names({ label, savedAt })[0];
  assert.equal(name("2026-12-05", evening), "December 4, 2026");
  assert.equal(name("2026-12-05T03-15-00", evening), "December 4, 2026, 10:15 PM");
  assert.equal(name("2026-12-05T03-15-00", null), "December 4, 2026, 10:15 PM");
  // Two days in UTC, one here.
  assert.deepEqual(names({ label: "2026-12-04", savedAt: new Date("2026-12-04T13:00:00Z") }, { label: "2026-12-05", savedAt: evening }, { label: "2026-12-03", savedAt: new Date("2026-12-03T13:00:00Z") }),
    ["December 4, 2026, 8:00 AM", "December 4, 2026, 10:15 PM", "December 3, 2026"]);
});

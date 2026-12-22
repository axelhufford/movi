import test from "node:test";
import assert from "node:assert/strict";
import { mergeImported, orderMatches, undoImport } from "../src/core/letterboxd.mjs";

const asList = ids => ids.map(id => ({ id }));
const ids = list => list.map(m => m.id);

test("undoing an import that added takes off only what it added", () => {
  const ranked = asList([1, 2, 3]);
  const { list, added } = mergeImported(ranked, [{ movie: { id: 10, rating: 7 }, lbRating: 5 }, { movie: { id: 2, rating: 7 }, lbRating: 1 }, { movie: { id: 11, rating: 7 }, lbRating: 0.5 }]);
  assert.deepEqual(ids(added), [10, 11]);
  // Since then: one moved, one ranked, one imported title taken off.
  const now = asList([3, 50, ...ids(list).filter(id => id !== 3 && id !== 11)]);
  assert.deepEqual(ids(undoImport(now, { imported: ids(added) })), [3, 50, 1, 2]);
});

test("undoing one that replaced the list brings it back, and keeps what was ranked since", () => {
  const before = asList([1, 2, 3, 4]);
  // 2 was in both. 50 was ranked under it, 51 at the top, and 3 ranked again.
  const now = asList([51, 10, 2, 50, 11, 3]);
  const back = ids(undoImport(now, { imported: [10, 2, 11], before }));
  assert.deepEqual(back.filter(id => id < 5), [1, 2, 3, 4]);
  assert.deepEqual([...back].sort((a, b) => a - b), [1, 2, 3, 4, 50, 51]);
  assert.equal(back.indexOf(50), back.indexOf(2) + 1);
  assert.equal(back[0], 51);
  assert.deepEqual(ids(undoImport([], { imported: [10], before })), [1, 2, 3, 4]);
});

test("a film listed twice in the file is imported once", () => {
  const twice = [{ movie: { id: 5, rating: 8 }, lbRating: 3 }, { movie: { id: 6, rating: 8 }, lbRating: 4 }, { movie: { id: 5, rating: 8 }, lbRating: 5 }];
  assert.deepEqual(orderMatches(twice).map(m => m.movie.id), [5, 6]);
});

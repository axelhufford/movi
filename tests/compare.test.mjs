import test from "node:test";
import assert from "node:assert/strict";
import { agreement, compareChoices, compareLink } from "../src/core/compare.mjs";

const asList = ids => ids.map(id => ({ id, title: "T" + id }));
const ids = list => list.map(m => m.id);

test("agreement goes from 0, the other way round, to 100, the same", () => {
  const theirs = asList([1, 2, 3, 4, 5]);
  assert.deepEqual(agreement(asList([1, 2, 3, 4, 5]), theirs), { same: 10, pairs: 10, score: 100 });
  assert.deepEqual(agreement(asList([5, 4, 3, 2, 1]), theirs), { same: 0, pairs: 10, score: 0 });
  assert.deepEqual(agreement(asList([2, 1, 3, 4, 5]), theirs), { same: 9, pairs: 10, score: 90 });
  assert.deepEqual(agreement(asList([5, 1]), asList([1, 2, 3, 4, 5])), { same: 0, pairs: 1, score: 0 }, "only what both have");
  assert.equal(agreement([], theirs).score, null);
});

test("the choices leave out typed-in titles, and don't show the order", () => {
  const list = [...asList([40, 30, 20, 10]), { id: "custom_1", title: "Mine" }];
  assert.deepEqual(ids(compareChoices(list, [10, 99, 30])).slice(0, 2), [10, 30], "best known first");
  assert.deepEqual(ids(compareChoices(list)).sort(), [10, 20, 30, 40]);
  assert.deepEqual(ids(compareChoices([...list].reverse())), ids(compareChoices(list)), "the same whatever the ranking");
  assert.deepEqual(ids(list).slice(0, 4), [40, 30, 20, 10], "the list itself stays as it was");
});

test("the link is one the website keeps, not the app", () => {
  assert.equal(compareLink("axel", false), "https://movirank.com/compare/axel");
  assert.equal(compareLink("axel", true), "https://movirank.com/compare/axel?type=tv");
});

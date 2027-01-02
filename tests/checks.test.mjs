import test from "node:test";
import assert from "node:assert/strict";
import { CHECKS_A_DAY, afterCheck, checksLeft, dayOf, markRough, nextCheck, readChecks, readRough, stillFits } from "../src/core/checks.mjs";

test("rough places are remembered, and forgotten, by title", () => {
  const none = readRough(null);
  assert.deepEqual(none, { movies: [], tvShows: [] });
  for (const odd of ["", "{", "3", "null", '{"movies":5}', '{"movies":[1,null]}']) assert.deepEqual(readRough(odd), none, odd);
  const one = markRough(none, "movies", 949, true);
  assert.deepEqual(readRough(JSON.stringify(one)), { movies: ["949"], tvShows: [] });
  assert.equal(markRough(one, "movies", "949", true), one);
  assert.equal(markRough(one, "tvShows", 949, false), one, "a show with the same number is another title");
  assert.deepEqual(markRough(one, "movies", 949, false), none);
});

const list = n => Array.from({ length: n }, (_, i) => ({ id: i + 1, title: "Title " + (i + 1) }));

test("questions are about neighbors, each once, more often near the top", () => {
  assert.equal(nextCheck(list(9), []), null, "too few titles");
  let asked = [], seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, titles = list(40);
  for (let i = 0; i < 39; i++) {
    const check = nextCheck(titles, asked, [], random);
    assert.equal(check.below.id, check.above.id + 1);
    assert.ok(!asked.includes(check.question));
    assert.ok(stillFits(check, titles, []));
    asked = [...asked, check.question];
  }
  assert.equal(nextCheck(titles, asked, [], random), null, "all asked");
  const at = Array.from({ length: 2000 }, () => nextCheck(list(200), [], [], random).above.id);
  assert.ok(at.filter(n => n <= 50).length > 2 * at.filter(n => n > 150).length);
  assert.ok(at.some(n => n > 150));
  assert.ok(nextCheck(titles, [], [], () => 0.9999999999), "the end of the range");
  // Swapped, they are the same question.
  const [a, b, ...rest] = titles;
  assert.equal(nextCheck([b, a, ...rest], asked, [], () => 0).question, "1|3");
});

test("a rough spot is asked about first, and only once", () => {
  const check = nextCheck(list(20), [], ["12"]);
  assert.equal(check.rough.id, 12);
  assert.ok(stillFits(check, list(20), ["12"]));
  assert.ok(!stillFits(check, list(20), []), "placed since");
  assert.ok(!stillFits(check, list(11), ["12"]), "removed since");
  assert.equal(nextCheck(list(20), [check.question], ["12"]).rough, undefined);
});

test("a question goes when its titles are no longer next to each other", () => {
  const titles = list(12), check = nextCheck(titles, [], [], () => 0);
  assert.ok(!stillFits(check, [titles[0], titles[5], ...titles.slice(1)], []));
  assert.ok(!stillFits(check, titles.slice(1), []));
});

test("two a day, and none after Not now", () => {
  let checks = readChecks(null).movies;
  assert.equal(checksLeft(checks, "2027-01-02"), CHECKS_A_DAY);
  checks = afterCheck(checks, "2027-01-02", "1|2");
  assert.equal(checksLeft(checks, "2027-01-02"), CHECKS_A_DAY - 1);
  checks = afterCheck(checks, "2027-01-02", null);
  assert.equal(checksLeft(checks, "2027-01-02"), 0);
  assert.equal(checksLeft(checks, "2027-01-03"), CHECKS_A_DAY);
  assert.deepEqual(checks.asked, ["1|2"]);
  for (let i = 0; i < 400; i++) checks = afterCheck(checks, "2027-01-03", "k" + i);
  assert.equal(checks.asked.length, 300);
  for (const odd of ["", "5", '{"movies":{"day":3,"done":"x","asked":[1]}}']) assert.deepEqual(readChecks(odd).movies, { day: "", done: 0, asked: [] });
  assert.equal(dayOf(new Date(2027, 0, 5, 23, 59)), "2027-01-05");
});

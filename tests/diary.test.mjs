import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterRanking, daysBefore, diaryYears, monthAfter, monthWeeks, rankedLately, rankedOn, totalsLine, yearTotals, dayOf, diaryMonths, seenBefore, validDay, watchFacts, watchesOf, withChange, withWatch, withoutWatch } from "../src/core/diary.mjs";

const cases = JSON.parse(readFileSync(new URL("../shared/fixtures/diary.json", import.meta.url)));

test("the diary still matches the fixtures the app replays", () => {
  for (const c of cases) {
    if ("valid" in c) { assert.equal(validDay(c.day, c.today), c.valid, c.day); continue; }
    if (c.change) {
      const { entries, id, day, rewatch, added } = c.change, ids = list => list.map(e => e._id);
      const changed = withChange(entries, id, { day, rewatch });
      assert.deepEqual(ids(withWatch(entries, added)), c.change.withAdded);
      assert.deepEqual(ids(changed), c.change.withChanged);
      assert.deepEqual(changed.map(watchFacts), c.change.facts);
      assert.deepEqual(ids(withoutWatch(entries, id)), c.change.without);
      continue;
    }
    assert.deepEqual(diaryMonths(c.entries).map(m => ({ month: m.month, ids: m.entries.map(e => e._id) })), c.months);
    assert.equal(seenBefore(c.entries, c.asked, c.askedTV), c.seen);
    assert.deepEqual(watchesOf(c.entries, c.asked, c.askedTV).map(e => e._id), c.watches);
  }
});

test("a day is the person's own", () => {
  assert.equal(dayOf(new Date(2026, 11, 5, 23, 59)), "2026-12-05");
  assert.equal(dayOf(new Date(2026, 0, 1, 0, 0)), "2026-01-01");
});

test("months come newest first, the last logged first within a day", () => {
  const months = diaryMonths([
    { _id: "a", day: "2026-11-02", at: 1 },
    { _id: "b", day: "2026-12-01", at: 1 },
    { _id: "c", day: "2026-12-01", at: 5 },
  ]);
  assert.deepEqual(months.map(m => [m.month, m.entries.map(e => e._id)]), [["2026-12", ["c", "b"]], ["2026-11", ["a"]]]);
});

test("changing a watch moves it to its day and leaves the rest alone", () => {
  const diary = [{ _id: "a", day: "2026-12-03", at: 1, year: "1995" }, { _id: "b", day: "2026-12-01", at: 1, isTV: true, year: "" }];
  const changed = withChange(diary, "b", { day: "2026-12-04", rewatch: true });
  assert.deepEqual(changed.map(e => [e._id, e.day, !!e.rewatch]), [["b", "2026-12-04", true], ["a", "2026-12-03", false]]);
  assert.equal(diary[1].day, "2026-12-01");
  assert.deepEqual(changed.map(watchFacts), ["TV · Rewatch", "1995"]);
  // One already there is replaced, never doubled.
  assert.deepEqual(withWatch(diary, { ...diary[0], day: "2026-11-01" }).map(e => e._id), ["b", "a"]);
  assert.deepEqual(withoutWatch(diary, "a").map(e => e._id), ["b"]);
});

test("looking back and filling in match the fixtures the app replays", () => {
  const f = Object.assign({}, ...JSON.parse(readFileSync(new URL("../shared/fixtures/lookback.json", import.meta.url))));
  for (const c of f.after) assert.equal(afterRanking(c), c.does, JSON.stringify(c));
  for (const c of f.counted) assert.equal(rankedOn(c.kept, c.day), c.count);
  for (const c of f.weeks) assert.deepEqual(monthWeeks(c.month, c.first), c.weeks);
  for (const c of f.months) assert.equal(monthAfter(c.month, c.by), c.is);
  for (const c of f.back) assert.equal(daysBefore(c.day, c.n), c.is);
  for (const c of f.years) {
    assert.deepEqual(diaryYears(c.entries, c.today), c.years);
    assert.deepEqual(c.years.map(y => yearTotals(c.entries, y)), c.totals);
    assert.deepEqual(c.totals.map(totalsLine), c.lines);
  }
  for (const c of f.lately) assert.deepEqual(rankedLately(c), c.found);
});

test("only a new movie in a settled list goes into the diary by itself, and not a run of them", () => {
  const one = { isNew: true, isTV: false, before: 10, today: 0, choice: "on", isLogged: false };
  assert.equal(afterRanking(one), "add");
  assert.equal(afterRanking({ ...one, choice: null }), "explain");
  for (const other of [{ isNew: false }, { isTV: true }, { before: 9 }, { today: 2 }, { choice: "off" }, { isLogged: true }]) assert.equal(afterRanking({ ...one, ...other }), "ask");
});

test("a calendar month starts on the right weekday", () => {
  const weeks = monthWeeks("2027-01", 0); // January 1, 2027 is a Friday
  assert.deepEqual(weeks[0], [null, null, null, null, null, "2027-01-01", "2027-01-02"]);
  assert.equal(weeks.flat().filter(Boolean).length, 31);
  assert.equal(monthWeeks("2027-01", 1)[0][4], "2027-01-01");
});

test("movies ranked lately get the day of the last copy without them", () => {
  const copies = [{ day: "2026-12-30", ids: [1] }, { day: "2027-01-01", ids: [1, 2] }], given = { ranked: [3, 1, 2], copies, entries: [], leftOut: [], today: "2027-01-02" };
  assert.deepEqual(rankedLately(given), [{ id: 3, day: "2027-01-01" }, { id: 2, day: "2026-12-30" }]);
  assert.deepEqual(rankedLately({ ...given, leftOut: ["3"], entries: [{ titleId: 2, isTV: false }] }), []);
});

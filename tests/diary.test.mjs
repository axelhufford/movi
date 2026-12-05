import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dayOf, diaryMonths, seenBefore, validDay, watchesOf } from "../src/core/diary.mjs";

const cases = JSON.parse(readFileSync(new URL("../shared/fixtures/diary.json", import.meta.url)));

test("the diary still matches the fixtures the app replays", () => {
  for (const c of cases) {
    if ("valid" in c) { assert.equal(validDay(c.day, c.today), c.valid, c.day); continue; }
    assert.deepEqual(diaryMonths(c.entries).map(m => ({ month: m.month, ids: m.entries.map(e => e._id) })), c.months);
    assert.equal(seenBefore(c.entries, c.asked, c.askedTV, c.ranked), c.seen);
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

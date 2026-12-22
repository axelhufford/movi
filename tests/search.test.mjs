import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { searchTitles, titleKey } from "../src/core/search.mjs";

const list = ["The Heat", "Upgrade", "Heat", "Up", "Amélie"].map((title, i) => ({ id: i, title }));
const found = (query, limit) => searchTitles(query, list, limit).map(t => t.title);

test("titles that start with the text come first", () => {
  assert.deepEqual(found("heat"), ["Heat", "The Heat"]);
  assert.deepEqual(found(" UP "), ["Upgrade", "Up"]);
  assert.deepEqual(found("heat", 1), ["Heat"]);
});

test("accents and capitals don't matter, and one letter isn't enough", () => {
  assert.deepEqual(found("amelie"), ["Amélie"]);
  assert.deepEqual(found("a"), []);
  assert.deepEqual(found("  "), []);
  assert.deepEqual(found(""), []);
});

test("searching matches the fixtures the iPhone app is held to", () => {
  const cases = JSON.parse(readFileSync(new URL("../shared/fixtures/search.json", import.meta.url)));
  const shelf = cases.find(c => c.shelf).shelf.map((title, i) => ({ id: i + 1, title }));
  for (const c of cases) {
    if (c.key !== undefined) assert.equal(titleKey(c.title), c.key);
    if (c.query !== undefined) assert.deepEqual(searchTitles(c.query, shelf, c.limit).map(t => t.id), c.found, c.query);
  }
});

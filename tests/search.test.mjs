import { test } from "node:test";
import assert from "node:assert/strict";
import { findTitles } from "../src/core/search.mjs";

const named = (...titles) => titles.map((title, id) => ({ id, title, year: "2009", genre: "Drama" }));
const find = (query, list, limit) => findTitles(query, list, limit).map(t => t.title);

test("titles that start with the text come first", () => {
  const list = named("Cupid", "Pickup", "Up", "Upgrade");
  assert.deepEqual(find("up", list), ["Up", "Upgrade", "Cupid", "Pickup"]);
});

test("accents, capitals and stray spaces don't matter", () => {
  const list = named("Amélie", "La Straße");
  assert.deepEqual(find(" AMELIE ", list), ["Amélie"]);
  assert.deepEqual(find("strasse", list), ["La Straße"]);
});

test("only names are searched, and not before two letters", () => {
  const list = named("Heat", "2009: Lost Memories");
  assert.deepEqual(find("2009", list), ["2009: Lost Memories"]);
  assert.deepEqual(find("drama", list), []);
  assert.deepEqual(find("h", list), []);
});

test("no more than asked for", () => {
  assert.equal(find("aa", named(...Array(50).fill("Aa"))).length, 30);
  assert.deepEqual(find("aa", named("Baa", "Aa", "Aab"), 2), ["Aa", "Aab"]);
});

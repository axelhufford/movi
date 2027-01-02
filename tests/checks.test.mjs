import test from "node:test";
import assert from "node:assert/strict";
import { markRough, readRough } from "../src/core/checks.mjs";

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

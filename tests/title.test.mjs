import { test } from "node:test";
import assert from "node:assert/strict";
import { OWN_TITLE_LIMIT, ownTitle, parseTitle, runtimeText, titleFacts, withYear } from "../src/core/title.mjs";

const genres = { 878: "Sci-Fi" };

test("a movie names every director", () => {
  const got = parseTitle({
    title: "The Matrix", release_date: "1999-03-31", genres: [{ id: 878, name: "Science Fiction" }], poster_path: "/m.jpg", vote_average: 8.2, runtime: 136,
    credits: { crew: [{ job: "Director", name: "Lana Wachowski" }, { job: "Writer", name: "Someone" }, { job: "Director", name: "Lilly Wachowski" }],
      cast: ["a", "b", "c", "d", "e", "f"].map(name => ({ name })) },
  }, { isTV: false, genres });
  assert.deepEqual(got.makers, ["Lana Wachowski", "Lilly Wachowski"]);
  assert.deepEqual(got.cast, ["a", "b", "c", "d", "e"]);
  assert.equal(got.genre, "Sci-Fi");
  assert.equal(titleFacts({ year: got.year, genre: got.genre }, got), "1999 · Sci-Fi · 2h 16m");
});

test("a show names its creators, not whoever directed it", () => {
  const got = parseTitle({ name: "Severance", first_air_date: "2022-02-17", created_by: [{ name: "Dan Erickson" }], episode_run_time: [], number_of_seasons: 1,
    credits: { crew: [{ job: "Director", name: "Ben Stiller" }] } }, { isTV: true, genres });
  assert.deepEqual(got.makers, ["Dan Erickson"]);
  assert.equal(got.genre, "Drama");
  assert.equal(got.runtime, null);
  assert.equal(titleFacts({ year: "2022", genre: "" }, got), "2022 · 1 season");
});

test("running times read as the app writes them", () => {
  assert.deepEqual([45, 60, 139, 0, null].map(runtimeText), ["45m", "1h", "2h 19m", null, null]);
});

test("a typed-in title stops at its limit, without cutting a character in half", () => {
  assert.equal(ownTitle("  Our wedding "), "Our wedding");
  assert.equal(ownTitle("a".repeat(200)), "a".repeat(200));
  assert.equal(ownTitle("a".repeat(900)).length, OWN_TITLE_LIMIT);
  assert.equal([...ownTitle("🎬".repeat(300))].length, OWN_TITLE_LIMIT);
  assert.equal(ownTitle("a".repeat(199) + " bc"), "a".repeat(199));
});

test("two films of one name are read out with their years", () => {
  assert.equal(withYear({ title: "Dune", year: "2021" }), "Dune (2021)");
  assert.equal(withYear({ title: "Home video", year: "" }), "Home video");
});

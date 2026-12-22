import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTitle, runtimeText, titleFacts } from "../src/core/title.mjs";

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

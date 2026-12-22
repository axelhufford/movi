import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getScore } from "../src/core/score.mjs";
import { rankingsLink, shareCaption } from "../src/core/share.mjs";

test("a card links to the username, and to the home page when the list is private", () => {
  assert.equal(rankingsLink({ username: "ann", uid: "U1" }), "https://movirank.com/u/ann");
  assert.equal(rankingsLink({ username: "ann", uid: "U1", isTV: true }), "https://movirank.com/u/ann?type=tv");
  assert.equal(rankingsLink({ username: "ann", uid: "U1", isPrivate: true, isTV: true }), "https://movirank.com");
  assert.equal(rankingsLink({}), "https://movirank.com");
  // Nobody has a page by name before picking one.
  assert.equal(rankingsLink({ uid: "U1" }), "https://movirank.com/?u=U1");
  assert.equal(rankingsLink({ uid: "U1", isTV: true }), "https://movirank.com/?u=U1&type=tv");
});

test("captions match the fixtures the iPhone app is held to", () => {
  for (const c of JSON.parse(readFileSync(new URL("../shared/fixtures/share.json", import.meta.url)))) {
    assert.equal(shareCaption({ movie: c.title, rank: c.rank, total: c.total, isTV: c.isTV, score: getScore(c.rank - 1, c.total) }, c.name, c.link), c.caption);
  }
});

test("the caption says whose ranking it is, and drops the tags when X would run out of room", () => {
  const item = { movie: { title: "Heat", year: "1995" }, rank: 3, total: 40, score: 9, isTV: false };
  assert.equal(shareCaption(item, "Ann Lee", "https://movirank.com/u/ann"),
    "Heat (1995) just landed at #3 of 40 in Ann’s movie ranking: 9.0/10.\n\nRank yours: https://movirank.com/u/ann\n\n#movirank #letterboxd #filmtwitter");
  assert.match(shareCaption({ ...item, isTV: true }, null, "x"), /in my show ranking: 9\.0\/10\./);
  assert.doesNotMatch(shareCaption({ ...item, movie: { title: "T".repeat(200), year: "" } }, "Ann", "x"), /#movirank/);
});

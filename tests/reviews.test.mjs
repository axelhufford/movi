import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanReview, reviewId, reviewLength, reviewProblem, reviewRankChanges, titleReviews } from "../src/core/reviews.mjs";
import { likedWhat } from "../src/core/likes.mjs";

test("the words as saved", () => {
  assert.equal(cleanReview("  Heat.\r\n\r\n\r\n\r\nStill great.  \n"), "Heat.\n\nStill great.");
  assert.equal(reviewProblem("   "), "Write something first.");
  assert.equal(reviewProblem("👍".repeat(500)), null, "an emoji counts once");
  assert.equal(reviewProblem("x".repeat(501)), "Keep it to 500 characters. This is 501.");
  assert.equal(reviewLength("  ab  "), 2);
  assert.equal(reviewProblem("what a kike"), "Reviews can’t include slurs.");
});

test("one per person per title", () => {
  assert.equal(reviewId("ann", 949, false), "ann_review_m949");
  assert.equal(reviewId("ann", 1399, true), "ann_review_t1399");
});

test("a title's page: mine, then people I follow, then everyone else", () => {
  const r = (uid, at) => ({ _id: uid + "_review_m1", uid, at });
  const shown = titleReviews([r("ann", 1), r("me", 0), r("bob", 5), r("cat", 9)], "me", new Set(["ann"]), new Set(["cat"]));
  assert.deepEqual(shown.map(x => x.uid), ["me", "ann", "bob"]);
});

test("Activity names a liked review", () => {
  assert.equal(likedWhat({ type: "review", movie: { title: "Heat" }, text: "Yes." }), "your review of Heat");
});

test("reviews match the fixtures the iPhone app is held to", () => {
  for (const c of JSON.parse(readFileSync(new URL("../shared/fixtures/reviews.json", import.meta.url)))) {
    if ("text" in c) {
      assert.equal(cleanReview(c.text), c.clean);
      assert.equal(reviewLength(c.text), c.length);
      assert.equal(reviewProblem(c.text), c.problem);
    } else if ("id" in c) assert.equal(reviewId(c.uid, c.title, c.isTV), c.id);
    else if ("changes" in c) assert.deepEqual(reviewRankChanges(c.mine, c.movies, c.tvShows), c.changes);
    else assert.deepEqual(titleReviews(c.reviews, "me", new Set(c.following), new Set(c.blocked)).map(r => r._id), c.shown);
  }
});

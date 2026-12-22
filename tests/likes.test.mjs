import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { activityItems, likedWhat, unseen, visibleLikers } from "../src/core/likes.mjs";

test("what a like was on, as its author reads it", () => {
  assert.equal(likedWhat({ type: "ranked", movie: { title: "Heat" }, rank: 3 }), "your #3 ranking of Heat");
  assert.equal(likedWhat({ type: "milestone", count: 100 }), "your 100th movie");
  assert.equal(likedWhat({ type: "ranked", movie: { title: "Heat" } }), "your post", "without a rank, as the app reads it");
  assert.equal(likedWhat({ type: "milestone", count: 12, isTV: true }), "your 12th TV show");
  assert.equal(likedWhat({ type: "top10", isTV: true }), "your top 10 TV shows");
  assert.equal(likedWhat(null), "your post");
  assert.equal(likedWhat({ type: "ranked", movie: { id: "custom_1", title: "Sh1t show" }, rank: 2 }), "your #2 ranking of Hidden title");
});

test("people I blocked don't show as liking anything", () => {
  const likes = [{ liker: "ann", at: 1 }, { liker: "bob", at: 3 }, { liker: "cat", at: 2 }];
  assert.deepEqual(visibleLikers(likes, new Set(["cat"])), ["bob", "ann"]);
});

test("Activity: likes and new followers together, newest first", () => {
  const items = activityItems(
    [{ liker: "ann", post: "p1", at: 30 }, { liker: "bob", post: "p1", at: 10 }, { liker: "me", post: "p1", at: 40 }],
    [["cat", 20], ["bob", 50], ["old", 0]], "me", new Set(["bob"]));
  assert.deepEqual(items.map(i => [i.kind, i.uid]), [["like", "ann"], ["follow", "cat"]]);
  assert.equal(unseen(items, 25), 1);
});

test("likes match the fixtures the iPhone app is held to", () => {
  for (const c of JSON.parse(readFileSync(new URL("../shared/fixtures/likes.json", import.meta.url)))) {
    if ("what" in c) { assert.equal(likedWhat(c.post), c.what); continue; }
    const blocked = new Set(c.blocked);
    assert.deepEqual(visibleLikers(c.on, blocked), c.likers);
    const items = activityItems(c.likes, c.followers, "me", blocked, c.limit);
    assert.deepEqual(items, c.items);
    assert.equal(unseen(items, c.since), c.unseen);
  }
});

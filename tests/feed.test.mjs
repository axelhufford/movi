import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { milestoneReached, readPost } from "../src/core/feed.mjs";

test("posts match the fixtures the iPhone app is held to", () => {
  for (const { post, read } of JSON.parse(readFileSync(new URL("../shared/fixtures/posts.json", import.meta.url)))) {
    const got = readPost(post);
    assert.equal(got === null, read === null, JSON.stringify(post));
    if (!got) continue;
    assert.equal(got.displayName, read.displayName);
    assert.equal(got.photoURL !== null, read.photo);
    assert.equal(got.movie && got.movie.title, read.title);
  }
});

test("a post nobody could show doesn't reach the page, and the rest keep what they had", () => {
  assert.equal(readPost(null), null);
  assert.equal(readPost({ uid: "pat", type: "ranked", rank: 1, movie: { id: 1, title: { a: 1 } } }).movie.title, "", "never an object where text goes");
  const timestamp = { toMillis: () => 5 };
  const post = readPost({ _id: "p1", uid: "pat", type: "joined", timestamp, visibility: "public" });
  assert.deepEqual([post._id, post.timestamp, post.visibility], ["p1", timestamp, "public"]);
});

test("a milestone is posted once, and only when it is passed", () => {
  assert.equal(milestoneReached(9, 10), 10);
  assert.equal(milestoneReached(8, 9), null);
  assert.equal(milestoneReached(10, 11), null);
  assert.equal(milestoneReached(0, 60), 50); // an import passes several
  assert.equal(milestoneReached(9, 10, 10), null); // taken off and ranked again
  assert.equal(milestoneReached(24, 25, 10), 25);
});

// Run with: npm run test:rules (needs Java). Talks only to the local emulator.
import test from "node:test";
import assert from "node:assert/strict";
import { ADMIN, NOW, commit, get, query, reset, where } from "./client.mjs";

const yes = async (p, what) => assert.ok((await p) !== false, `${what || ""} should be allowed: ${commit.why || query.why || ""}`);
const no = async (p, what) => assert.equal(await p, false, `${what || ""} should be refused`);

const card = (uid, extra) => ({ username: uid + "_name", displayName: uid, nameLower: uid, photoURL: null, isPrivate: false, movieCount: 1, tvShowCount: 0, top: [], createdAt: 1, ...extra });
async function person(uid, isPrivate = false) {
  await commit("owner",
    [`profiles/${uid}`, { movies: ["1"], rev: 1, isPrivate }],
    [`users/${uid}`, card(uid, { isPrivate })],
    [`usernames/${uid}_name`, { uid }]);
  await commit("owner", [`activity/of_${uid}`, { uid, type: "ranked", visibility: isPrivate ? "followers" : "public", timestamp: 1 }]);
}
const follow = (a, b) => commit("owner", [`follows/${a}_${b}`, { follower: a, followee: b, status: "active", createdAt: 1 }]);
const block = (a, b) => commit("owner", [`blocks/${a}_${b}`, { blocker: a, blocked: b, createdAt: 1 }]);
const like = (uid, author, extra, by = uid) => commit(by, [`activity/of_${author}/likes/${uid}`, { liker: uid, owner: author, createdAt: NOW, ...extra }]);
const unlike = (uid, author, by = uid) => commit(by, [`activity/of_${author}/likes/${uid}`]);
const likesOn = (uid, author) => query(uid, "likes", [], { under: `activity/of_${author}` });

test.beforeEach(async () => {
  await reset("firestore.rules");
  for (const uid of ["ann", "bob", "cat"]) await person(uid);
  await person("pat", true);
});

test("liking a post you can see", async () => {
  await yes(like("bob", "ann"));
  await yes(like("cat", "ann"));
  assert.equal(await likesOn("ann", "ann"), 2, "the author sees them");
  assert.equal(await likesOn("cat", "ann"), 2, "so does anyone who can see the post");
  assert.equal(await likesOn(null, "ann"), 2, "even signed out, as with the post");
  await no(like("bob", "ann"), "twice");
});

test("only as yourself, with only what a like holds", async () => {
  await no(like("bob", "ann", {}, "cat"), "in someone else's name");
  await no(commit("cat", ["activity/of_ann/likes/bob", { liker: "cat", owner: "ann", createdAt: NOW }]), "under someone else's uid");
  await no(like("bob", "ann", { owner: "cat" }), "naming the wrong author");
  await no(like("bob", "ann", { note: "hi" }), "with anything else");
  await no(commit("bob", ["activity/of_ann/likes/bob", { liker: "bob", owner: "ann", createdAt: 5 }]), "with a made-up time");
  await no(like(null, "ann", {}, null), "signed out");
});

test("not your own post, and not without a card", async () => {
  await no(like("ann", "ann"), "your own");
  await commit("owner", ["profiles/zoe", { movies: [], rev: 1, isPrivate: false }]);
  await no(like("zoe", "ann"), "no username yet");
});

test("a private account's posts: only approved followers", async () => {
  await no(like("ann", "pat"), "a stranger");
  await no(likesOn("ann", "pat"), "reading them as a stranger");
  await follow("ann", "pat");
  await yes(like("ann", "pat"));
  assert.equal(await likesOn("ann", "pat"), 1);
  assert.equal(await likesOn("pat", "pat"), 1, "the author");
  await no(likesOn("bob", "pat"), "someone who doesn't follow");
});

test("blocking, either way", async () => {
  await block("ann", "bob");
  await no(like("bob", "ann"), "liking someone who blocked you");
  await no(like("ann", "bob"), "liking someone you blocked");
  await yes(like("cat", "ann"), "anyone else");
});

test("taking it back, or clearing it", async () => {
  await like("bob", "ann");
  await like("cat", "ann");
  await no(unlike("bob", "ann", "cat"), "someone else's like on someone else's post");
  await yes(unlike("bob", "ann"), "your own");
  await yes(unlike("cat", "ann", "ann"), "the author clearing one");
  assert.equal(await likesOn("ann", "ann"), 0);
  await like("bob", "ann");
  await no(commit("bob", ["activity/of_ann/likes/bob", { createdAt: NOW }, "merge"]), "changing one");
  await yes(unlike("bob", "ann", ADMIN), "the admin");
});

test("Activity: every like on my posts, and every like I gave", async () => {
  await person("dan");
  await like("bob", "ann");
  await like("cat", "ann");
  await like("bob", "dan");
  assert.equal(await query("ann", "likes", [where("owner", "EQUAL", "ann")], { everywhere: true, order: "createdAt" }), 2);
  assert.equal(await query("bob", "likes", [where("liker", "EQUAL", "bob")], { everywhere: true }), 2);
  assert.equal(await query("ann", "likes", [where("owner", "EQUAL", "ann"), where("liker", "EQUAL", "bob")], { everywhere: true }), 1, "one person's, to clear on blocking");
  await no(query("cat", "likes", [where("owner", "EQUAL", "ann")], { everywhere: true }), "someone else's Activity");
  await no(query("ann", "likes", [], { everywhere: true }), "every like there is");
  await no(query(null, "likes", [where("owner", "EQUAL", "ann")], { everywhere: true }), "signed out");
});

test("a deleted account can still clear its likes and those on its posts, but give none", async () => {
  await like("bob", "ann");
  await like("ann", "cat");
  await commit("ann", [`deleted/ann`, { at: NOW }], [`profiles/ann`], [`users/ann`], [`usernames/ann_name`]);
  await yes(unlike("ann", "cat"), "its own");
  await yes(unlike("bob", "ann", "ann"), "on its posts");
  await no(like("ann", "bob"), "a new one");
});

test("likes follow the post's privacy", async () => {
  await like("bob", "ann");
  await commit("ann", [`profiles/ann`, { isPrivate: true, rev: 2 }, "merge"], ["activity/of_ann", { visibility: "followers" }, "merge"]);
  await no(likesOn("cat", "ann"), "once the post is followers-only and its author private");
  await follow("cat", "ann");
  assert.equal(await likesOn("cat", "ann"), 1);
});

test("a like on a post that's gone can't be read, but can be cleared", async () => {
  await like("bob", "ann");
  await commit("ann", ["activity/of_ann"]);
  assert.equal(await get("cat", "activity/of_ann/likes/bob"), false);
  await yes(unlike("bob", "ann"));
});

test("step 7: today's site works as before", async () => {
  await yes(commit("ann", [`profiles/ann`, { movies: ["2"], rev: 2, isPrivate: false }, "merge"]), "a save");
  await yes(commit("ann", ["activity/today", { uid: "ann", type: "ranked", visibility: "public", timestamp: NOW }]), "a post");
  await yes(query("ann", "activity", [where("uid", "IN", ["ann", "bob"]), where("visibility", "EQUAL", "public")], { order: "timestamp" }), "a feed");
});

// Run with: npm run test:rules (needs Java). Talks only to the local emulator.
import test from "node:test";
import assert from "node:assert/strict";
import { ADMIN, NOW, commit, get, nextTick, query, ranked, reset, status, where } from "./client.mjs";

const yes = async (p, what) => assert.ok((await p) !== false, `${what || ""} should be allowed: ${commit.why || query.why || ""}`);
const no = async (p, what) => assert.equal(await p, false, `${what || ""} should be refused`);

const card = (uid, extra) => ({ username: uid + "_name", displayName: uid, nameLower: uid, photoURL: null, isPrivate: false, movieCount: 1, tvShowCount: 0, top: [], createdAt: 1, ...extra });
async function person(uid, isPrivate = false) {
  await commit("owner",
    [`profiles/${uid}`, { movies: ["1"], rev: 1, isPrivate }],
    [`users/${uid}`, card(uid, { isPrivate })],
    [`usernames/${uid}_name`, { uid }]);
}
const follow = (a, b) => commit("owner", [`follows/${a}_${b}`, { follower: a, followee: b, status: "active", createdAt: 1 }]);
const block = (a, b) => commit("owner", [`blocks/${a}_${b}`, { blocker: a, blocked: b, createdAt: 1 }]);

const id = (uid, title = 949, isTV = false) => `${uid}_review_${isTV ? "t" : "m"}${title}`;
const review = (uid, extra = {}) => Object.fromEntries(Object.entries({
  uid, displayName: uid, photoURL: null, timestamp: NOW, type: "review",
  movie: { id: 949, title: "Heat", poster: "/heat.jpg" }, rank: 3, count: null, isTV: false,
  visibility: "public", text: "Still the best bank job.", spoilers: false, ...extra,
}).filter(([, v]) => v !== undefined));
const write = (uid, extra, path = id(uid), by = uid) => commit(by, [`activity/${path}`, review(uid, extra)]);
const edit = (uid, fields, path = id(uid), by = uid) => commit(by, [`activity/${path}`, { editedAt: NOW, ...fields }, "merge"]);
// Everyone's public reviews of a title, as a title page asks for them.
const ofTitle = (uid, title = 949) => query(uid, "activity", [where("type", "EQUAL", "review"), where("movie.id", "EQUAL", title), where("isTV", "EQUAL", false), where("visibility", "EQUAL", "public")]);

test.beforeEach(async () => {
  await reset("firestore.rules");
  for (const uid of ["ann", "bob", "cat"]) await person(uid);
  await person("pat", true);
});

test("writing a review of a title", async () => {
  await yes(write("ann"));
  await yes(write("ann", { movie: { id: 1399, title: "Game of Thrones", poster: null }, isTV: true }, id("ann", 1399, true)), "a TV show");
  await yes(write("ann", { movie: { id: "custom_abc", title: "Home video", poster: null }, rank: null }, id("ann", "custom_abc")), "a title of your own, unranked");
  assert.equal(await ofTitle("bob"), 1, "found by anyone on the title's page");
  assert.equal(await ofTitle(null), 1, "even signed out, like other public posts");
});

test("one per title, kept under an id made of both", async () => {
  await no(write("ann", {}, "ann_review_m1"), "under another title's id");
  await no(write("ann", {}, "ann_review_t949"), "a movie under a TV id");
  await no(write("ann", {}, "somethingelse"), "under any other id");
  await no(write("ann", {}, id("bob")), "under someone else's id");
  await no(write("ann", { uid: "bob" }, id("bob")), "in someone else's name");
});

test("only what a review holds", async () => {
  await no(write("ann", { text: "" }), "empty");
  await no(write("ann", { text: "x".repeat(2001) }), "far too long");
  await no(write("ann", { text: 5 }), "not words");
  await no(write("ann", { spoilers: "no" }), "spoilers not yes or no");
  await no(write("ann", { spoilers: undefined }), "without saying whether it has spoilers");
  await no(write("ann", { rank: "3" }), "a rank that isn't a number");
  await no(write("ann", { note: "hi" }), "with anything else");
  await no(write("ann", { movie: { id: 949, title: "Heat", poster: null, year: 1995 } }), "with more about the title");
  await no(write("ann", { movie: { id: 949, title: "Heat", poster: 5 } }), "a poster that isn't an address");
  await no(write("ann", { movie: { id: 949, title: "x".repeat(2001), poster: null } }), "a huge title");
  await no(write("ann", { displayName: 5 }), "a name that isn't text");
  await no(write("ann", { timestamp: 5 }), "with a made-up time");
  await no(write("pat", { visibility: "public" }), "public from a private account");
  await yes(write("pat", { visibility: "followers" }), "a private account, for followers");
  await no(commit("ann", ["activity/annpost", ranked("ann", { text: "sneaked in" })]), "words on another kind of post");
});

test("not without a card, and not once deleted", async () => {
  await commit("owner", ["profiles/zoe", { movies: [], rev: 1, isPrivate: false }]);
  await no(write("zoe"), "no username yet");
  await commit("owner", ["deleted/bob", { at: 1 }]);
  await no(write("bob"), "a deleted account");
  await no(write(null, {}, id("ann"), null), "signed out");
});

test("rewording it", async () => {
  await write("ann");
  await yes(edit("ann", { text: "Better the second time.", spoilers: true, rank: 2 }));
  await no(edit("ann", { text: "Mine now." }, id("ann"), "bob"), "someone else's");
  await nextTick();
  await no(commit("ann", [`activity/${id("ann")}`, { text: "No time." }, "merge"]), "without saying when");
  await no(edit("ann", { text: "" }), "to nothing");
  await no(edit("ann", { displayName: "x".repeat(1001) }), "under a huge name");
  await no(edit("ann", { timestamp: 9 }), "moving it in the feed");
  await no(edit("ann", { movie: { id: 1, title: "Other", poster: null } }), "to another title");
  await no(edit("ann", { visibility: "followers" }), "its audience along with its words");
  await yes(commit("ann", [`activity/${id("ann")}`, { visibility: "followers" }, "merge"]), "its audience alone, on going private");
  await commit("owner", ["activity/ann_ranked", { uid: "ann", type: "ranked", visibility: "public", timestamp: 1 }]);
  await no(edit("ann", { text: "Words." }, "ann_ranked"), "words on a ranking post");
});

test("its rank follows the author's lists, without marking it edited", async () => {
  await write("ann");
  const rank = (value, by = "ann", path = id("ann")) => commit(by, [`activity/${path}`, { rank: value }, "merge"]);
  await yes(rank(7), "a new place");
  await yes(rank(null), "no longer ranked");
  await no(rank("7"), "not a number");
  await no(rank(2, "bob"), "someone else's review");
  await no(commit("ann", [`activity/${id("ann")}`, { rank: 2, text: "Sneaked in." }, "merge"]), "words along with it, unmarked");
  await commit("owner", ["activity/ann_ranked", { uid: "ann", type: "ranked", rank: 3, visibility: "public", timestamp: 1 }]);
  await no(rank(1, "ann", "ann_ranked"), "a ranking post, which records where it went then");
  // Finding my own reviews to move them.
  assert.equal(await query("ann", "activity", [where("uid", "EQUAL", "ann"), where("type", "EQUAL", "review")]), 1);
  await write("pat", { visibility: "followers" });
  assert.equal(await query("pat", "activity", [where("uid", "EQUAL", "pat"), where("type", "EQUAL", "review")]), 1, "a private author too");
});

test("who sees it: the same as any post", async () => {
  await follow("ann", "pat");
  await write("pat", { visibility: "followers" });
  assert.equal(await get("ann", `activity/${id("pat")}`), true, "an approved follower");
  assert.equal(await get("pat", `activity/${id("pat")}`), true, "the author");
  assert.equal(await get("bob", `activity/${id("pat")}`), false, "anyone else");
  assert.equal(await ofTitle("bob"), 0, "a title page leaves it out");
  assert.equal(await query("ann", "activity", [where("uid", "EQUAL", "pat"), where("type", "EQUAL", "review"), where("movie.id", "EQUAL", 949)]), 1, "a follower finds it on the title's page");
  await block("ann", "bob");
  await write("ann");
  assert.equal(await get("bob", `activity/${id("ann")}`), true, "blocked people still see public posts, as with the rest");
});

test("liking a review, and taking it away", async () => {
  await write("ann");
  await yes(commit("bob", [`activity/${id("ann")}/likes/bob`, { liker: "bob", owner: "ann", createdAt: NOW }]), "liked like any post");
  await no(commit("bob", [`activity/${id("ann")}`]), "someone else deleting it");
  await yes(commit("ann", [`activity/${id("ann")}/likes/bob`], [`activity/${id("ann")}`]), "its author, with its likes");
  await write("cat");
  await yes(commit(ADMIN, [`activity/${id("cat")}`]), "the admin");
});

test("reporting a review", async () => {
  const report = (extra, by = "bob") => commit(by, [`reports/r_${Math.random()}`, { reporter: by, reported: "ann", reason: "review", details: "", createdAt: NOW, ...extra }]);
  await yes(report({ post: id("ann") }));
  await yes(report({ reason: "harassment" }), "as before, without a post");
  await no(report({ post: 5 }), "a post that isn't an id");
  await no(report({ reason: "spam" }), "a reason not offered");
});

test("the admin can read a reported review, and its likes, to remove them", async () => {
  await follow("ann", "pat");
  await write("pat", { visibility: "followers" });
  await commit("ann", [`activity/${id("pat")}/likes/ann`, { liker: "ann", owner: "pat", createdAt: NOW }]);
  assert.equal(await get(ADMIN, `activity/${id("pat")}`), true, "a followers-only review");
  assert.equal(await query(ADMIN, "likes", [], { under: `activity/${id("pat")}` }), 1, "its likes");
  assert.equal(await get("bob", `activity/${id("pat")}`), false, "still not anyone else");
  assert.equal(await query("bob", "likes", [], { under: `activity/${id("pat")}` }), false, "nor its likes");
  assert.equal(await status(ADMIN, `activity/${id("ann")}`), 404, "one already gone reads as missing, not refused");
  await yes(commit(ADMIN, [`activity/${id("pat")}/likes/ann`], [`activity/${id("pat")}`]), "and removes both");
});

// Run with: npm run test:rules (needs Java). Talks only to the local emulator.
import test from "node:test";
import assert from "node:assert/strict";
import { ADMIN, NOW, at, commit, get, post, nextTick, query, ranked, reset, status, where } from "./client.mjs";

const yes = async (p, what) => assert.ok((await p) !== false, `${what || ""} should be allowed: ${commit.why || query.why || ""}`);
const no = async (p, what) => assert.equal(await p, false, `${what || ""} should be refused`);

const card = (uid, extra) => ({ username: uid + "_name", displayName: uid, nameLower: uid, photoURL: null, isPrivate: false, movieCount: 1, tvShowCount: 0, top: ["m1"], createdAt: 1, ...extra });
async function person(uid, isPrivate = false) {
  await commit("owner",
    [`profiles/${uid}`, { movies: ["1"], rev: 1, isPrivate }],
    [`users/${uid}`, card(uid, { isPrivate, top: isPrivate ? [] : ["m1"] })],
    [`usernames/${uid}_name`, { uid }]);
  await commit("owner", [`activity/of_${uid}`, { uid, type: "ranked", visibility: isPrivate ? "followers" : "public", timestamp: 1 }]);
}
const follow = (a, b, status = "active", by = a) => commit(by, [`follows/${a}_${b}`, { follower: a, followee: b, status, createdAt: NOW }]);

test.beforeEach(async () => {
  await reset("firestore.rules");
  for (const uid of ["ann", "bob", "cat"]) await person(uid);
  for (const uid of ["pat", "quin"]) await person(uid, true);
});

// Firestore's own ids are twenty of these.
const autoId = () => Array.from({ length: 20 }, () => "ABCdef0123456789"[Math.floor(Math.random() * 16)]).join("");

// ─── Usernames ──────────────────────────────────────────────
const join = (uid, name, extra) => commit(uid,
  [`profiles/${uid}`, { movies: [], rev: 1, isPrivate: false }],
  [`usernames/${name}`, { uid }],
  [`users/${uid}`, card(uid, { username: name, createdAt: NOW, ...extra })]);

test("claiming a username", async () => {
  await yes(join("new", "newbie"));
  await no(join("other", "newbie"), "a taken name");
  await no(commit("other", ["usernames/newbie", { uid: "other" }]), "taking over a name");
  for (const bad of ["ab", "UPPER", "has space", "dot.dot", "x".repeat(21)]) await no(join("other", bad), bad);
  await no(commit("other", ["usernames/floating", { uid: "other" }]), "holding a name without a card");
});

test("changing a username frees the old one", async () => {
  await no(commit("ann", ["usernames/ann_name"]), "dropping the name in use");
  await yes(commit("ann", ["usernames/ann_two", { uid: "ann" }], ["users/ann", card("ann", { username: "ann_two" })], ["usernames/ann_name"]));
  await yes(join("new", "ann_name"));
});

test("one username to an account", async () => {
  await no(commit("ann", ["usernames/ann_two", { uid: "ann" }], ["users/ann", card("ann", { username: "ann_two" })]), "keeping the old one too");
  await no(commit("ann", ["users/ann"]), "dropping the card and keeping its name");
  await yes(commit("ann", ["users/ann"], ["usernames/ann_name"]), "dropping both");
});

test("a username whose record is missing or someone else's doesn't tie up an account", async () => {
  await commit("owner", ["usernames/ann_name"], ["usernames/cat_name", { uid: "bob" }]);
  await yes(commit("ann", ["usernames/ann_two", { uid: "ann" }], ["users/ann", card("ann", { username: "ann_two" })]), "another name");
  await yes(commit("cat", ["deleted/cat", { at: NOW }], ["profiles/cat"], ["users/cat"]), "deleting the account");
});

test("reserved usernames", async () => {
  for (const name of ["admin", "movirank", "moderator", "support"]) await no(join("new", name), name);
  await yes(join("new", "moderators"), "a name that only starts like one");
});

test("when someone joined is the server's to say", async () => {
  await no(join("new", "newbie", { createdAt: 5 }), "a made-up time");
  await no(join("new", "newbie", { createdAt: at("2099-01-01T00:00:00Z") }), "a time to come");
  await yes(join("new", "newbie"));
  await nextTick();
  await no(commit("new", ["users/new", { createdAt: NOW }, "merge"]), "joining again");
  const joined = "2026-12-01T10:20:30.123456Z";
  await commit("owner", ["users/ann", card("ann", { createdAt: at(joined) })]);
  await no(commit("ann", ["users/ann", card("ann", { createdAt: at("2099-01-01T00:00:00Z") })]), "moving it");
  await yes(commit("ann", ["users/ann", card("ann", { createdAt: at(joined), movieCount: 2 })]), "writing it back as it was");
  const { createdAt: _, ...without } = card("bob");
  await commit("owner", ["users/bob", without]);
  await yes(commit("bob", ["users/bob", { movieCount: 2 }, "merge"]), "a save to a card without one");
  await yes(commit("bob", ["users/bob", card("bob", { createdAt: NOW })]), "giving it one");
});

test("a card can't lie", async () => {
  await no(commit("ann", ["users/ann", card("ann", { username: "bob_name" })]), "someone else's username");
  await no(commit("ann", ["users/bob", card("bob")]), "someone else's card");
  await no(commit("pat", ["users/pat", card("pat", { isPrivate: false })]), "public card, private profile");
  await no(commit("pat", ["users/pat", card("pat", { isPrivate: true, top: ["m1"] })]), "private titles on a card");
  await no(commit("ann", ["users/ann", card("ann", { displayName: "", nameLower: "" })]), "no name");
  await no(commit("ann", ["users/ann", card("ann", { displayName: "x".repeat(51), nameLower: "x".repeat(51) })]), "a long name");
  await no(commit("ann", ["users/ann", card("ann", { admin: true })]), "an extra field");
  await yes(commit("ann", ["users/ann", card("ann", { movieCount: 9 })]));
  await yes(commit("ann", ["users/ann", card("ann", { nameKeys: ["an", "ann"] })]), "search keys");
  await no(commit("ann", ["users/ann", card("ann", { nameKeys: "ann" })]), "search keys that aren't a list");
  await no(commit("ann", ["users/ann", card("ann", { nameKeys: Array.from({ length: 101 }, (_, i) => "k" + i) })]), "too many search keys");
});

test("going private takes the profile and card together", async () => {
  await yes(commit("ann",
    ["profiles/ann", { isPrivate: true, rev: 2 }, "merge"],
    ["users/ann", card("ann", { isPrivate: true, top: [] })]));
  await no(get("bob", "profiles/ann"));
});

// ─── Following ──────────────────────────────────────────────
test("following a public account is immediate; a private one is a request", async () => {
  await yes(follow("ann", "bob"));
  await no(follow("ann", "pat"), "straight in");
  await yes(follow("ann", "pat", "pending"));
  await no(follow("bob", "cat", "pending"), "a request to a public account");
});

test("only the account followed can approve, and only that", async () => {
  await follow("ann", "pat", "pending");
  await no(commit("ann", ["follows/ann_pat", { status: "active" }, "merge"]), "approving your own request");
  await no(commit("bob", ["follows/ann_pat", { status: "active" }, "merge"]), "approving someone else's");
  await no(commit("pat", ["follows/ann_pat", { follower: "bob", status: "active" }, "merge"]), "rewriting a request");
  await yes(commit("pat", ["follows/ann_pat", { status: "active" }, "merge"]));
  await no(commit("pat", ["follows/ann_pat", { status: "pending" }, "merge"]), "undoing an approval in place");
});

test("nobody follows on another's behalf, themselves, or without a username", async () => {
  await no(follow("ann", "bob", "active", "cat"));
  await no(follow("ann", "ann"));
  await no(follow("stranger", "bob"));
  await no(follow("ann", "bob", "active", ADMIN), "the admin");
  await no(commit("ann", ["follows/whatever", { follower: "ann", followee: "bob", status: "active", createdAt: NOW }]), "a made-up id");
});

test("either side can end it, nobody else", async () => {
  await follow("ann", "bob");
  await no(commit("cat", ["follows/ann_bob"]));
  await yes(commit("bob", ["follows/ann_bob"]));
  await follow("ann", "bob");
  await yes(commit("ann", ["follows/ann_bob"]));
});

test("blocking stops follows both ways, and stays secret", async () => {
  await yes(commit("bob", ["blocks/bob_ann", { blocker: "bob", blocked: "ann", createdAt: NOW }]));
  await no(follow("ann", "bob"), "following someone who blocked you");
  await no(follow("bob", "ann"), "following someone you blocked");
  await no(get("ann", "profiles/bob"), "their lists");
  await no(get("ann", "blocks/bob_ann"), "seeing the block");
  assert.equal(await query("bob", "blocks", [where("blocker", "EQUAL", "bob")]), 1);
  await no(query("ann", "blocks", [where("blocked", "EQUAL", "ann")]), "who blocked me");
  await no(commit("ann", ["blocks/bob_ann"]), "lifting it");
  await yes(commit("bob", ["blocks/bob_ann"]));
  await yes(follow("ann", "bob"));
});

test("a follow that outlives a block shows nothing", async () => {
  await follow("ann", "bob");
  await commit("owner", ["follows/ann_pat", { follower: "ann", followee: "pat", status: "active", createdAt: 1 }],
    ["follows/cat_pat", { follower: "cat", followee: "pat", status: "active", createdAt: 1 }],
    ["profiles/pat/diary/w1", { day: "2026-12-01" }]);
  const seen = async uid => [await get(uid, "profiles/bob"), await get(uid, "profiles/pat"), await get(uid, "activity/of_pat"), await query(uid, "diary", [], { under: "profiles/pat" })];
  assert.deepEqual(await seen("ann"), [true, true, true, 1]);
  await commit("bob", ["blocks/bob_ann", { blocker: "bob", blocked: "ann", createdAt: NOW }]);
  await commit("pat", ["blocks/pat_ann", { blocker: "pat", blocked: "ann", createdAt: NOW }]);
  assert.deepEqual(await seen("ann"), [false, false, false, false]);
  assert.deepEqual((await seen("cat")).slice(1), [true, true, 1], "other followers");
});

// ─── Who sees what ──────────────────────────────────────────
test("private lists: the owner, approved followers, and nobody else", async () => {
  for (const uid of [null, "ann"]) await no(get(uid, "profiles/pat"));
  await follow("ann", "pat", "pending");
  await no(get("ann", "profiles/pat"), "while pending");
  await commit("pat", ["follows/ann_pat", { status: "active" }, "merge"]);
  await yes(get("ann", "profiles/pat"));
  await yes(get("pat", "profiles/pat"));
  await commit("pat", ["follows/ann_pat"]);
  await no(get("ann", "profiles/pat"), "after being removed");
});

test("public lists are open, so share links work signed out", async () => {
  await yes(get(null, "profiles/ann"));
  await yes(get("bob", "profiles/ann"));
});

test("a profile from before isPrivate counts as public", async () => {
  await commit("owner", ["profiles/old", { movies: ["1"] }]);
  await yes(get(null, "profiles/old"));
});

test("nobody can list every profile except the admin", async () => {
  await no(query("ann", "profiles", []));
  await no(query(null, "profiles", [where("isPrivate", "EQUAL", false)]));
  assert.equal(await query(ADMIN, "profiles", []), 5);
});

test("the owner can look for a profile that doesn't exist yet", async () => {
  // "Not found", not a refusal: the sync engine tells a new account from a failure by it.
  assert.equal(await status("fresh", "profiles/fresh"), 404);
  assert.equal(await status("ann", "profiles/fresh"), 403);
});

test("feeds", async () => {
  const people = ["ann", "bob", "cat"];
  assert.equal(await query("ann", "activity", [where("uid", "IN", people), where("visibility", "EQUAL", "public")], { order: "timestamp" }), 3);
  const thirty = [...people, ...Array.from({ length: 27 }, (_, i) => "nobody" + i)];
  assert.equal(await query("ann", "activity", [where("uid", "IN", thirty), where("visibility", "EQUAL", "public")], { order: "timestamp" }), 3);
  await no(query("ann", "activity", [where("uid", "EQUAL", "pat")], { order: "timestamp" }), "a private stranger");
  await no(query("ann", "activity", [], { order: "timestamp" }), "everything");
  await no(query("ann", "activity", [where("uid", "IN", ["bob", "pat"])], { order: "timestamp" }), "a private stranger in a crowd");
  await follow("ann", "pat", "pending");
  await commit("pat", ["follows/ann_pat", { status: "active" }, "merge"]);
  assert.equal(await query("ann", "activity", [where("uid", "EQUAL", "pat")], { order: "timestamp" }), 1);
});

test("posting: only as yourself, and never publicly while private", async () => {
  const add = (uid, visibility, by = uid) => {
    const { visibility: _, ...rest } = ranked(uid);
    return commit(by, [`activity/${autoId()}`, visibility ? { ...rest, visibility } : rest]);
  };
  await yes(add("ann", "public"));
  await no(add("ann", "public", "bob"));
  await no(add("ann"), "no visibility");
  await no(add("pat", "public"));
  await yes(add("pat", "followers"));
});

test("a post holds only what the website and the app write", async () => {
  const add = (fields, id = autoId()) => commit("ann", [`activity/${id}`, { ...ranked("ann"), ...fields }]);
  await yes(add({}));
  for (const [fields, what] of [
    [{ timestamp: 5 }, "a made-up time"],
    [{ timestamp: at("2099-01-01T00:00:00Z") }, "a time to come"],
    [{ type: "advert" }, "a kind there isn't"],
    [{ rank: "3" }, "a rank that isn't a number"],
    [{ type: "milestone", count: "ten" }, "a count that isn't a number"],
    [{ isTV: "yes" }, "TV that isn't yes or no"],
    [{ displayName: { a: 1 } }, "a name that isn't text"],
    [{ displayName: "x".repeat(1001) }, "a huge name"],
    [{ photoURL: 5 }, "a photo that isn't an address"],
    [{ photoURL: "x".repeat(4001) }, "a huge photo address"],
    [{ movie: "Heat" }, "a title that isn't one"],
    [{ movie: { id: 949, title: { a: 1 }, poster: null } }, "a title whose name isn't text"],
    [{ movie: { id: 949, title: "x".repeat(2001), poster: null } }, "a huge title"],
    [{ movie: { id: true, title: "Heat", poster: null } }, "a title with a strange id"],
    [{ movie: { id: 949, title: "Heat", poster: 5 } }, "a poster that isn't an address"],
    [{ movie: { id: 949, title: "Heat", poster: null, year: "1995" } }, "more about the title"],
  ]) await no(add(fields), what);
});

test("no other post can sit where someone's review goes", async () => {
  for (const id of ["bob_review_m949", "bob_review_t1399", "ann_review_m949"]) await no(commit("ann", [`activity/${id}`, ranked("ann")]), id);
  await yes(commit("bob", ["activity/bob_review_m949", { ...ranked("bob"), type: "review", isTV: false, text: "Good.", spoilers: false }]), "bob's own review");
});

test("changing who sees older posts", async () => {
  await yes(commit("ann", ["activity/of_ann", { visibility: "followers" }, "merge"]));
  await yes(commit("ann", ["activity/of_ann", { visibility: "public" }, "merge"]));
  await no(commit("pat", ["activity/of_pat", { visibility: "public" }, "merge"]), "public posts while private");
  await no(commit("ann", ["activity/of_ann", { type: "joined" }, "merge"]), "rewriting a post");
  await no(commit("bob", ["activity/of_ann", { visibility: "followers" }, "merge"]), "someone else's");
  await no(commit("bob", ["activity/of_ann"]), "deleting someone else's");
  await yes(commit("ann", ["activity/of_ann"]));
});

test("connections: yours, public accounts', and private ones you follow", async () => {
  await commit("owner", ["follows/bob_cat", { follower: "bob", followee: "cat", status: "active" }], ["follows/quin_cat", { follower: "quin", followee: "cat", status: "active" }], ["follows/bob_pat", { follower: "bob", followee: "pat", status: "pending" }]);
  const active = where("status", "EQUAL", "active");
  assert.equal(await query("ann", "follows", [where("followee", "EQUAL", "cat"), active]), 2);
  assert.equal(await query("ann", "follows", [where("follower", "EQUAL", "bob"), active]), 1);
  await no(query("ann", "follows", [where("follower", "EQUAL", "quin"), active]), "who a private stranger follows");
  await no(query("ann", "follows", [where("followee", "EQUAL", "pat"), active]), "a private stranger's followers");
  await no(query("ann", "follows", [where("follower", "EQUAL", "bob")]), "someone's pending requests");
  await no(query(null, "follows", [where("followee", "EQUAL", "cat"), active]), "signed out");
  assert.equal(await query("pat", "follows", [where("followee", "EQUAL", "pat")]), 1);
  assert.equal(await query("bob", "follows", [where("follower", "EQUAL", "bob")]), 2);
});

test("finding people", async () => {
  await commit("ann", ["users/ann", card("ann", { nameKeys: ["an", "ann", "le", "lee"] })]);
  assert.equal(await query(null, "users", [where("nameKeys", "ARRAY_CONTAINS", "lee")]), 1);
  assert.equal(await query(null, "users", [where("nameLower", "GREATER_THAN_OR_EQUAL", "a"), where("nameLower", "LESS_THAN", "a~")]), 1);
  assert.equal(await query("ann", "users", [where("isPrivate", "EQUAL", false), where("top", "ARRAY_CONTAINS_ANY", ["m1", "m2"])]), 3);
});

test("reports go in and only the admin reads them", async () => {
  const report = (by, extra) => commit(by, [`reports/r${Math.random()}`, { reporter: by, reported: "bob", reason: "name", details: "", createdAt: NOW, ...extra }]);
  await yes(report("ann"));
  await no(report("ann", { reporter: "cat" }), "in someone's name");
  await no(report("ann", { reason: "made up" }));
  await no(report("ann", { details: "x".repeat(501) }));
  await no(query("ann", "reports", []));
  assert.equal(await query(ADMIN, "reports", []), 1);
});

// ─── Deleting an account ────────────────────────────────────
const leave = (uid, by = uid, name = uid + "_name") => commit(by,
  [`deleted/${uid}`, { at: NOW }], [`profiles/${uid}`], [`users/${uid}`], [`usernames/${name}`]);

test("an account goes in one commit, and only its owner's", async () => {
  await no(leave("ann", "bob"), "someone else's");
  await yes(leave("ann"));
  for (const path of ["profiles/ann", "users/ann", "usernames/ann_name"]) assert.equal(await status("owner", path), 404, path);
  for (const path of ["profiles/bob", "users/bob", "usernames/bob_name"]) assert.equal(await status("owner", path), 200, path);
});

test("no part of it can be taken by itself", async () => {
  await no(commit("ann", ["profiles/ann"]), "a profile");
  await no(commit("ann", ["deleted/ann", { at: NOW }]), "a mark on an account with rankings");
  await no(commit("ann", ["deleted/ann", { at: NOW }], ["profiles/ann"]), "leaving the card");
  await no(commit("ann", ["deleted/ann", { at: NOW }], ["users/ann"], ["usernames/ann_name"]), "leaving the profile");
  await no(commit("ann", ["deleted/ann", { at: NOW }], ["profiles/ann"], ["users/ann"], ["usernames/ann_name"], ["profiles/bob"]), "someone else's profile on the way");
  await no(commit("ann", ["deleted/ann", { at: NOW }], ["profiles/ann"], ["users/ann"], ["usernames/bob_name"]), "someone else's username");
  await no(commit("bob", ["deleted/ann", { at: NOW }]), "marking someone else");
  await no(commit(ADMIN, ["deleted/ann", { at: NOW }]), "the admin marking an account that still has rankings");
  await no(commit("ann", ["deleted/ann", { at: NOW, why: "x" }], ["profiles/ann"], ["users/ann"], ["usernames/ann_name"]), "anything but the time");
  assert.equal(await status("owner", "profiles/ann"), 200);
});

test("another device can't bring a deleted account back", async () => {
  await leave("ann");
  await no(commit("ann", ["profiles/ann", { movies: ["1", "2"], rev: 1, isPrivate: false }]), "the profile");
  await no(join("ann", "ann_name"), "the card and username");
  await no(commit("ann", ["profiles/ann/backups/2026-12-01", { movies: ["1"] }]), "a backup");
  await no(commit("ann", ["activity/again", post("ann", { visibility: "followers" })]), "a post");
  await no(follow("ann", "bob"), "a follow");
  await no(follow("bob", "ann"), "being followed");
  await no(commit(ADMIN, ["profiles/ann", { movies: [], rev: 1 }]), "by the admin");
  // Its owner's devices can tell; nobody else can.
  assert.equal(await status("ann", "deleted/ann"), 200);
  assert.equal(await status("bob", "deleted/ann"), 403);
  assert.equal(await status("bob", "deleted/bob"), 404);
  await no(commit("ann", ["deleted/ann"]), "lifting the mark");
  await no(commit("ann", ["deleted/ann", { at: NOW }]), "changing the mark");
});

test("what was left behind can still be cleared, and the name is free", async () => {
  await follow("ann", "bob");
  await commit("ann", ["blocks/ann_cat", { blocker: "ann", blocked: "cat", createdAt: NOW }]);
  await commit("ann", ["profiles/ann/backups/2026-12-01", { movies: ["1"] }]);
  await leave("ann");
  for (const path of ["activity/of_ann", "follows/ann_bob", "blocks/ann_cat", "profiles/ann/backups/2026-12-01"]) await yes(commit("ann", [path]), path);
  await yes(join("new", "ann_name"), "someone else taking the name");
});

test("an account without a username can go too", async () => {
  await commit("owner", ["profiles/nat", { movies: ["1"], rev: 1, isPrivate: false }]);
  await yes(commit("nat", ["deleted/nat", { at: NOW }], ["profiles/nat"], ["users/nat"]));
  // Or one that never saved anything.
  await yes(commit("never", ["deleted/never", { at: NOW }], ["profiles/never"], ["users/never"]));
});

test("the admin can remove someone's account for good, and what they left behind", async () => {
  await follow("ann", "bob");
  await follow("bob", "ann");
  await commit("ann", ["activity/of_bob/likes/ann", { liker: "ann", owner: "bob", createdAt: NOW }]);
  await commit("bob", ["activity/of_ann/likes/bob", { liker: "bob", owner: "ann", createdAt: NOW }]);
  for (const [group, field] of [["likes", "liker"], ["likes", "owner"]]) {
    assert.equal(await query(ADMIN, group, [where(field, "EQUAL", "ann")], { everywhere: true }), 1, `${group} ${field}`);
    await no(query("cat", group, [where(field, "EQUAL", "ann")], { everywhere: true }), `${group} ${field} for anyone else`);
  }
  for (const field of ["follower", "followee"]) assert.equal(await query(ADMIN, "follows", [where(field, "EQUAL", "ann")]), 1, field);
  assert.equal(await status(ADMIN, "deleted/ann"), 404, "looking whether it's marked already");
  await yes(leave("ann", ADMIN));
  await no(commit("cat", ["follows/ann_bob"]), "someone else's follow");
  for (const path of ["activity/of_bob/likes/ann", "activity/of_ann/likes/bob", "activity/of_ann", "follows/ann_bob", "follows/bob_ann"]) await yes(commit(ADMIN, [path]), path);
  // For good: the person's own devices can't put it back.
  await no(commit("ann", ["profiles/ann", { movies: ["1"], rev: 1, isPrivate: false }]), "the profile");
  await no(join("ann", "ann_name"), "the card and username");
  // What is kept to its owner still is.
  await no(query(ADMIN, "blocks", [where("blocker", "EQUAL", "ann")]), "whom they blocked");
});

test("the admin can still remove only a profile, and that isn't a mark", async () => {
  await yes(commit(ADMIN, ["profiles/ann"]));
  await yes(commit("ann", ["profiles/ann", { movies: ["1"], rev: 1, isPrivate: false }]), "its owner's device putting it back");
});

// ─── The rollout, step by step ──────────────────────────────
const oldSite = async () => {
  await yes(query(null, "profiles", [], { limit: 50 }), "today's Community page");
  await yes(query(null, "activity", [], { order: "timestamp", limit: 20 }), "today's feed");
  await yes(commit("ann", [`profiles/ann`, { movies: ["2"], rev: 2, isPrivate: false }, "merge"]), "today's save");
  await yes(commit("ann", ["activity/today", { uid: "ann", type: "ranked", timestamp: NOW }]), "today's post");
};
const migrate = async () => [
  await commit(ADMIN, ["users/zed", card("zed")], ["usernames/zed_name", { uid: "zed" }]),
  await commit(ADMIN, ["follows/zed_ann", { follower: "zed", followee: "ann", status: "active", createdAt: NOW }]),
  await commit(ADMIN, ["activity/of_bob", { visibility: "followers" }, "merge"]),
];

test("step 3: today's site works, and the admin can migrate", async () => {
  await reset("rollout/3-follow-migration.rules");
  for (const uid of ["ann", "bob"]) await person(uid);
  await oldSite();
  assert.deepEqual(await migrate(), [true, true, true]);
  await no(commit("cat", ["follows/zed_bob", { follower: "zed", followee: "bob", status: "active", createdAt: NOW }]), "anyone else");
});

test("step 4: today's site works, following works, the admin can't act for others", async () => {
  await reset("rollout/4-follow-open.rules");
  for (const uid of ["ann", "bob"]) await person(uid);
  await oldSite();
  assert.deepEqual(await migrate(), [false, false, false]);
  await yes(follow("ann", "bob"));
});

test("step 5: today's site can still save, but not read everyone, and nobody can delete an account", async () => {
  await reset("rollout/5-follow-private.rules");
  for (const uid of ["ann", "bob"]) await person(uid);
  await no(leave("ann"));
  await no(query(null, "profiles", [], { limit: 50 }));
  await yes(commit("ann", [`profiles/ann`, { movies: ["2"], rev: 2, isPrivate: false }, "merge"]));
});

test("step 6: today's site works as before", async () => {
  await no(query(null, "profiles", [], { limit: 50 }));
  await yes(commit("ann", [`profiles/ann`, { movies: ["2"], rev: 2, isPrivate: false }, "merge"]));
  await yes(join("new", "newbie"), "joining");
  await yes(commit("ann", ["profiles/ann/backups/2026-12-01", { movies: ["1"] }]), "a backup");
  await yes(commit("ann", ["activity/today", ranked("ann")]), "a post");
});

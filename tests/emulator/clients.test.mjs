// Run with: npm run test:rules (needs Java). Talks only to the local emulator.
//
// The writes the website and every app since 1.0.2 make, field for field, so stricter rules
// can't refuse people who haven't updated. From src/social.mjs, src/cloud.mjs, src/account.mjs
// and writeActivity in src/app.jsx; FirestoreSocial, FirestoreBackend and FirestoreEraser in ios.
import test from "node:test";
import assert from "node:assert/strict";
import { NOW, at, commit, get, reset, status } from "./client.mjs";

const yes = async (p, what) => assert.ok((await p) !== false, `${what || ""} should be allowed: ${commit.why || ""}`);
const PHOTO = "https://lh3.googleusercontent.com/a/ACg8ocK=s96-c";
const JOINED = at("2026-12-02T03:04:05.678901Z");
const title = { id: 949, title: "Heat", year: "1995", genre: "Crime", poster: "/heat.jpg", rating: null };
const lists = { movies: [title], tvShows: [], watchlist: [], tvWatchlist: [], movieCount: 1, tvShowCount: 0, watchlistCount: 0, tvWatchlistCount: 0 };

// Picking a username.
const newProfile = isPrivate => ({ ...lists, movies: [], movieCount: 0, displayName: "Ann Lee", photoURL: PHOTO, isPrivate, rev: 1, removed: {}, updatedAt: NOW });
const newCard = (username, extra) => ({ username, displayName: "Ann Lee", nameLower: "ann lee", nameKeys: ["an", "ann", "le", "lee"], photoURL: PHOTO, isPrivate: false, movieCount: 0, tvShowCount: 0, top: [], createdAt: NOW, ...extra });
const join = (uid, username, isPrivate = false, extra) => commit(uid,
  [`profiles/${uid}`, newProfile(isPrivate)], [`usernames/${username}`, { uid }], [`users/${uid}`, newCard(username, { isPrivate, ...extra })]);
const newId = () => "Abc" + Math.random().toString(36).slice(2).padEnd(17, "0").slice(0, 17);

test.beforeEach(async () => { await reset("firestore.rules"); });

test("joining, public or private, with or without rankings already", async () => {
  await yes(join("ann", "annlee"));
  await yes(join("pat", "patlee", true));
  const { nameKeys, ...older } = newCard("oldapp");
  await yes(commit("old", ["profiles/old", newProfile(false)], ["usernames/oldapp", { uid: "old" }], ["users/old", older]), "a card from before search keys");
  await commit("owner", ["profiles/bob", { ...lists, isPrivate: false, rev: 4 }]);
  await yes(commit("bob", ["usernames/bobby", { uid: "bob" }], ["users/bob", newCard("bobby", { movieCount: 1, top: ["m949"], photoURL: null })]), "with rankings saved already");
});

test("choosing private when picking a username, after syncing made a public profile", async () => {
  await yes(commit("ann", ["profiles/ann", newProfile(false)]));
  await yes(commit("ann", ["activity/joined", { uid: "ann", type: "joined", displayName: "Ann Lee", photoURL: null, visibility: "public", timestamp: NOW, movie: null, rank: null, count: null }]));
  await yes(commit("ann", ["profiles/ann", { isPrivate: true, rev: 2, updatedAt: NOW }, "merge"], ["activity/joined", { visibility: "followers" }, "merge"],
    ["usernames/annlee", { uid: "ann" }], ["users/ann", newCard("annlee", { isPrivate: true })]));
  assert.equal(await get("stranger", "profiles/ann"), false);
  assert.equal(await get("stranger", "activity/joined"), false);
});

test("changing a username, a name, privacy and rankings", async () => {
  await join("ann", "annlee");
  await commit("owner", ["users/ann", newCard("annlee", { createdAt: JOINED })]);
  await yes(commit("ann", ["usernames/ann_two", { uid: "ann" }], ["users/ann", newCard("ann_two", { createdAt: JOINED })], ["usernames/annlee"]), "another username");
  await yes(commit("ann", ["users/ann", newCard("ann_two", { createdAt: JOINED, displayName: "Annie", nameLower: "annie", nameKeys: ["an", "ann"] })]), "the same username, saved again");
  await yes(commit("ann", ["users/ann", { displayName: "Ann", nameLower: "ann", nameKeys: ["an", "ann"] }, "merge"]), "a name");
  await yes(commit("ann", ["profiles/ann", { ...lists, isPrivate: false, rev: 2, updatedAt: NOW }, "merge"],
    ["users/ann", { isPrivate: false, movieCount: 1, tvShowCount: 0, top: ["m949"], nameKeys: ["an", "ann"], photoURL: null }, "merge"]), "a save");
  await yes(commit("ann", ["profiles/ann", { ...lists, isPrivate: true, rev: 3, updatedAt: NOW }, "merge"],
    ["users/ann", { isPrivate: true, movieCount: 1, tvShowCount: 0, top: [], nameKeys: ["an", "ann"], photoURL: PHOTO }, "merge"]), "going private");
});

test("every kind of post", async () => {
  await join("ann", "annlee");
  await join("pat", "patlee", true);
  const base = { uid: "ann", displayName: "Ann Lee", photoURL: PHOTO, visibility: "public", timestamp: NOW, movie: null, rank: null, count: null };
  const movie = { id: 949, title: "Heat", poster: "/heat.jpg" };
  for (const [what, fields] of Object.entries({
    joined: { type: "joined" },
    milestone: { type: "milestone", count: 50 },
    "top 10": { type: "top10" },
    "TV top 10": { type: "top10", isTV: true },
    ranked: { type: "ranked", movie, rank: 3 },
    "ranked, TV": { type: "ranked", movie: { ...movie, id: 1396 }, rank: 1, isTV: true },
    "ranked, a title of your own": { type: "ranked", movie: { id: "custom_1765000000000", title: "Home video, summer ’09", poster: null }, rank: 12 },
    "without a card's name": { type: "joined", displayName: "Anonymous", photoURL: null },
    "with the longest names and addresses": { type: "ranked", displayName: "é".repeat(256), photoURL: "https://example.com/" + "x".repeat(2000), movie: { ...movie, title: "長".repeat(600) }, rank: 4 },
  })) await yes(commit("ann", [`activity/${newId()}`, { ...base, ...fields }]), what);
  await yes(commit("pat", [`activity/${newId()}`, { ...base, uid: "pat", visibility: "followers", type: "joined" }]), "for followers");
  await commit("owner", ["profiles/zoe", newProfile(false)]);
  await yes(commit("zoe", [`activity/${newId()}`, { ...base, uid: "zoe", type: "joined" }]), "before picking a username");
});

test("writing and rewording a review", async () => {
  await join("ann", "annlee");
  const review = (id, extra) => ({ uid: "ann", displayName: "Ann Lee", photoURL: PHOTO, timestamp: NOW, type: "review", movie: { id, title: "Heat", poster: "/heat.jpg" },
    rank: 3, count: null, isTV: false, visibility: "public", text: "Still the best bank job.", spoilers: false, ...extra });
  await yes(commit("ann", ["activity/ann_review_m949", review(949)]));
  await yes(commit("ann", ["activity/ann_review_t1396", review(1396, { isTV: true, rank: null, photoURL: null })]), "a show, unranked");
  await yes(commit("ann", ["activity/ann_review_mcustom_1765000000000", review("custom_1765000000000", { movie: { id: "custom_1765000000000", title: "Home video", poster: null } })]), "a title of your own");
  await yes(commit("ann", ["activity/ann_review_m949", { text: "Better now.", spoilers: true, rank: 2, editedAt: NOW, displayName: "Ann", photoURL: null }, "merge"]), "rewording");
  await yes(commit("ann", ["activity/ann_review_m949", { rank: 5 }, "merge"]), "moving its rank");
});

test("deleting an account", async () => {
  const gone = uid => [[`deleted/${uid}`, { at: NOW }], [`profiles/${uid}`], [`users/${uid}`], [`notify/${uid}`]];
  await join("ann", "annlee");
  await yes(commit("ann", ...gone("ann"), ["usernames/annlee"]));
  assert.equal(await status("owner", "usernames/annlee"), 404);
  await commit("owner", ["profiles/bob", newProfile(false)]);
  await yes(commit("bob", ...gone("bob")), "without a username");
});

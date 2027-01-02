import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { USERNAME, cardFields, chunks, cleanUsername, displayNameProblem, followBack, friendsOfFriends, hasBlockedWord, matchesSearch, nameKeys, safePhoto, searchKey, shownToOthers, similarFollows, similarTaste, suggestUsernames, usernameProblem, newcomers, nowPrivate } from "../src/core/people.mjs";

test("usernames", () => {
  for (const ok of ["axel", "a_b", "movie_fan_99", "x".repeat(20), "scunthorpe_fan", "matsushita"]) assert.equal(usernameProblem(ok), null, ok);
  for (const bad of ["", "ab", "x".repeat(21), "Axel", "a b", "a-b", "é_é", "admin", "movi", "f_u_c_k", "sh1t_fan"]) assert.ok(usernameProblem(bad), bad);
});

test("ordinary names aren't caught by the word filter", () => {
  for (const name of ["Cassandra", "Dickens", "Hancock", "Essex", "Sussex Bass", "Matsushita", "Takeshita", "Raquel", "Axel Hufford", "Niger River", "Assassin", "Analise", "Mishima", "Ignazio", "Scunthorpe", "Nazir"]) {
    assert.equal(hasBlockedWord(name), false, name);
  }
});

test("the words themselves are, however they're spelled", () => {
  for (const name of ["shit", "Sh1t fan", "s_h_i_t", "F.U.C.K", "nazi", "Nazis Rule", "xx_fuck_xx", "FÜCK"]) assert.equal(hasBlockedWord(name), true, name);
});

test("typing is turned into a username", () => {
  assert.equal(cleanUsername("@Zoë O'Brien-Smith"), "zoe_obrien_smith");
  assert.equal(cleanUsername("  A.B  "), "_a_b_");
  assert.equal(cleanUsername("日本"), "");
});

test("suggestions are always usable and never taken", () => {
  for (const name of ["Axel Hufford", "Zoë", "X", "日本語", "admin", "", "A Very Long Name That Goes On And On", "Bo", "fuck you"]) {
    const taken = new Set(["axelhufford", "zoe", "moviefan2"]);
    const got = suggestUsernames(name, taken);
    assert.equal(got.length, 3, name);
    assert.equal(new Set(got).size, 3);
    got.forEach(u => { assert.match(u, USERNAME); assert.equal(usernameProblem(u), null, u); assert.ok(!taken.has(u)); });
  }
  assert.equal(suggestUsernames("Axel Hufford")[0], "axelhufford");
});

test("display names", () => {
  assert.equal(displayNameProblem("Ann"), null);
  for (const bad of ["", "   ", "x".repeat(51), "FUCK"]) assert.ok(displayNameProblem(bad));
});

test("a private card carries no titles", () => {
  const library = { movies: [{ id: 5 }, { id: "custom_1" }, { id: 6 }], tvShows: [{ id: 5 }] };
  assert.deepEqual(cardFields(library, false), { isPrivate: false, movieCount: 3, tvShowCount: 1, top: ["m5", "m6", "t5"] });
  assert.deepEqual(cardFields(library, true).top, []);
  const big = { movies: Array.from({ length: 500 }, (_, i) => ({ id: i })), tvShows: Array.from({ length: 500 }, (_, i) => ({ id: i })) };
  assert.equal(cardFields(big, false).top.length, 80);
});

test("friends of friends: most mutual first, never me, people I follow, or people I blocked", () => {
  const c = [["a", "x"], ["b", "x"], ["a", "y"], ["a", "me"], ["a", "b"], ["b", "z"]].map(([follower, followee]) => ({ follower, followee }));
  assert.deepEqual(friendsOfFriends(c, "me", new Set(["a", "b"]), new Set(["z"])), [{ uid: "x", via: ["a", "b"] }, { uid: "y", via: ["a"] }]);
});

test("similar taste ranks by shared favourites and skips private accounts", () => {
  const cards = [
    { uid: "close", top: ["m1", "m2", "m3"] }, { uid: "far", top: ["m9", "m3"] }, { uid: "none", top: ["m8"] },
    { uid: "hid", isPrivate: true, top: ["m1", "m2", "m3"] }, { uid: "me", top: ["m1"] }, { uid: "friend", top: ["m1"] },
  ];
  assert.deepEqual(similarTaste(["m1", "m2", "m3"], cards, "me", new Set(["friend"])).map(s => [s.uid, s.shared]), [["close", 3], ["far", 1]]);
});

test("chunks", () => {
  assert.deepEqual(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunks([], 2), []);
});

test("cards match the fixtures the iPhone app is held to", () => {
  for (const c of JSON.parse(readFileSync(new URL("../shared/fixtures/cards.json", import.meta.url)))) assert.deepEqual(cardFields(c, c.isPrivate), c.expected);
});

test("names match the fixtures the iPhone app is held to", () => {
  for (const c of JSON.parse(readFileSync(new URL("../shared/fixtures/people.json", import.meta.url)))) {
    assert.equal(cleanUsername(c.text), c.clean);
    assert.equal(hasBlockedWord(c.text), c.blocked);
    assert.equal(usernameProblem(c.text), c.username);
    assert.equal(displayNameProblem(c.text), c.displayName);
    assert.deepEqual(suggestUsernames(c.text), c.suggestions);
    assert.deepEqual(nameKeys(c.text, c.clean), c.keys);
    assert.equal(searchKey(c.text), c.key);
    for (const [q, yes] of Object.entries(c.matches)) assert.equal(matchesSearch(q, { displayName: c.text, username: c.clean }), yes, `${q} in ${c.text}`);
  }
});

test("a search finds a card by any word of the name", () => {
  const card = { displayName: "Axel Hufford", username: "ahuff" };
  for (const q of ["axel", "Hufford", "huff", "AX hu", "ahu", "@ahuff"]) assert.ok(matchesSearch(q, card), q);
  for (const q of ["xel", "hufforde", "axel bob"]) assert.ok(!matchesSearch(q, card), q);
  // Every key a search can ask for is stored.
  for (const q of ["huff", "Hufford", "axel h"]) assert.ok(nameKeys(card.displayName, card.username).includes(searchKey(q)), q);
  assert.equal(searchKey("a b"), null);
});

test("follow back lists followers I don't follow, newest first", () => {
  const followers = new Map([["a", 1], ["b", 3], ["c", 2], ["me", 4]]);
  assert.deepEqual(followBack(followers, "me", new Set(["c"]), new Set()), ["b", "a"]);
  assert.deepEqual(followBack(followers, "me", new Set(), new Set(["b"])), ["c", "a"]);
});

test("new on Movirank: public, from the last 30 days, newest first", () => {
  const now = 100 * 86_400_000, day = n => now - n * 86_400_000;
  const cards = [{ uid: "old", joined: day(31) }, { uid: "a", joined: day(2) }, { uid: "b", joined: day(1) }, { uid: "shy", isPrivate: true, joined: day(1) },
    { uid: "me", joined: day(0) }, { uid: "known", joined: day(0) }, { uid: "undated" }, { uid: "to come", joined: day(-1) }];
  assert.deepEqual(newcomers(cards, "me", new Set(["known"]), new Set(), now), ["b", "a"]);
});

test("similar follows needs two people in common", () => {
  const follows = [["x", "nora"], ["x", "theo"], ["y", "nora"], ["me", "nora"], ["z", "nora"], ["z", "theo"], ["z", "ann"]].map(([follower, followee]) => ({ follower, followee }));
  assert.deepEqual(similarFollows(follows, "me", new Set(["nora", "theo", "ann"])), [{ uid: "z", via: ["nora", "theo", "ann"] }, { uid: "x", via: ["nora", "theo"] }]);
  assert.deepEqual(similarFollows(follows, "me", new Set(["x"])).map(s => s.uid), ["z"]);
});

test("ties between suggestions go by id, capitals first, as in the app", () => {
  const follows = ["b", "B", "a", "Z"].map(followee => ({ follower: "x", followee }));
  assert.deepEqual(friendsOfFriends(follows, "me", new Set(["x"])).map(s => s.uid), ["B", "Z", "a", "b"]);
});

test("a typed-in title with a blocked word is hidden from others, and only Google's photos open", () => {
  assert.deepEqual(shownToOthers({ id: "custom_1", title: "Sh1t show", year: "2020", genre: "Drama", poster: "/p", rating: 5 }),
    { id: "custom_1", title: "Hidden title", year: "", genre: "", poster: null, rating: null });
  const real = { id: 500, title: "Shit Year" };
  assert.equal(shownToOthers(real), real, "TMDB's titles are its own");
  assert.equal(shownToOthers(null), null);
  assert.equal(safePhoto("https://lh3.googleusercontent.com/a/x=s96-c"), "https://lh3.googleusercontent.com/a/x=s96-c");
  assert.equal(safePhoto("https://example.com/a.jpg"), null);
  for (const c of JSON.parse(readFileSync(new URL("../shared/fixtures/others.json", import.meta.url)))) {
    if ("title" in c) assert.deepEqual(shownToOthers(c.title), c.shown);
    else assert.equal(safePhoto(c.photo) !== null, c.opens, c.photo);
  }
});

test("suggestions match the fixtures the iPhone app is held to", () => {
  for (const c of JSON.parse(readFileSync(new URL("../shared/fixtures/suggestions.json", import.meta.url)))) {
    assert.deepEqual(friendsOfFriends(c.connections, c.me, new Set(c.following), new Set(c.hidden)), c.friends);
    assert.deepEqual(similarTaste(c.mine, c.cards, c.me, new Set(c.following), new Set(c.hidden)).map(({ uid, shared }) => ({ uid, shared })), c.taste);
    assert.deepEqual(followBack(c.followers, c.me, new Set(c.following), new Set(c.hidden)), c.back);
    assert.deepEqual(similarFollows(c.theirFollowers, c.me, new Set(c.following), new Set(c.hidden)), c.alike);
    assert.deepEqual(newcomers(c.joined, c.me, new Set(c.following), new Set(c.hidden), c.now), c.fresh);
  }
});

test("going private says who can still see the lists", () => {
  assert.equal(nowPrivate(0), "Your account is private.");
  assert.equal(nowPrivate(1), "Your account is private. Your 1 current follower can still see your lists.");
  assert.equal(nowPrivate(12), "Your account is private. Your 12 current followers can still see your lists.");
});

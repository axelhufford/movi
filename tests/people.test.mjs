import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { USERNAME, cardFields, chunks, cleanUsername, displayNameProblem, friendsOfFriends, hasBlockedWord, similarTaste, suggestUsernames, usernameProblem } from "../src/core/people.mjs";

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
  }
});

test("suggestions match the fixtures the iPhone app is held to", () => {
  for (const c of JSON.parse(readFileSync(new URL("../shared/fixtures/suggestions.json", import.meta.url)))) {
    assert.deepEqual(friendsOfFriends(c.connections, c.me, new Set(c.following), new Set(c.hidden)), c.friends);
    assert.deepEqual(similarTaste(c.mine, c.cards, c.me, new Set(c.following), new Set(c.hidden)).map(({ uid, shared }) => ({ uid, shared })), c.taste);
  }
});

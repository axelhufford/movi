import test from "node:test";
import assert from "node:assert/strict";
import { firstLetter, listForOthers, readablePost, suggestionNote, titleForOthers } from "../src/others.mjs";
import { safePhoto, shownToOthers } from "../src/core/people.mjs";

test("a letter stands in for a photo, whole", () => {
  assert.equal(firstLetter("Ann"), "A");
  assert.equal(firstLetter("  ann"), "a");
  assert.equal(firstLetter("👩‍🚀 Ann"), "👩‍🚀");
  assert.equal(firstLetter("Zoë".slice(2) + "x"), "ë");
  for (const nothing of ["", "  ", null, undefined]) assert.equal(firstLetter(nothing), "?");
});

test("only photos from Google accounts are opened", () => {
  const fine = "https://lh3.googleusercontent.com/a/abc=s96-c";
  assert.equal(safePhoto(fine), fine);
  for (const bad of ["http://lh3.googleusercontent.com/a", "https://googleusercontent.com.evil.example/a", "https://evilgoogleusercontent.com/a", "https://example.com/a.png", "javascript:alert(1)", "", null, undefined, {}]) {
    assert.equal(safePhoto(bad), null);
  }
});

test("typed-in titles are filtered for other people; TMDB's aren't", () => {
  assert.equal(shownToOthers("Sh1t show"), "Hidden title");
  assert.equal(shownToOthers("Our wedding video"), "Our wedding video");
  assert.deepEqual(titleForOthers({ id: "custom_1", title: "Sh1t show", year: "2020", poster: "/p" }), { id: "custom_1", title: "Hidden title", year: "", genre: "", poster: null });
  const real = { id: 500, title: "Shit Year" };
  assert.equal(titleForOthers(real), real);
  assert.deepEqual(listForOthers([real, null, { id: 1 }, { id: 2, title: {} }]), [real]);
  assert.deepEqual(listForOthers(undefined), []);
});

test("a post that isn't what a post holds is left out", () => {
  const movie = { id: 1, title: "Heat", poster: null };
  const ranked = { uid: "ann", type: "ranked", displayName: "Ann", movie, rank: 3 };
  assert.equal(readablePost(ranked, "ben").movie, movie);
  assert.ok(readablePost({ uid: "ann", type: "joined" }, "ben"));
  assert.ok(readablePost({ uid: "ann", type: "review", movie, text: "Good", rank: null }, "ben"));
  for (const odd of [null, { type: "joined" }, { ...ranked, displayName: {} }, { ...ranked, movie: { id: 1, title: { a: 1 } } }, { ...ranked, movie: null }, { ...ranked, rank: "3" },
    { ...ranked, rank: null }, { uid: "ann", type: "milestone" }, { uid: "ann", type: "review", movie, text: ["x"] }, { uid: "ann", type: "review", movie, text: "" }]) {
    assert.equal(readablePost(odd, "ben"), null);
  }
  const rude = { ...ranked, movie: { id: "custom_1", title: "Sh1t show", poster: null } };
  assert.equal(readablePost(rude, "ben").movie.title, "Hidden title");
  assert.equal(readablePost(rude, "ann").movie.title, "Sh1t show");
});

test("why someone is suggested, however many names loaded", () => {
  const note = (kind, ...names) => suggestionNote({ kind, names });
  assert.equal(note("friends"), "");
  assert.equal(note("friends", "Ann"), "Followed by Ann");
  assert.equal(note("friends", "Ben", "Ann"), "Followed by Ann and Ben");
  assert.equal(note("friends", "Cy", "Ben", "Ann"), "Followed by Ann and 2 others");
  assert.equal(note("alike"), "");
  assert.equal(note("alike", "Ann"), "Follows Ann");
  assert.equal(note("alike", "Ben", "Ann"), "Follows Ann and Ben too");
  assert.equal(note("alike", "Cy", "Ben", "Ann"), "Follows Ann and 2 others you follow");
  assert.equal(suggestionNote({ kind: "taste", shared: 1 }), "1 shared favorite");
  const now = new Date(2026, 11, 20, 9).getTime();
  assert.equal(suggestionNote({ kind: "fresh", joined: new Date(2026, 11, 19, 23).getTime() }, now), "Joined yesterday");
});

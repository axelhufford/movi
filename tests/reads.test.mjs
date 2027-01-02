// What the website reads about other people and my own posts: no more than it needs, and
// never at the cost of showing something old after a change.
import test from "node:test";
import assert from "node:assert/strict";
import { createSocial } from "../src/social.mjs";
import { at, gate, memory } from "./memory.mjs";

const quiet = async work => { const was = console.error; console.error = () => {}; try { return await work(); } finally { console.error = was; } };
const isUsers = a => a.path === "users";
const post = (uid, ms, isPrivate) => ({ uid, type: "joined", visibility: isPrivate ? "followers" : "public", timestamp: at(ms) });

// ─── The Feed ───────────────────────────────────────────────

// Every post I may see from these people, newest first: what the Feed must show.
const newest = (docs, uids, limit) => [...docs].filter(([path, p]) => path.startsWith("activity/") && uids.includes(p.uid))
  .sort(([, a], [, b]) => b.timestamp.ms - a.timestamp.ms).slice(0, limit).map(([path]) => path.split("/")[1]);

test("the Feed is the same however much of private people's posts is read", async () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let read = 0, held = 0;
  for (let round = 0; round < 30; round++) {
    const docs = {}, uids = Array.from({ length: 3 + Math.floor(random() * 50) }, (_, i) => "p" + i);
    let ms = 1000;
    uids.forEach(uid => {
      const isPrivate = random() < 0.3;
      docs["users/" + uid] = { isPrivate };
      for (let n = Math.floor(random() * 40); n > 0; n--) docs[`activity/${uid}n${n}`] = post(uid, 0, isPrivate);
    });
    // Each at its own moment, in no order.
    Object.keys(docs).filter(k => k.startsWith("activity/")).map(k => [random(), k]).sort(([a], [b]) => a - b).forEach(([, k]) => { docs[k].timestamp = at(ms++); });
    const w = memory(docs), social = createSocial(w);
    const shown = (await social.feed(uids, 30, "p0")).map(p => p._id);
    assert.deepEqual(shown, newest(w.docs, uids, 30));
    held += [...w.docs.keys()].filter(k => k.startsWith("activity/")).length;
    read += w.reads(a => a.path === "activity" && !a.filters.visibility);
  }
  assert.ok(read > 0 && read < held / 10, `${read} private posts read`);
});

test("a private post from the same moment as the last public one isn't lost", async () => {
  const w = memory({ "users/ann": { isPrivate: false }, "users/ben": { isPrivate: true }, "activity/a1": post("ann", 5), "activity/a2": post("ann", 4), "activity/b1": post("ben", 5), "activity/b2": post("ben", 3) });
  assert.deepEqual((await createSocial(w).feed(["ann", "ben"], 2, "me")).map(p => p._id).sort(), ["a1", "b1"]);
});

test("a private post just newer than the last public one that fits still shows", async () => {
  const w = memory({ "users/ann": { isPrivate: false }, "users/ben": { isPrivate: true }, "activity/a1": post("ann", 9), "activity/a2": post("ann", 5), "activity/b1": post("ben", 6, true), "activity/b2": post("ben", 4, true) });
  assert.deepEqual((await createSocial(w).feed(["ann", "ben"], 2, "me")).map(p => p._id), ["a1", "b1"]);
  assert.equal(w.reads(a => a.path === "activity" && !a.filters.visibility), 1);
});

test("a private person's posts all show when public ones are few, or couldn't load", () => quiet(async () => {
  const w = memory({ "users/ann": { isPrivate: false }, "users/ben": { isPrivate: true }, "activity/a1": post("ann", 9), "activity/b1": post("ben", 2, true), "activity/b2": post("ben", 1, true) });
  const social = createSocial(w);
  assert.deepEqual((await social.feed(["ann", "ben"], 5, "me")).map(p => p._id), ["a1", "b1", "b2"]);
  w.before = ({ filters }) => { if (filters.visibility) throw new Error("refused"); };
  assert.deepEqual((await social.feed(["ann", "ben"], 1, "me")).map(p => p._id), ["b1"]);
}));

test("my own post shows at once, though my account is private", async () => {
  const docs = { "users/me": { isPrivate: true }, "users/ann": { isPrivate: false } };
  for (let i = 0; i < 5; i++) docs["activity/a" + i] = post("ann", 10 + i);
  const w = memory(docs), social = createSocial(w);
  await social.feed(["ann", "me"], 3, "me");
  w.docs.set("activity/mine", post("me", 99, true));
  assert.equal((await social.feed(["ann", "me"], 3, "me"))[0]._id, "mine");
});

// ─── Cards ──────────────────────────────────────────────────

test("a card being asked for isn't asked for twice, unless it has to be fresh", async () => {
  const w = memory({ "users/ann": { username: "ann" }, "users/ben": { username: "ben" } }), social = createSocial(w);
  const [one, two] = await Promise.all([social.getCards(["ann", "gone"]), social.getCards(["ben", "ann", "gone"])]);
  assert.deepEqual([...one.keys()], ["ann"]);
  assert.deepEqual([...two.keys()], ["ben", "ann"]);
  assert.deepEqual(w.asked.map(a => a.filters.id), [["ann", "gone"], ["ben"]]);
  await Promise.all([social.getCards(["ann"], { fresh: true }), social.getCards(["ann"], { fresh: true })]);
  assert.equal(w.asked.length, 4);
});

test("a card that couldn't load fails everyone waiting, and is asked for again", async () => {
  const w = memory({ "users/ann": { username: "ann" } }), social = createSocial(w);
  w.before = () => { throw Object.assign(new Error("offline"), { code: "unavailable" }); };
  const both = await Promise.allSettled([social.getCards(["ann"]), social.getCards(["ann"])]);
  assert.deepEqual(both.map(r => r.status), ["rejected", "rejected"]);
  w.before = null;
  assert.equal((await social.getCards(["ann"])).get("ann").username, "ann");
});

test("a card changed while it's being read is read again, and the old one isn't kept", async () => {
  const user = { uid: "me", displayName: "Me" };
  const card = { username: "old", displayName: "Me", photoURL: null, isPrivate: false, movieCount: 0, tvShowCount: 0, top: [], nameKeys: [] };
  const changes = {
    "a new username": social => social.claimUsername(user, "new_name", { displayName: "Me" }),
    "a new name": social => social.setDisplayName("me", "Other", "old"),
    "new counts": social => social.refreshCard({ uid: "me", ...card }, { movies: [{ id: 1 }] }, true),
    "a save": async (social, w) => { const next = { ...w.docs.get("users/me"), isPrivate: true }; w.docs.set("users/me", next); social.cardSaved({ uid: "me", ...next }); },
  };
  for (const [what, change] of Object.entries(changes)) {
    const w = memory({ "users/me": card, "usernames/old": { uid: "me" }, "profiles/me": { movies: [], tvShows: [], isPrivate: false } }), social = createSocial(w);
    const slow = gate();
    let first = true;
    w.before = ({ path }) => { if (path === "users" && first) { first = false; return slow.opened; } };
    const early = social.getCards(["me"]);
    await change(social, w);
    slow.open();
    await early;
    const now = (await social.getCards(["me"])).get("me");
    assert.deepEqual(now, { uid: "me", ...w.docs.get("users/me") }, what);
  }
});

test("a card just saved is known without reading it, and told to whoever listens", async () => {
  const w = memory({ "users/me": { username: "me", isPrivate: false } }), social = createSocial(w);
  const heard = [], stop = social.onCard(c => heard.push(c.isPrivate));
  await social.getCards(["me"]);
  social.cardSaved({ uid: "me", username: "me", isPrivate: true });
  assert.equal((await social.getCards(["me"])).get("me").isPrivate, true);
  stop();
  social.cardSaved({ uid: "me", username: "me", isPrivate: false });
  assert.deepEqual(heard, [true]);
  assert.equal(w.asked.length, 1);
});

// ─── The ranks on my reviews ────────────────────────────────

const movies = (...ids) => ({ movies: ids.map(id => ({ id })), tvShows: [] });
const review = (id, rank, ms) => ({ uid: "me", type: "review", movie: { id, title: "T" + id }, isTV: false, rank, timestamp: at(ms), visibility: "public", text: "Good." });
const reviewed = (...pairs) => memory(Object.fromEntries(pairs.map(([id, rank], i) => [`activity/me_review_m${id}`, review(id, rank, i + 1)])));
const ranks = w => Object.fromEntries([...w.docs].filter(([, p]) => p.type === "review").map(([, p]) => [p.movie.id, p.rank]));
const identity = { displayName: "Me" };
const write = (social, id, rank) => social.saveReview("me", { movie: { id, title: "T" + id }, isTV: false, rank, text: "Good.", spoilers: false, isPrivate: false, identity });

test("reviews are read once, not again for every title ranked", async () => {
  const w = reviewed(...Array.from({ length: 25 }, (_, i) => [i + 1, i + 1])), social = createSocial(w);
  const ids = Array.from({ length: 25 }, (_, i) => i + 1);
  assert.equal(await social.moveReviewRanks("me", movies(...ids)), 0);
  assert.equal(w.reads(), 26);
  assert.equal(await social.moveReviewRanks("me", movies(100, ...ids)), 25);
  assert.equal(await social.moveReviewRanks("me", movies(100, ...ids.toReversed())), 24);
  assert.equal(w.reads(), 2);
  assert.deepEqual(ranks(w), Object.fromEntries(ids.map(id => [id, 27 - id])));
});

test("a review written on another device gets its rank too", async () => {
  const w = reviewed([1, 1]), social = createSocial(w);
  await social.moveReviewRanks("me", movies(1, 2));
  w.docs.set("activity/me_review_m2", review(2, 2, 50));
  await social.moveReviewRanks("me", movies(2, 1));
  assert.deepEqual(ranks(w), { 1: 2, 2: 1 });
  // And one put in the place of another that was deleted.
  w.docs.set("activity/me_review_m1", review(1, 9, 60));
  await social.moveReviewRanks("me", movies(2, 1));
  assert.deepEqual(ranks(w), { 1: 2, 2: 1 });
});

test("more posts from another device than fit in one look: everything is read again", async () => {
  const w = reviewed([1, 1]), social = createSocial(w);
  await social.moveReviewRanks("me", movies(1));
  w.docs.set("activity/me_review_m2", review(2, 9, 50));
  for (let i = 0; i < 30; i++) w.docs.set("activity/x" + i, { uid: "me", type: "ranked", timestamp: at(100 + i) });
  await social.moveReviewRanks("me", movies(1, 2));
  assert.deepEqual(ranks(w), { 1: 1, 2: 2 });
});

test("ranks moved by another device are read again once told of it, or after a while", async t => {
  for (const wait of [false, true]) {
    if (wait) t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const w = reviewed([1, 1], [2, 2]), social = createSocial(w);
    await social.moveReviewRanks("me", movies(1, 2));
    w.docs.set("activity/me_review_m1", review(1, 2, 1));
    if (wait) t.mock.timers.tick(5 * 60 * 1000 + 1); else social.reviewsChanged();
    await social.moveReviewRanks("me", movies(1, 2));
    assert.deepEqual(ranks(w), { 1: 1, 2: 2 });
  }
});

test("a review saved or deleted here during a check isn't lost to the check", async () => {
  const w = reviewed([1, 1]), social = createSocial(w);
  const slow = gate();
  let held = false;
  w.beforeCommit = list => { if (!held && list.some(([, , d]) => d && Object.keys(d).join() === "rank")) { held = true; return slow.opened; } };
  const check = social.moveReviewRanks("me", movies(5, 1));
  await new Promise(r => setTimeout(r, 5));
  assert.ok(held);
  await write(social, 2, 3);
  slow.open();
  await check;
  await social.moveReviewRanks("me", movies(2, 5, 1));
  assert.deepEqual(ranks(w), { 1: 3, 2: 1 });
  await social.deleteReview({ _id: "me_review_m1" });
  await social.moveReviewRanks("me", movies(5, 2, 1));
  assert.deepEqual(ranks(w), { 2: 2 });
});

test("a review reworded here is checked again, even while a check is going on", async () => {
  const had = { _id: "me_review_m1" };
  const reword = social => social.saveReview("me", { movie: { id: 1 }, isTV: false, rank: 3, text: "Better.", spoilers: false, isPrivate: false, identity }, had);
  const w = reviewed([1, 1]), social = createSocial(w);
  await social.moveReviewRanks("me", movies(1));
  await reword(social);
  await social.moveReviewRanks("me", movies(1));
  assert.deepEqual(ranks(w), { 1: 1 });
  const slow = gate();
  w.before = ({ path }) => (path === "activity" ? slow.opened : null);
  const check = social.moveReviewRanks("me", movies(1));
  await new Promise(r => setTimeout(r, 5));
  await reword(social);
  w.before = null;
  slow.open();
  await check;
  await social.moveReviewRanks("me", movies(1));
  assert.deepEqual(ranks(w), { 1: 1 });
});

test("a review deleted on another device doesn't stop the rest", async () => {
  const w = reviewed([1, 1], [2, 2]), social = createSocial(w);
  await social.moveReviewRanks("me", movies(1, 2));
  w.docs.delete("activity/me_review_m1");
  assert.equal(await social.moveReviewRanks("me", movies(3, 1, 2)), 1);
  assert.deepEqual(ranks(w), { 2: 3 });
});

test("lists changed again before the last check is done: the newest order wins", async () => {
  const w = reviewed([1, 1], [2, 2]), social = createSocial(w);
  await social.moveReviewRanks("me", movies(1, 2));
  const slow = gate();
  let held = false;
  w.beforeCommit = () => { if (!held) { held = true; return slow.opened; } };
  const checks = [social.moveReviewRanks("me", movies(2, 1))];
  await new Promise(r => setTimeout(r, 5));
  checks.push(social.moveReviewRanks("me", movies(9, 1, 2)), social.moveReviewRanks("me", movies(1, 2)));
  slow.open();
  await Promise.all(checks);
  assert.deepEqual(ranks(w), { 1: 1, 2: 2 });
});

test("a failed check is an error, and the next one reads afresh", async () => {
  const w = reviewed([1, 1]), social = createSocial(w);
  w.beforeCommit = () => { throw new Error("offline"); };
  await assert.rejects(social.moveReviewRanks("me", movies(5, 1)));
  w.beforeCommit = null;
  assert.equal(await social.moveReviewRanks("me", movies(5, 1)), 1);
  assert.deepEqual(ranks(w), { 1: 2 });
});

test("one account's reviews are never taken for another's", async () => {
  const w = reviewed([1, 1]), social = createSocial(w);
  await social.moveReviewRanks("me", movies(1));
  assert.equal(await social.moveReviewRanks("you", movies(5, 1)), 0);
  assert.deepEqual(ranks(w), { 1: 1 });
});

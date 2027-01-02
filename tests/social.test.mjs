import test from "node:test";
import assert from "node:assert/strict";
import { createSocial } from "../src/social.mjs";
import { memory } from "./memory.mjs";

// Just enough of Firestore to see what is asked for, and how failures come back.
// answer(path, options) gives the documents, as [[id, data]], or throws.
function fake(answer, { online } = {}) {
  const asked = [], listeners = [], limits = [];
  const docOf = (id, data) => ({ id, exists: data !== undefined, data: () => data });
  const query = path => {
    const q = {
      where: (...w) => query(path + `?${[].concat(w).map(String)}`), orderBy: () => q, limit: n => { limits.push(n); return q; },
      get: async options => { asked.push(options); return { docs: answer(path).map(([id, data]) => docOf(id, data)) }; },
      onSnapshot: (options, next) => { listeners.push({ path, options, next }); return () => {}; },
      doc: (id = "new") => ({
        id, get: async options => { asked.push(options); const found = answer(path + "/" + id)[0]; return docOf(id, found && found[1]); },
        collection: name => query(`${path}/${id}/${name}`),
      }),
    };
    return q;
  };
  const db = { collection: query, collectionGroup: query, runTransaction: async work => {
    if (!online) throw Object.assign(new Error("offline"), { code: "unavailable" });
    await work({ set() {}, update() {}, delete() {} });
  } };
  const firebase = { firestore: { FieldValue: { serverTimestamp: () => "now" }, FieldPath: { documentId: () => "id" } } };
  return { social: createSocial({ db, firebase }), asked, listeners, limits };
}
const failing = code => () => { throw Object.assign(new Error(code), { code }); };
const quiet = async work => { const was = console.error; console.error = () => {}; try { return await work(); } finally { console.error = was; } };

test("nothing shown comes from the local copy, which is empty offline", async () => {
  const { social, asked } = fake(() => []);
  const connections = { following: new Map([["ben", 1]]), requested: new Map(), followers: new Map(), requests: new Map(), blocked: new Set() };
  await social.getCards(["ann"]);
  await social.usernameFree("ann", "x");
  await social.uidFor("ann");
  await social.people("ann", "followee");
  await social.feed(["ann"], 30, "ann");
  await social.likes(["p"]);
  await social.likesOnMine("ann");
  await social.reviewsOf(1, false, "ann", ["ben"]);
  await social.diary("ann", "ann");
  await social.watchesOfTitle("ann", 1, false);
  await social.search("ann");
  await social.suggestFriends("ann", connections);
  await social.suggestAlike("ann", connections);
  await social.suggestNew("ann", connections);
  await social.visibleProfiles(["ann"]);
  assert.ok(asked.length > 15);
  assert.ok(asked.every(options => options && options.source === "server"));
});

test("a failed load is a failure, not an empty list", () => quiet(async () => {
  const { social } = fake(failing("unavailable"));
  for (const load of [() => social.getCards(["ann"]), () => social.feed(["ann"], 30, "ann"), () => social.reviewsOf(1, false, "ann"), () => social.diary("ann", "ann"),
    () => social.watchesOfTitle("ann", 1, false), () => social.visibleProfiles(["ann"]), () => social.people("ann", "followee"), () => social.likesOnMine("ann"), () => social.search("ann")]) {
    await assert.rejects(load, { code: "unavailable" });
  }
  assert.equal((await social.likes(["p"])).size, 0);
}));

test("someone who may not be seen is left out, rather than failing the rest", async () => {
  const { social } = fake(failing("permission-denied"));
  assert.deepEqual(await social.visibleProfiles(["ann"]), []);
  assert.equal(await social.people("ann", "followee"), null);
});

test("a change made offline fails, instead of waiting", async () => {
  const { social } = fake(() => []);
  await assert.rejects(social.unfollow("ann", "ben"), { code: "unavailable" });
  await assert.rejects(social.like("ann", { _id: "p", uid: "ben" }), { code: "unavailable" });
  await assert.rejects(social.logWatch("ann", { movie: { id: 1, title: "Heat" }, isTV: false, day: "2026-12-01", rewatch: false }), { code: "unavailable" });
});

test("whatever shows my diary hears of a change once it's saved, and not of one that failed", async () => {
  const before = [{ _id: "a", titleId: 2, isTV: false, day: "2026-12-02", at: 1 }];
  const heat = { movie: { id: 1, title: "Heat", year: 1995, genre: "Crime" }, isTV: false, day: "2026-12-03", rewatch: true };
  const { social } = fake(() => [], { online: true });
  let mine = before;
  const stop = social.onDiary(change => { mine = change(mine); });
  await social.logWatch("ann", heat);
  assert.deepEqual(mine.map(e => [e._id, e.title, e.year, e.day, e.rewatch]), [["new", "Heat", "1995", "2026-12-03", true], ["a", undefined, undefined, "2026-12-02", undefined]]);
  await social.changeWatch("ann", "new", { day: "2026-12-01", rewatch: false });
  assert.deepEqual(mine.map(e => [e._id, e.rewatch]), [["a", undefined], ["new", false]]);
  await social.deleteWatch("ann", "a");
  assert.deepEqual(mine.map(e => e._id), ["new"]);
  stop();
  await social.deleteWatch("ann", "new");
  assert.equal(mine.length, 1);

  const offline = fake(() => []).social;
  offline.onDiary(() => assert.fail("told of a change that wasn't saved"));
  for (const change of [offline.logWatch("ann", heat), offline.changeWatch("ann", "a", heat), offline.deleteWatch("ann", "a")]) await assert.rejects(change, { code: "unavailable" });
});

test("my own diary goes as far back as in the app, and someone else's half that", async () => {
  const { social, limits } = fake(() => []);
  await social.diary("ann", "ann");
  await social.diary("ben", "ann");
  await social.diary("ben", null);
  assert.deepEqual(limits, [1000, 500, 500]);
});

test("connections wait for the server, and an empty local copy says nothing", () => {
  const { social, listeners } = fake(() => []);
  const told = [];
  social.watchConnections("ann", c => told.push(c), () => {});
  const snap = (docs, fromCache, changes = docs) => ({ docs: docs.map(d => ({ data: () => d })), metadata: { fromCache }, docChanges: () => changes });
  listeners.forEach(l => l.next(snap([], true)));
  assert.equal(told.length, 0);
  const follow = { follower: "ann", followee: "ben", status: "active", createdAt: null };
  listeners[0].next(snap([follow], false));
  listeners[1].next(snap([], false));
  assert.equal(told.at(-1).ready, false);
  listeners[2].next(snap([], false));
  assert.equal(told.at(-1).ready, true);
  assert.ok(told.at(-1).following.has("ben"));
  // Losing the connection later changes nothing.
  const before = told.length;
  listeners[0].next(snap([follow], true, []));
  assert.equal(told.length, before);
});

test("an admin gets titles as stored; everyone else gets them filtered", async () => {
  const movies = [{ id: "custom_1", title: "Sh1t show" }, { id: 2, title: "Heat" }];
  const { social } = fake(() => [["ann", { movies, tvShows: [] }]]);
  assert.deepEqual((await social.visibleProfiles(["ann"]))[0].movies.map(m => m.title), ["Hidden title", "Heat"]);
  assert.deepEqual((await social.visibleProfiles(["ann"], { raw: true }))[0].movies, movies);
});

// Syncing has made a public profile by the time anyone is asked.
test("choosing who can see the account is part of the save that makes it", async () => {
  const user = { uid: "me", displayName: "Me" };
  const start = isPrivate => ({
    "profiles/me": { movies: [{ id: 949, title: "Heat" }], tvShows: [], isPrivate, rev: 4 },
    "activity/mine": { uid: "me", type: "joined", visibility: isPrivate ? "followers" : "public" }, "activity/other": { uid: "ann", type: "joined", visibility: "public" },
  });
  const claim = async (before, choice) => {
    const w = memory(start(before));
    let saves = 0;
    w.beforeCommit = () => { saves++; };
    await createSocial(w).claimUsername(user, "me_too", { displayName: "Me", library: {}, isPrivate: before, choice });
    assert.equal(saves, 1);
    const at = path => w.docs.get(path);
    assert.equal(at("users/me").isPrivate, at("profiles/me").isPrivate, "card and profile agree");
    assert.deepEqual(at("profiles/me").movies, [{ id: 949, title: "Heat" }]);
    assert.equal(at("activity/other").visibility, "public");
    return [at("profiles/me").isPrivate, at("profiles/me").rev, at("users/me").top, at("activity/mine").visibility];
  };
  assert.deepEqual(await claim(false, true), [true, 5, [], "followers"]);
  assert.deepEqual(await claim(false, false), [false, 4, ["m949"], "public"]);
  assert.deepEqual(await claim(true, false), [false, 5, ["m949"], "followers"]);
  assert.deepEqual(await claim(true, null), [true, 4, [], "followers"], "not asked: as it was");
  assert.deepEqual(await claim(false, null), [false, 4, ["m949"], "public"]);
});

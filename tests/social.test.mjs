import test from "node:test";
import assert from "node:assert/strict";
import { createSocial } from "../src/social.mjs";

// Just enough of Firestore to see what is asked for, and how failures come back.
// answer(path, options) gives the documents, as [[id, data]], or throws.
function fake(answer) {
  const asked = [], listeners = [];
  const docOf = (id, data) => ({ id, exists: data !== undefined, data: () => data });
  const query = path => {
    const q = {
      where: (...w) => query(path + `?${[].concat(w).map(String)}`), orderBy: () => q, limit: () => q,
      get: async options => { asked.push(options); return { docs: answer(path).map(([id, data]) => docOf(id, data)) }; },
      onSnapshot: (options, next) => { listeners.push({ path, options, next }); return () => {}; },
      doc: (id = "new") => ({
        id, get: async options => { asked.push(options); const found = answer(path + "/" + id)[0]; return docOf(id, found && found[1]); },
        collection: name => query(`${path}/${id}/${name}`),
      }),
    };
    return q;
  };
  const db = { collection: query, collectionGroup: query, runTransaction: async () => { throw Object.assign(new Error("offline"), { code: "unavailable" }); } };
  const firebase = { firestore: { FieldValue: { serverTimestamp: () => "now" }, FieldPath: { documentId: () => "id" } } };
  return { social: createSocial({ db, firebase }), asked, listeners };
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

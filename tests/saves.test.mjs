// What a save sends: only the lists that changed, and the card once.
import test from "node:test";
import assert from "node:assert/strict";
import { createCloud } from "../src/cloud.mjs";
import { LISTS, createSync, emptyLibrary, storedTitle } from "../src/core/sync.mjs";
import { memory } from "./memory.mjs";

const title = id => storedTitle({ id, title: "T" + id, year: "2000", genre: "Drama", rating: 7 });
const titles = (...ids) => ids.map(title);
const refused = () => Object.assign(new Error("permission-denied"), { code: "permission-denied" });

function world({ profile, card = { username: "ann", displayName: "Ann", createdAt: 5 } } = {}) {
  const w = memory({ ...(profile ? { "profiles/ann": { displayName: "Ann", isPrivate: false, rev: 1, removed: {}, movies: [], tvShows: [], watchlist: [], tvWatchlist: [], ...profile } } : {}), ...(card ? { "users/ann": card } : {}) });
  const sent = [], cards = [], elsewhere = [];
  w.beforeCommit = list => { sent.push(Object.fromEntries(list.map(([, path, data]) => [path.split("/")[0], data]))); if (w.refuse) w.refuse(list); };
  const cloud = createCloud({ db: w.db, firebase: w.firebase, identity: () => ({ displayName: "Ann", photoURL: null }), documents: "", token: async () => "",
    hasCard: () => !!card, onCard: c => cards.push(c), onElsewhere: uid => elsewhere.push(uid) });
  return { w, cloud, sent, cards, elsewhere, profile: () => w.docs.get("profiles/ann") };
}
const fieldsOf = (library, rev) => ({ isPrivate: !!library.isPrivate, rev, removed: {}, ...Object.fromEntries(LISTS.map(n => [n, library[n] || []])), movieCount: (library.movies || []).length });
const listsIn = data => LISTS.filter(n => n in data);

test("a list the account already holds isn't sent again", async () => {
  const { w, cloud, sent, profile } = world({ profile: { movies: titles(1, 2), tvShows: titles(3), watchlist: titles(4) } });
  await cloud.transact("ann", () => fieldsOf({ movies: titles(1, 2), tvShows: titles(5, 3), watchlist: titles(4) }, 2));
  assert.deepEqual(listsIn(sent[0].profiles), ["tvShows"]);
  assert.deepEqual(LISTS.map(n => profile()[n].map(m => m.id)), [[1, 2], [5, 3], [4], []]);
  // The card still counts and lists everything.
  assert.deepEqual([w.docs.get("users/ann").movieCount, w.docs.get("users/ann").tvShowCount, w.docs.get("users/ann").top], [2, 2, ["m1", "m2", "t5", "t3"]]);
});

test("any difference in a list is sent: order, a title gone, a rating filled in", async () => {
  for (const [was, now] of [[titles(1, 2), titles(2, 1)], [titles(1, 2), titles(1)], [titles(1), []], [[{ ...title(1), rating: null }], titles(1)], [undefined, titles(1)], ["odd", []]]) {
    const { cloud, sent, profile } = world({ profile: { movies: was } });
    await cloud.transact("ann", () => fieldsOf({ movies: now }, 2));
    assert.ok(listsIn(sent[0].profiles).includes("movies"));
    assert.deepEqual(profile().movies, now);
  }
});

test("a new account gets every list", async () => {
  const { cloud, sent } = world({ card: null });
  await cloud.transact("ann", () => fieldsOf({ movies: titles(1) }, 1));
  assert.deepEqual(listsIn(sent[0].profiles), LISTS);
});

test("a list another device changes during a save isn't left as that device had it", async () => {
  const { w, cloud, sent, profile } = world({ profile: { movies: titles(1), tvShows: titles(3) } });
  let first = true;
  w.refuse = () => { if (first) { first = false; w.docs.set("profiles/ann", { ...profile(), movies: titles(9), rev: 2 }); } };
  await cloud.transact("ann", stored => fieldsOf({ movies: titles(1), tvShows: titles(3, 4) }, stored.rev + 1));
  assert.deepEqual(sent.map(s => listsIn(s.profiles)), [["tvShows"], ["movies", "tvShows"]]);
  assert.deepEqual([profile().movies.map(m => m.id), profile().rev], [[1], 3]);
});

test("two devices editing at random end up the same, with nothing lost", async () => {
  let seed = 11;
  const random = n => (seed = (seed * 16807) % 2147483647) % n;
  const { w } = world({ profile: { movies: titles(1, 2, 3), tvShows: titles(50) } });
  w.beforeCommit = null;
  const device = () => {
    let heard, now = [];
    const store = new Map();
    const cloud = createCloud({ db: w.db, firebase: w.firebase, identity: () => ({ photoURL: null }), documents: "", token: async () => "", hasCard: () => true });
    const sync = createSync({ backend: { transact: cloud.transact, backup: async () => {}, watch(uid, tell) { heard = tell; return () => {}; } },
      storage: { get: k => store.get(k) ?? null, set: (k, v) => store.set(k, v) }, library: emptyLibrary(), onLibrary() {},
      timers: { set: fn => { now.push(fn); return fn; }, clear: fn => { now = now.filter(f => f !== fn); } } });
    sync.signIn("ann");
    const hear = () => heard(structuredClone(plain(w.docs.get("profiles/ann"))));
    hear();
    return { sync, hear };
  };
  const plain = p => ({ ...p, updatedAt: null });
  const all = [device(), device()], added = new Set([1, 2, 3, 50]), gone = new Set();
  for (let i = 0; i < 120; i++) {
    const d = all[random(2)], name = LISTS[random(4)], library = d.sync.library(), list = library[name];
    if (random(4) || !list.length) {
      const id = 1000 + i;
      added.add(id);
      d.sync.update({ ...library, [name]: [...list.slice(0, random(list.length + 1)), title(id), ...list].filter((m, n, l) => l.findIndex(x => x.id === m.id) === n) });
    } else {
      const id = list[random(list.length)].id;
      gone.add(id);
      d.sync.removed(name, [id]);
      d.sync.update({ ...library, [name]: list.filter(m => m.id !== id) });
    }
    if (random(3) === 0) await Promise.all(all.map(x => x.sync.flush()));
    if (random(3) === 0) all[random(2)].hear();
  }
  for (let i = 0; i < 4; i++) for (const d of all) { await d.sync.flush(); all.forEach(x => x.hear()); }
  const ids = library => LISTS.flatMap(n => library[n].map(m => m.id));
  const held = w.docs.get("profiles/ann");
  assert.deepEqual(ids(all[0].sync.library()), ids(held));
  assert.deepEqual(ids(all[1].sync.library()), ids(held));
  assert.deepEqual(ids(held).sort(), [...added].filter(id => !gone.has(id)).sort());
});

test("the card a save writes is passed on whole, once it's saved", async () => {
  const { w, cloud, cards } = world({ profile: { movies: titles(1) } });
  let tries = 0;
  w.refuse = () => { assert.equal(cards.length, 0); if (!tries++) w.docs.set("users/ann", { username: "ann2", displayName: "Ann B", createdAt: 5 }); };
  await cloud.transact("ann", () => fieldsOf({ movies: titles(1, 2), isPrivate: true }, 2));
  assert.equal(tries, 2);
  assert.deepEqual(cards, [{ uid: "ann", ...w.docs.get("users/ann") }]);
  assert.deepEqual([cards[0].username, cards[0].displayName, cards[0].isPrivate, cards[0].movieCount, cards[0].top], ["ann2", "Ann B", true, 2, []]);
});

test("no card is passed on when none was written", async () => {
  const kept = world({ profile: { movies: titles(1) } });
  kept.w.refuse = list => { if (list.some(([, path]) => path.startsWith("users/"))) throw refused(); };
  await kept.cloud.transact("ann", () => fieldsOf({ movies: titles(1, 2) }, 2));
  assert.equal(kept.profile().movies.length, 2);
  assert.deepEqual(kept.cards, []);
  const failed = world({ profile: {} });
  failed.w.refuse = () => { throw Object.assign(new Error("offline"), { code: "unavailable" }); };
  await assert.rejects(failed.cloud.transact("ann", () => fieldsOf({ movies: titles(1) }, 2)), { code: "unavailable" });
  assert.deepEqual(failed.cards, []);
  const same = world({ profile: {} });
  await same.cloud.transact("ann", () => null);
  assert.deepEqual([same.cards, same.sent[0]], [[], {}]);
});

test("another device's changes are told apart from this page's own", async () => {
  const { w, cloud, elsewhere, profile } = world({ profile: { movies: titles(1) } });
  let heard;
  const watched = cloud.watch.bind(cloud);
  const db = w.db.collection;
  w.db.collection = name => ({ ...db(name), doc: id => ({ ...db(name).doc(id), onSnapshot: (options, next) => { heard = () => next({ metadata: {}, exists: true, data: () => profile() }); return () => {}; } }) });
  watched("ann", () => {}, () => {});
  const save = () => cloud.transact("ann", stored => fieldsOf({ movies: titles(1) }, stored.rev + 1));
  heard();
  assert.deepEqual(elsewhere, [], "the first look");
  // The listener can hear of a save before the save is known to have worked.
  const run = w.db.runTransaction;
  w.db.runTransaction = async work => { await run(work); heard(); };
  await save();
  w.db.runTransaction = run;
  heard();
  assert.deepEqual(elsewhere, [], "my own save");
  w.docs.set("profiles/ann", { ...profile(), rev: 3 });
  heard();
  assert.deepEqual(elsewhere, ["ann"], "heard from the listener");
  w.docs.set("profiles/ann", { ...profile(), rev: 4 });
  await save();
  heard();
  assert.deepEqual(elsewhere, ["ann", "ann"], "found while saving");
  // Another device takes the number this save was about to use.
  let first = true;
  w.refuse = () => { if (first) { first = false; w.docs.set("profiles/ann", { ...profile(), rev: 6 }); heard(); } };
  await save();
  heard();
  assert.deepEqual([elsewhere.length, profile().rev], [3, 7]);
});

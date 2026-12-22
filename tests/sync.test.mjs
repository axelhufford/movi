import test from "node:test";
import assert from "node:assert/strict";
import { createSync, emptyLibrary, rebaseLibrary } from "../src/core/sync.mjs";

const T = id => ({ id, title: "T" + id, year: "2000", genre: "Drama", poster: null, rating: null });
const ids = list => list.map(m => m.id);
const clone = v => JSON.parse(JSON.stringify(v));

// ─── A pretend cloud and pretend browsers ───────────────────
function makeWorld(rand = () => 0.99) {
  let now = 0, queue = [], n = 0;
  const timers = {
    set(fn, ms) { const t = { fn, at: now + ms, n: n++ }; queue.push(t); return t; },
    clear(t) { queue = queue.filter(q => q !== t); },
  };
  const flushMicro = async () => { for (let i = 0; i < 12; i++) await null; };
  async function run(ms) {
    const until = now + ms;
    for (;;) {
      await flushMicro();
      const next = queue.filter(q => q.at <= until).sort((a, b) => a.at - b.at || a.n - b.n)[0];
      if (!next) break;
      timers.clear(next);
      now = Math.max(now, next.at);
      next.fn();
    }
    now = until;
    await flushMicro();
  }
  const wait = ms => new Promise(r => timers.set(r, ms));
  const docs = {}, backups = [], watchers = [];
  let writes = 0;
  function put(uid, fields) {
    docs[uid] = { ...(docs[uid] || {}), ...clone(fields) };
    writes++;
    watchers.filter(w => w.uid === uid).forEach(deliver);
  }
  // Each listener sees versions in order, some of them late.
  function deliver(w) {
    const version = docs[w.uid] ? clone(docs[w.uid]) : null;
    w.at = Math.max(w.at || 0, now + Math.floor(rand() * 900));
    timers.set(() => { if (w.on && w.device.online) w.onProfile(version); else w.missed = true; }, w.at - now);
  }
  function device(uid, faults = 0) {
    const d = { online: true, store: {}, uid };
    const backend = {
      watch(u, onProfile, onError) {
        const w = { uid: u, onProfile, onError, on: true, device: d };
        watchers.push(w);
        d.watcher = w;
        if (d.online) deliver(w); else w.missed = true;
        return () => { w.on = false; watchers.splice(watchers.indexOf(w), 1); };
      },
      async transact(u, update) {
        await wait(Math.floor(rand() * 400));
        if (!d.online || rand() < faults) throw new Error("offline");
        if (d.refuse > 0) { d.refuse--; throw new Error("permission-denied"); }
        const fields = update(docs[u] ? clone(docs[u]) : null);
        if (fields) put(u, fields);
        if (d.slow) await wait(d.slow);
        await wait(Math.floor(rand() * 400));
        if (rand() < faults) throw new Error("response lost");
      },
      async backup(u, profile, label) { if (d.refuseBackups || rand() < faults) throw new Error("no"); backups.push({ ...clone(profile), label }); },
    };
    d.boot = () => {
      const saved = d.store.lists ? JSON.parse(d.store.lists) : emptyLibrary();
      d.ui = saved;
      d.saves = [];
      d.sync = createSync({
        backend, timers, library: saved,
        storage: { get: k => d.store[k] ?? null, set: (k, v) => { d.store[k] = v; } },
        onLibrary: next => { d.ui = next; d.store.lists = JSON.stringify(next); },
        onStatus: state => { d.status = [...(d.status || []), state]; },
        onSaved: s => { d.saves.push(s); d.announced = [...(d.announced || []), ...s.edits.added.movies]; },
      });
      if (d.uid) d.sync.signIn(d.uid);
    };
    d.close = () => { d.sync.signOut(); };
    d.setOnline = v => { d.online = v; if (v && d.watcher && d.watcher.on && d.watcher.missed) { d.watcher.missed = false; deliver(d.watcher); } if (v) d.sync.flush(); };
    d.edit = (name, list) => { d.ui = { ...d.ui, [name]: list }; d.store.lists = JSON.stringify(d.ui); d.sync.update(d.ui); };
    d.add = (id, at = 0, name = "movies") => { const l = [...d.ui[name]]; l.splice(at, 0, T(id)); d.edit(name, l); };
    d.remove = (id, name = "movies") => { d.sync.removed(name, [id]); d.edit(name, d.ui[name].filter(m => m.id !== id)); };
    d.move = (id, to, name = "movies") => { const l = d.ui[name].filter(m => m.id !== id); l.splice(to, 0, T(id)); d.edit(name, l); };
    return d;
  }
  function remove(uid) {
    delete docs[uid];
    watchers.filter(w => w.uid === uid).forEach(deliver);
  }
  return { device, run, docs, backups, put, remove, writes: () => writes };
}

test("reorder on the web, rank offline on the phone: both survive", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1, 2, 3, 4].map(T), isPrivate: false };
  const web = w.device("u"), phone = w.device("u");
  web.boot(); phone.boot();
  await w.run(5000);
  phone.setOnline(false);
  phone.add(9, 2);
  web.move(4, 0);
  await w.run(60000);
  phone.setOnline(true);
  await w.run(120000);
  assert.deepEqual(ids(web.ui.movies), [4, 1, 2, 9, 3]);
  assert.deepEqual(ids(phone.ui.movies), [4, 1, 2, 9, 3]);
  assert.deepEqual(ids(w.docs.u.movies), [4, 1, 2, 9, 3]);
  assert.equal(w.docs.u.movieCount, 5);
});

test("a title removed on one device goes from the other, and stays gone", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1, 2, 3].map(T) };
  const a = w.device("u"), b = w.device("u");
  a.boot(); b.boot();
  await w.run(5000);
  a.remove(2);
  await w.run(20000);
  assert.deepEqual(ids(b.ui.movies), [1, 3]);
  b.add(7, 0);
  await w.run(20000);
  assert.deepEqual(ids(a.ui.movies), [7, 1, 3]);
});

test("the cloud is emptied by a bad save: devices put it back", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1, 2, 3].map(T) };
  const a = w.device("u");
  a.boot();
  await w.run(5000);
  w.put("u", { movies: [], movieCount: 0 }); // an old tab; writes no rev
  await w.run(20000);
  assert.deepEqual(ids(w.docs.u.movies), [1, 2, 3]);
  assert.equal(a.saves.length, 0, "putting titles back isn't news");
});

test("a wiped browser never saves its empty lists", async () => {
  for (const keepSync of [true, false]) {
    const w = makeWorld();
    w.docs.u = { movies: [1, 2, 3].map(T) };
    const a = w.device("u");
    a.boot();
    await w.run(5000);
    a.close();
    a.store = keepSync ? { "movi-sync": a.store["movi-sync"] } : {};
    a.boot();
    await w.run(20000);
    assert.deepEqual(ids(w.docs.u.movies), [1, 2, 3]);
    assert.deepEqual(ids(a.ui.movies), [1, 2, 3]);
  }
});

test("clear all empties the cloud but keeps what another device just ranked", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1, 2, 3, 4, 5, 6].map(T) };
  const a = w.device("u"), b = w.device("u");
  a.boot(); b.boot();
  await w.run(5000);
  b.setOnline(false);
  b.add(50);
  a.sync.removed("movies", ids(a.ui.movies));
  a.edit("movies", []);
  await w.run(20000);
  b.setOnline(true);
  await w.run(120000);
  assert.deepEqual(ids(w.docs.u.movies), [50]);
  assert.deepEqual(ids(a.ui.movies), [50]);
});

test("a new account uploads what was ranked before signing in", async () => {
  const w = makeWorld();
  const a = w.device("u");
  a.store.lists = JSON.stringify({ ...emptyLibrary(), movies: [1, 2].map(T), isPrivate: true });
  a.boot();
  await w.run(20000);
  assert.deepEqual(ids(w.docs.u.movies), [1, 2]);
  assert.equal(w.docs.u.isPrivate, true);
  assert.equal(a.saves[0].created, true);
});

test("ranked before signing in to an existing account: both lists are kept", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1, 2].map(T) };
  const a = w.device("u");
  a.store.lists = JSON.stringify({ ...emptyLibrary(), movies: [8, 1].map(T) });
  a.boot();
  await w.run(20000);
  assert.deepEqual(ids(w.docs.u.movies), [8, 1, 2]);
});

test("removing a title before ever signing in doesn't touch the account's copy", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1, 2].map(T) };
  const a = w.device("u");
  a.store.lists = JSON.stringify({ ...emptyLibrary(), movies: [1, 8].map(T) });
  const signIn = a.uid;
  a.uid = null;
  a.boot();
  a.sync.signOut();
  a.remove(1);
  a.sync.signIn(signIn);
  await w.run(20000);
  assert.deepEqual(new Set(ids(w.docs.u.movies)), new Set([1, 2, 8]));
});

test("another account on the same browser doesn't mix lists, and unsaved edits wait for their owner", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T) };
  w.docs.bob = { movies: [7].map(T) };
  const d = w.device("ann");
  d.boot();
  await w.run(5000);
  d.setOnline(false);
  d.add(3);              // Ann's unsaved edit
  d.close();
  d.uid = "bob";
  d.setOnline(true);
  d.sync.signIn("bob");
  await w.run(20000);
  assert.deepEqual(ids(d.ui.movies), [7]);
  assert.deepEqual(ids(w.docs.bob.movies), [7]);
  d.close();
  d.sync.signIn("ann");
  await w.run(20000);
  assert.deepEqual(ids(d.ui.movies), [3, 1, 2]);
  assert.deepEqual(ids(w.docs.ann.movies), [3, 1, 2]);
});

test("signing out empties the page; signing back in brings it all back, unsaved edits too", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T), watchlist: [5].map(T) };
  const d = w.device("ann");
  d.boot();
  await w.run(5000);
  d.setOnline(false);
  d.add(3);              // not saved yet
  assert.equal(d.sync.putAway(), true);
  assert.deepEqual(ids(d.ui.movies), []);
  assert.deepEqual(ids(d.ui.watchlist), []);
  d.uid = null;
  d.boot();              // a reload while signed out keeps it that way
  assert.deepEqual(ids(d.ui.movies), []);
  d.setOnline(true);
  d.sync.signIn("ann");
  await w.run(20000);
  assert.deepEqual(ids(d.ui.movies), [3, 1, 2]);
  assert.deepEqual(ids(d.ui.watchlist), [5]);
  assert.deepEqual(ids(w.docs.ann.movies), [3, 1, 2]);
});

test("a removal not yet saved at sign-out still sticks after signing back in", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2, 3].map(T) };
  const d = w.device("ann");
  d.boot();
  await w.run(5000);
  d.setOnline(false);
  d.remove(2);
  d.sync.putAway();
  d.setOnline(true);
  d.sync.signIn("ann");
  await w.run(20000);
  assert.deepEqual(ids(w.docs.ann.movies), [1, 3]);
  assert.deepEqual(ids(d.ui.movies), [1, 3]);
});

test("ranked while signed out, then signed back in: every title of both is kept", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T), watchlist: [8, 9].map(T) };
  const d = w.device("ann");
  d.boot();
  await w.run(5000);
  d.sync.putAway();
  d.add(8);              // ranked from the watchlist's title, signed out
  d.add(1, 1);           // and one the account already has
  d.sync.signIn("ann");
  await w.run(20000);
  assert.deepEqual(new Set(ids(w.docs.ann.movies)), new Set([1, 2, 8]));
  assert.equal(w.docs.ann.movies.length, 3);
  assert.deepEqual(ids(w.docs.ann.watchlist), [9]);
  assert.deepEqual(ids(d.ui.movies), ids(w.docs.ann.movies));
});

test("after signing out, the next account sees none of the first one's lists", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T) };
  w.docs.bob = { movies: [7].map(T) };
  const d = w.device("ann");
  d.boot();
  await w.run(5000);
  d.sync.putAway();
  d.sync.signIn("bob");
  await w.run(20000);
  assert.deepEqual(ids(d.ui.movies), [7]);
  assert.deepEqual(ids(w.docs.bob.movies), [7]);
  d.sync.putAway();
  d.sync.signIn("ann");
  await w.run(20000);
  assert.deepEqual(ids(d.ui.movies), [1, 2]);
  assert.deepEqual(ids(w.docs.ann.movies), [1, 2]);
});

test("lists that can't be put away stay on the page, and nothing is lost", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T) };
  const d = w.device("ann");
  d.boot();
  await w.run(5000);
  d.setOnline(false);
  d.add(3);
  // From here on, storage refuses the put-away copy.
  d.store = new Proxy(d.store, { set(o, k, v) { if (String(k).startsWith("movi-sync-")) throw new Error("full"); o[k] = v; return true; } });
  d.uid = null;
  d.boot();
  d.sync.signIn("ann");
  assert.equal(d.sync.putAway(), false);
  assert.deepEqual(ids(d.ui.movies), [3, 1, 2]);
  assert.equal(d.sync._state().saved.owner, "ann");
  d.setOnline(true);
  d.sync.signIn("ann");
  await w.run(20000);
  assert.deepEqual(ids(w.docs.ann.movies), [3, 1, 2]);
});

test("putting away lists that belong to nobody leaves them be", () => {
  const w = makeWorld();
  const d = w.device(null);
  d.store.lists = JSON.stringify({ ...emptyLibrary(), movies: [4].map(T) });
  d.boot();
  assert.equal(d.sync.putAway(), true);
  assert.deepEqual(ids(d.ui.movies), [4]);
});

test("a deleted account's lists go from this device, and only those", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T), watchlist: [T(8)] };
  w.docs.bob = { movies: [7].map(T) };
  const d = w.device("ann");
  d.boot();
  await w.run(5000);
  d.close();
  d.sync.signIn("bob");
  await w.run(20000);
  // Ann's are put away; forgetting them leaves Bob's alone.
  assert.ok(d.store["movi-sync-ann"]);
  assert.equal(d.sync.forget("ann"), false);
  assert.equal(JSON.parse(d.store["movi-sync-ann"]), null);
  assert.deepEqual(ids(d.ui.movies), [7]);
  assert.equal(d.sync.forget("someone else"), false);
  assert.deepEqual(ids(d.ui.movies), [7]);
  // Bob's own, while signed in.
  const writes = w.writes();
  assert.equal(d.sync.forget("bob"), true);
  assert.deepEqual(d.ui, emptyLibrary());
  d.sync.update({ ...d.ui });
  await w.run(60000);
  assert.equal(w.writes(), writes); // and nothing was saved over the cloud
  assert.deepEqual(ids(w.docs.bob.movies), [7]);
  // Nothing returns after a restart, and the next account starts clean.
  d.uid = null;
  d.boot();
  assert.deepEqual(d.ui, emptyLibrary());
  d.add(5);
  d.sync.signIn("cat");
  await w.run(20000);
  assert.deepEqual(ids(w.docs.cat.movies), [5]);
});

// The same browser open twice: one storage, two pages.
function twoTabs(w, uid) {
  const a = w.device(uid), b = w.device(uid);
  b.store = a.store;
  a.boot(); b.boot();
  return [a, b];
}

test("signing out in one tab empties the others, and keeps what only they had", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2, 3].map(T), watchlist: [T(8)] };
  const [a, b] = twoTabs(w, "ann");
  await w.run(5000);
  a.setOnline(false); b.setOnline(false);
  a.add(4);
  b.add(5);
  b.remove(2);
  await w.run(5000);
  a.sync.signOut();
  assert.equal(a.sync.putAway(), true);
  b.sync.signOut();
  assert.deepEqual(a.ui, emptyLibrary());
  assert.deepEqual(b.ui, emptyLibrary());
  // The next account sees none of it, and Ann finds the edits of both tabs.
  b.setOnline(true);
  b.sync.signIn("bob");
  await w.run(20000);
  assert.deepEqual(w.docs.bob, undefined);
  b.sync.putAway();
  b.sync.signIn("ann");
  await w.run(20000);
  assert.deepEqual(ids(w.docs.ann.movies).sort(), [1, 3, 4, 5]);
  assert.deepEqual(ids(w.docs.ann.watchlist), [8]);
});

test("another tab going straight to a new account doesn't overwrite what was put away", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T) };
  w.docs.bob = { movies: [7].map(T) };
  const [a, b] = twoTabs(w, "ann");
  await w.run(5000);
  a.setOnline(false);
  a.add(4);
  a.sync.putAway();
  a.sync.signIn("bob");
  b.sync.signIn("bob");
  await w.run(20000);
  assert.deepEqual(ids(b.ui.movies), [7]);
  b.sync.signIn("ann");
  await w.run(20000);
  assert.deepEqual(ids(w.docs.ann.movies), [4, 1, 2]);
  assert.deepEqual(ids(w.docs.bob.movies), [7]);
});

test("being signed out for another reason leaves the lists in every tab", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T) };
  const [a, b] = twoTabs(w, "ann");
  await w.run(5000);
  a.sync.signOut(); b.sync.signOut();
  assert.deepEqual(ids(a.ui.movies), [1, 2]);
  assert.deepEqual(ids(b.ui.movies), [1, 2]);
});

test("deleting an account clears it from every tab here, and none can put it back", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T) };
  const [a, b] = twoTabs(w, "ann");
  await w.run(5000);
  a.sync.forget("ann");
  b.sync.signOut();
  assert.deepEqual(b.ui, emptyLibrary());
  assert.equal(JSON.parse(b.store["movi-sync-ann"]), null);
});

test("signing out while another tab is behind doesn't bring back what was removed", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2, 3, 4].map(T) };
  const [a, b] = twoTabs(w, "ann");
  await w.run(5000);
  b.setOnline(false); // asleep: it hears nothing more
  a.remove(2);
  a.add(5);
  await w.run(5000);
  assert.deepEqual(ids(w.docs.ann.movies), [5, 1, 3, 4]);
  a.sync.putAway();
  b.sync.signOut();
  a.sync.signIn("ann");
  await w.run(20000);
  assert.deepEqual(ids(a.ui.movies), [5, 1, 3, 4]);
  assert.deepEqual(ids(w.docs.ann.movies), [5, 1, 3, 4]);
});

test("a tab that is still saving doesn't put a signed-out account back", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2, 3].map(T) };
  w.docs.bob = { movies: [7].map(T) };
  const [a, b] = twoTabs(w, "ann");
  await w.run(5000);
  a.remove(2);
  a.sync.putAway();
  // The other tab gets the account's news before it hears of the sign-out.
  await w.run(5000);
  b.add(5);
  b.remove(3);
  assert.equal(JSON.parse(b.store["movi-sync"]).owner, null);
  b.sync.signOut();
  assert.deepEqual(b.ui, emptyLibrary());
  a.sync.signIn("bob");
  await w.run(20000);
  assert.deepEqual(ids(w.docs.bob.movies), [7]);
  a.sync.putAway();
  a.sync.signIn("ann");
  await w.run(20000);
  assert.deepEqual(ids(w.docs.ann.movies).sort(), [1, 5]);
});

test("a tab that saved over another's sign-out lets go when it hears of it", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2, 3].map(T) };
  const [a, b] = twoTabs(w, "ann");
  await w.run(5000);
  b.remove(3);
  const note = b.store["movi-sync"]; // lands late, as browsers pass on what is stored with a delay
  a.sync.putAway();
  b.store["movi-sync"] = note;
  b.sync.signOut();
  assert.deepEqual(b.ui, emptyLibrary());
  assert.equal(JSON.parse(b.store["movi-sync"]).owner, null);
  a.sync.signIn("ann");
  await w.run(20000);
  assert.deepEqual(ids(w.docs.ann.movies), [1, 2]);
});

test("an account whose session ended by itself keeps its lists, though it once signed out here", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2, 3].map(T) };
  const [a] = twoTabs(w, "ann");
  await w.run(5000);
  a.sync.putAway();
  a.sync.signIn("ann");
  await w.run(5000);
  a.sync.signOut(); // the session ended
  a.remove(2);
  a.sync.signOut(); // as on every return to the tab
  assert.deepEqual(ids(a.ui.movies), [1, 3]);
  assert.equal(JSON.parse(a.store["movi-sync"]).owner, "ann");
});

test("signing out works in a tab that slept while another signed out and in again", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2, 3].map(T) };
  const [a, b] = twoTabs(w, "ann");
  await w.run(5000);
  a.sync.putAway();
  a.sync.signIn("ann");
  await w.run(5000);
  // In use again, so nothing says that what is stored was put back by mistake.
  assert.equal(JSON.parse(b.store["movi-sync-ann"]).out, undefined);
  b.sync.putAway();
  assert.deepEqual(b.ui, emptyLibrary());
  assert.equal(JSON.parse(b.store["movi-sync-ann"]).out, true);
  a.sync.signOut();
  a.sync.signIn("ann");
  assert.equal(JSON.parse(a.store["movi-sync-ann"]).out, undefined);
});

test("a tab that missed a sign-in puts that account's lists away before another signs in", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2, 3].map(T) };
  w.docs.bob = { movies: [7].map(T) };
  const [a, b] = twoTabs(w, null);
  a.sync.signIn("ann");
  await w.run(5000);
  a.sync.signOut(); // the session ended, and the other tab never heard of any of it
  assert.equal(b.sync._state().saved.owner, null);
  b.sync.removed("movies", [9]); // taking a title off there doesn't make the lists nobody's
  assert.equal(JSON.parse(b.store["movi-sync"]).owner, "ann");
  b.sync.adopt({ ...a.ui, isPrivate: false }); // what the page does on seeing whose lists are stored
  b.sync.signIn("bob");
  a.sync.signOut();
  await w.run(20000);
  assert.deepEqual(ids(w.docs.bob.movies), [7]);
  assert.deepEqual(ids(w.docs.ann.movies), [1, 2, 3]);
  assert.deepEqual(ids(JSON.parse(b.store["movi-sync-ann"]).local.movies), [1, 2, 3]);
  assert.deepEqual(a.ui.movies, []);
});

test("signing out where storage is full says it couldn't, and the next account gets nothing", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T) };
  w.docs.bob = { movies: [7].map(T) };
  const d = w.device(null);
  d.store = new Proxy({ "movi-sync": JSON.stringify({ owner: null, base: null, removed: {} }) }, { set(o, k, v) { if (String(k).startsWith("movi-sync")) throw new Error("full"); o[k] = v; return true; } });
  d.boot();
  d.sync.signIn("ann");
  await w.run(5000);
  assert.equal(d.sync.putAway(), false);
  assert.equal(d.sync._state().saved.owner, "ann");
  d.sync.signIn("bob");
  await w.run(20000);
  assert.deepEqual(ids(w.docs.bob.movies), [7]);
});

test("titles an account took in are remembered after it leaves, for tabs that slept", async () => {
  const w = makeWorld();
  w.docs.bob = { movies: [7].map(T) };
  const [a] = twoTabs(w, null);
  a.add(1); a.add(2);
  const brought = () => JSON.parse(a.store["movi-sync"]).brought.movies.map(String).sort();
  a.sync.signIn("ann");
  await w.run(5000);
  a.sync.putAway();
  assert.deepEqual(brought(), ["1", "2"]);
  a.sync.signIn("bob");
  await w.run(5000);
  assert.deepEqual(brought(), ["1", "2"]);
  a.sync.signOut(); // bob's session ended
  a.sync.signIn("ann");
  assert.deepEqual(brought(), ["1", "2"]);
});

test("a tab holding a deleted account's lists doesn't write over whoever came after", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1].map(T) };
  w.docs.bob = { movies: [7].map(T) };
  const [a, b] = twoTabs(w, "ann");
  await w.run(5000);
  b.sync.signOut();
  a.sync.forget("ann");
  a.sync.signIn("bob");
  await w.run(5000);
  b.sync.signOut();
  b.sync.removed("movies", [1]);
  assert.equal(JSON.parse(b.store["movi-sync"]).owner, "bob");
});

test("a note that couldn't be saved once doesn't stop a tab from letting go later", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T), rev: 1 };
  const [a, b] = twoTabs(w, "ann");
  await w.run(5000);
  const kept = b.store;
  b.store = new Proxy(kept, { set(o, k, v) { if (k === "movi-sync") throw new Error("full"); o[k] = v; return true; } });
  b.sync.removed("movies", [2]);
  b.store = kept;
  a.sync.disown("ann");
  b.sync.signOut();
  assert.equal(b.sync._state().saved.owner, null);
});

test("an account's own titles saved over its sign-out are named, so the page can clear them", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T) };
  const [a] = twoTabs(w, "ann");
  await w.run(5000);
  const store = a.store, before = store["movi-sync"];
  a.sync.putAway();
  store["movi-sync"] = before; // a page still open from an older version saves a moment later
  let away;
  const late = createSync({ backend: {}, storage: { get: k => store[k] ?? null, set: (k, v) => { store[k] = v; } }, library: { ...emptyLibrary(), movies: [1, 2].map(T) }, onLibrary: (next, seen, replace, stands, gone) => { away = gone; } });
  late.signOut();
  assert.deepEqual(ids(away.movies), [1, 2]);
  assert.equal(JSON.parse(store["movi-sync"]).owner, null);
});

test("the note of a sign-in names every title known here, those taken off too", async () => {
  const w = makeWorld();
  const [a] = twoTabs(w, null);
  a.add(1); a.add(2); a.add(3);
  a.remove(2);
  a.sync.signIn("ann");
  await w.run(5000);
  assert.deepEqual(JSON.parse(a.store["movi-sync"]).brought.movies.map(String).sort(), ["1", "2", "3"]);
});

test("a second tab lets go of a deleted account's lists too", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T), rev: 3 };
  w.docs.bob = { movies: [7].map(T), rev: 1 };
  const [a, b] = twoTabs(w, "ann");
  await w.run(5000);
  a.sync.disown("ann");
  b.sync.signOut();
  b.sync.signIn("bob");
  await w.run(20000);
  assert.deepEqual(ids(b.ui.movies).sort(), [1, 2, 7]);
  assert.deepEqual(ids(w.docs.bob.movies).sort(), [1, 2, 7]);
});

test("lists of an account deleted elsewhere belong to nobody and join the next one", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T), rev: 3 };
  w.docs.bob = { movies: [7, 1].map(T), rev: 1, removed: { movies: ["2"] } };
  const [a, b] = twoTabs(w, "ann");
  await w.run(5000);
  a.remove(1);
  a.add(3);
  a.sync.signOut();
  assert.equal(a.sync.disown("bob"), false);
  assert.equal(a.sync.disown("ann"), true);
  assert.deepEqual(ids(a.ui.movies), [3, 2]);
  b.sync.signOut();
  assert.deepEqual(ids(b.ui.movies), [1, 2], "another tab keeps them too");
  // Still there after a restart, and nothing was taken off Bob's own list.
  a.uid = null;
  a.store.lists = JSON.stringify({ ...emptyLibrary(), movies: [3, 2].map(T) });
  a.boot();
  assert.deepEqual(ids(a.ui.movies), [3, 2]);
  a.sync.signIn("bob");
  await w.run(20000);
  assert.deepEqual(ids(a.ui.movies).sort(), [1, 2, 3, 7]);
  assert.deepEqual(ids(w.docs.bob.movies).sort(), [1, 2, 3, 7]);
  assert.equal(a.store["movi-sync-ann"] ? JSON.parse(a.store["movi-sync-ann"]) : null, null);
});

test("starting offline says it is waiting, then catches up", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1].map(T) };
  const a = w.device("u");
  a.online = false;
  a.boot();
  a.add(2);
  await w.run(8000);
  assert.equal(a.status.at(-1), "loading");
  await w.run(5000);
  assert.equal(a.status.at(-1), "waiting");
  a.setOnline(true);
  await w.run(20000);
  assert.equal(a.status.at(-1), "synced");
  assert.deepEqual(ids(w.docs.u.movies), [2, 1]);
  // Nothing is said once the lists are here, or after signing out.
  const b = w.device("u");
  b.boot();
  await w.run(60000);
  assert.ok(!b.status.includes("waiting"));
  const c = w.device("u");
  c.online = false;
  c.boot();
  c.close();
  await w.run(60000);
  assert.ok(!c.status.includes("waiting"));
});

test("clearing a very long list sticks on another device", async () => {
  const w = makeWorld();
  w.docs.u = { movies: Array.from({ length: 3000 }, (_, i) => T(i + 1)) };
  const a = w.device("u"), b = w.device("u");
  a.boot(); b.boot();
  await w.run(5000);
  a.sync.removed("movies", ids(a.ui.movies));
  a.edit("movies", []);
  await w.run(60000);
  assert.deepEqual(b.ui.movies, []);
  assert.deepEqual(w.docs.u.movies, []);
  assert.equal(w.docs.u.removed.movies.length, 3000);
});

test("lists that belong to nobody are never forgotten", async () => {
  const w = makeWorld(), d = w.device(null);
  d.boot();
  d.add(1);
  assert.equal(d.sync.forget("ann"), false);
  assert.deepEqual(ids(d.ui.movies), [1]);
});

test("a second device can't bring a deleted account back, and keeps its copy", async () => {
  const w = makeWorld();
  w.docs.ann = { movies: [1, 2].map(T), rev: 3 };
  const d = w.device("ann");
  d.boot();
  await w.run(5000);
  // Gone, and the rules refuse to make it again.
  d.refuse = Infinity;
  w.remove("ann");
  await w.run(120000);
  d.add(3);
  await w.run(120000);
  assert.equal(w.docs.ann, undefined);
  assert.deepEqual(ids(d.ui.movies), [3, 1, 2]);
  assert.ok(d.status.includes("waiting"));
});

test("saves again only when there is something to save", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1, 2].map(T), watchlist: [], tvShows: [], tvWatchlist: [], isPrivate: false };
  const a = w.device("u"), b = w.device("u");
  a.boot(); b.boot();
  await w.run(60000);
  assert.equal(w.writes(), 0);
  a.add(3);
  await w.run(600000);
  assert.equal(w.writes(), 1);
});

test("a backup is taken before this device changes anything", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1, 2].map(T) };
  const a = w.device("u");
  a.boot();
  a.add(3);
  await w.run(60000);
  assert.equal(w.backups.length, 1);
  assert.deepEqual(ids(w.backups[0].movies), [1, 2]);
});

test("clear all gets its own backup, with edits from a moment before", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1, 2, 3, 4, 5].map(T) };
  const a = w.device("u");
  a.boot();
  await w.run(5000);
  a.add(9);
  a.sync.removed("movies", ids(a.ui.movies));
  a.edit("movies", []);
  await w.run(20000);
  assert.deepEqual(ids(w.docs.u.movies), []);
  const last = w.backups[w.backups.length - 1];
  assert.deepEqual(ids(last.movies), [9, 1, 2, 3, 4, 5]);
  assert.equal(last.label.length, 19);
});

test("restoring a backup isn't announced, and brings back removed titles", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1, 2].map(T), removed: { movies: ["7"] } };
  const a = w.device("u");
  a.boot();
  await w.run(5000);
  a.sync.quietly();
  a.edit("movies", [1, 7, 2].map(T));
  await w.run(20000);
  assert.deepEqual(ids(w.docs.u.movies), [1, 7, 2]);
  assert.deepEqual(w.docs.u.removed.movies, []);
  assert.equal(a.saves.length, 0);
  // A restore that changed nothing doesn't silence the next ranking.
  a.sync.quietly();
  a.sync.update({ ...a.ui });
  a.add(9);
  await w.run(20000);
  assert.deepEqual(a.announced, ["9"]);
});

test("an import undone before it's saved isn't news", async () => {
  for (const refusals of [0, 3]) {
    const w = makeWorld(), before = Array.from({ length: 12 }, (_, i) => T(i + 1)), more = Array.from({ length: 20 }, (_, i) => T(i + 101));
    w.docs.u = { movies: before };
    const a = w.device("u");
    a.boot();
    await w.run(5000);
    a.refuse = refusals;
    a.edit("movies", [...more, ...before]);
    if (refusals) await w.run(2500); // the first save has failed by now
    a.sync.removed("movies", more.map(m => m.id));
    a.sync.quietly();
    a.edit("movies", before);
    await w.run(120000);
    assert.deepEqual(ids(w.docs.u.movies), before.map(m => m.id));
    assert.equal(a.saves.filter(s => s.edits.added.movies.length || s.edits.top10.movies).length, 0, `${refusals} refusals`);
  }
});

test("losing a race once is retried without a warning; being offline does warn", async () => {
  for (const refusals of [1, 4]) {
    const w = makeWorld();
    w.docs.u = { movies: [1].map(T) };
    const a = w.device("u");
    a.refuse = refusals;
    a.boot();
    await w.run(5000);
    a.add(2);
    await w.run(60000);
    assert.deepEqual(ids(w.docs.u.movies), [2, 1]);
    assert.equal(a.status.includes("waiting"), refusals > 1);
    assert.equal(a.status.at(-1), "synced");
    assert.deepEqual(a.announced, ["2"]);
  }
});

test("only what the user did here is announced", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1, 2].map(T) };
  const a = w.device("u"), b = w.device("u");
  a.boot(); b.boot();
  await w.run(5000);
  a.add(3);
  await w.run(20000);
  w.put("u", { movies: [1].map(T) }); // a stale tab's save, then both put titles back
  await w.run(20000);
  b.move(3, 2);
  await w.run(20000);
  assert.deepEqual(a.saves.map(s => s.edits.added.movies), [["3"]]);
  assert.deepEqual(b.saves, []);
});

test("backups being refused doesn't stop syncing", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1].map(T) };
  const a = w.device("u");
  a.refuseBackups = true;
  a.boot();
  a.add(5);
  await w.run(20000);
  assert.equal(w.backups.length, 0);
  assert.deepEqual(ids(w.docs.u.movies), [5, 1]);
});

test("an edit made while a save is on its way isn't lost", async () => {
  const w = makeWorld(() => 0.5);
  w.docs.u = { movies: [1].map(T) };
  const a = w.device("u");
  a.boot();
  await w.run(5000);
  a.add(2);
  await w.run(1600); // saving now
  assert.equal(a.sync._state().saving, true);
  a.add(3);
  a.remove(1);
  await w.run(30000);
  assert.deepEqual(ids(a.ui.movies), [3, 2]);
  assert.deepEqual(ids(w.docs.u.movies), [3, 2]);
});

test("an edit made during a very slow save is saved afterwards", async () => {
  const w = makeWorld();
  w.docs.u = { movies: [1].map(T) };
  const a = w.device("u");
  a.slow = 10000;
  a.boot();
  await w.run(5000);
  a.add(2);
  await w.run(3000); // still saving when the next edit's own timer runs out
  a.add(3);
  await w.run(60000);
  assert.deepEqual(ids(w.docs.u.movies), [3, 2, 1]);
});

test("works with the browser's own timers, which refuse to be called as methods", async t => {
  const real = globalThis.setTimeout, realClear = globalThis.clearTimeout;
  const strict = fn => function (...args) {
    if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
    return fn(...args);
  };
  globalThis.setTimeout = strict(real);
  globalThis.clearTimeout = strict(realClear);
  t.after(() => { globalThis.setTimeout = real; globalThis.clearTimeout = realClear; });
  let doc = { movies: [T(1)] }, fail = true;
  const sync = createSync({
    storage: { get: () => null, set() {} }, library: emptyLibrary(), onLibrary() {}, delay: 1, retry: () => 1,
    backend: {
      watch(uid, onProfile, onError) { if (fail) { fail = false; onError(new Error("ended")); } else onProfile(clone(doc)); return () => {}; },
      async transact(uid, update) { doc = { ...doc, ...(update(clone(doc)) || {}) }; },
      async backup() {},
    },
  });
  sync.signIn("u");
  await new Promise(r => real(r, 20));
  sync.update({ ...sync.library(), movies: [T(2), T(1)] });
  sync.update({ ...sync.library(), movies: [T(3), T(2), T(1)] });
  await new Promise(r => real(r, 40));
  assert.deepEqual(ids(doc.movies), [3, 2, 1]);
  sync.signOut();
});

test("rebasing keeps an edit the engine hadn't seen yet", () => {
  const seen = { ...emptyLibrary(), movies: [1, 2].map(T) };
  const now = { ...seen, movies: [1, 5, 2].map(T) };
  const next = { ...emptyLibrary(), movies: [2, 1, 9].map(T) };
  const out = rebaseLibrary(seen, now, next, { movies: [], tvShows: [], watchlist: [], tvWatchlist: [] });
  assert.deepEqual(new Set(ids(out.movies)), new Set([1, 2, 5, 9]));
});

// ─── Chaos ──────────────────────────────────────────────────
function rng(seed) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

async function chaos(seed, { disasters }) {
  const rand = rng(seed), int = n => Math.floor(rand() * n);
  const w = makeWorld(rand);
  const start = Array.from({ length: int(15) }, (_, i) => i + 1);
  if (int(4)) w.docs.u = { movies: start.map(T), movieCount: start.length, isPrivate: false };
  const devices = Array.from({ length: 2 + int(2) }, () => w.device("u", 0.15));
  devices.forEach(d => d.boot());
  const ranked = new Set(w.docs.u ? start : []), removed = new Set();
  let nextId = 100;
  const addedOn = new Map();
  for (let step = 0; step < 40; step++) {
    const d = devices[int(devices.length)];
    const have = ids(d.ui.movies);
    const op = int(disasters ? 11 : 8);
    if (op <= 2) { const id = nextId++; d.add(id, int(have.length + 1)); ranked.add(id); addedOn.set(String(id), d); }
    else if (op === 3 && have.length) { const id = have[int(have.length)]; d.remove(id); removed.add(id); }
    else if (op === 4 && have.length) d.move(have[int(have.length)], int(have.length));
    else if (op === 5) d.setOnline(!d.online);
    else if (op === 6) { d.close(); d.boot(); }
    else if (op === 8 && d.sync._state().saved.base) {
      // Storage is cleared. Only a title that never reached the cloud can be lost.
      const cloud = new Set(ids((w.docs.u || {}).movies || []));
      have.forEach(id => { if (!cloud.has(id) && !devices.some(o => o !== d && ids(o.ui.movies).includes(id))) ranked.delete(id); });
      d.close();
      d.store = int(2) ? { "movi-sync": d.store["movi-sync"] } : {};
      d.boot();
    } else if (op === 9 && w.docs.u) {
      // An old tab saves a stale or empty list over the cloud's, if some device
      // still holds the titles to put back.
      const everyone = new Set(devices.flatMap(o => ids(o.ui.movies)));
      const stale = (w.docs.u.movies || []).filter(() => rand() < 0.5);
      const gone = ids(w.docs.u.movies || []).filter(id => !ids(stale).includes(id));
      if (gone.every(id => everyone.has(id))) w.put("u", { movies: stale, movieCount: stale.length });
    }
    await w.run(int(4000));
  }
  devices.forEach(d => { if (!d.online) d.setOnline(true); });
  await w.run(1200000);
  // Nothing is announced twice, or by a device that didn't rank it.
  devices.forEach(d => (d.announced || []).forEach((id, i, all) => {
    assert.equal(addedOn.get(id), d, `seed ${seed}: announced ${id} from elsewhere`);
    assert.equal(all.indexOf(id), i, `seed ${seed}: announced ${id} twice`);
  }));
  return { w, devices, ranked, removed };
}

test("chaos: titles are never lost, removals stick, devices agree", async () => {
  for (let seed = 1; seed <= 400; seed++) {
    const { w, devices, ranked, removed } = await chaos(seed, { disasters: false });
    const cloud = ids(w.docs.u ? w.docs.u.movies : []);
    for (const id of ranked) if (!removed.has(id)) assert.ok(cloud.includes(id), `seed ${seed}: lost ${id}`);
    for (const id of removed) assert.ok(!cloud.includes(id), `seed ${seed}: ${id} came back`);
    assert.equal(new Set(cloud).size, cloud.length, `seed ${seed}: duplicates`);
    devices.forEach(d => assert.deepEqual(ids(d.ui.movies), cloud, `seed ${seed}: devices disagree`));
  }
});

test("chaos with cleared storage and old tabs: titles still aren't lost, devices agree", async () => {
  for (let seed = 1; seed <= 400; seed++) {
    const { w, devices, ranked, removed } = await chaos(seed, { disasters: true });
    const cloud = ids(w.docs.u ? w.docs.u.movies : []);
    for (const id of ranked) if (!removed.has(id)) assert.ok(cloud.includes(id), `seed ${seed}: lost ${id}`);
    devices.forEach(d => assert.deepEqual(ids(d.ui.movies), cloud, `seed ${seed}: devices disagree`));
  }
});

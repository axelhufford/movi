// Run with: npm run test:rules (needs Java). Talks only to the local emulator.
import test from "node:test";
import assert from "node:assert/strict";
import { NOW, commit, get, query, reset, where } from "./client.mjs";

const yes = async (p, what) => assert.ok((await p) !== false, `${what || ""} should be allowed: ${commit.why || query.why || ""}`);
const no = async (p, what) => assert.equal(await p, false, `${what || ""} should be refused`);

const person = (uid, isPrivate = false) => commit("owner", [`profiles/${uid}`, { movies: [], rev: 1, isPrivate }]);
const follow = (a, b) => commit("owner", [`follows/${a}_${b}`, { follower: a, followee: b, status: "active", createdAt: 1 }]);
const entry = extra => Object.fromEntries(Object.entries({
  titleId: 949, isTV: false, title: "Heat", poster: "/heat.jpg", year: "1995", day: "2026-12-01", rewatch: false, at: NOW, ...extra,
}).filter(([, v]) => v !== undefined));
const log = (uid, extra, id = "e1", by = uid) => commit(by, [`profiles/${uid}/diary/${id}`, entry(extra)]);
const change = (uid, fields, id = "e1", by = uid) => commit(by, [`profiles/${uid}/diary/${id}`, fields, "merge"]);
const pad = n => String(n).padStart(2, "0");
const day = offset => { const d = new Date(Date.now() + offset * 86400000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };

test.beforeEach(async () => {
  await reset("firestore.rules");
  for (const uid of ["ann", "bob"]) await person(uid);
  await person("pat", true);
});

test("logging a watch", async () => {
  await yes(log("ann"));
  await yes(log("ann", { titleId: "custom_abc", poster: null, year: "" }, "e2"), "a title of your own");
  await yes(log("ann", { titleId: 1399, isTV: true, rewatch: true }, "e3"), "a TV show, seen before");
  await yes(log("ann", { day: day(0) }, "e4"), "today");
  await yes(log("ann", { day: "1888-10-14" }, "e5"), "the oldest film's day");
  await no(log("ann", { day: day(3) }), "days ahead");
  await no(log("ann", { day: "1887-12-31" }), "before films");
  await no(log("ann", { day: "2026-02-30" }), "a day that doesn't exist");
  await no(log("ann", { day: "2026-2-3" }), "written another way");
  await no(log("ann", { rewatch: "yes" }), "seen before, not yes or no");
  await no(log("ann", { at: 5 }), "a made-up time");
  await no(log("ann", { note: "hi" }), "anything else");
  await no(log("ann", { title: "x".repeat(301) }), "a title far too long");
  await no(log("ann", {}, "e1", "bob"), "in someone else's diary");
  await no(log("ann", {}, "e1", null), "signed out");
  await commit("owner", ["deleted/bob", { at: 1 }]);
  await no(log("bob"), "a deleted account");
});

test("changing and removing one", async () => {
  await log("ann");
  await yes(change("ann", { day: "2026-11-30", rewatch: true }), "another day, seen before");
  await no(change("ann", { day: day(4) }), "to days ahead");
  await no(change("ann", { titleId: 1 }), "to another title");
  await no(change("ann", { at: 7 }), "when it was logged");
  await no(change("ann", { rewatch: true }, "e1", "bob"), "someone else's");
  await no(commit("bob", [`profiles/ann/diary/e1`, null]), "someone else deleting it");
  await yes(commit("ann", [`profiles/ann/diary/e1`, null]), "the owner deleting it");
});

test("seen by whoever can see the lists", async () => {
  await log("ann");
  await log("pat", {}, "p1");
  const all = (uid, owner) => query(uid, "diary", [], { under: `profiles/${owner}` });
  assert.equal(await all("bob", "ann"), 1, "a public diary");
  assert.equal(await all(null, "ann"), 1, "even signed out");
  assert.equal(await all("pat", "pat"), 1, "your own private one");
  assert.equal(await all("bob", "pat"), false, "a private one, not following");
  await follow("bob", "pat");
  assert.equal(await all("bob", "pat"), 1, "a private one, approved");
  assert.equal(await get("bob", "profiles/pat/diary/p1"), true);
});

test("deleting the account clears it, once the profile has gone", async () => {
  await log("ann");
  await commit("owner", ["deleted/ann", { at: 1 }], ["profiles/ann"]);
  assert.equal(await query("ann", "diary", [], { under: "profiles/ann" }), 1, "found to sweep");
  await yes(commit("ann", ["profiles/ann/diary/e1"]), "swept");
});

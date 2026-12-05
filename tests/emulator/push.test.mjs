// Run with: npm run test:rules (needs Java). Talks only to the local emulator.
import test from "node:test";
import assert from "node:assert/strict";
import { NOW, commit, get, reset } from "./client.mjs";

const yes = async (p, what) => assert.ok((await p) !== false, `${what || ""} should be allowed: ${commit.why || ""}`);
const no = async (p, what) => assert.equal(await p, false, `${what || ""} should be refused`);

const device = (uid, extra = {}, by = uid, id = "d1") =>
  commit(by, [`notify/${uid}/devices/${id}`, { token: "fcm-token", platform: "ios", updatedAt: NOW, ...extra }]);
const settings = (uid, data, by = uid) => commit(by, [`notify/${uid}`, data]);

test.beforeEach(async () => {
  await reset("firestore.rules");
  await commit("owner", ["profiles/ann", { movies: [], rev: 1, isPrivate: false }]);
});

test("my push settings are mine alone", async () => {
  await yes(settings("ann", { followers: true, approvals: true, likes: false, reviews: true }));
  await yes(get("ann", "notify/ann"), "reading my own");
  await no(get("bob", "notify/ann"), "someone else reading them");
  await no(settings("ann", { likes: false }, "bob"), "someone else changing them");
  await no(settings("ann", { likes: "no" }), "a kind that isn't on or off");
  await no(settings("ann", { likes: false, everything: true }), "a kind there isn't");
  await yes(commit("ann", ["notify/ann"]), "deleting them");
});

test("my devices: only I add, see or remove one", async () => {
  await yes(device("ann"));
  await yes(get("ann", "notify/ann/devices/d1"));
  await no(get("bob", "notify/ann/devices/d1"), "someone else reading a token");
  await no(device("ann", {}, "bob", "d2"), "someone else adding a device");
  await no(device("ann", { platform: "android" }, "ann", "d3"));
  await no(device("ann", { token: "" }, "ann", "d4"), "an empty token");
  await no(device("ann", { token: "x".repeat(4097) }, "ann", "d5"), "a token too long");
  await no(device("ann", { updatedAt: 5 }, "ann", "d6"), "a time that isn't the server's");
  await no(device("ann", { owner: "bob" }, "ann", "d7"), "anything more");
  await no(commit("bob", ["notify/ann/devices/d1"]), "someone else removing it");
  await yes(commit("ann", ["notify/ann/devices/d1"]), "removing it on signing out");
});

test("a deleted account adds no devices", async () => {
  await commit("owner", ["deleted/ann", { at: 1 }]);
  await no(device("ann"));
  await no(settings("ann", { likes: true }));
});

import test from "node:test";
import assert from "node:assert/strict";
import { confirmsDeletion, deleteAccount, deletionPhrase, finishDeletion } from "../src/core/deletion.mjs";

// A pretend account. `fails` names steps that fail; "erase answer" loses only the answer.
function account(...fails) {
  const a = { log: [], data: true, posts: true, login: true, lists: true, syncing: true, fails };
  const step = (name, act) => async () => {
    a.log.push(name);
    if (a.fails.includes(name)) throw new Error(name);
    return act && act();
  };
  a.steps = {
    reauthenticate: step("reauthenticate"),
    pause: () => { a.log.push("pause"); a.syncing = false; },
    sweep: step("sweep", () => { a.posts = false; }),
    erase: step("erase", () => { a.data = false; if (a.fails.includes("erase answer")) throw new Error("lost"); }),
    isErased: step("isErased", () => !a.data),
    removeLogin: step("removeLogin", () => { a.login = false; }),
    forget: () => { a.log.push("forget"); a.lists = false; },
    resume: () => { a.log.push("resume"); a.syncing = true; },
  };
  return a;
}
const run = a => deleteAccount(a.steps);

test("everything goes, in order", async () => {
  const a = account();
  assert.equal(await run(a), "deleted");
  assert.deepEqual(a.log, ["reauthenticate", "pause", "erase", "forget", "sweep", "removeLogin"]);
  assert.deepEqual([a.data, a.posts, a.login, a.lists], [false, false, false, false]);
});

test("not proving it's them changes nothing", async () => {
  const a = account("reauthenticate");
  await assert.rejects(run(a));
  assert.deepEqual(a.log, ["reauthenticate"]);
  assert.ok(a.data && a.posts && a.login && a.lists && a.syncing);
});

test("until the commit goes through nothing is touched, and it goes back to syncing", async () => {
  const a = account("erase");
  await assert.rejects(run(a));
  assert.ok(a.data && a.posts && a.login && a.lists && a.syncing);
  // Trying again works.
  a.fails = [];
  assert.equal(await run(a), "deleted");
});

test("an answer lost on the way is found out, and carried on from", async () => {
  const a = account("erase answer");
  assert.equal(await run(a), "deleted");
  assert.ok(!a.data && !a.login && !a.lists);
});

test("an answer lost and then no connection: lists stay here, and signing in finishes it", async () => {
  const a = account("erase answer", "isErased");
  await assert.rejects(run(a));
  assert.ok(!a.data && a.login && a.lists && a.syncing);
  a.fails = [];
  assert.equal(await finishDeletion(a.steps), "deleted");
  assert.ok(!a.login && !a.posts && a.lists);
});

test("another device that finishes it keeps its lists", async () => {
  const here = account("removeLogin");
  assert.equal(await run(here), "unfinished");
  const there = account();
  there.data = false;
  assert.equal(await finishDeletion(there.steps), "deleted");
  assert.ok(there.lists);
  assert.ok(!there.log.includes("forget"));
});

test("the sign-in not going leaves it unfinished, and signing in finishes it", async () => {
  const a = account("removeLogin");
  assert.equal(await run(a), "unfinished");
  assert.ok(!a.data && a.login && !a.lists && !a.syncing);
  a.fails = [];
  assert.equal(await finishDeletion(a.steps), "deleted");
  assert.ok(!a.login && !a.lists);
});

test("anything left behind holds the sign-in until it is gone", async () => {
  const a = account("sweep");
  assert.equal(await run(a), "unfinished");
  assert.ok(!a.data && a.posts && a.login && !a.lists);
  a.fails = [];
  assert.equal(await finishDeletion(a.steps), "deleted");
  assert.ok(!a.posts && !a.login && !a.lists);
});

test("signing in to an ordinary account does nothing", async () => {
  const a = account();
  assert.equal(await finishDeletion(a.steps), "active");
  assert.deepEqual(a.log, ["isErased"]);
  const b = account("isErased");
  await assert.rejects(finishDeletion(b.steps)); // couldn't tell: nothing is touched
  assert.ok(b.data && b.posts && b.login && b.lists && b.syncing);
});

test("what has to be typed", () => {
  assert.equal(deletionPhrase("ann"), "ann");
  assert.equal(deletionPhrase(null), "DELETE");
  for (const ok of ["ann", "@ann", " Ann "]) assert.ok(confirmsDeletion(ok, "ann"), ok);
  for (const bad of ["", "an", "ann2", "DELETE", "bob"]) assert.ok(!confirmsDeletion(bad, "ann"), bad);
  assert.ok(confirmsDeletion(" DELETE ", null));
  for (const bad of ["", "delete", "yes", "null", "undefined"]) assert.ok(!confirmsDeletion(bad, null), bad);
});

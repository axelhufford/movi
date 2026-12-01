import assert from "node:assert/strict";
import { test } from "node:test";
import { accountProof, joinExisting } from "../src/core/joining.mjs";

async function run({ empty = true, signIn = true, removes = true } = {}) {
  const log = [], answer = v => { if (v instanceof Error) throw v; return v; };
  const outcome = await joinExisting({
    isEmpty: async () => { log.push("check"); return answer(empty); },
    signIn: async () => { log.push("sign in"); return answer(signIn); },
    undo: async () => { log.push("undo"); },
    removeEmpty: async () => { log.push("remove"); if (!removes) throw new Error("offline"); },
  }).catch(e => e.message);
  return [outcome, log.join(", ")];
}

test("moves to the existing account", async () => assert.deepEqual(await run(), ["joined", "check, sign in, remove"]));
test("an account with a profile is never removed", async () => assert.deepEqual(await run({ empty: false }), ["in-use", "check"]));
test("not knowing is not empty", async () => assert.deepEqual(await run({ empty: new Error("offline") }), ["offline", "check"]));
test("changing their mind leaves everything", async () => assert.deepEqual(await run({ signIn: new Error("closed") }), ["closed", "check, sign in"]));
test("another new account is undone", async () => assert.deepEqual(await run({ signIn: false }), ["not-found", "check, sign in, undo"]));
test("a leftover doesn't stop them", async () => assert.deepEqual(await run({ removes: false }), ["leftover", "check, sign in, remove"]));
test("deleting asks Apple when it can", () => {
  assert.equal(accountProof(["google.com", "apple.com", "password"]), "apple");
  assert.equal(accountProof(["google.com", "password"]), "password");
  assert.equal(accountProof(["google.com"]), "google");
});

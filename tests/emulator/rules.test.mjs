// Run with: npm run test:rules (needs Java). Talks only to the local emulator.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.ok(host, "run through npm run test:rules");
const ADMIN = "lF7taXh4NETa3h2UPZI6SGnWWcj2";
const root = `http://${host}/v1/projects/demo-movi/databases/(default)/documents`;
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
// The emulator accepts unsigned sign-in tokens.
const as = uid => uid === "owner" ? "owner" : uid && `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: uid, user_id: uid, iat: 1, exp: 9999999999, aud: "demo-movi", iss: "https://securetoken.google.com/demo-movi" })}.`;
const value = v => Array.isArray(v) ? { arrayValue: { values: v.map(value) } }
  : typeof v === "string" ? { stringValue: v } : typeof v === "boolean" ? { booleanValue: v }
  : Number.isInteger(v) ? { integerValue: String(v) } : { mapValue: { fields: fields(v) } };
const fields = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, value(v)]));
async function call(uid, method, path, body) {
  const r = await fetch(path.startsWith("http") ? path : `${root}/${path}`, {
    method, body: body && JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...(uid ? { Authorization: "Bearer " + as(uid) } : {}) },
  });
  await r.text();
  return r.status;
}
const get = (uid, path) => call(uid, "GET", path);
const del = (uid, path) => call(uid, "DELETE", path);
// Like set(..., { merge: true }).
const merge = (uid, path, data) => call(uid, "PATCH", `${root}/${path}?${Object.keys(data).map(k => "updateMask.fieldPaths=" + k).join("&")}`, { fields: fields(data) });
const OK = 200, NO = 403;

async function useRules(file) {
  const content = readFileSync(new URL(`../../firebase/${file}`, import.meta.url), "utf8");
  const r = await fetch(`http://${host}/emulator/v1/projects/demo-movi:securityRules`, { method: "PUT", body: JSON.stringify({ rules: { files: [{ name: "firestore.rules", content }] } }) });
  assert.equal(r.status, 200, await r.text());
}

test.beforeEach(async () => {
  await useRules("rollout/2-sync.rules");
  await fetch(`http://${host}/emulator/v1/projects/demo-movi/databases/(default)/documents`, { method: "DELETE" });
  await merge("owner", "profiles/ann", { movies: ["1", "2"], rev: 4, isPrivate: false });
  await merge("owner", "profiles/old", { movies: ["1"], isPrivate: false }); // from before rev
  await merge("owner", "profiles/ann/backups/2026-11-30", { movies: ["1"] });
  await merge("owner", "activity/e1", { uid: "ann", type: "joined" });
});

test("a save must move rev forward by exactly one", async () => {
  assert.equal(await merge("ann", "profiles/ann", { movies: ["1"], rev: 5 }), OK);
  assert.equal(await merge("ann", "profiles/ann", { movies: ["9"], rev: 5 }), NO);
  assert.equal(await merge("ann", "profiles/ann", { movies: ["9"], rev: 7 }), NO);
});

test("a tab from before the new sync can't replace lists", async () => {
  assert.equal(await merge("ann", "profiles/ann", { movies: [] }), NO);
  assert.equal(await merge("old", "profiles/old", { movies: [] }), NO);
});

test("a profile from before rev starts at one", async () => {
  assert.equal(await merge("old", "profiles/old", { movies: ["1", "3"], rev: 1 }), OK);
});

test("nobody else can write or delete a profile; the admin can", async () => {
  for (const uid of ["bob", null]) {
    assert.equal(await merge(uid, "profiles/ann", { movies: [], rev: 5 }), NO);
    assert.equal(await del(uid, "profiles/ann"), NO);
    assert.equal(await merge(uid, "profiles/new", { movies: [], rev: 1 }), NO);
  }
  assert.equal(await merge(ADMIN, "profiles/ann", { movies: ["1"], rev: 5 }), OK);
  assert.equal(await del(ADMIN, "profiles/ann"), OK);
});

test("a new account can create its profile", async () => {
  assert.equal(await merge("new", "profiles/new", { movies: ["1"], rev: 1 }), OK);
});

test("profiles and activity can be read signed out, as today", async () => {
  assert.equal(await get(null, "profiles/ann"), OK);
  assert.equal(await get(null, "activity/e1"), OK);
});

test("backups are the owner's alone and can't be changed", async () => {
  const path = "profiles/ann/backups/2026-11-30";
  assert.equal(await get("ann", path), OK);
  assert.equal(await merge("ann", "profiles/ann/backups/2026-12-01", { movies: ["1"] }), OK);
  assert.equal(await merge("ann", path, { movies: [] }), NO);
  for (const uid of ["bob", ADMIN, null]) {
    assert.equal(await get(uid, path), NO);
    assert.equal(await merge(uid, "profiles/ann/backups/2026-12-02", { movies: [] }), NO);
    assert.equal(await del(uid, path), NO);
  }
  assert.equal(await del("ann", path), OK);
});

test("activity can only be posted as yourself, and never edited", async () => {
  assert.equal(await merge("ann", "activity/a", { uid: "ann", type: "ranked" }), OK);
  assert.equal(await merge("bob", "activity/b", { uid: "ann", type: "ranked" }), NO);
  assert.equal(await merge(null, "activity/c", { uid: "ann", type: "ranked" }), NO);
  assert.equal(await merge("ann", "activity/e1", { type: "ranked" }), NO);
  for (const uid of ["bob", "ann", ADMIN]) assert.equal(await del(uid, "activity/e1"), NO);
});

test("anything else is closed", async () => {
  assert.equal(await merge("ann", "other/x", { a: "b" }), NO);
});

// ─── The rollout, step by step ──────────────────────────────
const newSite = rev => merge("ann", "profiles/ann", { movies: ["1"], rev, removed: { movies: ["2"] }, isPrivate: false });
const oldSite = () => merge("ann", "profiles/ann", { movies: ["1"], isPrivate: false });
const backup = () => merge("ann", "profiles/ann/backups/2026-12-05", { movies: ["1"] });

test("under today's rules the new site can save, and only backups are refused", async () => {
  await useRules("rollout/0-live-2026-04-19.rules");
  assert.equal(await newSite(5), OK);
  assert.equal(await backup(), NO);
});

test("step 1: both sites can save, and backups work", async () => {
  await useRules("rollout/1-backups.rules");
  assert.equal(await newSite(5), OK);
  assert.equal(await oldSite(), OK);
  assert.equal(await backup(), OK);
  assert.equal(await merge("ann", "profiles/ann/backups/2026-12-05", { movies: [] }), NO);
  assert.equal(await get("bob", "profiles/ann/backups/2026-12-05"), NO);
});

test("step 2: the new site can save and the old one can't", async () => {
  assert.equal(await newSite(5), OK);
  assert.equal(await oldSite(), NO);
  assert.equal(await backup(), OK);
});

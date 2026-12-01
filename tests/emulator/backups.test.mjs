// Run with: npm run test:rules (needs Java). Talks only to the local emulator.
import test from "node:test";
import assert from "node:assert/strict";
import { createCloud } from "../../src/cloud.mjs";
import { NOW, commit, get, reset, root, token } from "./client.mjs";

const day = n => new Date(Date.UTC(2026, 9, n)).toISOString().slice(0, 10);
const days = n => Array.from({ length: n }, (_, i) => day(i + 1));
// About as big as a real one.
const copy = label => ({ label, movies: Array.from({ length: 500 }, (_, i) => `${label} title ${i} ${"x".repeat(80)}`) });

// The parts of the SDK a backup uses, over REST as `uid`, so the rules apply.
function cloudFor(uid) {
  const backups = owner => ({
    doc: id => {
      const path = `profiles/${owner}/backups/${id}`;
      return {
        async get() { return { exists: await get(uid, path) }; },
        async set(data) { assert.ok(await commit(uid, [path, data]), commit.why); },
        async delete() { assert.ok(await commit(uid, [path]), commit.why); },
      };
    },
  });
  return createCloud({
    db: { collection: () => ({ doc: owner => ({ collection: () => backups(owner) }) }) },
    firebase: { firestore: { FieldValue: { serverTimestamp: () => NOW } } },
    identity: () => ({}), documents: root, token: async () => token(uid),
  });
}

async function held(uid) {
  const r = await fetch(`${root}/profiles/${uid}/backups?pageSize=300`, { headers: { Authorization: "Bearer owner" } });
  return ((await r.json()).documents || []).map(d => [d.name.split("/").pop(), d]);
}
const labels = async uid => (await held(uid)).map(([id]) => id).sort();
const fill = async (uid, ids) => { for (const id of ids) assert.ok(await commit("owner", [`profiles/${uid}/backups/${id}`, copy(id)])); };

test.beforeEach(() => reset("firestore.rules"));

test("34 backups become the newest 30, downloading no one's lists to find out", async () => {
  await fill("ann", days(33));
  await fill("bob", days(33));
  const kept = Object.fromEntries(await held("ann")), bobs = await held("bob");

  let bytes = 0;
  const real = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const r = await real(url, options);
    if (String(url).endsWith(":runQuery")) bytes += (await r.clone().text()).length;
    return r;
  };
  try { await cloudFor("ann").backup("ann", copy("new"), day(34)); } finally { globalThis.fetch = real; }

  assert.ok(bytes > 0 && bytes < 20000, `${bytes} bytes to find the extras`);
  assert.deepEqual(await labels("ann"), days(34).slice(4));
  for (const [id, doc] of await held("ann")) if (id !== day(34)) assert.deepEqual(doc, kept[id]);
  assert.deepEqual(await held("bob"), bobs);
});

test("30 or fewer are all kept", async () => {
  await fill("ann", days(29));
  await cloudFor("ann").backup("ann", copy("new"), day(30));
  assert.deepEqual(await labels("ann"), days(30));
});

test("a label with a time sorts with its day, and a taken one isn't overwritten", async () => {
  const ids = [...days(31), `${day(1)}T10-00-00`, `${day(31)}T10-00-00`];
  await fill("ann", ids);
  await cloudFor("ann").backup("ann", copy("new"), day(31));
  assert.deepEqual(await labels("ann"), ids.sort().slice(3));
  const [, taken] = (await held("ann")).find(([id]) => id === day(31));
  assert.equal(taken.fields.label.stringValue, day(31));
});

test("someone else's backups can't be listed or thinned", async () => {
  await fill("ann", days(33));
  await assert.rejects(cloudFor("bob").backup("ann", copy("new"), day(1)));
  assert.equal((await labels("ann")).length, 33);
});

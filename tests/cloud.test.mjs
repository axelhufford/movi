import test from "node:test";
import assert from "node:assert/strict";
import { createCloud } from "../src/cloud.mjs";

const day = n => new Date(Date.UTC(2026, 9, n)).toISOString().slice(0, 10);

// Backups held in memory. `answer` is what the server says when asked for their ids.
function world(labels, answer) {
  const held = new Map(labels.map(l => [l, { movies: [l] }])), deleted = [];
  const doc = id => ({
    async get() { return { exists: held.has(id) }; },
    async set(data) { held.set(id, data); },
    async delete() { deleted.push(id); held.delete(id); },
  });
  const backups = { doc, get() { throw new Error("downloaded every backup"); } };
  const db = { collection: () => ({ doc: () => ({ collection: () => backups }) }) };
  const requests = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, { headers, body }) => {
    requests.push({ url, headers, query: JSON.parse(body).structuredQuery });
    const rows = [...held.keys()].sort().map(id => ({ document: { name: `projects/p/databases/(default)/documents/profiles/ann/backups/${id}` }, readTime: "t" }));
    return answer ? answer(rows) : Response.json(rows.length ? rows : [{ readTime: "t" }]);
  };
  const cloud = createCloud({
    db, firebase: { firestore: { FieldValue: { serverTimestamp: () => "now" } } }, identity: () => ({}),
    documents: "https://db/documents", token: async uid => "token-" + uid,
  });
  return {
    held, deleted, requests,
    async backup(label) { try { await cloud.backup("ann", { movies: ["new"] }, label); } finally { globalThis.fetch = real; } },
  };
}
const days = n => Array.from({ length: n }, (_, i) => day(i + 1));

test("only the ids of backups are asked for, as the account itself", async () => {
  const w = world(days(3));
  await w.backup(day(4));
  assert.equal(w.requests.length, 1);
  assert.equal(w.requests[0].url, "https://db/documents/profiles/ann:runQuery");
  assert.equal(w.requests[0].headers.Authorization, "Bearer token-ann");
  assert.deepEqual(w.requests[0].query.select, { fields: [{ fieldPath: "__name__" }] });
  assert.deepEqual(w.requests[0].query.from, [{ collectionId: "backups" }]);
});

test("the newest 30 are kept and nothing else is deleted", async () => {
  for (const [before, gone] of [[0, 0], [1, 0], [28, 0], [29, 0], [30, 1], [33, 4]]) {
    const w = world(days(before));
    await w.backup(day(before + 1));
    assert.deepEqual(w.deleted.sort(), days(gone), `${before} before`);
    assert.deepEqual([...w.held.keys()].sort(), days(before + 1).slice(gone), `${before} before`);
  }
});

test("a label that's taken keeps what it holds, and extras still go", async () => {
  const w = world(days(32));
  await w.backup(day(32));
  assert.deepEqual(w.held.get(day(32)), { movies: [day(32)] });
  assert.deepEqual(w.deleted.sort(), days(2));
});

test("nothing is deleted unless the ids came back", async () => {
  const bad = [
    () => new Response("no", { status: 403 }),
    () => Response.json([{ error: { code: 7 } }], { status: 403 }),
    rows => Response.json([...rows, { error: { code: 14 } }]),
    () => new Response("[{", { status: 200 }),
    () => { throw new TypeError("offline"); },
  ];
  for (const answer of bad) {
    const w = world(days(33), answer);
    await assert.rejects(w.backup(day(34)));
    assert.deepEqual(w.deleted, []);
    assert.equal(w.held.size, 34); // the new copy is still made
  }
});

test("an answer cut short can only delete fewer", async () => {
  const w = world(days(33), rows => Response.json(rows.slice(0, 31)));
  await w.backup(day(34));
  assert.deepEqual(w.deleted, [day(1)]);
});

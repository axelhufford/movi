// A small Firestore REST client for the emulator, with made-up sign-ins.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.ok(host, "run through npm run test:rules");
export const ADMIN = "lF7taXh4NETa3h2UPZI6SGnWWcj2";
const project = `projects/demo-movi/databases/(default)/documents`;
export const root = `http://${host}/v1/${project}`;
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
// The emulator accepts unsigned sign-in tokens.
export const token = uid => uid === "owner" ? "owner" : `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: uid, user_id: uid, iat: 1, exp: 9999999999, aud: "demo-movi", iss: "https://securetoken.google.com/demo-movi" })}.`;

export const NOW = Symbol("server time");
// A time someone read earlier and writes back, to the microsecond as Firestore keeps it.
class Time { constructor(iso) { this.iso = iso; } }
export const at = iso => new Time(iso);
const value = v => v === null ? { nullValue: null } : v instanceof Time ? { timestampValue: v.iso } : Array.isArray(v) ? { arrayValue: { values: v.map(value) } }
  : typeof v === "string" ? { stringValue: v } : typeof v === "boolean" ? { booleanValue: v }
  : Number.isInteger(v) ? { integerValue: String(v) } : { mapValue: { fields: fields(v) } };
const fields = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== NOW).map(([k, v]) => [k, value(v)]));

async function call(uid, method, url, body) {
  const r = await fetch(url, { method, body: body && JSON.stringify(body), headers: { "Content-Type": "application/json", ...(uid ? { Authorization: "Bearer " + token(uid) } : {}) } });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  const error = Array.isArray(json) ? json.find(x => x.error) : json && json.error && json;
  return { ok: r.ok && !error, status: r.status, json, why: error && error.error && error.error.message };
}

// Waits for the clock to move. On Windows two saves in a row can get the same time, and
// the one already stored would then pass for the second one's.
export const nextTick = () => new Promise(done => setTimeout(done, 50));

export const get = async (uid, path) => (await call(uid, "GET", `${root}/${path}`)).ok;

export const status = async (uid, path) => (await call(uid, "GET", `${root}/${path}`)).status;

// Writes in one commit. A write is [path, data] (replace), [path, data, "merge"]
// or [path] (delete). NOW fields are set to the server's time.
export async function commit(uid, ...writes) {
  const r = await call(uid, "POST", `${root}:commit`, { writes: writes.map(([path, data, mode]) => {
    const name = `${project}/${path}`;
    if (!data) return { delete: name };
    const times = Object.keys(data).filter(k => data[k] === NOW);
    return {
      update: { name, fields: fields(data) },
      ...(mode === "merge" ? { updateMask: { fieldPaths: Object.keys(data).filter(k => data[k] !== NOW) } } : {}),
      ...(times.length ? { updateTransforms: times.map(fieldPath => ({ fieldPath, setToServerValue: "REQUEST_TIME" })) } : {}),
    };
  }) });
  commit.why = r.why;
  return r.ok;
}

export const where = (field, op, v) => ({ fieldFilter: { field: { fieldPath: field }, op, value: value(v) } });

// The number of documents, or false if refused.
// `under` asks within one document's collection ("activity/p1"); `everywhere` asks
// every collection of that name (a collection group).
export async function query(uid, collection, filters, { order, limit = 50, under, everywhere = false } = {}) {
  const r = await call(uid, "POST", `${root}${under ? "/" + under : ""}:runQuery`, { structuredQuery: {
    from: [{ collectionId: collection, ...(everywhere ? { allDescendants: true } : {}) }],
    ...(filters.length ? { where: { compositeFilter: { op: "AND", filters } } } : {}),
    ...(order ? { orderBy: [{ field: { fieldPath: order }, direction: "DESCENDING" }] } : {}),
    limit,
  } });
  query.why = r.why;
  return r.ok ? r.json.filter(x => x.document).length : false;
}

// What every version of the website and the app sends for a post.
export const post = (uid, extra) => ({ uid, displayName: uid, photoURL: null, visibility: "public", timestamp: NOW, type: "joined", movie: null, rank: null, count: null, ...extra });
export const ranked = (uid, extra) => post(uid, { type: "ranked", movie: { id: 949, title: "Heat", poster: "/heat.jpg" }, rank: 3, ...extra });

export async function reset(rules) {
  const content = readFileSync(new URL(`../../firebase/${rules}`, import.meta.url), "utf8");
  const r = await fetch(`http://${host}/emulator/v1/projects/demo-movi:securityRules`, { method: "PUT", body: JSON.stringify({ rules: { files: [{ name: "firestore.rules", content }] } }) });
  assert.equal(r.status, 200, await r.text());
  await fetch(`http://${host}/emulator/v1/projects/demo-movi/databases/(default)/documents`, { method: "DELETE" });
}

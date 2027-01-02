import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { handleProfile, parseProfilePath } from "../functions/_profile.js";
import { qr } from "../src/core/qr.mjs";

const HOME = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const env = { ASSETS: { fetch: async req => (new URL(req.url).pathname === "/" ? new Response(HOME, { headers: { ETag: "x" } }) : new Response("no", { status: 404 })) } };
const get = (path, init) => handleProfile({ request: new Request("https://movirank.com" + path, init), env });

test("reads only profile addresses", () => {
  assert.equal(parseProfilePath("/u/Axel_1"), "axel_1");
  assert.equal(parseProfilePath("/u/@axel/"), "axel");
  for (const p of ["/u/", "/u/ab", "/u/a.b", "/u/axel/x", "/u/" + "x".repeat(21), "/user/axel", "/u/<b>"]) assert.equal(parseProfilePath(p), null, p);
});

test("a profile link has its own preview and still runs the app", async () => {
  const res = await get("/u/Axel");
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex");
  assert.equal(res.headers.get("ETag"), null);
  assert.match(html, /<meta property="og:title" content="@axel on Movirank" \/>/);
  assert.match(html, /<title>@axel · Movirank<\/title>/);
  assert.match(html, /href="https:\/\/movirank\.com\/u\/axel"/);
  // The app finds the home page's tab title, to put back on leaving the profile.
  const home = HOME.match(/<title>(.*?)<\/title>/)[1];
  assert.ok(html.includes(`<script>document.title = ${JSON.stringify(home)};</script>\n  <script src="/app.js`));
  assert.match(html, /<script src="\/app\.js\?v=\w+">/);
});

test("a compare link has its own preview too", async () => {
  const res = await get("/compare/Axel?type=tv"), html = await res.text();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex");
  assert.match(html, /<meta property="og:title" content="Compare your taste with @axel" \/>/);
  assert.match(html, /href="https:\/\/movirank\.com\/compare\/axel"/);
  assert.match(html, /<title>Compare with @axel · Movirank<\/title>/);
  assert.equal((await get("/compare/ab")).status, 404);
  assert.ok(JSON.parse(readFileSync(new URL("../_routes.json", import.meta.url))).include.includes("/compare/*"));
});

test("anything else there is left alone", async () => {
  for (const [path, init] of [["/u/ab", {}], ["/u/axel", { method: "POST" }]]) assert.equal((await get(path, init)).status, 404);
});

test("QR codes are square, the right size, and refuse what can't fit", () => {
  for (const [length, size] of [[1, 21], [14, 21], [26, 25], [42, 29], [62, 33], [84, 37], [106, 41]]) {
    const rows = qr("x".repeat(length));
    assert.equal(rows.length, size);
    assert.ok(rows.every(r => r.length === size && r.every(c => typeof c === "boolean")));
  }
  assert.throws(() => qr("x".repeat(107)));
});

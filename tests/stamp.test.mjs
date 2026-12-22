import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { stamp } from "../scripts/stamp.mjs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("every script on the page is named by its current contents (run npm run build)", () => {
  assert.equal(stamp(html), html);
  assert.equal((html.match(/<script src="\/[\w-]+\.js\?v=[0-9a-f]{10}">/g) || []).length, 7);
  assert.ok(!/<script src="\/?[\w-]+\.js">/.test(html));
});

test("the ZIP reader, which src/app.jsx fetches when it's needed, is named by its version", () => {
  const [, version] = readFileSync(new URL("../jszip.js", import.meta.url), "utf8").match(/JSZip v([\d.]+)/);
  assert.ok(readFileSync(new URL("../src/app.jsx", import.meta.url), "utf8").includes(`"/jszip.js?v=${version}"`));
});

test("stamping again changes nothing", () => {
  assert.equal(stamp(stamp(html)), stamp(html));
});

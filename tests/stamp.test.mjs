import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { stamp } from "../scripts/stamp.mjs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("every script on the page is named by its current contents (run npm run build)", () => {
  assert.equal(stamp(html), html);
  assert.equal((html.match(/<script src="\/[\w-]+\.js\?v=[0-9a-f]{10}">/g) || []).length, 5);
  assert.ok(!/<script src="\/?[\w-]+\.js">/.test(html));
});

test("stamping again changes nothing", () => {
  assert.equal(stamp(stamp(html)), stamp(html));
});

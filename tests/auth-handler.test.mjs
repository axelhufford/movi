import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { onRequest } from "../functions/__/auth/handler.js";

const file = readFileSync(new URL("../__/auth/handler.html", import.meta.url), "utf8");
const env = { ASSETS: { fetch: async () => new Response(file, { headers: { "Content-Type": "text/html" } }) } };
const send = (method, body) => onRequest({ request: new Request("https://movirank.com/__/auth/handler", { method, body }), env });

test("what Apple posts reaches the helper page", async () => {
  const body = "state=AMbdmDm_x-1.2&code=c1.0.r.x&id_token=eyJ.abc-_.sig&user=%7B%22name%22%3A%7B%7D%7D";
  const response = await send("POST", body), html = await response.text();
  assert.equal(response.status, 200);
  assert.ok(html.includes(`var POST_BODY = '${body}';`));
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("nothing posted can run as code", async () => {
  for (const body of ["a=';alert(1)//", "a=</script><script>", "a=\\", "a=\n", "x".repeat(16385)]) assert.equal((await send("POST", body)).status, 400, body.slice(0, 20));
  assert.ok((await (await send("POST", "a=$&$1")).text()) === "Bad request");
});

test("the page itself is as it was", async () => assert.equal(await (await send("GET")).text(), file));

test("Cloudflare sends this address to the function", () => {
  assert.ok(JSON.parse(readFileSync(new URL("../_routes.json", import.meta.url))).include.includes("/__/auth/handler"));
});

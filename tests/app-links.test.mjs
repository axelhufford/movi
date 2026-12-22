import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/.well-known/apple-app-site-association.js";

const ID = "AB12CD34EF.com.movirank.movi";

test("tells iPhones which links the app opens", async () => {
  const response = await onRequest({ env: { APPLE_APP_ID: ID } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "application/json");
  const body = await response.json();
  const details = body.applinks.details[0];
  assert.deepEqual(details.appIDs, [ID]);
  assert.deepEqual(details.components.map(c => c["/"]), ["/u/*", "/movie/*", "/tv/*", "/"]);
  // Not ?u=<account id>, which the released app opens and shows nothing for.
  assert.deepEqual(details.components.filter(c => c["?"]).map(c => c["?"]), [{ user: "?*" }]);
});

test("answers 404 until the app's id is set, so links keep opening the website", async () => {
  for (const env of [{}, { APPLE_APP_ID: "" }, { APPLE_APP_ID: "com.movirank.movi" }, { APPLE_APP_ID: "AB12CD34EF.com.other.app" }]) {
    assert.equal((await onRequest({ env })).status, 404);
  }
});

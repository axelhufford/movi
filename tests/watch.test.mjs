import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countryName, watchOptions, watchRegion } from "../src/core/watch.mjs";

const cases = JSON.parse(readFileSync(new URL("../shared/fixtures/watch.json", import.meta.url)));

test("where to watch still matches the fixtures the app replays", () => {
  for (const c of cases) {
    if ("country" in c) assert.equal(countryName(c.country), c.name);
    else if ("locale" in c) assert.equal(watchRegion(c.locale), c.region);
    else assert.deepEqual(watchOptions(c.results, c.region), c.expected);
  }
});

test("a service shows once, in its best row", () => {
  const p = (id, name, priority) => ({ provider_id: id, provider_name: name, display_priority: priority, logo_path: "/x.png" });
  const found = watchOptions({ US: { flatrate: [p(8, "Netflix", 1)], rent: [p(8, "Netflix", 1), p(2, "Apple TV", 3)], ads: [p(73, "Tubi", 2)] } }, "us");
  assert.deepEqual(found.stream.map(x => x.name), ["Netflix"]);
  assert.deepEqual(found.free.map(x => x.name), ["Tubi"]);
  assert.deepEqual(found.buy.map(x => x.name), ["Apple TV"]);
  assert.equal(found.link, null);
});

test("the country comes from the browser's language", () => {
  assert.equal(watchRegion("en-GB"), "GB");
  assert.equal(watchRegion("fr"), "US");
  assert.equal(watchRegion(undefined), "US");
});

test("the country is named as it reads in a sentence", () => {
  assert.equal(countryName("US"), "the United States");
  assert.equal(countryName("GB"), "the United Kingdom");
  assert.equal(countryName("FR"), "France");
  assert.equal(countryName("HK"), "Hong Kong");
  assert.equal(countryName(""), "");
  assert.equal(countryName("XQ"), "");
});

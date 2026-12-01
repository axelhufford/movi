import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { build } from "esbuild";
import { TROPHY_DESCRIPTIONS, computePersonalBadges, computeTrophies } from "../src/core/awards.mjs";

const title = (id, extra = {}) => ({ id, title: "Title " + id, year: "1994", genre: "Drama", rating: 7, ...extra });
const person = (uid, movies, tvShows = [], extra = {}) => ({ uid, displayName: uid, movies, tvShows, movieCount: movies.length, tvShowCount: tvShows.length, watchlistCount: 0, tvWatchlistCount: 0, ...extra });
const range = (from, count, extra) => Array.from({ length: count }, (_, i) => title(from + i, extra));
const group = [person("ann", range(1, 20, { genre: "Horror" })), person("bo", range(5, 12)), person("cy", range(1, 3), range(50, 10))];

test("awards go to whoever earned them", () => {
  const won = new Map(computeTrophies(group).map(t => [t.name, t.winner.uid]));
  assert.equal(won.get("Film Buff"), "ann");
  assert.equal(won.get("Binge King"), "cy");
  assert.equal(won.get("Horror Fanatic"), "ann");
  for (const name of won.keys()) assert.ok(TROPHY_DESCRIPTIONS[name], name);
  assert.deepEqual(computeTrophies([group[0]]), []);
});

test("everyone gets one badge and no label is given twice", () => {
  const badges = computePersonalBadges([...group, person("new", [])]);
  assert.equal(badges.size, 4);
  const labels = [...badges.values()].map(b => b.label);
  assert.equal(new Set(labels).size, labels.length);
  assert.equal(badges.get("new").label, "Fresh Face");
});

// The app carries a built copy. Rebuild it with: npm run ios:awards
test("the iPhone app's copy is up to date and gives the same awards", async () => {
  const file = new URL("../ios/Movi/Resources/awards.js", import.meta.url);
  const fresh = await build({ entryPoints: ["src/core/awards-ios.mjs"], absWorkingDir: new URL("..", import.meta.url).pathname, bundle: true, format: "iife", target: "es2020", charset: "utf8", write: false });
  assert.equal(readFileSync(file, "utf8"), fresh.outputFiles[0].text);
  const context = vm.createContext({});
  vm.runInContext(readFileSync(file, "utf8"), context);
  const out = JSON.parse(context.moviAwards(JSON.stringify(group)));
  assert.deepEqual(out.trophies.map(t => [t.name, t.winners[0], t.detail]), computeTrophies(group).map(t => [t.name, t.winner.uid, t.detail]));
  assert.deepEqual(out.badges, Object.fromEntries(computePersonalBadges(group)));
});

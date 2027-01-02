import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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

test("each TV genre award goes by a genre TMDB gives shows", () => {
  const app = readFileSync(new URL("../src/app.jsx", import.meta.url), "utf8");
  const genres = [...app.match(/const TV_GENRE_MAP = \{([^}]+)\}/)[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  const given = Object.fromEntries(genres.map(genre => {
    const badge = computePersonalBadges([person("ann", [], range(1, 12, { genre }))]).get("ann");
    return [genre, badge.tooltip === "100% of their ranked TV shows are " + genre ? badge.label : null];
  }));
  assert.equal(given["Sci-Fi & Fantasy"], "Sci-Fi Showrunner");
  assert.equal(given["Action & Adventure"], "TV Action Fan");
  assert.equal(given.Mystery, "Edge-of-Seat Fan");
  // All nine can be won: none waits for a genre that no show has.
  const code = readFileSync(new URL("../src/core/awards.mjs", import.meta.url), "utf8");
  const wanted = [...code.match(/var TV_GENRES = \[([^\]]+)\]/)[1].matchAll(/g: "([^"]+)", +e: "[^"]+", l: "([^"]+)"/g)];
  assert.equal(wanted.length, 9);
  for (const [, genre, label] of wanted) assert.equal(given[genre], label);
});

const shown = people => [...computeTrophies(people).flatMap(t => [t.name, t.detail, TROPHY_DESCRIPTIONS[t.name]]), ...[...computePersonalBadges(people).values()].flatMap(b => [b.label, b.tooltip])];

test("award texts count one as one, and claim only what was compared", () => {
  const one = [person("ann", [title(1)], [title(50)], { watchlistCount: 1, tvWatchlistCount: 0 }), person("bo", [], [], { tvWatchlistCount: 1 })];
  const texts = [...shown(one), ...shown(group), ...shown([...group, person("dee", range(1, 9, { year: "1931" })), ...one])];
  assert.ok(texts.includes("1 movie") && texts.includes("1 TV show"));
  for (const text of texts) {
    assert.doesNotMatch(text, /^1 \w+s\b|community|compatib|users|[!—–"']/, text);
  }
});

test("the top five's lowest rating isn't pinned on one place", () => {
  const rated = [9, 6.8, 8, 8.5, 7.2].map((rating, i) => title(i + 1, { rating, year: String(1950 + i * 13), genre: "G" + (i % 4) }));
  const badges = [...computePersonalBadges([person("ann", rated)]).values()];
  assert.equal(badges.length, 1);
  assert.ok(!badges[0].tooltip.includes("#5"));
});

// The app carries a built copy. Rebuild it with: npm run ios:awards
test("the iPhone app's copy is up to date and gives the same awards", async () => {
  const file = new URL("../ios/Movi/Resources/awards.js", import.meta.url);
  const fresh = await build({ entryPoints: ["src/core/awards-ios.mjs"], absWorkingDir: fileURLToPath(new URL("..", import.meta.url)), bundle: true, format: "iife", target: "es2020", charset: "utf8", write: false });
  assert.equal(readFileSync(file, "utf8"), fresh.outputFiles[0].text);
  const context = vm.createContext({});
  vm.runInContext(readFileSync(file, "utf8"), context);
  const out = JSON.parse(context.moviAwards(JSON.stringify(group)));
  assert.deepEqual(out.trophies.map(t => [t.name, t.winners[0], t.detail]), computeTrophies(group).map(t => [t.name, t.winner.uid, t.detail]));
  assert.deepEqual(out.badges, Object.fromEntries(computePersonalBadges(group)));
});

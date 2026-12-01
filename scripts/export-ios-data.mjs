// Turns movies.js and tvshows.js into the iPhone app's bundled search data.
// Run after changing either list: node scripts/export-ios-data.mjs
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const context = {};
vm.createContext(context);
for (const file of ["movies.js", "tvshows.js"]) {
  // Top-level const doesn't land on the context, so make it var.
  vm.runInContext(readFileSync(new URL(file, root), "utf8").replace(/^const /gm, "var "), context);
}
for (const [name, rows] of [["movies", context.MOVIE_DATA], ["tvshows", context.TV_DATA]]) {
  const seen = new Set();
  const out = rows.filter(([id]) => !seen.has(id) && seen.add(id))
    .map(([id, title, year, genre, poster]) => ({ id, title, year: String(year), genre, poster }));
  writeFileSync(new URL(`ios/Movi/Resources/${name}.json`, root), "[\n" + out.map(m => JSON.stringify(m)).join(",\n") + "\n]\n");
  console.log(name, out.length);
}

// The website's starting list of popular titles.
const app = readFileSync(new URL("src/app.jsx", root), "utf8");
const ids = name => JSON.parse(app.match(new RegExp(`const ${name} = (\\[[\\d,]+\\]);`))[1]);
const popular = { movies: ids("POPULAR_MOVIE_IDS"), tv: ids("POPULAR_TV_IDS") };
writeFileSync(new URL("ios/Movi/Resources/popular.json", root), JSON.stringify(popular) + "\n");
console.log("popular", popular.movies.length, popular.tv.length);

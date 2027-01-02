import { test } from "node:test";
import assert from "node:assert/strict";
import { browseLists, bundled, createBrowse, favorites, mixed } from "../src/core/browse.mjs";

const T = (id, year = "2000", genre = "Drama") => ({ id, title: "T" + id, year, genre, poster: "/p" });
const ids = list => list.map(m => m.id);
const range = (from, count) => Array.from({ length: count }, (_, i) => T(from + i));
// TMDB with `pages` pages of 20 for every list, each list's ids starting at its own thousand.
function fakeTMDB(pages = 5) {
  const asked = [], starts = new Map();
  const tmdb = { asked, down: false, async fetchPage(path, query, page) {
    asked.push(path + " " + page);
    if (tmdb.down) throw new Error("offline");
    const key = path + JSON.stringify(query);
    if (!starts.has(key)) starts.set(key, (starts.size + 1) * 1000);
    return { movies: range(starts.get(key) + (page - 1) * 20, 20), totalPages: pages };
  } };
  return tmdb;
}
const make = (tmdb, more) => createBrowse({ isTV: false, today: () => "2026-06-15", catalog: [], popular: [], fetchPage: tmdb.fetchPage, ...more });

test("the lists are the app's, in its order", () => {
  assert.deepEqual(browseLists(false, "2026-06-15").map(l => l.title),
    ["Movies You May Like", "Popular", "Highest Rated", "New Releases", "Horror", "Animation", "Comedy", "Romance", "Classics"]);
  assert.deepEqual(browseLists(true, "2026-06-15").map(l => l.title),
    ["Shows You May Like", "Popular", "Highest Rated", "New Releases", "Drama", "Comedy", "Animation", "Sci-Fi & Fantasy", "Classics"]);
  assert.deepEqual(browseLists(true, "2026-06-15")[3].query, { sort_by: "popularity.desc", "first_air_date.gte": "2025-01-01", "first_air_date.lte": "2026-06-15" });
});

test("suggestions take turns between favorites and skip typed-in titles", async () => {
  assert.deepEqual(favorites([T(1), T(2)]), []);
  assert.deepEqual(favorites([T(1), T("custom_9"), T(2), T(3), T(4), T(5), T(6)]), [1, 2, 3, 4, 5]);
  assert.deepEqual(ids(mixed([[T(1), T(2)], [T(1), T(3), T(4)]])), [1, 2, 3, 4]);
  const tmdb = fakeTMDB(), browse = make(tmdb);
  await browse.load([T(1), T(2), T(3)]);
  assert.ok(tmdb.asked.includes("movie/1/recommendations 1"));
  assert.ok(!tmdb.asked.some(a => a.includes("similar")));
  assert.deepEqual(ids(browse.shelves.forYou.movies).slice(0, 3).map(id => id % 1000), [0, 0, 0]);
});

test("nothing is skipped between the first titles and the next ones", async () => {
  const browse = make(fakeTMDB());
  await browse.load([]);
  const first = ids(browse.shelves.popular.movies);
  await browse.loadMore("popular", new Set());
  await browse.loadMore("popular", new Set());
  assert.deepEqual(ids(browse.shelves.popular.movies), Array.from({ length: 60 }, (_, i) => first[0] + i));
});

test("someone who has ranked a lot gets more pages, up to a limit", async () => {
  // Five requests for suggestions come first, so Popular's ids start at 6000.
  const browse = make(fakeTMDB(50));
  await browse.load(range(6000, 30));
  assert.equal(browse.shelves.popular.movies[0].id, 6000);
  assert.equal(browse.shelves.popular.movies.length, 60);
  const all = make(fakeTMDB(50));
  await all.load(range(6000, 2000));
  assert.equal(all.shelves.popular.movies.length, 120);
});

test("Movirank's own titles stand in only when TMDB can't be reached", async () => {
  const catalog = [T(1, "2026"), T(9, "2027"), T(2, "1980", "Horror"), T(3, "1980", "Horror")];
  const tmdb = fakeTMDB(), browse = make(tmdb, { catalog, popular: [3, 1, 3, 99] });
  tmdb.down = true;
  await browse.load([T(2)]);
  assert.equal(browse.offline, true);
  assert.deepEqual(ids(browse.shelves.popular.movies), [3, 1]);
  assert.deepEqual(ids(browse.shelves.newReleases.movies), [1]);
  assert.deepEqual(ids(browse.shelves.genre27.movies), [3]);
  assert.deepEqual(browse.shelves.acclaimed.movies, []);
  tmdb.down = false;
  await browse.load([T(2)]);
  assert.equal(browse.offline, false);
  assert.ok(browse.shelves.popular.movies.every(m => m.id >= 1000));
});

test("offline suggestions share a genre and a decade with the top half", () => {
  const list = browseLists(false, "2026-06-15")[0];
  const ranked = [T(1, "1994", "Crime"), T(2, "1995", "Crime"), T(3, "2020", "Comedy")];
  const catalog = [T(4, "1999", "Crime"), T(5, "2005", "Crime"), T(6, "1991", "Comedy")];
  assert.deepEqual(ids(bundled(list, { catalog, popular: [], ranked })), [4]);
  assert.deepEqual(bundled(list, { catalog, popular: [], ranked: ranked.slice(0, 2) }), []);
});

test("ranking a title asks only for new suggestions, and only when the top changes", async () => {
  const tmdb = fakeTMDB(), browse = make(tmdb);
  const ranked = range(1, 12);
  await browse.load(ranked);
  tmdb.asked.length = 0;
  await browse.load([...ranked, T(500)]);
  assert.deepEqual(tmdb.asked, []);
  await browse.load([T(500), ...ranked]);
  assert.equal(tmdb.asked.length, 5);
  assert.ok(tmdb.asked.every(a => a.includes("recommendations")));
});

test("the lists are kept between page loads for an hour, without anyone's suggestions", async () => {
  let kept = null, at = 1e12;
  const more = { saved: { get: () => kept, set: v => { kept = JSON.parse(JSON.stringify(v)); } }, now: () => at };
  await make(fakeTMDB(), more).load(range(1, 3));
  assert.ok(!("forYou" in kept.shelves));
  const again = fakeTMDB(), browse = make(again, more);
  assert.equal(browse.shelves.popular.movies.length, 20);
  await browse.load(range(1, 3));
  assert.equal(again.asked.length, 3);
  at += 61 * 60 * 1000;
  assert.deepEqual(make(fakeTMDB(), more).shelves, {});
});

test("one favorite TMDB no longer has doesn't cost the suggestions", async () => {
  const tmdb = fakeTMDB();
  const browse = createBrowse({ isTV: false, today: () => "2026-06-15", catalog: [], popular: [],
    fetchPage: (path, query, page) => path.startsWith("movie/2/") ? Promise.reject(new Error("404")) : tmdb.fetchPage(path, query, page) });
  await browse.load([T(1), T(2), T(3)]);
  assert.equal(browse.shelves.forYou.movies.length, 40);
});

test("New Releases goes up to the day it is when the lists are loaded", async () => {
  let day = "2026-06-15", at = 1e12;
  const asked = [], fetchPage = async (path, query) => { asked.push(query["primary_release_date.lte"]); return { movies: [], totalPages: 1 }; };
  const browse = createBrowse({ isTV: false, today: () => day, catalog: [], popular: [], fetchPage, now: () => at });
  await browse.load([]);
  [day, at] = ["2026-06-20", at + 5 * 864e5];
  await browse.load([]);
  assert.ok(asked.includes("2026-06-15") && asked.includes("2026-06-20"));
});

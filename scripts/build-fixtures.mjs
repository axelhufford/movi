// Writes shared/fixtures/*.json from the JS core. The Node tests and the iPhone
// app's MoviCore tests both replay them, so the two can't drift apart.
// Run `npm run fixtures` after a deliberate change to src/core, and review the diff.
import { mkdirSync, writeFileSync } from "node:fs";
import { getScore } from "../src/core/score.mjs";
import { computeStats } from "../src/core/stats.mjs";
import { bestAnswer, mergeImported, parseLetterboxdRatings, ratingsFileName } from "../src/core/letterboxd.mjs";
import { afterCheck, checksLeft, nextCheck, readChecks, stillFits } from "../src/core/checks.mjs";
import { compareChoices, compareLink } from "../src/core/compare.mjs";
import { createSession, positionIn, recordChoice } from "../src/core/ranking.mjs";
import { computeCompatibility, computeListCompatibility } from "../src/core/compatibility.mjs";
import { mergeLists, mergeProfiles } from "../src/core/merge.mjs";
import { activityItems, likedWhat, unseen, visibleLikers } from "../src/core/likes.mjs";
import { cleanReview, hasSlur, reviewId, reviewLength, reviewProblem, reviewRankChanges, titleReviews } from "../src/core/reviews.mjs";
import { countryName, watchOptions, watchRegion } from "../src/core/watch.mjs";
import { afterRanking, daysBefore, diaryMonths, diaryYears, monthAfter, monthWeeks, rankedLately, rankedOn, totalsLine, yearTotals, seenBefore, validDay, watchFacts, watchesOf, withChange, withWatch, withoutWatch } from "../src/core/diary.mjs";
import { countGenres, moveRows, titleGenres, wholeListMove } from "../src/core/genres.mjs";
import { readPost } from "../src/core/feed.mjs";
import { searchTitles, titleKey } from "../src/core/search.mjs";
import { shareCaption } from "../src/core/share.mjs";
import { cardFields, cleanUsername, displayNameProblem, followBack, friendsOfFriends, hasBlockedWord, matchesSearch, nameKeys, newcomers, safePhoto, searchKey, shownToOthers, similarFollows, similarTaste, suggestUsernames, usernameProblem } from "../src/core/people.mjs";

const OUT = new URL("../shared/fixtures/", import.meta.url);
mkdirSync(OUT, { recursive: true });

// Seeded so the files only change when behaviour does.
let state = 20261130;
function rand() {
  state = (state + 0x6D2B79F5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = n => Math.floor(rand() * n);
function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = int(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const GENRES = ["Action", "Comedy", "Drama", "Horror", ""];
function title(n) {
  const id = n % 11 === 10 ? "custom_" + n : n;
  return { id, title: "Title " + n, year: String(1950 + (n % 77)), genre: GENRES[n % 5], poster: n % 4 ? "/p" + n + ".jpg" : null, rating: n % 3 ? (n % 100) / 10 : null };
}
const titles = (from, count) => Array.from({ length: count }, (_, i) => title(from + i));
const ids = list => list.map(m => m.id);

function write(name, cases) {
  writeFileSync(new URL(name + ".json", OUT), "[\n" + cases.map(c => JSON.stringify(c)).join(",\n") + "\n]\n");
  console.log(name, cases.length);
}

const scores = [];
for (const total of [0, 1, 2, 3, 7, 10, 41, 100, 333, 1000]) {
  for (let i = 0; i < Math.max(total, 1); i += Math.max(1, Math.floor(total / 40))) scores.push({ index: i, total, score: getScore(i, total) });
}
write("score", scores);

const ranking = [];
for (let n = 0; n < 250; n++) {
  const list = shuffled(titles(1, n < 20 ? n : int(n % 25 === 0 ? 900 : 120)));
  const newMovie = title(5000 + int(5));
  const steps = [], choices = [];
  let s = createSession(newMovie, list);
  while (!s.done) {
    steps.push({ compareId: s.compareMovie.id, step: s.step, maxSteps: s.maxSteps, phase: s.phase });
    const preferNew = rand() < 0.5;
    choices.push(preferNew);
    s = recordChoice(s, preferNew);
  }
  ranking.push({ newMovie: { id: newMovie.id, genre: newMovie.genre }, list: list.map(m => ({ id: m.id, genre: m.genre })), choices, steps, insertIndex: s.insertIndex });
}
write("ranking", ranking);

const compat = [];
for (let n = 0; n < 150; n++) {
  const pick = () => ids(shuffled(titles(1, 60)).slice(0, n < 20 ? int(4) : int(60)));
  const c = { myMovies: pick(), myTv: pick(), theirMovies: pick(), theirTv: pick() };
  const list = a => a.map(id => ({ id }));
  compat.push({ ...c, movies: computeListCompatibility(list(c.myMovies), list(c.theirMovies)),
    overall: computeCompatibility(list(c.myMovies), list(c.myTv), list(c.theirMovies), list(c.theirTv)) });
}
write("compatibility", compat);

// Returns an edited copy plus the ids removed on purpose.
// Merging only looks at ids and ratings, so leave the rest out of the files.
const slim = n => { const { id, rating } = title(n); return { id, rating }; };
const slims = (from, count) => Array.from({ length: count }, (_, i) => slim(from + i));
let nextId = 10000;
function edit(list, amount) {
  const out = [...list], removed = [];
  for (let k = 0; k < amount; k++) {
    const op = int(3);
    if (op === 0 || out.length === 0) out.splice(int(out.length + 1), 0, slim(nextId++));
    else if (op === 1) { const [m] = out.splice(int(out.length), 1); if (list.some(b => b.id === m.id)) removed.push(m.id); }
    else { const [m] = out.splice(int(out.length), 1); out.splice(int(out.length + 1), 0, m); }
  }
  return { out, removed };
}

const T = slim;
const full = (genre, rating) => ({ id: 1, title: "One", year: "2001", genre, poster: null, rating });
const named = [
  ["phone ranks one while web reorders", [T(1), T(2), T(3), T(4)], [T(1), T(2), T(9), T(3), T(4)], [T(4), T(1), T(2), T(3)], []],
  ["wiped device restores everything", slims(1, 12), [], slims(1, 12), []],
  ["wiped device that also lost its base", null, [], slims(1, 12), []],
  ["partly lost device restores the rest", slims(1, 12), slims(1, 3), slims(1, 12), []],
  ["clear all on purpose", slims(1, 12), [], slims(1, 12), ids(slims(1, 12))],
  ["clear all keeps what the other device added", slims(1, 6), [], [T(50), ...slims(1, 6)], ids(slims(1, 6))],
  ["removed there stays removed", slims(1, 6), slims(1, 6), slims(1, 4), [], [5, 6]],
  ["cloud wiped without a removal comes back", slims(1, 12), slims(1, 12), [], []],
  ["cloud lost some without a removal", slims(1, 6), slims(1, 6), [T(1), T(2), T(6)], []],
  ["removed there, ranked again here", slims(1, 3), [T(3), T(1), T(2)], slims(1, 2), [], [3]],
  ["cloud re-added after an old removal", slims(1, 3), slims(1, 3), slims(1, 3), [], [3]],
  ["removed here, moved there", slims(1, 4), [T(1), T(2), T(3)], [T(4), T(1), T(2), T(3)], [4]],
  ["removed then ranked again", slims(1, 4), [T(4), T(1), T(2), T(3)], slims(1, 4), [4]],
  ["first sign-in merges local into cloud", null, [T(1), T(20), T(2), T(21)], [T(2), T(1), T(3)], []],
  ["first sign-in with empty cloud", null, slims(1, 8), [], []],
  ["both added the same title", slims(1, 3), [T(7), ...slims(1, 3)], [...slims(1, 3), T(7)], []],
  ["rating only this device has", [{ id: 1, rating: null }], [{ id: 1, rating: 7.5 }], [{ id: 1, rating: null }], []],
  ["cloud rating wins", [{ id: 1, rating: 6 }], [{ id: 1, rating: 6 }], [{ id: 1, rating: 8 }], []],
  ["field changed here wins", [full("Drama", 6)], [full("Comedy", 6)], [full("Drama", 8)], []],
  ["cloud field wins when unchanged here", [full("Drama", 6)], [full("Drama", 6)], [full("Comedy", 6)], []],
  ["first sync keeps cloud fields", null, [full("Drama", 6)], [full("Comedy", null)], []],
  ["duplicate ids in the cloud", slims(1, 3), slims(1, 3), [T(1), T(2), T(2), T(3)], []],
];
const merge = named.map(([name, base, local, remote, removed, remoteRemoved = []]) => ({ name, base, local, remote, removed, remoteRemoved }));
for (let n = 0; n < 250; n++) {
  const base = shuffled(slims(1, int(30)));
  const l = edit(base, int(8)), r = edit(base, int(8));
  merge.push({ name: "random " + n, base: n % 10 === 0 ? null : base, local: l.out, remote: r.out, removed: n % 10 === 0 ? [] : l.removed, remoteRemoved: n % 4 === 0 ? [] : r.removed });
}
write("merge", merge.map(c => ({ ...c, expected: mergeLists(c.base, c.local, c.remote, c.removed, c.remoteRemoved) })));

const P = (movies, watchlist, isPrivate) => ({ movies, tvShows: [], watchlist, tvWatchlist: [], isPrivate });
const profiles = [
  ["ranked here, watchlisted there", P([T(1)], [], false), P([T(1), T(2)], [], false), P([T(1)], [T(2), T(3)], false), {}],
  ["already on both lists in the cloud", P([T(1)], [T(1), T(2)], false), P([T(1)], [T(1), T(2)], false), P([T(1)], [T(1), T(2)], false), {}],
  ["on both lists in the cloud, then taken off the watchlist", P([T(1)], [T(1)], false), P([T(1)], [], false), P([T(1)], [T(1)], false), { watchlist: [1] }],
  ["no cloud profile uploads everything", null, P(slims(1, 5), [T(8)], true), null, {}],
  ["cloud profile missing but this device has a base", P(slims(1, 5), [], false), P(slims(1, 5), [T(8)], true), null, {}],
  ["privacy turned on here", P([], [], false), P([], [], true), P([], [], false), {}],
  ["privacy turned on there", P([], [], false), P([], [], false), P([], [], true), {}],
  ["first sign-in takes cloud privacy", null, P([], [], false), P([], [], true), {}],
  ["wiped device keeps all lists", P(slims(1, 9), slims(20, 6), false), P([], [], false), P(slims(1, 9), slims(20, 6), false), {}],
  ["wiped cloud comes back from this device", P(titles(1, 9), [], false), P(titles(1, 9), [], false), P([], [], false), {}],
  ["removal recorded in the cloud", P(titles(1, 5), [], false), P(titles(1, 5), [], false), { ...P(titles(1, 4), [], false), removed: { movies: ["5"] } }, {}],
  ["adding back clears the record", P(titles(1, 4), [], false), P(titles(1, 5), [], false), { ...P(titles(1, 4), [], false), removed: { movies: ["5"] } }, {}],
  ["watchlist emptied on purpose", P([], slims(20, 6), false), P([], [], false), P([], slims(20, 6), false), { watchlist: ids(slims(20, 6)) }],
];
write("profiles", profiles.map(([name, base, local, remote, removed]) => ({ name, base, local, remote, removed, expected: mergeProfiles(base, local, remote, removed) })));

const cards = [[0, 0, false], [3, 2, false], [3, 2, true], [60, 55, false], [12, 0, false]].map(([m, t, isPrivate]) => {
  const library = { movies: slims(5, m), tvShows: slims(200, t) };
  return { ...library, isPrivate, expected: cardFields(library, isPrivate) };
});
write("cards", cards);

// What someone might search for.
const searches = ["ax", "axel", "huff", "axel huff", "hu ax", "huffordx", "zoe", "zoë", "o brien", "smith zoe", "istanbul", "film", "kelvin", "strasse", "straße", "日本", "émilie", "emi", "movie", "fan", "12", "a", "", "οδος"];

// Everything someone might type as a name.
const typed = ["", " ", "a", "ab", "abc", "axel", "Axel Hufford", "@Axel", "@@axel", "a_b", "a__b", "_a_", "a.b-c d", "a -. b", "Zo\u00eb O'Brien-Smith", "Zoe\u0308", "\u65e5\u672c\u8a9e", "\u00c9milie",
  "x".repeat(20), "x".repeat(21), "y".repeat(50), "y".repeat(51), "\ud83c\udfac Movie Fan", "\ud83c\udfac".repeat(26), "admin", "Movi", "user", "invite", "f_u_c_k", "FU\u0308CK", "sh1t fan", "s h i t", "shits", "Nazis Rule", "nazir", "Ignazio", "Matsushita",
  "Scunthorpe", "Dickens", "$hit", "h!tler", "kkk", "kkkk", "b!tch", "Niger River", "Bo", "A Very Long Name That Goes On And On", "line\nbreak", "tab\tname", "nb\u00a0space", "\u0130stanbul", "\ufb01lm", "\u212aelvin", "stra\u00dfe", "12345", "0_0", "moviefan"];
write("people", typed.map(text => ({ text, clean: cleanUsername(text), blocked: hasBlockedWord(text), username: usernameProblem(text), displayName: displayNameProblem(text),
  suggestions: suggestUsernames(text), untaken: suggestUsernames(text, new Set(suggestUsernames(text).slice(0, 2)), 4),
  keys: nameKeys(text, cleanUsername(text)), key: searchKey(text),
  matches: Object.fromEntries(searches.map(q => [q, matchesSearch(q, { displayName: text, username: cleanUsername(text) })])) })));

const suggestions = [];
for (let n = 0; n < 60; n++) {
  // Ids mix capitals and small letters, as real ones do, and ties go by them.
  const people = Array.from({ length: 2 + int(12) }, (_, i) => (i % 2 ? "P" : "p") + String((i * 7) % 13).padStart(2, "0"));
  const some = amount => people.filter(() => rand() < amount);
  const me = people[0], following = some(0.3), hidden = some(0.1);
  const connections = [];
  following.forEach(follower => people.forEach(followee => { if (follower !== followee && rand() < 0.4) connections.push({ follower, followee }); }));
  const top = () => shuffled(Array.from({ length: 40 }, (_, i) => (i % 3 ? "m" : "t") + i)).slice(0, int(41));
  const mine = top(), cards = people.map(uid => ({ uid, isPrivate: rand() < 0.15, top: top() }));
  const followers = some(0.4).map(uid => [uid, 1_700_000_000_000 + int(5) * 60_000]);
  const theirFollowers = [];
  following.forEach(followee => people.forEach(follower => { if (follower !== followee && rand() < 0.4) theirFollowers.push({ follower, followee }); }));
  suggestions.push({ me, following, hidden, connections, mine, cards, followers, theirFollowers,
    back: followBack(followers, me, new Set(following), new Set(hidden)),
    alike: similarFollows(theirFollowers, me, new Set(following), new Set(hidden)).map(s => ({ uid: s.uid, via: s.via })),
    friends: friendsOfFriends(connections, me, new Set(following), new Set(hidden)).map(s => ({ uid: s.uid, via: s.via })),
    taste: similarTaste(mine, cards, me, new Set(following), new Set(hidden)).map(s => ({ uid: s.uid, shared: s.shared })) });
  // Joined up to 40 days before `now`; some cards have no date.
  const now = 1_700_000_000_000;
  const joined = people.map(uid => ({ uid, isPrivate: rand() < 0.15, joined: rand() < 0.2 ? null : now - int(40 * 24) * 3_600_000 }));
  if (n % 4 === 0) joined.at(-1).joined = now + 3_600_000; // a date still to come
  Object.assign(suggestions.at(-1), { now, joined, fresh: newcomers(joined, me, new Set(following), new Set(hidden), now) });
}
write("suggestions", suggestions);

// Stats: genres, decades and insights for lists of every shape.
const STAT_GENRES = ["Action", "Comedy, Drama", "Drama", "", "Horror,Thriller", "Animation, Family, Comedy", "Documentary", "Sci-Fi", "Western", "Drama, "];
const STAT_YEARS = ["1931", "1968", "1975", "1989", "1994", "1999", "2000", "2008", "2014", "2019", "2023", "2026", "", "2019–2021", " 1977", "n/a"];
// What was looked up for some of the titles. No random numbers, so later fixtures stay as they are.
const STAT_KNOWN = [["Drama", "Romance"], ["Science Fiction", "Sci-Fi", "Action"], [], ["Comedy"], ["Horror", "Thriller", "Mystery"]];
const stats = [];
for (let n = 0; n < 120; n++) {
  const count = n < 12 ? n : int(n % 10 === 0 ? 300 : 60);
  const list = Array.from({ length: count }, (_, i) => ({ id: i + 1, year: STAT_YEARS[int(STAT_YEARS.length)], genre: STAT_GENRES[int(n % 7 === 0 ? 3 : STAT_GENRES.length)] }));
  const options = { isTV: n % 2 === 1, watchlist: int(40), nytSeen: n % 5 === 0 ? int(count + 1) : 0 };
  const known = n % 3 === 0 ? Object.fromEntries(list.filter((_, i) => i % 2 === 0).map((m, i) => [m.id, STAT_KNOWN[(i * 7 + n) % STAT_KNOWN.length]])) : {};
  stats.push({ list, options, known, stats: computeStats(list, { ...options, known: id => known[id] }) });
}
write("stats", stats);

// Letterboxd: reading ratings.csv, finding it in the export, and merging what it found.
const LB_HEADER = ["Date,Name,Year,Letterboxd URI,Rating", "﻿Date,Name,Year,Letterboxd URI,Rating", "Name,Rating", "date,name,year,rating", "Date,Name,Year"];
const LB_NAMES = ["Heat", "Paris, Texas", "\"Quoted\" Title", "Amélie", "", "  Spaced  ", "8½", "Crouching Tiger, Hidden Dragon"];
const LB_RATINGS = ["5", "4.5", "0.5", "", "0", "abc", "3.5x", " 2", "-1"];
const csvField = text => /[",]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
const lbFiles = [];
for (let n = 0; n < 60; n++) {
  const header = LB_HEADER[n % 9 === 0 ? 4 : n % 7 === 0 ? 2 : n % 5 === 0 ? 3 : n % 3 === 0 ? 1 : 0];
  const cols = header.replace("﻿", "").toLowerCase().split(",");
  const rows = Array.from({ length: n < 3 ? n : int(25) }, (_, i) => cols.map(c => {
    if (c === "name") return csvField(LB_NAMES[int(LB_NAMES.length)]);
    if (c === "year") return rand() < 0.2 ? "" : String(1960 + int(66));
    if (c === "rating") return LB_RATINGS[int(LB_RATINGS.length)];
    if (c === "date") return "2026-0" + (1 + int(9)) + "-1" + int(9);
    return "https://boxd.it/" + i;
  }).join(","));
  const end = n % 4 === 0 ? "\r\n" : "\n";
  const text = [header, ...rows].join(end) + (n % 6 === 0 ? end + end : "");
  let entries = null, error = null;
  try { entries = parseLetterboxdRatings(text); } catch (e) { error = e.message; }
  lbFiles.push({ text, entries, error });
}
const lbNames = [
  ["ratings.csv", "watched.csv", "deleted/ratings.csv"],
  ["deleted/ratings.csv", "ratings.csv"],
  ["letterboxd-x/Ratings.CSV"],
  ["watched.csv", "likes/films.csv"],
  ["__MACOSX/letterboxd-x/._ratings.csv", "letterboxd-x/ratings.csv"],
  ["__MACOSX/._ratings.csv"],
  ["._ratings.csv", "x/._ratings.csv", "x/ratings.csv"],
  [],
];
const lbMerges = [];
for (let n = 0; n < 80; n++) {
  const ranked = Array.from({ length: n < 4 ? n : int(60) }, (_, i) => ({ id: 1 + i }));
  const matches = Array.from({ length: n % 10 === 0 ? 0 : int(40) }, () => ({ movie: { id: 1 + int(90), rating: rand() < 0.3 ? null : int(90) / 10 }, lbRating: (1 + int(10)) / 2 }));
  const { list, added } = mergeImported(ranked, matches);
  lbMerges.push({ ranked: ids(ranked), matches, list: ids(list), added: ids(added) });
}
write("letterboxd", [
  ...lbFiles.map(f => ({ file: f })),
  ...lbNames.map(names => ({ names, found: ratingsFileName(names) })),
  ...lbMerges.map(m => ({ merge: m })),
]);

// Which of TMDB's answers is the film in the file.
const LB_ANSWERS = [
  { title: "Halloween", original_title: "Halloween", release_date: "1978-10-25" }, { title: "Halloween", original_title: "Halloween", release_date: "2018-10-18" },
  { title: "IT", original_title: "IT", release_date: "2017-09-06" }, { title: "Spirited Away", original_title: "千と千尋の神隠し", release_date: "2001-07-20" },
  { title: "Amélie", original_title: "Le Fabuleux Destin d'Amélie Poulain", release_date: "2001-04-25" }, { title: "Lilo & Stitch", original_title: "Lilo & Stitch", release_date: "2002-06-21" },
  { title: "No date", original_title: "No date", release_date: "" }, { title: "…", original_title: "…", release_date: "2001-01-01" },
];
const lbAsked = [["Halloween", "1978"], ["Halloween", "2018"], ["Halloween", "2019"], ["Halloween", "1999"], ["Halloween", ""], ["It", "2017"], ["千と千尋の神隠し", "2001"], ["Amelie", "2001"],
  ["Lilo and Stitch", "2002"], ["No date", "2001"], ["…", "2001"], ["Something else", "2001"], ["Something else", ""], ["Halloween", "abc"]];
write("films", [[], LB_ANSWERS, [...LB_ANSWERS].reverse()].flatMap(answers => lbAsked.map(([title, year]) => ({ answers, title, year, best: bestAnswer(answers, title, year) }))));

// Likes. Times repeat on purpose, to pin down how ties are ordered.
// Posts as stored, so the app reads them the way it reads real ones.
const POSTS = [
  { type: "ranked", movie: { id: 949, title: "Heat" }, rank: 3 }, { type: "ranked", movie: { id: 136315, title: "The Bear" }, rank: 1, isTV: true },
  { type: "ranked", movie: { id: 949, title: "Heat" } }, { type: "ranked" }, { type: "top10" }, { type: "top10", isTV: true },
  ...[1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 100, 101, 111, 112].map((count, i) => ({ type: "milestone", count, isTV: i % 2 === 1 })),
  { type: "milestone" }, { type: "joined" }, { type: "something new" },
  { type: "review", movie: { id: 949, title: "Heat" }, rank: 3, text: "Still great.", spoilers: false },
  { type: "review", movie: { id: 136315, title: "The Bear" }, rank: null, text: "Yes, chef.", spoilers: true, isTV: true },
  { type: "ranked", movie: { id: "custom_1", title: "Sh1t show" }, rank: 2 }, { type: "review", movie: { id: "custom_2", title: "Home video" }, rank: 1, text: "Mine." },
].map(p => ({ uid: "pat", ...p }));
POSTS.unshift(null);
const PEOPLE = ["ann", "bob", "cat", "dan", "eve", "me"];
const likeCases = [];
for (let n = 0; n < 60; n++) {
  const pick = () => PEOPLE[int(PEOPLE.length)];
  const blocked = [...new Set(Array.from({ length: int(3) }, pick))];
  const on = [...new Set(Array.from({ length: n < 3 ? n : int(6), }, pick))].map(liker => ({ liker, at: 1000 + int(4) * 10 }));
  const likes = Array.from({ length: n < 3 ? n : int(12) }, () => ({ liker: pick(), post: "p" + int(4), at: 1000 + int(6) * 10 }));
  const followers = [...new Map(Array.from({ length: int(5) }, () => [pick(), int(4) === 0 ? 0 : 1000 + int(6) * 10]))];
  const limit = n % 5 === 0 ? 3 : 50;
  const items = activityItems(likes, followers, "me", new Set(blocked), limit);
  likeCases.push({ blocked, on, likers: visibleLikers(on, new Set(blocked)), likes, followers, limit, items, since: 1020, unseen: unseen(items, 1020) });
}
write("likes", [...POSTS.map(post => ({ post, what: likedWhat(post) })), ...likeCases]);

// Reviews: the words as saved, and the order on a title's page.
const WORDS = [
  "", "   ", "\n\n", "Great.", "  Great.  ", "Line one\r\nLine two", "One\rTwo", "a\n\n\n\nb", "a  \n  b", "a\t\nb",
  "\u00a0Heat\u00a0", "\u3000Heat\u2003", "\ufeffHeat", "Heat\u200b", "x".repeat(500), "x".repeat(501), "é".repeat(500),
  "👍".repeat(500), "👍".repeat(501), "👨‍👩‍👧".repeat(100), "e\u0301".repeat(250), "e\u0301".repeat(251),
  "  " + "y".repeat(500) + "\n\n\n", "Spoilers:\n\n\n\nHe dies.",
  // Slurs, and ordinary words near them.
  "N1GGERS", "faggots everywhere", "what a k i k e", "n.i.g.g.e.r", "K\u00eeke", "r a g h e a d s", "Trannies",
  "Spick and span", "Nazis are the villains", "The fucking best", "a b c d", "sniggering at it", "spiked", "I a m Sam",
];
const reviewCases = WORDS.map(text => ({ text, clean: cleanReview(text), length: reviewLength(text), problem: reviewProblem(text), slur: hasSlur(text) }));
const reviewIds = [[ "ann", 949, false ], [ "ann", 1399, true ], [ "bob", "custom_abc", false ]].map(([uid, title, isTV]) => ({ uid, title, isTV, id: reviewId(uid, title, isTV) }));
const pageCases = [];
for (let n = 0; n < 40; n++) {
  const pick = () => PEOPLE[int(PEOPLE.length)];
  const following = [...new Set(Array.from({ length: int(4) }, pick))];
  const blocked = [...new Set(Array.from({ length: int(2) }, pick))];
  const reviews = Array.from({ length: n < 2 ? n : int(10) }, () => {
    const uid = pick();
    return { _id: uid + "_review_m" + int(3), uid, at: 1000 + int(5) * 10 };
  });
  pageCases.push({ following, blocked, reviews, shown: titleReviews(reviews, "me", new Set(following), new Set(blocked)).map(r => r._id) });
}
const rankCases = [];
for (let n = 0; n < 30; n++) {
  const movies = shuffled(titles(1, 12)).slice(0, int(12)), tvShows = shuffled(titles(1, 12)).slice(0, int(12));
  const mine = shuffled(titles(1, 12)).slice(0, int(8)).map(m => {
    const isTV = rand() < 0.4;
    const rank = [null, undefined, 1 + int(12), "3", 2.5][int(5)];
    return { _id: "me_review_" + (isTV ? "t" : "m") + m.id, movieId: m.id, isTV, ...(rank === undefined ? {} : { rank }) };
  });
  rankCases.push({ mine, movies: ids(movies).map(id => ({ id })), tvShows: ids(tvShows).map(id => ({ id })), changes: reviewRankChanges(mine, movies, tvShows) });
}
write("reviews", [...reviewCases, ...reviewIds, ...pageCases, ...rankCases]);

// Where to watch: hand-made answers from TMDB, odd ones included.
const provider = (id, name, priority, logo = "/l" + id + ".png") => ({ provider_id: id, provider_name: name, display_priority: priority, logo_path: logo });
const providerResults = {
  US: { link: "https://www.themoviedb.org/movie/550-fight-club/watch?locale=US",
    flatrate: [provider(8, "Netflix", 2), provider(337, "Disney Plus", 1), provider(8, "Netflix", 2)],
    ads: [provider(300, "Pluto TV", 78), provider(73, "Tubi TV", 20)], free: [provider(73, "Tubi TV", 20), provider(207, "Roku", 30, null)],
    rent: [provider(2, "Apple TV Store", 13), provider(10, "Amazon Video", 12), provider(8, "Netflix", 2)], buy: [provider(2, "Apple TV Store", 13), provider(3, "Google Play Movies", 13)] },
  GB: { link: "http://insecure.example/watch", buy: [provider(2, "Apple TV Store", 5)] },
  FR: { link: "https://www.themoviedb.org/x", flatrate: [] },
  DE: { flatrate: [{ provider_id: "9", provider_name: "Bad" }, { provider_name: "No id" }, provider(9, "Amazon Prime Video", 4)], rent: "nope" },
  CA: "nope",
};
const watchCases = ["US", "us", "GB", "FR", "DE", "CA", "JP", ""].map(region => ({ results: providerResults, region, expected: watchOptions(providerResults, region) }));
watchCases.push({ results: null, region: "US", expected: watchOptions(null, "US") });
const regionCases = ["en-US", "en-GB", "en", "fr_CA", "zh-Hant-TW", "", "es-419", "pt-br"].map(locale => ({ locale, region: watchRegion(locale) }));
// Every country that takes "the", some that don't, and codes that aren't countries'.
const countryCases = ["AE", "BS", "CD", "CF", "DO", "FK", "GB", "GM", "IM", "KM", "KY", "MH", "MP", "MV", "NL", "PH", "SB", "SC", "TC", "US", "VG", "VI",
  "AU", "CA", "CG", "DE", "FR", "GR", "HK", "JP", "KR", "MO", "MX", "NZ", "PS", "XQ", ""].map(country => ({ country, name: countryName(country) }));
write("watch", [...watchCases, ...regionCases, ...countryCases]);

// The diary. Whether a title is ranked makes no difference to whether it was seen before.
const TODAY = "2026-12-05";
const dayCases = ["2026-12-05", "2026-12-06", "2027-01-01", "2024-02-29", "2023-02-29", "1900-02-29", "2000-02-29", "1888-01-01", "1887-12-31",
  "2026-13-01", "2026-00-10", "2026-04-31", "2026-4-1", "2026-04-01T00:00", "", "abcd-ef-gh", "0000-01-01"].map(day => ({ day, today: TODAY, valid: validDay(day, TODAY) }));
const monthCases = [];
for (let n = 0; n < 25; n++) {
  const entries = Array.from({ length: n < 2 ? n : int(12) }, (_, i) => {
    const titleId = [949, 348, "custom_x", 1399][int(4)];
    return { _id: "e" + i, titleId, isTV: titleId === 1399 || rand() < 0.2, day: `202${5 + int(2)}-${String(10 + int(3)).padStart(2, "0")}-${String(1 + int(28)).padStart(2, "0")}`, at: 1000 + int(4) * 10 };
  });
  const asked = [949, 348, "custom_x", 1399, 77][int(5)], askedTV = rand() < 0.3, ranked = rand() < 0.3;
  monthCases.push({ entries, months: diaryMonths(entries).map(m => ({ month: m.month, ids: m.entries.map(e => e._id) })),
    asked, askedTV, ranked, seen: seenBefore(entries, asked, askedTV), watches: watchesOf(entries, asked, askedTV).map(e => e._id) });
}
// A watch added, changed and taken out, and what each row says.
const changeCases = monthCases.filter(c => c.entries.length > 1).slice(0, 12).map(({ entries: bare }, n) => {
  const entries = bare.map((e, i) => ({ ...e, year: i % 4 === 3 ? "" : String(1990 + i), rewatch: (i + n) % 3 === 0 }));
  const id = n % 6 === 5 ? "gone" : entries[n % entries.length]._id; // now and then one no longer there
  const day = entries[(n + 1) % entries.length].day, rewatch = n % 2 === 0;
  const added = { _id: n % 5 === 4 ? id : "new", titleId: 949, isTV: false, year: "1995", day, rewatch, at: 1010 };
  const ids = list => list.map(e => e._id);
  const changed = withChange(entries, id, { day, rewatch });
  return { entries, id, day, rewatch, added, withAdded: ids(withWatch(entries, added)), withChanged: ids(changed), facts: changed.map(watchFacts), without: ids(withoutWatch(entries, id)) };
});
write("diary", [...dayCases, ...monthCases, ...changeCases.map(change => ({ change }))]);

// Every genre of a title, and moving titles while one genre is shown.
const ALL_GENRES = ["Action", "Adventure", "Animation", "Comedy", "Crime", "Drama", "Family", "Romance", "Sci-Fi"];
const genreCases = [];
for (let n = 0; n < 30; n++) {
  const list = titles(1 + int(40), n < 2 ? n : 2 + int(14));
  list.forEach((t, i) => { if (i % 7 === 3) t.genre = "Horror, Comedy ,"; });
  const known = {};
  for (const t of list) {
    if (typeof t.id !== "number" || rand() < 0.25) continue;
    known[t.id] = rand() < 0.1 ? [] : shuffled(ALL_GENRES).slice(0, 1 + int(4));
  }
  const look = id => known[id];
  const counted = countGenres(list, look);
  const genre = counted.length ? counted[int(Math.min(counted.length, 2))].name : "Drama"; // the bigger genres, for more to move
  const shown = list.map((t, i) => titleGenres(t, look(t.id)).includes(genre) ? i : -1).filter(i => i >= 0);
  const moves = Array.from({ length: shown.length ? 6 : 1 }, () => {
    // Mostly real drags, with an odd one now and then.
    const source = [rand() < 0.1 ? shown.length : int(Math.max(shown.length, 1))];
    const destination = rand() < 0.1 ? shown.length + 1 : int(shown.length + 1);
    const move = wholeListMove(source, destination, shown);
    return { source, destination, moved: move && { source: move.source, destination: move.destination, ids: moveRows(list, move.source, move.destination).map(t => t.id) } };
  });
  genreCases.push({ list, known, counted, genre, shown, moves });
}
write("genres", genreCases);

// What other people see of a title someone typed in, and which photos are opened.
const OWN = [["custom_1", "Sh1t show"], ["custom_2", "Our wedding video"], ["custom_3", "Nazis Rule"], ["custom_4", ""], [500, "Shit Year"], ["500", "Shit Year"], ["0500", "Shit Year"], [0, "Shit Year"], ["my shit", "Shit Year"]]
  .map(([id, title]) => ({ id, title, year: "2020", genre: "Drama", poster: "/p.jpg", rating: 7 }));
const PHOTOS = ["https://lh3.googleusercontent.com/a/x=s96-c", "https://googleusercontent.com/a", "HTTPS://LH3.GoogleUserContent.com/a", "http://lh3.googleusercontent.com/a", "https://example.com/a.jpg",
  "https://evilgoogleusercontent.com/a", "https://googleusercontent.com.example.com/a", "https://example.com/@lh3.googleusercontent.com", "https://example.com/?lh3.googleusercontent.com",
  "https://lh3.googleusercontent.com@example.com/a", "//lh3.googleusercontent.com/a", "javascript:1", "data:image/png;base64,AA", "", null];
write("others", [...OWN.map(title => ({ title, shown: shownToOthers(title) })), ...PHOTOS.map(photo => ({ photo, opens: safePhoto(photo) !== null }))]);

// Feed posts as stored, odd and hand-made ones included. What the app makes of each is
// told by its title, rank, words and photo.
const nemo = { id: 12, title: "Finding Nemo", poster: "/p.jpg" }, face = "https://lh3.googleusercontent.com/a";
const STORED = [
  { type: "joined" }, { type: "joined", displayName: null, photoURL: face }, { type: "joined", displayName: "Pat", photoURL: "https://example.com/a.jpg" }, { type: "joined", displayName: 7 }, { type: "joined", displayName: { a: 1 } },
  { type: "joined", photoURL: 5 }, { type: "something new" }, { type: 4 }, {},
  { type: "milestone", count: 25 }, { type: "milestone" }, { type: "milestone", count: "25" }, { type: "milestone", count: 2.5 },
  { type: "top10", movie: null }, { type: "top10", isTV: true }, { type: "top10", isTV: "yes" }, { type: "top10", movie: "Heat" }, { type: "top10", movie: {} },
  { type: "ranked", movie: nemo, rank: 3 }, { type: "ranked", movie: nemo }, { type: "ranked", movie: null, rank: 1 }, { type: "ranked", movie: nemo, rank: "3" },
  { type: "ranked", movie: { id: 12, title: { a: 1 } }, rank: 3 }, { type: "ranked", movie: { id: 12, title: "Heat", poster: 9, year: 1995 }, rank: 3 }, { type: "ranked", movie: { title: "Heat" }, rank: 3 }, { type: "ranked", movie: { id: 1.5, title: "Heat" }, rank: 3 },
  { type: "ranked", movie: { id: "custom_1", title: "Sh1t show", poster: "/p.jpg" }, rank: 1 },
  { type: "review", movie: nemo, rank: null, text: "Yes.", spoilers: true }, { type: "review", movie: nemo, text: "" }, { type: "review", movie: nemo }, { type: "review", movie: nemo, text: ["Yes."] }, { type: "review", movie: nemo, text: "Yes.", spoilers: 1 },
].map(post => ({ uid: "pat", ...post }));
STORED.push({ type: "joined" }, { uid: 5, type: "joined" });
write("posts", STORED.map(post => {
  const read = readPost(post);
  return { post, read: read && { displayName: read.displayName, photo: read.photoURL !== null, title: read.movie && read.movie.title, poster: read.movie && read.movie.poster, year: read.movie && read.movie.year,
    rank: read.rank ?? null, count: read.count ?? null, text: read.text ?? null, spoilers: read.spoilers ?? null, isTV: !!read.isTV } };
}));

// Finding a title that comes with Movirank.
const SHELF = ["The Heat", "Heat", "Amélie", "Upgrade", "Up", "Close Up", "Le Fabuleux Destin d'Amélie Poulain", "Großstadtrevier", "Señorita", "8½", "WALL·E", "千と千尋の神隠し", "ガンダム", "カンダム", "똑바로 살아라", "Οδός", "ΟΔΟΣ ΟΝΕΙΡΩΝ", "İstanbul", "Ångström",
  "Cafe\u0301 Society", "Tromsø", "Æon Flux", "Schindler's List", "M", "Her", "Mother!", "...And Justice for All", "Spider-Man", "Spider Man", "ДЕТИ", "Ёлки", "अनुराग"].map((title, i) => ({ id: i + 1, title }));
const QUERIES = ["heat", " HEAT ", "h", "", "  ", "up", "am", "amelie", "Amélie", "ame\u0301lie", "gross", "groß", "senor", "8½", "wall·e", "千と", "ガン", "カン", "가", "바로", "οδος", "οδοσ", "ista", "ang", "café", "cafe", "tromsø", "tromso", "æon", "schindler's", "her", "he", "the", "er",
  "m", "!", "..", "spider", "spider-man", "дети", "елки", "ёлки", "अनु", "zzz", "é", "e\u0301"];
write("search", [...SHELF.map(({ title }) => ({ title, key: titleKey(title) })),
  ...QUERIES.flatMap(query => [30, 2].map(limit => ({ query, limit, found: ids(searchTitles(query, SHELF, limit)) }))), { shelf: SHELF.map(t => t.title) }]);
// Finishing a matchup after the list has changed, from another device or tab.
const positions = [];
for (let n = 0; n < 150; n++) {
  const list = shuffled(titles(1, n < 10 ? n : int(40)));
  const newMovie = title(5000 + int(5));
  const choices = [];
  let s = createSession(newMovie, list);
  while (!s.done) { choices.push(rand() < 0.5); s = recordChoice(s, choices.at(-1)); }
  // Unchanged, a few edits, everything gone, or an entirely different list.
  let current = n % 6 === 0 ? ids(list) : n % 25 === 1 ? [] : n % 25 === 2 ? ids(titles(700, int(5))) : ids(edit(list, 1 + int(12)).out);
  // The same title, ranked meanwhile or being re-ranked.
  if (n % 3 === 0) current.splice(int(current.length + 1), 0, newMovie.id);
  positions.push({ newMovie: { id: newMovie.id, genre: newMovie.genre }, list: list.map(m => ({ id: m.id, genre: m.genre })), choices, current,
    position: positionIn(s, current.map(id => ({ id }))) });
}
write("position", positions);

// What goes out with a share card, up to the length where X leaves no room for the tags.
const shared = [
  [{ id: 949, title: "Heat", year: "1995" }, 3, 40, false, "Ann Lee"], [{ id: 949, title: "Heat", year: "1995" }, 1, 5, false, null],
  [{ id: 1396, title: "Breaking Bad", year: "2008" }, 2, 5, true, "  Zoë  Ray "], [{ id: "custom_1", title: "Home", year: "" }, 1, 1, true, "  "],
  [{ id: 1, title: "千と千尋の神隠し", year: "2001" }, 7, 90, false, "Bo"],
  ...[95, 151, 152, 153, 200].map(length => [{ id: 2, title: "x".repeat(length), year: "" }, 2, 3, false, "Ann"]),
];
const LINK = "https://movirank.com/u/a_longer_username";
write("share", shared.map(([title, rank, total, isTV, name]) => ({ title, rank, total, isTV, name, link: LINK,
  caption: shareCaption({ movie: title, rank, total, isTV, score: getScore(rank - 1, total) }, name, LINK) })));

// Quick placing. Lists shorter than 16 are placed carefully whatever was asked.
const quickCases = [];
for (let n = 0; n < 80; n++) {
  const list = shuffled(titles(1, n < 24 ? n : int(n % 10 === 0 ? 900 : 120))), newMovie = title(5000 + int(5));
  const steps = [], choices = [];
  let s = createSession(newMovie, list, { quick: true });
  while (!s.done) {
    steps.push({ compareId: s.compareMovie.id, maxSteps: s.maxSteps, phase: s.phase });
    choices.push(rand() < 0.5);
    s = recordChoice(s, choices.at(-1));
  }
  quickCases.push({ newMovie: { id: newMovie.id, genre: newMovie.genre }, list: list.map(m => ({ id: m.id, genre: m.genre })), choices, steps, insertIndex: s.insertIndex, rough: !!s.rough });
}
write("quick", quickCases);

// Does this look right? What is asked, whether it still fits a changed list, and the day's count.
const asks = [];
for (let n = 0; n < 120; n++) {
  const list = shuffled(titles(1, n < 14 ? n : int(60))).map(m => ({ id: m.id }));
  const rough = n % 3 ? [] : list.filter(() => int(8) === 0).map(m => String(m.id));
  const asked = [];
  // Some already asked, by asking them.
  for (let k = int(n % 10 === 9 ? 80 : 12); k > 0; k--) { const c = nextCheck(list, asked, rough, () => rand()); if (c) asked.push(c.question); }
  const random = n % 7 === 0 ? 0.9999999999 : n % 7 === 1 ? 0 : rand();
  const check = nextCheck(list, asked, rough, () => random);
  const changed = [...list];
  if (changed.length && n % 2) changed.splice(int(changed.length), 1);
  asks.push({ list: ids(list), asked, rough, random, question: check && check.question, isRough: !!(check && check.rough), above: check && check.above ? check.above.id : null,
    changed: ids(changed), fits: !!check && stillFits(check, changed, rough) });
}
const days = ["2027-01-01", "2027-01-02", "2027-01-03"], countCases = [];
for (let n = 0; n < 30; n++) {
  let checks = readChecks(null).movies;
  const notes = Array.from({ length: int(8) }, () => ({ day: days[int(3)], question: int(4) ? "q" + int(4) : null })).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  for (const { day, question } of notes) checks = afterCheck(checks, day, question);
  countCases.push({ notes, checks, left: days.map(day => checksLeft(checks, day)) });
}
write("checks", [...asks.map(ask => ({ ask })), ...countCases.map(day => ({ day }))]);

// Comparing: the link, and how many of a list's titles others can know.
write("compare", [
  ...[["ann", false], ["ann", true], ["movie_fan_2", true]].map(([username, isTV]) => ({ username, isTV, link: compareLink(username, isTV) })),
  ...[0, 4, 5, 6, 11, 23].map(n => titles(1, n)).concat([[{ id: 0 }, { id: -3 }, { id: "custom_x" }, { id: 7 }]]).map(list => ({ list: ids(list), count: compareChoices(list).length })),
]);

// Filling the diary in by ranking, and looking back through it.
const afterCases = [];
for (const isNew of [true, false]) for (const isTV of [false, true]) for (const isLogged of [false, true]) for (const choice of ["on", "off", null])
  for (const [before, today] of [[9, 0], [10, 0], [10, 1], [10, 2], [300, 7]]) {
    const given = { isNew, isTV, before, today, choice, isLogged };
    afterCases.push({ ...given, does: afterRanking(given) });
  }
const countedCases = [null, { day: "2027-01-02", count: 2 }, { day: "2027-01-01", count: 2 }].map(kept => ({ kept, day: "2027-01-02", count: rankedOn(kept, "2027-01-02") }));
const weekCases = ["2026-12", "2027-01", "2027-02", "2024-02", "2026-02", "1900-02", "1888-01"].flatMap(month => [0, 1, 6].map(first => ({ month, first, weeks: monthWeeks(month, first) })));
const shiftCases = [["2026-12", 1], ["2027-01", -1], ["2026-06", 0], ["2026-03", -15], ["2026-03", 22]].map(([month, by]) => ({ month, by, is: monthAfter(month, by) }));
const backCases = [["2027-01-02", 7], ["2024-03-01", 1], ["2026-03-01", 1], ["2026-03-09", 1], ["2026-11-02", 1]].map(([day, n]) => ({ day, n, is: daysBefore(day, n) }));
const yearCases = monthCases.slice(0, 8).map(({ entries: bare }) => {
  const entries = bare.map((e, i) => ({ ...e, rewatch: i % 3 === 0 })), years = diaryYears(entries, "2027-01-02");
  return { entries, today: "2027-01-02", years, totals: years.map(y => yearTotals(entries, y)), lines: years.map(y => totalsLine(yearTotals(entries, y))) };
});
const many = Array.from({ length: 21 }, (_, i) => 1000 + i);
const week = [{ day: "2026-12-24", ids: [1, 2] }, { day: "2026-12-28", ids: [1, 2, 3, 9] }, { day: "2026-12-30", ids: [1, 2, 3, 4, "custom_a"] }, { day: "2027-01-01", ids: [1, 2, 3, 4, 5, "custom_a"] }];
const latelyCases = [
  { ranked: [7, 1, 5, 2, 4, "custom_a", 3, 9, 6], copies: week, entries: [], leftOut: [] },
  { ranked: [7, 1, 5, 2, 4, "custom_a", 3, 6], copies: week, entries: [{ titleId: 5, isTV: false }, { titleId: 7, isTV: true }], leftOut: ["custom_a", "6"] },
  { ranked: [1, 2, ...many], copies: week, entries: [], leftOut: [] },
  { ranked: [1, 2, ...many.slice(1)], copies: week, entries: [], leftOut: [] },
  { ranked: [1, 2], copies: [], entries: [], leftOut: [] },
  { ranked: [1, 2, 8], copies: [{ day: "2026-12-25", ids: [1, 2] }, { day: "2026-12-26", ids: [1, 2, 8] }], entries: [], leftOut: [] },
  { ranked: [1, 2, 8], copies: [{ day: "2027-01-03", ids: [1, 2] }], entries: [], leftOut: [] },
].map(c => ({ ...c, today: "2027-01-02", found: rankedLately({ ...c, today: "2027-01-02" }) }));
write("lookback", [{ after: afterCases }, { counted: countedCases }, { weeks: weekCases }, { months: shiftCases }, { back: backCases }, { years: yearCases }, { lately: latelyCases }]);

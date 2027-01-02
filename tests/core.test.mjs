import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getScore } from "../src/core/score.mjs";
import { QUICK_MATCHUPS, createSession, positionIn, recordChoice } from "../src/core/ranking.mjs";
import { computeCompatibility, computeListCompatibility } from "../src/core/compatibility.mjs";
import { mergeLists, mergeProfiles } from "../src/core/merge.mjs";
import { computeStats } from "../src/core/stats.mjs";
import { countGenres } from "../src/core/genres.mjs";
import { bestAnswer, mergeImported, parseLetterboxdRatings, ratingsFileName } from "../src/core/letterboxd.mjs";

const fixture = name => JSON.parse(readFileSync(new URL(`../shared/fixtures/${name}.json`, import.meta.url)));
const ids = list => list.map(m => m.id);
const asList = list => list.map(id => ({ id }));

test("scores match the fixtures", () => {
  for (const c of fixture("score")) assert.equal(getScore(c.index, c.total), c.score);
});

test("ranking sessions match the fixtures", () => {
  for (const c of fixture("ranking")) {
    let s = createSession(c.newMovie, c.list);
    c.steps.forEach((step, i) => {
      assert.deepEqual({ compareId: s.compareMovie.id, step: s.step, maxSteps: s.maxSteps, phase: s.phase }, step);
      s = recordChoice(s, c.choices[i]);
    });
    assert.equal(s.done, true);
    assert.equal(s.insertIndex, c.insertIndex);
  }
});

test("quick placing stops after four, close to the right place", () => {
  for (const n of [0, 1, 5, 15, 16, 17, 40, 100, 501]) {
    const list = Array.from({ length: n }, (_, i) => ({ id: i, genre: "Drama" }));
    for (let right = 0; right <= n; right += Math.max(1, Math.floor(n / 23))) {
      // Whoever answers knows the right place: above everything from there down.
      const play = options => { let s = createSession({ id: "new", genre: "Drama" }, list, options); while (!s.done) s = recordChoice(s, s.compareMovie.id >= right); return s; };
      const quick = play({ quick: true }), careful = play();
      assert.equal(careful.insertIndex, right);
      assert.ok(!careful.rough);
      if (n < 16) { assert.deepEqual([quick.insertIndex, quick.step], [careful.insertIndex, careful.step], "short lists are placed exactly"); continue; }
      assert.ok(quick.step <= QUICK_MATCHUPS);
      assert.ok(Math.abs(quick.insertIndex - right) <= Math.ceil(n / 32) + 1, `${n}: ${quick.insertIndex} for ${right}`);
      if (!quick.rough) assert.equal(quick.insertIndex, right);
    }
  }
});

test("going back takes back one answer at a time, as if it was never given", () => {
  for (const c of fixture("ranking").slice(0, 60)) {
    const start = createSession(c.newMovie, c.list), seen = [start];
    c.choices.forEach(choice => seen.push(recordChoice(seen.at(-1), choice)));
    let at = seen.at(-1);
    for (let i = seen.length - 2; i >= 0; i--) { at = at.previous; assert.equal(at, seen[i]); }
    assert.equal(at.previous, undefined, "nothing before the first");
    // The other answer from there, then the rest as before, still finishes.
    if (c.choices.length) assert.equal(c.choices.slice(1).reduce((s, choice) => (s.done ? s : recordChoice(s, choice)), recordChoice(start, !c.choices[0])).previous !== undefined, true);
  }
});

test("quick placing matches the fixtures", () => {
  for (const c of fixture("quick")) {
    const s = c.choices.reduce(recordChoice, createSession(c.newMovie, c.list, { quick: true }));
    assert.deepEqual([s.insertIndex, !!s.rough], [c.insertIndex, c.rough]);
  }
});

test("places in a list that has changed match the fixtures", () => {
  for (const c of fixture("position")) {
    const s = c.choices.reduce(recordChoice, createSession(c.newMovie, c.list));
    assert.equal(positionIn(s, asList(c.current)), c.position);
  }
});

// Written by hand, so a wrong rule can't bless itself.
test("a title lands where its matchups said, though the list has changed", () => {
  const session = createSession({ id: 9 }, asList([1, 2, 3, 4]));
  assert.equal(positionIn(session, asList([1, 2, 3, 4])), null, "not finished");
  const done = [false, true].reduce(recordChoice, session); // below 3, above 4
  assert.equal(done.insertIndex, 3);
  const place = list => positionIn(done, asList(list));
  assert.equal(place([1, 2, 3, 4]), 3);
  assert.equal(place([7, 8, 1, 2, 3, 4]), 5, "two arrived at the top");
  assert.equal(place([1, 2, 4]), 2, "the one above has gone, so under the next above");
  assert.equal(place([5, 4]), 1, "nothing above is left, so just over what was below");
  assert.equal(place([9, 1, 2, 3, 4]), 3, "its own copy doesn't count");
  assert.equal(place(["1", "2", "3", "4"]), 3, "ids are the same as text");
  assert.equal(place([]), 0);
});

test("compatibility matches the fixtures", () => {
  for (const c of fixture("compatibility")) {
    assert.deepEqual(computeListCompatibility(asList(c.myMovies), asList(c.theirMovies)), c.movies);
    assert.equal(computeCompatibility(asList(c.myMovies), asList(c.myTv), asList(c.theirMovies), asList(c.theirTv)), c.overall);
  }
});

test("a list compared again gives the same answer", () => {
  const lists = fixture("compatibility").slice(0, 12).flatMap(c => [c.myMovies, c.theirMovies]), kept = lists.map(asList);
  for (let again = 0; again < 2; again++) {
    lists.forEach((a, i) => lists.forEach((b, j) => {
      assert.deepEqual(computeListCompatibility(kept[i], kept[j]), computeListCompatibility(asList(a), asList(b)));
    }));
  }
});

test("merges match the fixtures", () => {
  for (const c of fixture("merge")) assert.deepEqual(mergeLists(c.base, c.local, c.remote, c.removed, c.remoteRemoved), c.expected, c.name);
  for (const c of fixture("profiles")) assert.deepEqual(mergeProfiles(c.base, c.local, c.remote, c.removed), c.expected, c.name);
});

// Expected results written by hand, so a wrong merge can't bless itself.
test("named merges do what their names say", () => {
  const by = Object.fromEntries(fixture("merge").map(c => [c.name, ids(mergeLists(c.base, c.local, c.remote, c.removed, c.remoteRemoved))]));
  assert.deepEqual(by["phone ranks one while web reorders"], [4, 1, 2, 9, 3]);
  assert.deepEqual(by["wiped device restores everything"], [1, 2, 3, 4, 5, 6, 7, 8, 9, "custom_10", 11, 12]);
  assert.deepEqual(by["wiped device that also lost its base"], by["wiped device restores everything"]);
  assert.deepEqual(by["partly lost device restores the rest"], by["wiped device restores everything"]);
  assert.deepEqual(by["clear all on purpose"], []);
  assert.deepEqual(by["clear all keeps what the other device added"], [50]);
  assert.deepEqual(by["removed there stays removed"], [1, 2, 3, 4]);
  assert.deepEqual(by["cloud wiped without a removal comes back"], by["wiped device restores everything"]);
  assert.deepEqual(by["cloud lost some without a removal"], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(by["cloud re-added after an old removal"], [1, 2, 3]);
  assert.deepEqual(by["removed here, moved there"], [1, 2, 3]);
  assert.deepEqual(by["removed then ranked again"], [4, 1, 2, 3]);
  assert.deepEqual(by["first sign-in merges local into cloud"], [2, "custom_21", 1, 20, 3]);
  assert.deepEqual(by["first sign-in with empty cloud"], [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(by["both added the same title"], [7, 1, 2, 3]);
  assert.deepEqual(by["duplicate ids in the cloud"], [1, 2, 3]);
});

// ─── Properties over many random edits ──────────────────────
let seed = 7;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const int = n => Math.floor(rand() * n);
let nextId = 1000;
function edit(list, n) {
  const out = [...list], removed = new Set();
  for (let k = 0; k < n; k++) {
    const op = int(3);
    if (op === 0 || !out.length) out.splice(int(out.length + 1), 0, { id: nextId++ });
    else if (op === 1) removed.add(out.splice(int(out.length), 1)[0].id);
    else { const [m] = out.splice(int(out.length), 1); out.splice(int(out.length + 1), 0, m); }
  }
  return { out, removed };
}
// Titles missing from a device at random, with no removal recorded.
const lose = list => list.filter(() => rand() < 0.5);

test("no title is lost unless someone removed it, and none is duplicated", () => {
  for (let n = 0; n < 5000; n++) {
    const base = Array.from({ length: int(25) }, (_, i) => ({ id: i + 1 }));
    const l = edit(base, int(10)), r = edit(base, int(10));
    const local = n % 3 === 0 ? lose(l.out) : l.out;
    const useBase = n % 5 === 0 ? null : base;
    const cloud = n % 7 === 0 ? lose(r.out) : r.out;
    const merged = ids(mergeLists(useBase, local, cloud, [...l.removed], [...r.removed]));
    assert.equal(new Set(merged).size, merged.length);
    const have = new Set(merged);
    for (const m of cloud) if (!l.removed.has(m.id)) assert.ok(have.has(m.id), "lost a cloud title");
    for (const m of local) if (!r.removed.has(m.id)) assert.ok(have.has(m.id), "lost a local title");
    for (const id of l.removed) assert.ok(!have.has(id), "removed title came back");
  }
});

test("only one side edited: the merge is that side exactly", () => {
  for (let n = 0; n < 3000; n++) {
    const base = Array.from({ length: int(25) }, (_, i) => ({ id: i + 1 }));
    const e = edit(base, int(10));
    assert.deepEqual(ids(mergeLists(base, e.out, base, [...e.removed])), ids(e.out));
    assert.deepEqual(ids(mergeLists(base, base, e.out, [], [...e.removed])), ids(e.out));
  }
});

test("merging again changes nothing", () => {
  for (let n = 0; n < 2000; n++) {
    const base = Array.from({ length: int(25) }, (_, i) => ({ id: i + 1 }));
    const l = edit(base, int(10)), r = edit(base, int(10));
    const once = mergeLists(base, l.out, r.out, [...l.removed]);
    assert.deepEqual(ids(mergeLists(once, once, once, [])), ids(once));
  }
});

test("stats match the fixtures", () => {
  const stats = fixture("stats");
  assert.ok(stats.length >= 100);
  for (const c of stats) assert.deepEqual(computeStats(c.list, { ...c.options, known: id => c.known[id] }), c.stats);
});

test("stats count every genre a title has, as the genre buttons do", () => {
  const list = [{ id: 1, genre: "Action" }, { id: 2, genre: "Drama" }, { id: 3, genre: "" }, { id: 4, genre: "Science Fiction" }];
  const known = { 1: ["Action", "Comedy"], 2: ["Drama", "Comedy"], 4: ["Sci-Fi", "Action"] };
  const s = computeStats(list, { known: id => known[id] });
  assert.deepEqual(s.genres, [["Action", 2], ["Comedy", 2], ["Drama", 1], ["Unknown", 1], ["Sci-Fi", 1]]);
  for (const { name, count } of countGenres(list, id => known[id])) assert.equal(new Map(s.genres).get(name), count, name);
  assert.equal(s.total, 4);
  // Looked up and found to have none: the one its list keeps still counts.
  assert.deepEqual(computeStats([{ id: 1, genre: "War" }], { known: () => [] }).genres, [["War", 1]]);
});

test("stats read years and genres as the website always has", () => {
  const s = computeStats([
    { year: "2019–2021", genre: "Drama, Comedy" },
    { year: "1999", genre: "" },
    { year: "", genre: "Drama" },
  ], { watchlist: 4 });
  assert.deepEqual(s.genres, [["Drama", 2], ["Comedy", 1], ["Unknown", 1]]);
  assert.deepEqual(s.decades, [["2010s", 1], ["1990s", 1]]);
  assert.equal(s.topGenre, "Drama");
  assert.equal(s.watchlist, 4);
  assert.deepEqual(s.insights.map(i => i.icon), ["🎬", "📅", "🔮"]);
  assert.equal(s.insights[1].text, "Your biggest decade is the 2010s");
  assert.equal(s.insights[2].text, "33% of your list is from the 21st century");
  assert.deepEqual(computeStats([]).insights, []);
});

test("stats count one title as one, and say nothing of an unknown genre", () => {
  const said = (list, options) => computeStats(list, options).insights[0].text;
  assert.equal(said([{ year: "", genre: "Drama" }]), "Your #1 genre is Drama with 1 movie");
  assert.equal(said([{ year: "", genre: "Drama" }], { isTV: true }), "Your #1 genre is Drama with 1 TV show");
  assert.equal(said([{ year: "", genre: "Drama" }, { year: "", genre: "Drama" }], { isTV: true }), "Your #1 genre is Drama with 2 TV shows");
  assert.equal(said([{ year: "", genre: "" }]), "0% of your list is from the 21st century");
  // Older lists hold the longer name for the same genre.
  assert.deepEqual(computeStats([{ year: "2019", genre: "Science Fiction" }, { year: "1999", genre: "Sci-Fi" }]).genres, [["Sci-Fi", 2]]);
});

test("Letterboxd imports match the fixtures", () => {
  const cases = fixture("letterboxd");
  for (const { file, names, found, merge } of cases) {
    if (file) {
      if (file.error) assert.throws(() => parseLetterboxdRatings(file.text), { message: file.error });
      else assert.deepEqual(parseLetterboxdRatings(file.text), file.entries);
    } else if (names) {
      assert.equal(ratingsFileName(names), found);
    } else {
      const out = mergeImported(asList(merge.ranked), merge.matches);
      assert.deepEqual(ids(out.list), merge.list);
      assert.deepEqual(ids(out.added), merge.added);
    }
  }
});

test("films found on TMDB match the fixtures", () => {
  for (const { answers, title, year, best } of fixture("films")) assert.deepEqual(bestAnswer(answers, title, year), best, `${title} ${year}`);
});

test("a Letterboxd import never takes anything away", () => {
  const ranked = asList([1, 2, 3, 4, 5]);
  const { list, added } = mergeImported(ranked, [
    { movie: { id: 9 }, lbRating: 5 }, { movie: { id: 3 }, lbRating: 0.5 }, { movie: { id: 9 }, lbRating: 1 }, { movie: { id: 8 }, lbRating: 0.5 },
  ]);
  assert.deepEqual(ids(added), [9, 8]);
  assert.deepEqual(ids(list).filter(id => id < 6), [1, 2, 3, 4, 5]);
  // A tie goes to what was ranked already: five stars lands just under your #1.
  assert.deepEqual(ids(list), [1, 9, 2, 3, 4, 8, 5]);
  assert.deepEqual(parseLetterboxdRatings('Name,Year,Rating\r\n"Paris, Texas",1984,4.5\r\nHeat,,5\r\nUnrated,1999,\r\n'),
    [{ title: "Heat", year: "", lbRating: 5 }, { title: "Paris, Texas", year: "1984", lbRating: 4.5 }]);
});

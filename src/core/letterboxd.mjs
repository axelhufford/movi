// Importing ratings from a Letterboxd export. Shared with the iPhone app
// (ios/MoviCore/Sources/MoviCore/Letterboxd.swift), held to the same answers by
// shared/fixtures/letterboxd.json.
import { mergeLists } from "./merge.mjs";
import { getScore } from "./score.mjs";
import { titleKey } from "./search.mjs";

// One CSV line, keeping empty fields and quoted ones (with "" for a quote).
export function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') { inQuotes = false; }
      else { cur += ch; }
    } else {
      if (ch === ",") { out.push(cur); cur = ""; }
      else if (ch === '"') { inQuotes = true; }
      else { cur += ch; }
    }
  }
  out.push(cur);
  return out;
}

// Which file in the export holds the ratings: ratings.csv itself, or else the first
// whose name ends that way. A Mac puts notes of its own in a ZIP, named after each file.
export function ratingsFileName(all) {
  const names = all.filter(n => !/(^|\/)(__MACOSX\/|\._)/i.test(n));
  return names.find(n => n.toLowerCase() === "ratings.csv")
    || names.find(n => n.toLowerCase().endsWith("ratings.csv"))
    || null;
}

// The rated films in ratings.csv, best first. Throws an error to show if it isn't one.
export function parseLetterboxdRatings(csvText) {
  const lines = csvText.split("\n").map(l => l.trim()).filter(l => l);
  if (lines.length < 2) throw new Error("CSV file is empty");
  const header = splitCsvLine(lines[0]).map(h => h.trim().toLowerCase());
  const nameIdx = header.indexOf("name");
  const yearIdx = header.indexOf("year");
  const ratingIdx = header.indexOf("rating");
  if (nameIdx === -1 || ratingIdx === -1) throw new Error("CSV missing Name or Rating columns");
  const entries = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const name = (cols[nameIdx] || "").trim();
    const year = yearIdx !== -1 ? (cols[yearIdx] || "").trim() : "";
    const rating = parseFloat(cols[ratingIdx] || "0");
    if (name && !isNaN(rating) && rating > 0) entries.push({ title: name, year, lbRating: rating });
  }
  return entries.sort((a, b) => b.lbRating - a.lbRating);
}

// A title without capitals, accents, spaces or signs: "Se7en" and "SE7EN" are the same.
const nameKey = text => titleKey(text).replace(/&/g, "and").replace(/[^\p{L}\p{N}]/gu, "") || String(text || "").trim();

// Which of TMDB's answers, in its own order, is the film with this name and year:
// { index, sure }, or null if none is. Years can differ by one, as premieres and
// releases do. Sure when the name is the same too; otherwise it's the first from about
// that year, which may go by another name. Without a year, the first answer.
export function bestAnswer(answers, title, year) {
  if (!answers.length) return null;
  const wanted = parseInt(year, 10), name = nameKey(title);
  const same = a => nameKey(a.title) === name || nameKey(a.original_title) === name;
  if (!wanted) return { index: 0, sure: same(answers[0]) };
  const off = a => Math.abs(parseInt(a.release_date, 10) - wanted);
  for (const years of [0, 1]) {
    const index = answers.findIndex(a => off(a) === years && same(a));
    if (index !== -1) return { index, sure: true };
  }
  const index = answers.findIndex(a => off(a) <= 1);
  return index === -1 ? null : { index, sure: false };
}

// Looks a film up: by the year it first came out, then by any release that year (which
// also brings older films shown again, so remakes need the first), then by name alone.
// ask(title, { field: year }) gives TMDB's answers. Returns one of them, or null.
export async function findFilm(title, year, ask) {
  let maybe = null;
  for (const when of year ? [{ primary_release_year: year }, { year }, {}] : [{}]) {
    const answers = await ask(title, when), best = bestAnswer(answers, title, year);
    if (best && best.sure) return answers[best.index];
    if (best && !maybe) maybe = answers[best.index];
  }
  return maybe;
}

// Found titles, each { movie, lbRating }: best rated first, TMDB's rating breaking ties,
// and each title once.
export function orderMatches(matches) {
  const seen = new Set();
  return [...matches]
    .sort((a, b) => b.lbRating !== a.lbRating ? b.lbRating - a.lbRating : (b.movie.rating || 0) - (a.movie.rating || 0))
    .filter(m => !seen.has(m.movie.id) && seen.add(m.movie.id));
}

// Adds what isn't ranked yet, placed by its Letterboxd rating (half a star to five
// is a score of 1 to 10) among the scores the list has now. Nothing leaves, and what
// was ranked keeps its order.
export function mergeImported(ranked, matches) {
  const have = new Set(ranked.map(m => m.id));
  const added = orderMatches(matches).filter(m => !have.has(m.movie.id));
  const all = ranked.map((movie, i) => ({ movie, score: getScore(i, ranked.length) }))
    .concat(added.map(m => ({ movie: m.movie, score: m.lbRating * 2 })));
  all.sort((a, b) => b.score - a.score);
  return { list: all.map(e => e.movie), added: added.map(m => m.movie) };
}

// Takes an import back out of the list as it is now. `imported` are the ids it put in.
// After adding, only those leave. After replacing the list, `before` is what it
// replaced: that comes back, and anything ranked since stays.
export function undoImport(ranked, { imported, before }) {
  const put = new Set(imported.map(String));
  const kept = ranked.filter(m => !put.has(String(m.id)));
  if (!before) return kept;
  const had = new Set(before.map(m => String(m.id)));
  const joined = mergeLists(null, ranked, before);
  return joined.filter(m => had.has(String(m.id)) || !put.has(String(m.id)));
}

// Puts watchlist titles an import took off back where they were: each after the nearest
// title above it in `order`, the ids as they were before, that is still there.
export function putBack(list, titles, order) {
  const byId = new Map(titles.map(m => [String(m.id), m]));
  const before = order ? order.map(id => byId.get(String(id)) || { id }) : [...list, ...titles];
  const there = new Set(list.map(m => String(m.id)));
  return mergeLists(null, before.filter(m => byId.has(String(m.id)) || there.has(String(m.id))), list);
}

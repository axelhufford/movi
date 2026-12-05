// Short reviews. A review is a Feed post (type "review") with words, one per person
// per title. MoviCore's Reviews.swift must behave identically
// (shared/fixtures/reviews.json).

import { plainText } from "./people.mjs";

export const REVIEW_LIMIT = 500;

// Where a review is kept: activity/{uid}_review_{m or t}{title id}. The rules hold
// a review to this id, so there is one per title and it can be found again.
export const reviewId = (uid, titleId, isTV) => `${uid}_review_${isTV ? "t" : "m"}${titleId}`;

// The words as saved: no spaces or blank lines at either end, Windows line ends made
// plain, and no more than one blank line in a row.
export function cleanReview(text) {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .split("\n").map(line => line.replace(/[ \t]+$/, "")).join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Characters as people count them closely enough: one per Unicode code point, the
// same on the website and in the app.
export const reviewLength = text => [...cleanReview(text)].length;

// Slurs, which a review can't use. Narrower than the list for names: swearing is
// fine in a review, and words like Nazi or Hitler come up in talk about films.
// Matched as whole words (and their plurals) so ordinary words that contain one
// pass, ignoring case, accents and look-alike digits. Letters typed one by one
// ("k i k e") are joined up and searched, since "a" or "I" can sit next to them.
// Report and block cover the rest.
const SLURS = ["nigger", "nigga", "faggot", "kike", "wetback", "tranny", "trannie", "raghead"];

export function hasSlur(text) {
  const words = plainText(text).split(/[^a-z]+/).filter(Boolean);
  if (words.some(w => SLURS.includes(w) || (w.endsWith("s") && SLURS.includes(w.slice(0, -1))))) return true;
  let run = "";
  for (const w of [...words, "end"]) {
    if (w.length === 1) { run += w; continue; }
    if (SLURS.some(s => run.includes(s))) return true;
    run = "";
  }
  return false;
}

// Why the words can't be saved yet, or null.
export function reviewProblem(text) {
  const n = reviewLength(text);
  if (n === 0) return "Write something first.";
  if (n > REVIEW_LIMIT) return `Keep it to ${REVIEW_LIMIT} characters. This is ${n}.`;
  if (hasSlur(text)) return "Reviews can't include slurs.";
  return null;
}

// The reviews on a title's page: mine first, then people I follow, then everyone
// else, each newest first. Leaves out people I blocked, and repeats.
// reviews: [{ _id, uid, at }], at in milliseconds.
export function titleReviews(reviews, me, following = new Set(), blocked = new Set()) {
  const seen = new Set();
  const group = r => (r.uid === me ? 0 : following.has(r.uid) ? 1 : 2);
  return reviews
    .filter(r => !blocked.has(r.uid) && !seen.has(r._id) && seen.add(r._id))
    .sort((a, b) => group(a) - group(b) || b.at - a.at || (a._id < b._id ? -1 : a._id > b._id ? 1 : 0));
}

// My reviews whose titles have moved in my lists since the rank on them was saved,
// with where they stand now (null once a title leaves the list). A review shows
// where its author ranks the title today, not where it was when written.
// reviews: [{ _id, movieId, isTV, rank }]; movies, tvShows: ranked lists.
export function reviewRankChanges(reviews, movies, tvShows) {
  const places = list => {
    const found = new Map();
    (list || []).forEach((m, i) => { if (!found.has(String(m.id))) found.set(String(m.id), i + 1); });
    return found;
  };
  const lists = { movie: places(movies), tv: places(tvShows) };
  const changes = [];
  for (const r of reviews) {
    const now = lists[r.isTV ? "tv" : "movie"].get(String(r.movieId)) ?? null;
    const had = Number.isInteger(r.rank) ? r.rank : null;
    if (now !== had) changes.push({ id: r._id, rank: now });
  }
  return changes;
}

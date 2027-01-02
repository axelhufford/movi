// Reading a Feed post. Anyone's app can write one, so what isn't a post Movirank knows is
// left out rather than shown wrong. MoviCore's Social.swift must behave identically
// (shared/fixtures/posts.json).
import { safePhoto, shownToOthers } from "./people.mjs";

const missing = value => value === null || value === undefined;
const text = value => (typeof value === "string" ? value : "");

// A title someone else stored, with only the fields a title has, each of its own kind.
export function readTitle(movie) {
  return shownToOthers({
    id: movie.id, title: text(movie.title), year: Number.isInteger(movie.year) ? String(movie.year) : text(movie.year), genre: text(movie.genre),
    poster: typeof movie.poster === "string" ? movie.poster : null, rating: typeof movie.rating === "number" ? movie.rating : null,
  });
}

// How many movies are worth a post of their own.
export const MILESTONES = [10, 25, 50, 100, 200, 500];

// The milestone a save reached, going from `before` movies to `total`, or null.
// `posted` is the highest one already posted from here: taking a title off and ranking
// it again isn't news twice.
export function milestoneReached(before, total, posted = 0) {
  return MILESTONES.filter(m => before < m && total >= m && m > posted).pop() || null;
}

// The post with safe fields, or null if it can't be shown. Fields it doesn't know
// (_id, timestamp, visibility) are passed on.
export function readPost(post) {
  if (!post || typeof post.uid !== "string" || typeof post.type !== "string") return null;
  if (![post.displayName, post.photoURL, post.text].every(v => missing(v) || typeof v === "string")) return null;
  if (![post.rank, post.count].every(v => missing(v) || Number.isInteger(v))) return null;
  if (![post.isTV, post.spoilers].every(v => missing(v) || typeof v === "boolean")) return null;
  const { movie } = post;
  if (!missing(movie) && !(typeof movie === "object" && (Number.isInteger(movie.id) || typeof movie.id === "string"))) return null;
  if (post.type === "ranked" ? missing(movie) || missing(post.rank)
    : post.type === "review" ? missing(movie) || !post.text
    : post.type === "milestone" ? missing(post.count)
    : !["joined", "top10"].includes(post.type)) return null;
  return { ...post, displayName: post.displayName ?? "Someone", photoURL: safePhoto(post.photoURL), movie: missing(movie) ? null : readTitle(movie) };
}

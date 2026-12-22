// What this person sees of other people: pure, so it can be tested.
import { readPost } from "./core/feed.mjs";
import { shownToOthers } from "./core/people.mjs";

// The first letter of a name, for someone without a photo. An emoji, or a letter
// with its accents, counts as one.
export function firstLetter(name) {
  const text = String(name || "").trim();
  if (!text) return "?";
  if (typeof Intl !== "undefined" && Intl.Segmenter) return [...new Intl.Segmenter().segment(text)][0].segment;
  return Array.from(text)[0];
}

// Someone else's lists, without what isn't a title.
export const listForOthers = list => (Array.isArray(list) ? list : [])
  .filter(m => !!m && (typeof m.id === "number" || typeof m.id === "string") && typeof m.title === "string").map(shownToOthers);

// A post as `me` sees it, or null for one whose fields aren't what a post holds:
// anyone can write their own, and one odd post mustn't take the Feed down. Your own
// titles are shown as you typed them.
export function readablePost(post, me) {
  const read = readPost(post);
  return read && post.uid === me && post.movie ? { ...read, movie: post.movie } : read;
}

// Why someone is suggested. `s` is { kind, names, shared, joined }; names are those of
// the people in common whose cards loaded.
export function suggestionNote(s, now = Date.now()) {
  if (s.kind === "back") return "Follows you";
  if (s.kind === "fresh") {
    const day = t => new Date(t).setHours(0, 0, 0, 0);
    const days = Math.round((day(now) - day(s.joined)) / 86_400_000);
    return days < 1 ? "Joined today" : days === 1 ? "Joined yesterday" : `Joined ${days} days ago`;
  }
  if (s.kind === "taste") return `${s.shared} shared ${s.shared === 1 ? "favorite" : "favorites"}`;
  const n = [...s.names].sort((a, b) => a.localeCompare(b));
  if (!n.length) return "";
  const rest = `${n[0]} and ${n.length - 1} others`;
  if (s.kind === "alike") return n.length === 1 ? `Follows ${n[0]}` : n.length === 2 ? `Follows ${n[0]} and ${n[1]} too` : `Follows ${rest} you follow`;
  return n.length === 1 ? `Followed by ${n[0]}` : n.length === 2 ? `Followed by ${n[0]} and ${n[1]}` : `Followed by ${rest}`;
}

// Likes on Feed posts: who a post shows as liking it, and what the Activity list
// says. MoviCore's Likes.swift must behave identically (shared/fixtures/likes.json).

import { shownToOthers } from "./people.mjs";

const ending = n => (n % 100 >= 11 && n % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");

// A post as its author reads it in Activity: "Pat liked your #3 ranking of Heat".
export function likedWhat(post) {
  if (!post) return "your post";
  const tv = !!post.isTV, title = post.movie && shownToOthers(post.movie).title;
  if (post.type === "ranked" && title && Number.isInteger(post.rank)) return `your #${post.rank} ranking of ${title}`;
  if (post.type === "review" && title) return `your review of ${title}`;
  if (post.type === "top10") return `your top 10 ${tv ? "TV shows" : "movies"}`;
  if (post.type === "milestone" && Number.isInteger(post.count)) return `your ${post.count}${ending(post.count)} ${tv ? "TV show" : "movie"}`;
  if (post.type === "joined") return "your post about joining Movirank";
  return "your post";
}

// Who liked a post, newest first, leaving out anyone I blocked.
// likes: [{ liker, at }], at in milliseconds.
export function visibleLikers(likes, blocked = new Set()) {
  return [...likes].filter(l => !blocked.has(l.liker)).sort((a, b) => b.at - a.at || (a.liker < b.liker ? -1 : 1)).map(l => l.liker);
}

// Likes on my posts and people who started following me, newest first, leaving out
// anyone I blocked and myself. likes: [{ liker, post, at }]; followers: [[uid, at]].
// Returns [{ kind: "like", uid, post, at } | { kind: "follow", uid, at }].
export function activityItems(likes, followers, me, blocked = new Set(), limit = 50) {
  const keep = uid => uid !== me && !blocked.has(uid);
  const items = [
    ...likes.filter(l => keep(l.liker)).map(l => ({ kind: "like", uid: l.liker, post: l.post, at: l.at })),
    ...[...followers].filter(([uid, at]) => keep(uid) && at > 0).map(([uid, at]) => ({ kind: "follow", uid, at })),
  ];
  const order = { like: 0, follow: 1 };
  return items.sort((a, b) => b.at - a.at || order[a.kind] - order[b.kind] || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0)).slice(0, limit);
}

// How many came after the last look.
export const unseen = (items, since) => items.filter(i => i.at > since).length;

// Push notifications: what they say, who gets them, and where tapping one goes.
// Sent from firebase/functions; the iPhone app turns each kind on or off
// (notify/{uid}: followers, approvals, likes, reviews — on unless set to false).
import { likedWhat } from "./likes.mjs";
import { shownToOthers } from "./people.mjs";
import { hasSlur } from "./reviews.mjs";

export const PUSH_KINDS = ["followers", "approvals", "likes", "reviews"];

// Missing settings mean every kind is on.
export const wants = (settings, kind) => !settings || settings[kind] !== false;

const SITE = "https://movirank.com";
const profileLink = card => (card && card.username ? `${SITE}/u/${card.username}` : null);
// Titles of someone's own making have no page of their own.
const titleLink = (movie, isTV) => {
  const id = movie && movie.id;
  return Number.isInteger(id) && id > 0 ? `${SITE}/${isTV ? "tv" : "movie"}/${id}` : null;
};
// Whatever a card holds, no slur goes on anyone's Lock Screen.
const nameOf = card => {
  const { displayName, username } = card || {};
  if (displayName && !hasSlur(displayName)) return displayName;
  return username && !hasSlur(username) ? "@" + username : "Someone";
};

// Someone followed you, or asked to. card: the follower's users/{uid}.
export function followPush(card, pending) {
  return {
    kind: "followers",
    body: pending ? `${nameOf(card)} asked to follow you` : `${nameOf(card)} started following you`,
    link: profileLink(card),
    group: "follows",
  };
}

// A private account let you follow it. card: theirs.
export function approvedPush(card) {
  return { kind: "approvals", body: `${nameOf(card)} approved your follow request`, link: profileLink(card), group: "follows" };
}

// Likes on one post come as one notification that each new like replaces.
// card: whoever liked it last; count: the likes on it now.
export function likesPush(card, post, count, postId) {
  const others = Math.max(0, (count || 1) - 1);
  const who = others === 0 ? nameOf(card) : `${nameOf(card)} and ${others} ${others === 1 ? "other" : "others"}`;
  return {
    kind: "likes",
    body: `${who} liked ${likedWhat(post)}`,
    link: titleLink(post && post.movie, post && post.isTV) || profileLink(card),
    group: "likes-" + postId,
    replaces: "likes-" + postId,
  };
}

// The longest a review's words run in a notification.
export const REVIEW_PREVIEW = 140;

// Someone you follow reviewed a title you've ranked. card: theirs.
export function reviewPush(card, review) {
  const title = (review.movie && shownToOthers(review.movie).title) || "a title";
  const words = String(review.text || "").replace(/\s+/g, " ").trim();
  const chars = Array.from(words);
  const preview = hasSlur(words) ? "Open it to read." : review.spoilers ? "Has spoilers. Open it to read." : chars.length > REVIEW_PREVIEW ? chars.slice(0, REVIEW_PREVIEW - 1).join("").trimEnd() + "…" : words;
  return {
    kind: "reviews",
    title: `${nameOf(card)} reviewed ${title}`,
    body: preview,
    link: titleLink(review.movie, review.isTV) || profileLink(card),
    group: "reviews",
  };
}

// Whether lists hold a title. profile: profiles/{uid}, with movies and tvShows.
export function hasRanked(profile, titleId, isTV) {
  const list = (profile && profile[isTV ? "tvShows" : "movies"]) || [];
  return list.some(m => m && String(m.id) === String(titleId));
}

// Of the people who follow a review's author, those to tell: they've ranked the
// title and want to hear. Nobody hears of one with a slur, which the apps hide.
// followers: [{ uid, profile, settings }].
export function reviewAudience(review, followers) {
  if (hasSlur(review.text)) return [];
  const id = review.movie && review.movie.id;
  return followers
    .filter(f => f.uid !== review.uid && wants(f.settings, "reviews") && hasRanked(f.profile, id, !!review.isTV))
    .map(f => f.uid);
}

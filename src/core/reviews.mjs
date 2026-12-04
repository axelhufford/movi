// Short reviews. A review is a Feed post (type "review") with words, one per person
// per title. MoviCore's Reviews.swift must behave identically
// (shared/fixtures/reviews.json).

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

// Why the words can't be saved yet, or null.
export function reviewProblem(text) {
  const n = reviewLength(text);
  if (n === 0) return "Write something first.";
  if (n > REVIEW_LIMIT) return `Keep it to ${REVIEW_LIMIT} characters. This is ${n}.`;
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

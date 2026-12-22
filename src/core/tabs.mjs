// Several tabs of the website open at once share one browser's storage. These work out
// what a tab should show after another one has changed something.
import { mergeLists } from "./merge.mjs";

const keyOf = item => String(item.id);

function gone(before, after) {
  const kept = new Set(after.map(keyOf));
  return (before || []).map(keyOf).filter(key => !kept.has(key));
}

// `base` is what both tabs last had in common, or null if that isn't known, when
// every title of both is kept. What one has taken off since `base` was taken off on
// purpose, as long as it had read the other's changes first: see `markOf`.
export function joinTabs(base, mine, theirs) {
  return mergeLists(base, mine, theirs, gone(base, mine), gone(base, theirs));
}

// A tab that read a stored list before saving over it leaves this mark beside it. Tabs
// that are signed in, or opened before marks existed, save without looking, so a title
// missing from what they saved says nothing.
export function markOf(text) {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = (hash * 33 ^ text.charCodeAt(i)) | 0;
  return text.length + "." + (hash >>> 0).toString(36);
}

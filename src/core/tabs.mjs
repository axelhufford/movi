// Several tabs of the website open at once share one browser's storage. These work out
// what a tab should show after another one has changed something.
import { mergeLists } from "./merge.mjs";

const keyOf = item => String(item.id);

function gone(before, after) {
  const kept = new Set(after.map(keyOf));
  return (before || []).map(keyOf).filter(key => !kept.has(key));
}

// `base` is what both tabs last had in common, or null if that isn't known, when
// every title of both is kept. A tab never saves over what it hasn't read, so what one
// has taken off since `base` was taken off on purpose.
export function joinTabs(base, mine, theirs) {
  return mergeLists(base, mine, theirs, gone(base, mine), gone(base, theirs));
}

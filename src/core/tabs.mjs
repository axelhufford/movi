// Several tabs of the website open at once share one browser's storage. These work out
// what a tab should show after another one has changed something.
import { mergeLists } from "./merge.mjs";

const LISTS = ["movies", "tvShows", "watchlist", "tvWatchlist"];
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

// Another tab signed out and put this account's lists away. Adds what this tab had
// changed since the account was last synced, which the other tab may not have known.
// Both are { saved: { base, removed }, local }, as the sync engine keeps them.
export function joinPutAway(theirs, mine) {
  const local = { ...theirs.local }, removed = {}, base = mine.saved.base;
  LISTS.forEach(name => {
    const here = (mine.saved.removed || {})[name] || [], there = ((theirs.saved || {}).removed || {})[name] || [];
    local[name] = mergeLists(base ? base[name] || [] : null, mine.local[name], (theirs.local || {})[name], here, there);
    const present = new Set(local[name].map(keyOf));
    removed[name] = [...new Set([...there, ...here].map(String))].filter(key => !present.has(key));
  });
  return { ...theirs, saved: { ...theirs.saved, removed }, local };
}

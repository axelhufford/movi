// Two tabs of one account, when it signs out in one of them. That tab puts the
// account's lists away (see putAway in core/sync.mjs); this joins in what the other
// tab still held. Each copy is { saved: { base, removed, … }, local }.
import { mergeProfiles } from "./core/merge.mjs";

// `away` is the copy already put away, `mine` this tab's. No title of either is lost,
// unless one of them took it off, and the order is the put-away copy's with this
// tab's own changes on top.
export function joinPutAway(away, mine) {
  const { removed, ...local } = mergeProfiles(mine.saved.base, mine.local, { ...away.local, removed: away.saved.removed }, mine.saved.removed);
  return { saved: { ...away.saved, removed }, local };
}

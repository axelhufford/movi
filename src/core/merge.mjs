// ─── Three-way merge ────────────────────────────────────────
// Combines edits made on two devices since they last agreed. `base` is the last
// copy this device synced, `local` is what it holds now, `remote` is the cloud.
// `removedIds` are the titles the user removed on this device since `base`, and
// `remoteRemovedIds` the removals recorded in the cloud.
//
// The rule: no title leaves a list unless someone removed it. A title merely
// missing, on this device (cleared storage, a failed load) or in the cloud (an
// old client's bad save), is never read as a removal.
// MoviCore's ListMerge.swift must behave identically; shared/fixtures/merge.json
// holds both to it.

const keyOf = item => String(item.id);

function dedupe(list) {
  const seen = new Set();
  return (list || []).filter(item => {
    const key = keyOf(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Keys that were reordered relative to `base`: everything outside the longest
// run of titles still in base order. Titles new to `list` are not "moved".
function movedKeys(base, list) {
  const basePos = new Map(base.map((item, i) => [keyOf(item), i]));
  const common = list.map(keyOf).filter(key => basePos.has(key));
  const tails = []; // tails[n] = index into `common` ending the best run of length n + 1
  const prev = new Array(common.length).fill(-1);
  common.forEach((key, i) => {
    const pos = basePos.get(key);
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (basePos.get(common[tails[mid]]) < pos) lo = mid + 1; else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  });
  const kept = new Set();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) kept.add(common[i]);
  return new Set(common.filter(key => !kept.has(key)));
}

const FIELDS = ["title", "year", "genre", "poster", "rating"];

// Cloud fields win, except one changed on this device since `base`, or a rating
// the cloud copy doesn't have yet.
function combineItem(baseItem, remoteItem, localItem) {
  if (!remoteItem) return localItem;
  if (!localItem) return remoteItem;
  const item = { ...remoteItem };
  FIELDS.forEach(field => {
    const mine = localItem[field];
    if (mine == null) return;
    const changedHere = baseItem && mine !== baseItem[field];
    if (changedHere || (field === "rating" && item.rating == null)) item[field] = mine;
  });
  return item;
}

// - A title the user removed on either side stays removed.
// - A title added on either side is kept, once.
// - The result is the cloud's order with this device's adds and moves replayed
//   on top. If both sides moved a title, this device's move wins.
// - Without a base (a device's first sync) every title from both sides is kept,
//   in cloud order. A title removed elsewhere may return; none is lost.
export function mergeLists(baseList, localList, remoteList, removedIds, remoteRemovedIds) {
  const hasBase = baseList != null;
  const base = dedupe(baseList), local = dedupe(localList), remote = dedupe(remoteList);
  const baseKeys = new Set(base.map(keyOf));
  const baseByKey = new Map(base.map(item => [keyOf(item), item]));
  const localByKey = new Map(local.map(item => [keyOf(item), item]));
  const remoteByKey = new Map(remote.map(item => [keyOf(item), item]));

  // Removing a title and adding it back leaves it in `local`, so it stays.
  const removed = new Set((removedIds || []).map(String).filter(key => !localByKey.has(key)));

  const remoteRemoved = new Set((remoteRemovedIds || []).map(String).filter(key => !remoteByKey.has(key)));

  const movedLocal = hasBase ? movedKeys(base, local) : new Set();
  const movedRemote = hasBase ? movedKeys(base, remote) : new Set();

  // Titles whose position comes from this device.
  const place = new Set();
  local.forEach(item => {
    const key = keyOf(item);
    const inRemote = remoteByKey.has(key);
    if (baseKeys.has(key)) {
      if (inRemote ? movedLocal.has(key) : !remoteRemoved.has(key)) place.add(key);
    } else if (!inRemote || hasBase) {
      place.add(key);
    }
  });

  const result = remote.filter(item => {
    const key = keyOf(item);
    return !removed.has(key) && !place.has(key);
  }).map(item => combineItem(baseByKey.get(keyOf(item)), item, localByKey.get(keyOf(item))));

  // Put each one after the nearest title above it on this device, skipping
  // titles the cloud moved: following one of those would drag this along.
  const inResult = new Set(result.map(keyOf));
  let anchor = null;
  local.forEach(item => {
    const key = keyOf(item);
    if (place.has(key)) {
      const at = anchor === null ? 0 : result.findIndex(r => keyOf(r) === anchor) + 1;
      result.splice(at, 0, combineItem(baseByKey.get(key), remoteByKey.get(key), item));
      inResult.add(key);
      anchor = key;
    } else if (inResult.has(key) && !movedRemote.has(key)) {
      anchor = key;
    }
  });
  return result;
}

const LISTS = ["movies", "tvShows", "watchlist", "tvWatchlist"];

// `remote` is null when the account has no cloud profile yet. `removed` maps a
// list name to the ids the user removed from it on this device since `base`;
// profiles carry the same map in the cloud so other devices can tell a removal
// from a loss.
export function mergeProfiles(base, local, remote, removed) {
  const cloud = remote || {};
  const merged = { removed: {} };
  LISTS.forEach(name => {
    // With no cloud profile there is nothing to merge with: upload it all.
    merged[name] = mergeLists(base && remote ? base[name] || [] : null,
      local[name], cloud[name], removed && removed[name], cloud.removed && cloud.removed[name]);
  });
  // Ranking a title takes it off the watchlist, whichever device did which. One
  // the cloud already has on both lists is left alone: nobody removed it.
  [["movies", "watchlist"], ["tvShows", "tvWatchlist"]].forEach(([ranked, watch]) => {
    const rankedKeys = new Set(merged[ranked].map(keyOf));
    const cloudRanked = new Set((cloud[ranked] || []).map(keyOf));
    const both = new Set((cloud[watch] || []).map(keyOf).filter(key => cloudRanked.has(key)));
    merged[watch] = merged[watch].filter(item => !rankedKeys.has(keyOf(item)) || both.has(keyOf(item)));
  });
  LISTS.forEach(name => {
    const present = new Set(merged[name].map(keyOf));
    const all = [...((cloud.removed && cloud.removed[name]) || []), ...((removed && removed[name]) || [])];
    merged.removed[name] = [...new Set(all.map(String))].filter(key => !present.has(key));
  });
  // Privacy: a change made here since the last sync wins, else the cloud's value.
  const changedHere = !remote || (!!base && !!local.isPrivate !== !!base.isPrivate);
  merged.isPrivate = changedHere ? !!local.isPrivate : !!cloud.isPrivate;
  return merged;
}

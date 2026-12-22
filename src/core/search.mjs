// Finding titles by name among those Movirank carries. The iPhone app's Catalog.swift
// must behave the same.

// Without capitals or accents: "Amélie" is found by "amelie", "Straße" by "strasse".
export function searchKey(text) {
  return String(text || "").normalize("NFD").replace(/\p{Mn}/gu, "").toUpperCase().toLowerCase().replace(/ς/g, "σ");
}

// Each list's keys, worked out once.
const keysOf = new WeakMap();

// Titles that start with the text first, then those with it further in.
export function findTitles(query, titles, limit = 30) {
  const text = String(query || "").trim();
  if ([...text].length < 2) return [];
  if (!keysOf.has(titles)) keysOf.set(titles, titles.map(t => searchKey(t.title)));
  const wanted = searchKey(text), keys = keysOf.get(titles);
  const starts = [], contains = [];
  for (let i = 0; i < keys.length && starts.length < limit; i++) {
    const at = keys[i].indexOf(wanted);
    if (at === 0) starts.push(titles[i]);
    else if (at > 0) contains.push(titles[i]);
  }
  return [...starts, ...contains].slice(0, limit);
}

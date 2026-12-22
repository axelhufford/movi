// Finding a title among the ones that come with Movirank, as someone types. MoviCore's
// Search.swift must behave identically (shared/fixtures/search.json).

// What a title is searched by: without capitals or accents. Marks stay on letters other
// than Latin, Greek and Cyrillic ones, where they spell another word: が isn't か.
export const titleKey = text => String(text || "").normalize("NFD")
  .replace(/([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{Mn}+/gu, "$1").toLowerCase()
  .replace(/ß/g, "ss").replace(/ς/g, "σ").normalize("NFC");

// Worked out once per list, so typing doesn't wait for it.
const known = new WeakMap();
function keysOf(titles) {
  if (!known.has(titles)) known.set(titles, titles.map(t => titleKey(t.title)));
  return known.get(titles);
}

// Titles that start with the text, then titles that contain it, each in the list's own
// order. Nothing until two letters are typed.
export function searchTitles(query, titles, limit = 30) {
  const text = String(query || "").trim().normalize("NFC");
  if (Array.from(text).length < 2) return [];
  const wanted = titleKey(text), starts = [], contains = [];
  if (!wanted) return [];
  const keys = keysOf(titles);
  for (let i = 0; i < keys.length && starts.length < limit; i++) {
    const at = keys[i].indexOf(wanted);
    if (at === 0) starts.push(titles[i]); else if (at > 0) contains.push(titles[i]);
  }
  return [...starts, ...contains].slice(0, limit);
}

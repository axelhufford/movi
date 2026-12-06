// Every genre TMDB gives a title, for sorting a list by genre. A profile keeps only
// the first one, so the rest are looked up and kept in the browser. MoviCore's
// Genres.swift and SubsetMove.swift must behave identically (shared/fixtures/genres.json).

// A title's genres: those looked up, else the one its profile keeps. Typed-in titles
// can keep several, separated by commas, as the stats read them.
export function titleGenres(title, known) {
  if (Array.isArray(known) && known.length) return known;
  return String((title && title.genre) || "").split(",").map(s => s.trim()).filter(Boolean);
}

// The genres in a list, most titles first: [{ name, count }].
export function countGenres(list, known) {
  const counts = new Map();
  for (const title of list) {
    for (const name of new Set(titleGenres(title, known(title.id)))) counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// TMDB's answer for one title, with genres named as the website names them (names:
// id -> name). Null for an answer that isn't a title.
export function parseGenres(json, names) {
  if (!json || typeof json !== "object" || typeof json.id !== "number") return null;
  const seen = new Set();
  return (Array.isArray(json.genres) ? json.genres : [])
    .filter(g => g && typeof g.id === "number" && typeof g.name === "string")
    .map(g => names[g.id] || g.name)
    .filter(name => !seen.has(name) && seen.add(name));
}

// A drag among some of a list's titles, such as one genre's, as a move in the whole
// list. A title lands just above the one it was dropped in front of, or just below
// the last one shown; titles not shown keep their order. `source` and `destination`
// count among the shown rows (destination as before the move), `shown` is each shown
// row's place in the whole list. Null if it isn't a move, or leaves the shown titles
// in the same order (moving them anyway could pass hidden titles).
export function wholeListMove(source, destination, shown) {
  if (!shown.length || !source.length || !source.every(i => Number.isInteger(i) && i >= 0 && i < shown.length)) return null;
  if (!Number.isInteger(destination) || destination < 0 || destination > shown.length) return null;
  const sorted = [...new Set(source)].sort((a, b) => a - b);
  const target = destination - sorted.filter(i => i < destination).length;
  if (sorted.every((i, n) => i === target + n)) return null;
  return { source: sorted.map(i => shown[i]), destination: destination < shown.length ? shown[destination] : shown[shown.length - 1] + 1 };
}

// Moves rows as SwiftUI's lists do: destination counts as before the move.
export function moveRows(list, source, destination) {
  const sorted = [...new Set(source)].sort((a, b) => a - b);
  const moving = sorted.map(i => list[i]);
  const rest = list.filter((_, i) => !sorted.includes(i));
  rest.splice(destination - sorted.filter(i => i < destination).length, 0, ...moving);
  return rest;
}

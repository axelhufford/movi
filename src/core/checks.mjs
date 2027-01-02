// What this browser remembers about places in a ranking: which are rough, and which
// neighbors have been asked about. Kept out of the account, so it can be lost without
// harm. `name` is "movies" or "tvShows".

const textList = value => (Array.isArray(value) ? value.filter(v => typeof v === "string") : []);

// Titles placed quickly, whose place is a guess among a few. { movies: [ids], tvShows: [ids] }
export function readRough(text) {
  let saved = null;
  try { saved = JSON.parse(text); } catch { /* none, or not readable */ }
  return { movies: textList(saved && saved.movies), tvShows: textList(saved && saved.tvShows) };
}

// The same record when nothing changes, so nothing is saved or drawn again.
export function markRough(rough, name, id, isRough) {
  const key = String(id);
  if (rough[name].includes(key) === isRough) return rough;
  return { ...rough, [name]: isRough ? [...rough[name], key] : rough[name].filter(k => k !== key) };
}

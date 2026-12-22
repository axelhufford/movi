// A list's stats: genres, decades and a few insights. Shared with the iPhone app
// (ios/MoviCore/Sources/MoviCore/Stats.swift), held to the same answers by
// shared/fixtures/stats.json.
import { titleGenres } from "./genres.mjs";

// The number a year starts with, as parseInt reads it. NaN if none.
function yearOf(title) {
  return parseInt(title.year);
}

function decadeOf(title) {
  const year = yearOf(title);
  return isNaN(year) ? null : Math.floor(year / 10) * 10 + "s";
}

// Lists from before the bundled titles agreed on a name can hold the longer one.
const genreName = name => (name === "Science Fiction" ? "Sci-Fi" : name);

// Most first; a tie keeps the order first seen.
function counted(names) {
  const counts = new Map();
  for (const name of names) counts.set(name, (counts.get(name) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

// Every genre of a title counts, as with the genre buttons above a list. `known` gives
// the ones looked up for an id (src/core/genres.mjs); without them, those its list keeps.
function genresOf(title, known) {
  const names = [...new Set(titleGenres(title, known(title.id)).map(genreName))];
  return names.length ? names : ["Unknown"];
}

// isTV picks the words; nytSeen is how many of the list are on NYT's 100 best (the
// website's alone, so the app passes 0).
export function computeStats(ranked, { isTV = false, watchlist = 0, nytSeen = 0, known = () => undefined } = {}) {
  const label = count => (isTV ? "TV show" : "movie") + (count === 1 ? "" : "s");
  const total = ranked.length;
  const genres = counted(ranked.flatMap(m => genresOf(m, known)));
  const decades = [...counted(ranked.map(decadeOf).filter(Boolean))].sort((a, b) => parseInt(b[0]) - parseInt(a[0]));
  const topGenre = genres.length ? genres[0][0] : "N/A";

  const insights = [];
  if (total > 0) {
    if (topGenre !== "Unknown") insights.push({ icon: "🎬", text: `Your #1 genre is ${topGenre} with ${genres[0][1]} ${label(genres[0][1])}` });
    if (decades.length) {
      const top = decades.reduce((a, b) => a[1] >= b[1] ? a : b);
      insights.push({ icon: "📅", text: `Your biggest decade is the ${top[0]}` });
    }
    if (total >= 3 && new Set(ranked.slice(0, 3).map(decadeOf).filter(Boolean)).size === 3) {
      insights.push({ icon: "🌟", text: "Your top 3 are all from different decades" });
    }
    const recent = ranked.filter(m => yearOf(m) >= 2000).length;
    insights.push({ icon: "🔮", text: `${Math.round((recent / total) * 100)}% of your list is from the 21st century` });
    if (nytSeen > 0) insights.push({ icon: "📰", text: `You’ve ranked ${nytSeen} of NYT’s 100 best ${label()} of the century` });
    if (genres.length >= 5) insights.push({ icon: "🎭", text: `You’ve explored ${genres.length} different genres` });
  }
  return { total, watchlist, topGenre, genres, decades, insights };
}

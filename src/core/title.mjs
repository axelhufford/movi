// What TMDB says about a title, for its page. MoviCore's TitleInfo.swift must behave
// the same. `genres` turns TMDB's genre ids into Movirank's names.
export function parseTitle(data, { isTV, genres }) {
  const credits = data.credits || {};
  const names = list => (Array.isArray(list) ? list : []).map(p => p && p.name).filter(Boolean);
  const genre = data.genres && data.genres[0];
  return {
    title: (isTV ? data.name : data.title) || "",
    year: String((isTV ? data.first_air_date : data.release_date) || "").slice(0, 4),
    genre: genre ? genres[genre.id] || genre.name : "Drama",
    poster: data.poster_path || null,
    rating: data.vote_average || null,
    overview: data.overview || "",
    // Directors of a movie, creators of a show.
    makers: names(isTV ? data.created_by : (credits.crew || []).filter(c => c && c.job === "Director")),
    cast: names(credits.cast).slice(0, 5),
    runtime: [data.runtime, data.episode_run_time && data.episode_run_time[0]].find(n => n > 0) || null,
    seasons: data.number_of_seasons > 0 ? data.number_of_seasons : null,
  };
}

// The most a title someone types in can hold, in characters.
export const OWN_TITLE_LIMIT = 200;

// What a typed-in title is kept as. MoviCore's Title.swift must do the same.
export const ownTitle = text => [...String(text || "").trim()].slice(0, OWN_TITLE_LIMIT).join("").trim();

// "Dune (2021)", to tell it from the other Dune when it's read out.
export const withYear = title => title.title + (title.year ? ` (${title.year})` : "");

// 2h 19m, from minutes.
export function runtimeText(minutes) {
  if (!minutes) return null;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return [h ? h + "h" : "", m ? m + "m" : ""].filter(Boolean).join(" ");
}

// "2008 · Action · 2h 32m", leaving out whatever isn't known.
export function titleFacts(movie, detail) {
  const seasons = detail && detail.seasons;
  return [movie.year, movie.genre, detail && runtimeText(detail.runtime), seasons ? `${seasons} season${seasons === 1 ? "" : "s"}` : null]
    .filter(Boolean).join(" · ");
}

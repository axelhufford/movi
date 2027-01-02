// The lists people choose titles from: TMDB's when it can be reached, otherwise the
// same lists from the titles Movirank carries. The iPhone app's Browse.swift and
// BrowseModel.swift must behave the same (the NYT lists are the website's alone).

// How many ranked titles it takes before there is anything to suggest from.
export const ENOUGH_TO_SUGGEST = 3;
// Enough unranked titles for a row to be worth scrolling.
const ENOUGH = 20;
const MOST_PAGES = 6;
const FRESH_FOR = 60 * 60 * 1000;

// `path` and `query` are where TMDB keeps a list. Suggestions are put together from
// several requests, so they have none. `today` is a day, such as 2027-01-02.
export function browseLists(isTV, today) {
  const type = isTV ? "tv" : "movie", date = isTV ? "first_air_date" : "primary_release_date";
  const genres = isTV ? [["Drama", 18], ["Comedy", 35], ["Animation", 16], ["Sci-Fi & Fantasy", 10765]]
    : [["Horror", 27], ["Animation", 16], ["Comedy", 35], ["Romance", 10749]];
  const year = Number(today.slice(0, 4)), since = year - 1, through = isTV ? 2005 : 1990;
  return [
    { key: "forYou", title: isTV ? "Shows You May Like" : "Movies You May Like" },
    { key: "popular", title: "Popular", path: type + "/popular", query: {} },
    { key: "acclaimed", title: "Highest Rated", path: type + "/top_rated", query: {} },
    { key: "newReleases", title: "New Releases", path: "discover/" + type, query: { sort_by: "popularity.desc", [date + ".gte"]: since + "-01-01", [date + ".lte"]: today }, since, until: year },
    ...genres.map(([title, id]) => ({ key: "genre" + id, title, path: "discover/" + type, query: { sort_by: "popularity.desc", with_genres: id }, genre: title })),
    { key: "classics", title: "Classics", path: "discover/" + type, query: { sort_by: "vote_count.desc", [date + ".lte"]: through + "-12-31" }, through },
  ];
}

// The favorites to ask TMDB for titles like. Typed-in titles aren't TMDB's.
export function favorites(ranked) {
  if (ranked.length < ENOUGH_TO_SUGGEST) return [];
  return ranked.slice(0, 10).map(m => m.id).filter(id => /^\d+$/.test(String(id))).slice(0, 5);
}

// Takes turns between lists, so the first doesn't fill the row. Each title once.
export function mixed(lists) {
  const seen = new Set(), result = [];
  for (let i = 0; i < Math.max(0, ...lists.map(l => l.length)); i++) {
    for (const list of lists) {
      if (i < list.length && !seen.has(list[i].id)) { seen.add(list[i].id); result.push(list[i]); }
    }
  }
  return result;
}

function mostCommon(values, count) {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  return new Set([...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, count).map(e => e[0]));
}

// A list from the titles Movirank carries. They have no ratings, so nothing can be
// called acclaimed.
export function bundled(list, { catalog, popular, ranked }) {
  const year = m => parseInt(m.year);
  if (list.key === "forYou") {
    if (ranked.length < ENOUGH_TO_SUGGEST) return [];
    const liked = ranked.slice(0, Math.ceil(ranked.length / 2)), decade = m => Math.floor(year(m) / 10);
    const genres = mostCommon(liked.map(m => m.genre).filter(Boolean), 3);
    const decades = mostCommon(liked.map(decade).filter(d => !isNaN(d)), 3);
    return catalog.filter(m => genres.has(m.genre) && decades.has(decade(m)));
  }
  if (list.key === "popular") {
    const byId = new Map(catalog.map(m => [m.id, m]));
    return [...new Set(popular)].map(id => byId.get(id)).filter(Boolean);
  }
  if (list.since) return catalog.filter(m => year(m) >= list.since && year(m) <= list.until);
  if (list.genre) return catalog.filter(m => m.genre === list.genre);
  if (list.through) return catalog.filter(m => year(m) <= list.through);
  return [];
}

// Loads and keeps the lists for movies or for shows.
//   today(): the day it is here, asked each time, as a page can stay open for days
//   fetchPage(path, query, page) -> { movies, totalPages }, or throws
//   saved: { get(), set(value) } keeps the lists between page loads
// `shelves` holds { movies, nextPage } by list key: a list with no shelf yet is still
// loading, and nextPage is null when there is no more to get.
export function createBrowse({ isTV, today, catalog, popular, fetchPage, saved, now = Date.now }) {
  let lists = browseLists(isTV, today());
  const listeners = new Set(), gettingMore = new Set();
  let shelves = {}, offline = false, loadedAt = 0, favoritesNow = null, loading = null, version = 0;

  const old = saved && saved.get();
  if (old && old.shelves && now() - old.at < FRESH_FOR && now() >= old.at) { shelves = old.shelves; loadedAt = old.at; }

  const tell = () => { version++; listeners.forEach(f => f()); };
  const put = (key, shelf) => { shelves = { ...shelves, [key]: shelf }; tell(); };
  const unranked = (movies, ranked) => movies.filter(m => !ranked.has(m.id)).length;
  function save() {
    if (!saved || !loadedAt) return;
    // Suggestions come from someone's ranking, so they aren't kept.
    const { forYou, ...rest } = shelves;
    saved.set({ at: loadedAt, shelves: rest });
  }

  async function fill(list, ranked, liked) {
    if (!list.path) {
      const asked = await Promise.allSettled(liked.map(id => fetchPage(`${isTV ? "tv" : "movie"}/${id}/recommendations`, {}, 1)));
      // One title TMDB no longer has shouldn't cost the rest.
      const found = asked.filter(a => a.status === "fulfilled").map(a => a.value.movies);
      if (liked.length && !found.length) throw asked[0].reason;
      return put(list.key, { movies: mixed(found), nextPage: null });
    }
    // Someone who has ranked hundreds needs more pages to find ones they haven't.
    const isNew = !shelves[list.key];
    let movies = [];
    for (let page = 1; ; page++) {
      const next = await fetchPage(list.path, list.query, page).catch(e => {
        // What came before is still worth showing.
        if (page === 1) throw e;
        return null;
      });
      if (!next) return put(list.key, { movies, nextPage: page });
      movies = mixed([movies.concat(next.movies)]);
      const nextPage = page < next.totalPages ? page + 1 : null;
      const done = !nextPage || page >= MOST_PAGES || unranked(movies, ranked) >= ENOUGH;
      // Each page of a new list shows as it comes. One already showing changes once.
      if (done || isNew) put(list.key, { movies, nextPage });
      if (done) return;
    }
  }

  async function fetchLists(wanted, rankedList, liked) {
    const ranked = new Set(rankedList.map(m => m.id));
    let reached = false, failed = false;
    await Promise.all(wanted.map(list => fill(list, ranked, liked).then(() => {
      // Suggestions need no request until there is a ranking.
      if (list.path || liked.length) reached = true;
    }, () => {
      failed = true;
      // Anything already showing is better than Movirank's own list.
      if (!shelves[list.key]) {
        const own = bundled(list, { catalog, popular, ranked: rankedList }).filter(m => !ranked.has(m.id)).slice(0, 200);
        put(list.key, { movies: own, nextPage: null });
      }
    })));
    if (reached || failed) offline = !reached;
    if (wanted.length === lists.length) loadedAt = failed ? 0 : now();
    favoritesNow = failed ? null : liked.join();
    save();
    tell();
  }

  return {
    get lists() { return lists; },
    get shelves() { return shelves; },
    get offline() { return offline; },
    // Goes up with every change, for telling when to redraw.
    get version() { return version; },
    subscribe(f) { listeners.add(f); return () => { listeners.delete(f); }; },

    // Gets lists that are missing or an hour old, and new suggestions when the top of
    // the ranking has changed.
    async load(ranked, force) {
      let waited = false;
      while (loading) { waited = true; await loading; }
      lists = browseLists(isTV, today());
      const fresh = loadedAt && now() - loadedAt < FRESH_FOR;
      const liked = favorites(ranked);
      // After waiting, only what the last load didn't cover.
      const wanted = lists.filter(l => force || (!fresh && !waited) || (l.key === "forYou" && liked.join() !== favoritesNow));
      if (!wanted.length) return;
      loading = fetchLists(wanted, ranked, liked).finally(() => { loading = null; });
      await loading;
    },

    // Adds to a list someone has come to the end of.
    async loadMore(key, ranked) {
      const list = lists.find(l => l.key === key);
      if (!list || !list.path || gettingMore.has(key)) return;
      gettingMore.add(key);
      tell();
      try {
        for (let i = 0; i < MOST_PAGES; i++) {
          const shelf = shelves[key], page = shelf && shelf.nextPage;
          if (!page) return;
          const next = await fetchPage(list.path, list.query, page);
          // The list may have been replaced meanwhile.
          if (shelves[key] !== shelf) return;
          const movies = mixed([shelf.movies.concat(next.movies)]);
          put(key, { movies, nextPage: page < next.totalPages ? page + 1 : null });
          if (unranked(movies, ranked) > unranked(shelf.movies, ranked)) return;
        }
      } catch (e) {
        /* Scrolling on asks again. */
      } finally {
        gettingMore.delete(key);
        save();
        tell();
      }
    },
    isGettingMore: key => gettingMore.has(key),
  };
}

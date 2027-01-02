// "Compare with me": a visitor ranks five of someone's titles and sees how alike the two
// orders are. Nothing here is sent anywhere.
export const COMPARE_TITLES = 5;

// Where anyone can compare with this person. Not under /u/, which the iPhone app opens.
export const compareLink = (username, isTV) => `https://movirank.com/compare/${username}${isTV ? "?type=tv" : ""}`;

// A fixed but meaningless order for a title, so a list's own order doesn't show.
const mixed = id => Math.imul(id ^ (id >>> 15), 0x2c1b3c6d) >>> 0;

// The titles to choose from: TMDB's own, without typed-in ones, which others may not know.
// Those in `popular` (ids, best known first) come first, as they are likelier to have been
// seen. The order says nothing about where the person ranked them.
export function compareChoices(list, popular = []) {
  const known = new Map(popular.map((id, i) => [id, i]));
  const place = m => (known.has(m.id) ? known.get(m.id) : Infinity);
  return list.filter(m => Number.isInteger(m.id) && m.id > 0).sort((a, b) => {
    const [x, y] = [place(a), place(b)];
    return x === y ? mixed(a.id) - mixed(b.id) || a.id - b.id : x - y;
  });
}

// How alike two orders of the same titles are: of every two titles, how many pairs both
// people put the same way round. { same, pairs, score } with the score out of 100.
export function agreement(mine, theirs) {
  const at = new Map(theirs.map((m, i) => [String(m.id), i]));
  const places = mine.map(m => at.get(String(m.id))).filter(i => i !== undefined);
  let same = 0, pairs = 0;
  for (let i = 0; i < places.length; i++) for (let j = i + 1; j < places.length; j++) { pairs++; if (places[i] < places[j]) same++; }
  return { same, pairs, score: pairs ? Math.round(same / pairs * 100) : null };
}

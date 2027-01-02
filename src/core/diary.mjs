// The diary: the days someone watched things. Each watch is its own document at
// profiles/{uid}/diary/{id}, apart from the lists, so it never touches the sync.
// MoviCore's Diary.swift must behave identically (shared/fixtures/diary.json).

// A day as stored: "2026-12-05", in the person's own time zone.
export const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function dayOf(date) {
  const pad = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// A real day, from 1888 (the oldest film) to `today`. Days compare as text.
export function validDay(day, today) {
  const m = DAY.exec(String(day));
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const days = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return y >= 1888 && mo >= 1 && mo <= 12 && d >= 1 && d <= days[mo - 1] && day <= today;
}

// Newest day first; on the same day, the one logged last first.
// entries: [{ _id, day, at }], at in milliseconds.
export function sortDiary(entries) {
  return [...entries].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0) || (b.at || 0) - (a.at || 0) || (a._id < b._id ? -1 : a._id > b._id ? 1 : 0));
}

// Months, newest first, each with its entries: [{ month: "2026-12", entries }].
export function diaryMonths(entries) {
  const months = [];
  for (const entry of sortDiary(entries)) {
    const month = entry.day.slice(0, 7);
    if (!months.length || months[months.length - 1].month !== month) months.push({ month, entries: [] });
    months[months.length - 1].entries.push(entry);
  }
  return months;
}

// The diary once a watch has been added, changed or taken out, still in order.
export const withWatch = (entries, entry) => sortDiary([...entries.filter(e => e._id !== entry._id), entry]);
export const withChange = (entries, id, { day, rewatch }) => sortDiary(entries.map(e => (e._id === id ? { ...e, day, rewatch: !!rewatch } : e)));
export const withoutWatch = (entries, id) => sortDiary(entries.filter(e => e._id !== id));

// The line under a title in the diary: "1995 · Rewatch".
export const watchFacts = ({ year, isTV, rewatch }) => [year, isTV ? "TV" : "", rewatch ? "Rewatch" : ""].filter(Boolean).join(" · ");

// Whether logging a watch of this title should start out marked as a rewatch: only when
// it's already in the diary. Being ranked says nothing, since lists don't keep when.
export function seenBefore(entries, titleId, isTV) {
  return entries.some(e => String(e.titleId) === String(titleId) && !!e.isTV === !!isTV);
}

// The watches of one title, newest first.
export const watchesOf = (entries, titleId, isTV) =>
  sortDiary(entries.filter(e => String(e.titleId) === String(titleId) && !!e.isTV === !!isTV));

// ─── Filling it in by ranking ───────────────────────────────
// A first list is mostly old favorites, and so is a run of several in one day.
export const SETTLED_LIST = 10; // movies ranked before one is added by itself
export const ADDED_A_DAY = 2; // new movies in a day that may be

// What ranking a title does to the diary: "add" puts it there for today, "explain" says
// first that this happens, and "ask" only offers it. `choice` is "on", "off" or null before
// it was explained; `before` is how many movies were ranked, `today` how many new ones were
// today, both without this one; `isLogged` is whether the diary has the title already.
export function afterRanking({ isNew, isTV, before, today, choice, isLogged }) {
  if (!isNew || isTV || isLogged || choice === "off" || before < SETTLED_LIST || today >= ADDED_A_DAY) return "ask";
  return choice === "on" ? "add" : "explain";
}

// How many new movies were ranked on a day, as kept on a device: { day, count }.
export const rankedOn = (kept, day) => (kept && kept.day === day && Number.isInteger(kept.count) ? kept.count : 0);

// ─── Looking back ───────────────────────────────────────────
const pad2 = n => String(n).padStart(2, "0");
const utc = day => { const [, y, m, d] = DAY.exec(day); return Date.UTC(+y, m - 1, +d); };

export const daysBefore = (day, n) => new Date(utc(day) - n * 864e5).toISOString().slice(0, 10);

// "2026-12" and 1 are "2027-01".
export function monthAfter(month, n) {
  const at = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(at / 12)}-${pad2((at % 12) + 1)}`;
}

// A month as the rows of a calendar: seven days each, null outside the month.
// `firstWeekday` is the day weeks start on, from 0 for Sunday.
export function monthWeeks(month, firstWeekday) {
  const first = utc(month + "-01"), length = (utc(monthAfter(month, 1) + "-01") - first) / 864e5;
  const cells = Array((new Date(first).getUTCDay() - firstWeekday + 7) % 7).fill(null);
  for (let d = 1; d <= length; d++) cells.push(`${month}-${pad2(d)}`);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

// The years with something in them and this one, newest first, as text.
export const diaryYears = (entries, today) => [...new Set([today.slice(0, 4), ...entries.map(e => e.day.slice(0, 4))])].sort().reverse();

export function yearTotals(entries, year) {
  const all = entries.filter(e => e.day.startsWith(year + "-"));
  const shows = all.filter(e => e.isTV).length;
  return { movies: all.length - shows, shows, rewatches: all.filter(e => e.rewatch).length };
}

const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
// "12 movies · 1 TV show · 2 rewatches"
export const totalsLine = ({ movies, shows, rewatches }) =>
  [movies || !shows ? many(movies, "movie", "movies") : "", shows ? many(shows, "TV show", "TV shows") : "", rewatches ? many(rewatches, "rewatch", "rewatches") : ""].filter(Boolean).join(" · ");

// ─── What was ranked lately ─────────────────────────────────
export const LATELY = 7; // days back
const TOO_MANY = 20; // at once, which is an import rather than an evening

// Movies ranked in the past week that the diary doesn't have, each with the day it was
// probably ranked, newest first: [{ id, day }]. Lists don't keep when, but a copy is kept
// of them each day, so a title is from the day of the last copy without it.
// copies: [{ day, ids }], oldest first; leftOut: ids (as text) not to offer.
export function rankedLately({ ranked, copies, entries, leftOut, today }) {
  const since = daysBefore(today, LATELY), sets = copies.map(c => new Set(c.ids.map(String)));
  const skip = new Set([...leftOut, ...entries.filter(e => !e.isTV).map(e => String(e.titleId))]);
  const found = new Map(); // by copy
  for (const id of ranked) {
    const key = String(id), last = sets.findLastIndex(s => !s.has(key));
    // One an earlier copy had was ranked before that, and has only come back.
    if (last === -1 || sets.slice(0, last).some(s => s.has(key))) continue;
    found.set(last, [...(found.get(last) || []), id]);
  }
  return [...found].sort((a, b) => b[0] - a[0]).filter(([at, ids]) => ids.length <= TOO_MANY && copies[at].day >= since && copies[at].day <= today)
    .flatMap(([at, ids]) => ids.filter(id => !skip.has(String(id))).map(id => ({ id, day: copies[at].day })));
}

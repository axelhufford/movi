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

// ─── Does this look right? ──────────────────────────────────
export const CHECKS_A_DAY = 2;
const ENOUGH = 10; // titles, before asking makes sense
const KEPT = 300; // questions remembered, so the same one isn't soon asked again

const nothingAsked = () => ({ day: "", done: 0, asked: [] });

// { movies: { day, done, asked: [keys] }, tvShows: … }
export function readChecks(text) {
  let saved = null;
  try { saved = JSON.parse(text); } catch { /* none, or not readable */ }
  const read = c => (c && typeof c === "object" ? { day: typeof c.day === "string" ? c.day : "", done: Number.isInteger(c.done) ? c.done : 0, asked: textList(c.asked) } : nothingAsked());
  return { movies: read(saved && saved.movies), tvShows: read(saved && saved.tvShows) };
}

// The day where the person is, as 2027-01-31.
export const dayOf = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");

export const checksLeft = (checks, today) => (checks.day === today ? Math.max(0, CHECKS_A_DAY - checks.done) : CHECKS_A_DAY);

// After an answer; "not now" (no question) is the end of it for the day.
export function afterCheck(checks, today, question) {
  const done = checks.day === today ? checks.done : 0;
  return question ? { day: today, done: done + 1, asked: [...checks.asked.filter(k => k !== question), question].slice(-KEPT) }
    : { ...checks, day: today, done: CHECKS_A_DAY };
}

const pairKey = (a, b) => [String(a.id), String(b.id)].sort().join("|");

// What to ask about a ranking: a title with a rough spot first, then two neighbors, more
// often near the top, where the order matters most. Null if there is nothing new to ask.
// { question, rough: title } or { question, above, below }.
export function nextCheck(list, asked, rough = [], random = Math.random) {
  if (list.length < ENOUGH) return null;
  const before = new Set(asked), guess = list.find(m => rough.includes(String(m.id)) && !before.has("rough|" + m.id));
  if (guess) return { question: "rough|" + guess.id, rough: guess };
  const pairs = [];
  let all = 0;
  for (let i = 0; i + 1 < list.length; i++) {
    const question = pairKey(list[i], list[i + 1]);
    if (before.has(question)) continue;
    pairs.push({ question, above: list[i], below: list[i + 1], upTo: all += 1 / (i + 10) });
  }
  const at = random() * all, found = pairs.find(p => at < p.upTo) || pairs.at(-1);
  return found ? { question: found.question, above: found.above, below: found.below } : null;
}

// Whether a question still fits the list, which may have changed since.
export function stillFits(check, list, rough) {
  const at = title => list.findIndex(m => String(m.id) === String(title.id));
  if (check.rough) return at(check.rough) !== -1 && rough.includes(String(check.rough.id));
  const above = at(check.above);
  return above !== -1 && at(check.below) === above + 1;
}

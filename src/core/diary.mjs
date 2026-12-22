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

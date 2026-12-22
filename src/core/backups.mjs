// When a backup was made. Its label is a UTC day, or a UTC time for one made before a
// big removal, so the day here is taken from when it was saved. Copies without that
// (`savedAt` null) go by the label.
export function backupDate(label, savedAt) {
  if (savedAt instanceof Date && !isNaN(savedAt)) return savedAt;
  const [day, time] = [label.slice(0, 10), label.slice(11)];
  return time ? new Date(`${day}T${time.replace(/-/g, ":")}Z`) : new Date(day + "T12:00:00");
}

export const isBeforeRemoval = label => label.length > 10;

// Each copy's name by its label: "December 4, 2026", with the time for one made before
// a removal, and for any others from the same day here. Two UTC days can be one day here.
export function backupNames(copies, locale, timeZone) {
  const named = copies.map(({ label, savedAt }) => {
    const date = backupDate(label, savedAt);
    return { label, date, day: date.toLocaleDateString(locale, { month: "long", day: "numeric", year: "numeric", timeZone }) };
  });
  const onDay = new Map();
  named.forEach(({ day }) => onDay.set(day, (onDay.get(day) || 0) + 1));
  return new Map(named.map(({ label, date, day }) => [label, isBeforeRemoval(label) || onDay.get(day) > 1
    ? `${day}, ${date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", timeZone })}` : day]));
}

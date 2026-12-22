// When a backup was made. Its label is a UTC day, or a UTC time for one made before a
// big removal, so the day here is taken from when it was saved. Copies without that
// (`savedAt` null) go by the label.
export function backupDate(label, savedAt) {
  if (savedAt instanceof Date && !isNaN(savedAt)) return savedAt;
  const [day, time] = [label.slice(0, 10), label.slice(11)];
  return time ? new Date(`${day}T${time.replace(/-/g, ":")}Z`) : new Date(day + "T12:00:00");
}

export const isBeforeRemoval = label => label.length > 10;

// "December 4, 2026", with the time for one made before a removal: there can be
// several of those in a day.
export function backupName(label, savedAt, locale, timeZone) {
  const date = backupDate(label, savedAt);
  const day = date.toLocaleDateString(locale, { month: "long", day: "numeric", year: "numeric", timeZone });
  return isBeforeRemoval(label) ? `${day}, ${date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", timeZone })}` : day;
}

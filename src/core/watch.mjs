// Where to watch a title, from TMDB's watch/providers (its data comes from
// JustWatch, which has to be credited). MoviCore's Watch.swift must behave
// identically (shared/fixtures/watch.json).

// TMDB's own order for each country, then the name. Each service once per row.
function row(lists) {
  const seen = new Set();
  return lists.flat()
    .filter(p => p && Number.isInteger(p.provider_id) && typeof p.provider_name === "string")
    .sort((a, b) => (a.display_priority ?? 9999) - (b.display_priority ?? 9999)
      || (a.provider_name < b.provider_name ? -1 : a.provider_name > b.provider_name ? 1 : 0))
    .filter(p => !seen.has(p.provider_id) && seen.add(p.provider_id))
    .map(p => ({ id: p.provider_id, name: p.provider_name, logo: typeof p.logo_path === "string" ? p.logo_path : null }));
}

// What one country has: streaming with a subscription, free (with or without ads),
// and renting or buying. A service only in a better row isn't repeated lower down.
// Null when there's nothing there.
export function watchOptions(results, region) {
  const found = results && typeof results === "object" ? results[String(region || "").toUpperCase()] : null;
  if (!found || typeof found !== "object") return null;
  const list = key => (Array.isArray(found[key]) ? found[key] : []);
  const stream = row([list("flatrate")]);
  const taken = new Set(stream.map(p => p.id));
  const free = row([list("free"), list("ads")]).filter(p => !taken.has(p.id));
  free.forEach(p => taken.add(p.id));
  const buy = row([list("rent"), list("buy")]).filter(p => !taken.has(p.id));
  if (!stream.length && !free.length && !buy.length) return null;
  const link = typeof found.link === "string" && found.link.startsWith("https://") ? found.link : null;
  return { link, stream, free, buy };
}

// The country to show, from a language tag like "en-GB". The US without one.
export function watchRegion(locale) {
  const match = /[-_]([A-Za-z]{2})(?:$|[-_])/.exec(String(locale || ""));
  return match ? match[1].toUpperCase() : "US";
}

// Countries whose names take "the".
const WITH_THE = new Set(["AE", "BS", "CD", "CF", "DO", "FK", "GB", "GM", "IM", "KM", "KY", "MH", "MP", "MV", "NL", "PH", "SB", "SC", "TC", "US", "VG", "VI"]);

// "the United States", from "US". Empty for a code that isn't a country's.
export function countryName(region) {
  let name;
  try { name = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" }).of(region); } catch { /* not a code */ }
  return name ? (WITH_THE.has(region) ? "the " : "") + name.replace(" SAR China", "") : "";
}

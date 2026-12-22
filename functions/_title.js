// A movie or show's page: /movie/<TMDB id> and /tv/<TMDB id> (Cloudflare Pages Functions).
//
// It answers with the normal Movirank page, with the title's own name, description, poster and
// structured data filled in, so a shared link has a real preview and loads without the 404
// bounce. The app itself is unchanged: it already reads the id from the address.
//
// Title pages stay out of search results for now (X-Robots-Tag): on their own they mostly
// repeat TMDB. Nothing here is needed for the app to work; without this function,
// 404.html forwards the same addresses, as it does on the GitHub copy.

const SITE = "https://movirank.com";
const IMG = "https://image.tmdb.org/t/p/w500";
const TMDB = "https://api.themoviedb.org/3";
// The key Movirank's own code already ships (firebase-config.js); set TMDB_API_KEY to override it.
const PUBLIC_KEY = "39a17d2f20e6ebc19af8eadbf015f5ab";
const DAY = 86400;

/** {kind: "movie", id: "550"} for a title's address, else null. */
export function parseTitlePath(pathname) {
  const m = pathname.match(/^\/(movie|tv)\/([1-9]\d{0,9})(\/?)$/);
  return m ? { kind: m[1], id: m[2], slash: m[3] === "/" } : null;
}

export const escapeHtml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** JSON that can't close the <script> it sits in. */
export const scriptJson = (value) =>
  JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** Up to `max` characters, ending at a word. */
export function shorten(text, max) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return cut.slice(0, cut.lastIndexOf(" ") > max / 2 ? cut.lastIndexOf(" ") : cut.length).replace(/[\s,;:.–—-]+$/, "") + "…";
}

/** What the page needs from TMDB's answer, or null when it can't be used. */
export function titleFrom(data, kind) {
  const isTV = kind === "tv";
  const name = data && (isTV ? data.name : data.title);
  if (!name || data.adult) return null;
  const date = (isTV ? data.first_air_date : data.release_date) || "";
  const credits = data.credits || {};
  const makers = isTV
    ? (data.created_by || []).map((p) => p.name)
    : (credits.crew || []).filter((p) => p.job === "Director").map((p) => p.name);
  return {
    kind,
    id: String(data.id),
    name,
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "",
    year: /^\d{4}/.test(date) ? date.slice(0, 4) : "",
    overview: data.overview || "",
    genres: (data.genres || []).map((g) => g.name),
    poster: /^\/[\w.-]+$/.test(data.poster_path || "") ? IMG + data.poster_path : "",
    makers,
    cast: (credits.cast || []).slice(0, 5).map((p) => p.name),
  };
}

const heading = (t) => t.name + (t.year ? ` (${t.year})` : "");

export function describe(t) {
  const what = t.kind === "tv" ? "show" : "movie";
  return shorten(t.overview || `${heading(t)}, a ${what} you can rank on Movirank.`, 200);
}

export function jsonLd(t) {
  const people = (names) => names.map((name) => ({ "@type": "Person", name }));
  return {
    "@context": "https://schema.org",
    "@type": t.kind === "tv" ? "TVSeries" : "Movie",
    name: t.name,
    url: `${SITE}/${t.kind}/${t.id}`,
    ...(t.overview ? { description: t.overview } : {}),
    ...(t.poster ? { image: t.poster } : {}),
    ...(t.date ? { [t.kind === "tv" ? "startDate" : "datePublished"]: t.date } : {}),
    ...(t.genres.length ? { genre: t.genres } : {}),
    ...(t.makers.length ? { [t.kind === "tv" ? "creator" : "director"]: people(t.makers) } : {}),
    ...(t.cast.length ? { actor: people(t.cast) } : {}),
    sameAs: `https://www.themoviedb.org/${t.kind}/${t.id}`,
  };
}

/** The readable copy for anything that doesn't run the app. */
function summaryHtml(t) {
  const facts = [
    t.genres.length ? t.genres.join(", ") : "",
    t.makers.length ? `${t.kind === "tv" ? "Created" : "Directed"} by ${t.makers.join(", ")}` : "",
    t.cast.length ? `With ${t.cast.join(", ")}` : "",
  ].filter(Boolean);
  return [
    '<main class="static-about">',
    `<h1>${escapeHtml(heading(t))}</h1>`,
    // A name can end in a full stop of its own (Robert Downey Jr.).
    ...facts.map((f) => `<p>${escapeHtml(f.endsWith(".") ? f : f + ".")}</p>`),
    t.overview ? `<p>${escapeHtml(t.overview)}</p>` : "",
    `<p><a href="/">Movirank</a> ranks every movie and TV show you’ve seen, one matchup at a time. It needs JavaScript to run.</p>`,
    `<p>Details from <a href="https://www.themoviedb.org/${t.kind}/${t.id}">TMDB</a>; this product uses the TMDB API but is not endorsed or certified by TMDB.</p>`,
    "</main>",
  ].join("\n");
}

const tag = (attr, name, value) => `<meta ${attr}="${name}" content="${escapeHtml(value)}" />`;

/** The home page's HTML, made over for a title. With no title it only moves the canonical address. */
export function renderTitlePage(html, t, path) {
  const set = (source, pattern, text) => source.replace(pattern, () => text);
  const meta = (source, attr, name, value) =>
    set(source, new RegExp(`<meta ${attr}="${name}" content="[^"]*"\\s*/?>`), tag(attr, name, value));
  const url = SITE + path;
  let out = set(html, /<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${url}" />`);
  out = meta(out, "property", "og:url", url);
  if (!t) return out;

  const title = `${heading(t)} · Movirank`;
  const description = describe(t);
  out = set(out, /<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`);
  out = meta(out, "name", "description", description);
  out = meta(out, "property", "og:title", heading(t));
  out = meta(out, "property", "og:description", description);
  out = meta(out, "property", "og:type", t.kind === "tv" ? "video.tv_show" : "video.movie");
  out = meta(out, "name", "twitter:title", heading(t));
  out = meta(out, "name", "twitter:description", description);
  if (t.poster) {
    out = meta(out, "property", "og:image", t.poster);
    out = meta(out, "property", "og:image:alt", `Poster for ${heading(t)}`);
    out = meta(out, "name", "twitter:image", t.poster);
    out = meta(out, "name", "twitter:card", "summary");
  }
  out = set(out, /<script type="application\/ld\+json">[\s\S]*?<\/script>/, `<script type="application/ld+json">${scriptJson(jsonLd(t))}</script>`);
  out = set(out, /<main class="static-about">[\s\S]*?<\/main>/, summaryHtml(t));
  return leaveHomeTitle(out, html);
}

/** The app puts back the tab title it found when someone leaves a page, so let it find the home page's. */
export function leaveHomeTitle(page, home) {
  const title = (home.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "Movirank";
  return page.replace(/(?=[ \t]*<script src="\/app\.js(?:\?v=\w+)?">)/, () => `  <script>document.title = ${scriptJson(decodeEntities(title))};</script>\n`);
}

const decodeEntities = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** {found: true, data} · {found: false} for an id TMDB doesn't have · null when TMDB can't answer. */
async function lookUp({ kind, id }, key) {
  try {
    const res = await fetch(`${TMDB}/${kind}/${id}?api_key=${key}&language=en-US&append_to_response=credits`, {
      signal: AbortSignal.timeout(3000),
      cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": DAY, 404: 3600, "500-599": 0 } },
    });
    if (res.status === 404) return { found: false };
    if (!res.ok) return null;
    return { found: true, data: await res.json() };
  } catch {
    return null;
  }
}

export async function handleTitle({ request, env }) {
  const url = new URL(request.url);
  const title = parseTitlePath(url.pathname);
  // A file published at this address (movie/1778991/) or a path that isn't a title's: as before.
  const asset = await env.ASSETS.fetch(request);
  if (!title || asset.status !== 404 || !["GET", "HEAD"].includes(request.method)) return asset;
  if (title.slash) return Response.redirect(url.origin + url.pathname.slice(0, -1) + url.search, 308);

  const found = await lookUp(title, env.TMDB_API_KEY || PUBLIC_KEY);
  if (found && !found.found) return asset;

  const home = await env.ASSETS.fetch(new Request(new URL("/", url)));
  if (!home.ok) return asset;
  let details = null;
  try {
    details = found ? titleFrom(found.data, title.kind) : null;
  } catch {
    // An answer in an unexpected shape: the plain page still loads the app.
  }
  const headers = new Headers(home.headers);
  for (const h of ["etag", "last-modified", "content-length", "content-encoding"]) headers.delete(h);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  headers.set("X-Robots-Tag", "noindex");
  return new Response(renderTitlePage(await home.text(), details, url.pathname), { status: 200, headers });
}

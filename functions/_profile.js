// Someone's profile: /u/<username> (Cloudflare Pages Functions).
//
// It answers with the normal Movirank page, named for the profile so a shared link has a preview.
// It doesn't look the account up: whether there is one, and who may see it, is for the app and
// the database rules. Profiles stay out of search results. Without this function, 404.html
// forwards the same addresses.
import { escapeHtml, leaveHomeTitle } from "./_title.js";

const SITE = "https://movirank.com";

/** The username in a profile's address, else null. */
export function parseProfilePath(pathname) {
  const m = pathname.match(/^\/u\/@?([A-Za-z0-9_]{3,20})\/?$/);
  return m ? m[1].toLowerCase() : null;
}

export function renderProfilePage(html, name) {
  const set = (source, pattern, text) => source.replace(pattern, () => text);
  const meta = (source, attr, key, value) =>
    set(source, new RegExp(`<meta ${attr}="${key}" content="[^"]*"\\s*/?>`), `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`);
  const url = `${SITE}/u/${name}`, title = `@${name} on Movirank`, text = `See what @${name} is ranking, and follow along.`;
  let out = set(html, /<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${url}" />`);
  out = set(out, /<title>[\s\S]*?<\/title>/, `<title>@${name} · Movirank</title>`);
  out = meta(out, "property", "og:url", url);
  for (const [attr, key] of [["property", "og:title"], ["name", "twitter:title"]]) out = meta(out, attr, key, title);
  for (const [attr, key] of [["name", "description"], ["property", "og:description"], ["name", "twitter:description"]]) out = meta(out, attr, key, text);
  return leaveHomeTitle(out, html);
}

export async function handleProfile({ request, env }) {
  const url = new URL(request.url);
  const name = parseProfilePath(url.pathname);
  const asset = await env.ASSETS.fetch(request);
  if (!name || asset.status !== 404 || !["GET", "HEAD"].includes(request.method)) return asset;
  const home = await env.ASSETS.fetch(new Request(new URL("/", url)));
  if (!home.ok) return asset;
  const headers = new Headers(home.headers);
  for (const h of ["etag", "last-modified", "content-length", "content-encoding"]) headers.delete(h);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  headers.set("X-Robots-Tag", "noindex");
  return new Response(renderProfilePage(await home.text(), name), { status: 200, headers });
}

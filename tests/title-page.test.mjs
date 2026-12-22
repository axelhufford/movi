import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { handleTitle, jsonLd, parseTitlePath, renderTitlePage, scriptJson, shorten, titleFrom } from "../functions/_title.js";

const HOME = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const FIGHT_CLUB = {
  id: 550, title: "Fight Club", release_date: "1999-10-15", overview: "An insomniac starts a club.", poster_path: "/abc.jpg",
  genres: [{ name: "Drama" }], credits: { crew: [{ job: "Director", name: "David Fincher" }], cast: [{ name: "Edward Norton" }] },
};
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const tmdb = (status, body) => { globalThis.fetch = async () => new Response(JSON.stringify(body), { status }); };
const files = { "/": HOME, "/movie/1778991/": "<p>The Other End</p>" };
const env = {
  ASSETS: {
    fetch: async (req) => {
      const { pathname } = new URL(req.url);
      return pathname in files
        ? new Response(files[pathname], { status: 200, headers: { "Content-Type": "text/html", ETag: "x", "Referrer-Policy": "strict-origin" } })
        : new Response("not found", { status: 404 });
    },
  },
};
const get = (path, init) => handleTitle({ request: new Request("https://movirank.com" + path, init), env });

test("reads only title addresses", () => {
  assert.deepEqual(parseTitlePath("/movie/550"), { kind: "movie", id: "550", slash: false });
  assert.equal(parseTitlePath("/tv/1396/").slash, true);
  for (const p of ["/movie/", "/movie/abc", "/movie/0", "/movie/550/x", "/movie/-1", "/other/5", "/movie/99999999999"]) assert.equal(parseTitlePath(p), null, p);
});

test("a movie's page has its own preview and still runs the app", async () => {
  tmdb(200, FIGHT_CLUB);
  const res = await get("/movie/550");
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex");
  assert.equal(res.headers.get("etag"), null);
  assert.equal(res.headers.get("Referrer-Policy"), "strict-origin");
  for (const s of [
    "<title>Fight Club (1999) · Movirank</title>",
    '<link rel="canonical" href="https://movirank.com/movie/550" />',
    '<meta property="og:title" content="Fight Club (1999)" />',
    '<meta property="og:image" content="https://image.tmdb.org/t/p/w500/abc.jpg" />',
    '<meta property="og:type" content="video.movie" />',
    '<meta property="og:url" content="https://movirank.com/movie/550" />',
    '<meta name="twitter:card" content="summary" />',
    "<h1>Fight Club (1999)</h1>",
    "Directed by David Fincher",
    "not endorsed or certified by TMDB",
    '<script src="/app.js?v=',
    '<script src="/firebase-config.js?v=',
  ]) assert.ok(html.includes(s), s);
  assert.equal((html.match(/application\/ld\+json/g) || []).length, 1);
  assert.equal((html.match(/<h1/g) || []).length, 1);
});

test("the app finds the home page's tab title to put back", async () => {
  tmdb(200, FIGHT_CLUB);
  const html = await (await get("/movie/550")).text();
  const home = HOME.match(/<title>(.*?)<\/title>/)[1];
  assert.ok(html.indexOf(`document.title = ${JSON.stringify(home)}`) < html.indexOf('src="/app.js?v='));
  assert.ok(html.includes(`document.title = ${JSON.stringify(home)}`));
});

test("a show uses its own fields", async () => {
  tmdb(200, { id: 1396, name: "Breaking Bad", first_air_date: "2008-01-20", created_by: [{ name: "Vince Gilligan" }], genres: [] });
  const html = await (await get("/tv/1396")).text();
  assert.ok(html.includes('content="video.tv_show"') && html.includes("Created by Vince Gilligan") && html.includes('"@type":"TVSeries"'));
  assert.ok(html.includes('og-image.png')); // no poster: Movirank's own picture
});

test("nothing from TMDB can break out of the page", () => {
  const t = titleFrom({ ...FIGHT_CLUB, title: `"><script>alert(1)</script>$&'`, overview: "</script><b>x</b> $1 'q'", poster_path: '/x"onload=.jpg' }, "movie");
  const html = renderTitlePage(HOME, t, "/movie/550");
  assert.ok(!html.includes("<script>alert(1)"));
  assert.ok(!html.includes("<b>x</b>"));
  assert.equal(t.poster, "");
  const ld = html.match(/ld\+json">([\s\S]*?)<\/script>/)[1];
  assert.equal(JSON.parse(ld).name, t.name);
  assert.equal((html.match(/<script/g) || []).length, (HOME.match(/<script/g) || []).length + 1);
  assert.ok(!scriptJson({ a: "</script>" }).includes("</"));
});

test("odd characters and missing facts read cleanly", () => {
  const t = titleFrom({ id: 1, title: "Amélie & Co: 千と千尋", release_date: "" }, "movie");
  const html = renderTitlePage(HOME, t, "/movie/1");
  assert.ok(html.includes("<title>Amélie &amp; Co: 千と千尋 · Movirank</title>"));
  assert.ok(!/undefined|null\)|\(\)/.test(html.match(/<main class="static-about">[\s\S]*?<\/main>/)[0]));
  assert.deepEqual(Object.keys(jsonLd(t)).includes("datePublished"), false);
});

test("a name ending in a full stop doesn't get another", () => {
  const cast = names => renderTitlePage(HOME, titleFrom({ ...FIGHT_CLUB, credits: { cast: names.map(name => ({ name })) } }, "movie"), "/movie/550");
  assert.ok(cast(["Gwyneth Paltrow", "Robert Downey Jr."]).includes("<p>With Gwyneth Paltrow, Robert Downey Jr.</p>"));
  assert.ok(cast(["Edward Norton"]).includes("<p>With Edward Norton.</p>"));
});

test("an id TMDB doesn't have is a real 404", async () => {
  tmdb(404, { success: false });
  assert.equal((await get("/movie/999999999")).status, 404);
});

test("when TMDB is down, slow or odd, the plain page still loads", async () => {
  const cases = [() => tmdb(503, {}), () => tmdb(200, { genres: "x", title: "Y", credits: 5 }), () => { globalThis.fetch = async () => { throw new Error("timeout"); }; }, () => { globalThis.fetch = async () => new Response("<html>", { status: 200 }); }];
  for (const set of cases) {
    set();
    const res = await get("/movie/550");
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.ok(html.includes('src="/app.js?v=') && html.includes('href="https://movirank.com/movie/550"'));
  }
});

test("an adult title gets no details", async () => {
  tmdb(200, { ...FIGHT_CLUB, adult: true });
  assert.ok(!(await (await get("/movie/550")).text()).includes("Fight Club"));
});

test("published files, other paths and other methods are untouched", async () => {
  globalThis.fetch = async () => { throw new Error("should not be called"); };
  assert.equal(await (await get("/movie/1778991/")).text(), "<p>The Other End</p>");
  assert.equal((await get("/movie/abc")).status, 404);
  assert.equal((await get("/movie/550", { method: "POST" })).status, 404);
  const slash = await get("/movie/550/?u=1");
  assert.equal(slash.status, 308);
  assert.equal(slash.headers.get("location"), "https://movirank.com/movie/550?u=1");
});

test("long descriptions end at a word", () => {
  const s = shorten("word ".repeat(100), 200);
  assert.ok(s.length <= 200 && s.endsWith("word…"));
});

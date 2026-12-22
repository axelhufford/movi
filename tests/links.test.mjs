// Every link between Movirank's own pages goes somewhere. Reads files only; nothing is fetched.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseProfilePath } from "../functions/_profile.js";
import { parseTitlePath } from "../functions/_title.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = path => readFileSync(root + path, "utf8");
const isFile = path => existsSync(root + path) && statSync(root + path).isFile();
const SITE = "https://movirank.com";

const pages = [...readdirSync(root).filter(f => f.endsWith(".html")), "movie/1778991/index.html"];
const addressOf = page => "/" + page.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "");

// The file an address answers with, "" for one a function answers, or null.
function answers(path) {
  const name = decodeURIComponent(path).slice(1);
  if (name === "" || name.endsWith("/")) return isFile(name + "index.html") ? name + "index.html" : null;
  if (isFile(name)) return name;
  if (isFile(name + ".html")) return name + ".html";
  return parseTitlePath(path) || parseProfilePath(path) ? "" : null;
}
function problemWith(link, from) {
  const url = new URL(link, SITE + addressOf(from));
  if (url.origin !== SITE) return url.protocol === "https:" || url.protocol === "mailto:" ? null : `${from}: ${link} isn't https`;
  const file = answers(url.pathname);
  if (file === null) return `${from}: nothing at ${link}`;
  if (url.hash && !(file.endsWith(".html") && read(file).includes(`id="${decodeURIComponent(url.hash.slice(1))}"`))) return `${from}: no ${url.hash} at ${link}`;
  return null;
}
const all = (text, pattern) => [...text.matchAll(pattern)].map(m => m[1].replace(/&amp;/g, "&"));
const check = (links, from) => assert.deepEqual(links.map(link => problemWith(link, from)).filter(Boolean), []);

for (const page of pages) {
  test(`${page}: its links, pictures, scripts and previews exist`, () => {
    // The @id names in structured data look like links but aren't.
    const html = read(page).replace(/"@id": "[^"]*"/g, "");
    const links = all(html, /\s(?:href|src)="([^"]*)"/g).filter(l => !l.startsWith("data:"));
    assert.ok(links.length > 0);
    check([...links, ...all(html, /content="(https:\/\/movirank\.com[^"]*)"/g), ...all(html, /"(https:\/\/movirank\.com[^"]*)"/g)], page);
  });
}

test("the checker finds a page, a file or an anchor that isn't there", () => {
  for (const link of ["/nowhere", "/support#nowhere", "/missing.css", "http://example.com/"]) assert.ok(problemWith(link, "support.html"), link);
  for (const link of ["/", "/support#rules", "/movie/550", "/u/axel", "https://example.com/"]) assert.equal(problemWith(link, "support.html"), null, link);
});

test("links to the help pages from the website, the app and the plain-text files exist", () => {
  const files = [
    ...readdirSync(root + "src").filter(f => /\.(jsx|mjs)$/.test(f)).map(f => "src/" + f),
    ...readdirSync(root + "ios/Movi/Views").map(f => "ios/Movi/Views/" + f),
    "llms.txt", "robots.txt", "sitemap.xml",
  ];
  for (const file of files) {
    const text = read(file);
    check([...all(text, /href="(\/[^"{}]*)"/g), ...all(text, /(https:\/\/movirank\.com(?:\/[\w\-\/.]*(?:#[\w-]+)?)?)(?![\w\-\/.{$\\])/g)]
      .map(l => l.replace(/\.$/, "")).filter(l => !l.endsWith("/u/") && !/\/(movie|tv)\/$/.test(l)), "index.html");
  }
});

test("each page names its own address, and the sitemap has them all", () => {
  const listed = all(read("sitemap.xml"), /<loc>([^<]*)<\/loc>/g).sort();
  const help = pages.filter(p => p !== "404.html" && !p.startsWith("movie/"));
  assert.deepEqual(listed, help.map(p => SITE + addressOf(p)).sort());
  for (const page of help) {
    const html = read(page), address = SITE + addressOf(page);
    assert.equal(all(html, /<link rel="canonical" href="([^"]*)"/g)[0], address, page);
    assert.equal(all(html, /<meta property="og:url" content="([^"]*)"/g)[0], address, page);
  }
});

test("the plain pages share their styles, icon, theme, header and footer", () => {
  const part = (html, tag) => html.match(new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`))[0].replace(' aria-current="page"', "");
  const plain = pages.filter(p => p !== "index.html" && !p.startsWith("movie/"));
  const first = read(plain[0]);
  for (const page of plain) {
    const html = read(page);
    for (const s of ["/fonts/fonts.css", "/pages.css", "/favicon.svg", "/apple-touch-icon.png", 'localStorage.getItem("movi-theme") === "dark"']) assert.ok(html.includes(s), `${page}: ${s}`);
    for (const tag of ["header", "footer"]) assert.equal(part(html, tag), part(first, tag), `${page}: ${tag}`);
  }
});

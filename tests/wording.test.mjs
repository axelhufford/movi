// The words people read follow qa/wording.md, as far as a test can tell. Each entry in SOURCES
// says where the words are and how to take them out of the file; add the website's own code
// (src/*.jsx) or the app's (ios) by adding an entry that returns its visible strings.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { renderProfilePage } from "../functions/_profile.js";
import { renderTitlePage, titleFrom } from "../functions/_title.js";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");

const RULES = [
  ["a straight quote or apostrophe", /["']/],
  ["three dots for an ellipsis", /\.\.\./],
  ["Movi for Movirank", /\bMovi\b/],
];
export const problems = text => RULES.filter(([, pattern]) => pattern.test(text)).map(([what]) => `${what}: ${text}`);

const entities = { quot: '"', apos: "'", amp: "&", lt: "<", gt: ">", nbsp: " " };
const decode = text => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, number, name) =>
  hex ? String.fromCodePoint(parseInt(hex, 16)) : number ? String.fromCodePoint(+number) : entities[name] ?? all);

// The text between tags, what's read aloud or shown on hover, and what search results and
// link previews show.
export function wordsInHtml(html) {
  const body = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|code)\b[\s\S]*?<\/\1>/g, " ");
  const attributes = [...body.matchAll(/\s(?:alt|title|aria-label|placeholder)="([^"]*)"/g)].map(m => m[1]);
  const previews = [...body.matchAll(/<meta (?:name|property)="(?:description|[\w:]*(?:title|description|alt))" content="([^"]*)"/g)].map(m => m[1]);
  return [...body.split(/<[^>]*>/), ...attributes, ...previews].map(t => decode(t).replace(/\s+/g, " ").trim()).filter(Boolean);
}
// Structured data: the descriptions, which search engines may show.
const wordsInJsonLd = html => [...html.matchAll(/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(([, json]) => {
  const words = [];
  JSON.parse(json, (key, value) => { if (["name", "description"].includes(key) && typeof value === "string") words.push(value); return value; });
  return words;
});

const HOME = read("index.html");
const HEAT = titleFrom({ id: 949, title: "Heat", release_date: "1995-12-15", credits: { crew: [{ job: "Director", name: "Michael Mann" }] } }, "movie");
const SOURCES = [
  ...readdirSync(root).filter(f => f.endsWith(".html")).map(file => ({ name: file, words: () => [...wordsInHtml(read(file)), ...wordsInJsonLd(read(file))] })),
  { name: "the page of The Other End", words: () => wordsInHtml(read("movie/1778991/index.html")) },
  { name: "a title's page", words: () => wordsInHtml(renderTitlePage(HOME, HEAT, "/movie/949")) },
  { name: "a profile's page", words: () => wordsInHtml(renderProfilePage(HOME, "axel")) },
];

for (const { name, words } of SOURCES) {
  test(`the words on ${name}`, () => {
    const found = words();
    assert.ok(found.length > 1, "no words found");
    assert.deepEqual(found.flatMap(problems), []);
  });
}

test("the checker sees what it should", () => {
  const words = wordsInHtml('<title>A &quot;B&quot;</title><p>It&#39;s Movi</p><img alt="Wait..." /><script>var a = "x";</script><code>"c"</code><!-- it\'s -->');
  assert.deepEqual(words.flatMap(problems).map(p => p.split(":")[0]).sort(), ["Movi for Movirank", "a straight quote or apostrophe", "a straight quote or apostrophe", "three dots for an ellipsis"]);
  assert.deepEqual(problems("Movirank’s “My Ranking”…"), []);
});

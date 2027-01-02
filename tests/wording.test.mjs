// The words people read follow qa/wording.md, as far as a test can tell. Each entry in SOURCES
// says where the words are and how to take them out of the file.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { transformSync } from "esbuild";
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

// Every string in a program, with a template's text in the pieces around its values.
// Leaves out what's logged for whoever looks into a problem.
function stringsIn(code) {
  const found = [];
  let i = 0, before = "";
  function string(quote) {
    let text = "";
    for (i++; code[i] !== quote; i++) {
      if (code[i] === "\\") text += code[i++];
      text += code[i];
    }
    i++;
    return JSON.parse(`"${text.replace(/\\'/g, "'").replace(/\\x(..)/g, "\\u00$1").replace(/(?<!\\)"/g, '\\"')}"`);
  }
  function template(keep) {
    let text = "";
    for (i++; code[i] !== "`"; i++) {
      if (code[i] === "\\") text += code[++i];
      else if (code.startsWith("${", i)) { keep(text); text = ""; i += 2; until("}", keep); i--; }
      else text += code[i];
    }
    i++;
    keep(text);
  }
  function until(end, keep) {
    for (let depth = 0; i < code.length;) {
      const c = code[i];
      if (c === end && !depth) { i++; before = end; return; }
      if (/\s/.test(c)) { i++; continue; }
      if (code.startsWith("/*", i)) { i = code.indexOf("*/", i) + 2; continue; }
      if (code.startsWith("//", i)) { i = code.indexOf("\n", i); continue; }
      if (c === '"' || c === "'") { keep(string(c)); before = '"'; continue; }
      if (c === "`") { template(keep); before = '"'; continue; }
      if (c === "/" && /^$|[(,=:[!&|?{};+]$|=>$|^return$/.test(before)) { // a pattern, not a division
        for (let inSet = false; code[++i] !== "/" || inSet;) { if (code[i] === "\\") i++; else if (code[i] === "[") inSet = true; else if (code[i] === "]") inSet = false; }
        i++; before = '"';
        continue;
      }
      const logs = /^console\.\w+\(/.exec(code.slice(i, i + 20));
      if (logs) { i += logs[0].length; before = "("; until(")", () => {}); continue; }
      const word = /^[\w$]+/.exec(code.slice(i, i + 80));
      if (word) { i += word[0].length; before = word[0]; continue; }
      if ("({[".includes(c)) depth++;
      if (")}]".includes(c)) depth--;
      i++; before = c;
    }
  }
  until("", text => found.push(text));
  return found;
}

// What people read in a program that draws a page: its strings, without the ones that
// are plainly code (selectors, fonts, colors, addresses).
const CODE = /^(?:#|https?:|\/|[\w-]+\[|\.[\w-]+ )|\d+px |\w\[\w+|"(?:Fraunces|Instrument Sans)"/;
export const wordsInJsx = source => stringsIn(transformSync(source, { loader: "jsx", jsx: "transform", charset: "utf8" }).code)
  .map(text => text.replace(/\s+/g, " ").trim()).filter(text => /\p{L}/u.test(text) && !CODE.test(text));

// The text in quotes in Swift code, without what's put into it by \( ), whose own quotes are
// looked at by themselves. \n and the like count as spaces.
export function wordsInSwift(code) {
  const found = [];
  let i = 0;
  function skipComment() {
    if (code.startsWith("//", i)) {
      while (i < code.length && code[i] !== "\n") i++;
      return true;
    }
    if (!code.startsWith("/*", i)) return false;
    let depth = 0;
    do {
      if (code.startsWith("/*", i)) { depth++; i += 2; }
      else if (code.startsWith("*/", i)) { depth--; i += 2; }
      else i++;
    } while (depth && i < code.length);
    return true;
  }
  // "…", """…""" and #"…"#, where an escape has as many # as the quotes.
  function literal() {
    const start = i;
    while (code[i] === "#") i++;
    const fence = "#".repeat(i - start), quote = code.startsWith('"""', i) ? '"""' : '"', escape = "\\" + fence;
    i += quote.length;
    let words = "";
    while (i < code.length && !code.startsWith(quote + fence, i)) {
      if (!code.startsWith(escape, i)) { words += code[i++]; continue; }
      i += escape.length;
      const kind = code[i++];
      if (kind === "(") { words += "\uFFFC"; walk(")"); }
      else if (kind === "u") {
        const end = code.indexOf("}", i);
        words += String.fromCodePoint(parseInt(code.slice(i + 1, end), 16));
        i = end + 1;
      } else words += "ntr0".includes(kind) ? " " : kind;
    }
    i += quote.length + fence.length;
    if (words.trim()) found.push(words.trim());
  }
  function walk(end) {
    let depth = 1;
    while (i < code.length) {
      if (skipComment()) continue;
      if (/^#*"/.test(code.slice(i, i + 8))) { literal(); continue; }
      const c = code[i++];
      if (end && c === "(") depth++;
      if (end && c === end && !--depth) return;
    }
  }
  walk();
  return found;
}
// Straight quotes that are part of a CSV file, and the name in a saved copy of the rankings,
// which files saved by the website have too.
const SWIFT_DATA = { "Letterboxd.swift": ['"'], "DeleteAccountView.swift": ["Movi"] };
const swiftFiles = folder => readdirSync(new URL(folder, root), { recursive: true }).filter(f => f.endsWith(".swift"))
  .flatMap(file => wordsInSwift(read(folder + file)).filter(w => !(SWIFT_DATA[file.split(/[\\/]/).at(-1)] || []).includes(w)));
// Why the app asks to use the phone's photos, and the like.
const whyItAsks = () => [...read("ios/Support/Info.plist").matchAll(/UsageDescription<\/key>\s*<string>([^<]*)/g)].map(m => decode(m[1]));

const HOME = read("index.html");
const HEAT = titleFrom({ id: 949, title: "Heat", release_date: "1995-12-15", credits: { crew: [{ job: "Director", name: "Michael Mann" }] } }, "movie");
const SOURCES = [
  ...readdirSync(root).filter(f => f.endsWith(".html")).map(file => ({ name: file, words: () => [...wordsInHtml(read(file)), ...wordsInJsonLd(read(file))] })),
  ...readdirSync(new URL("src/", root)).filter(f => f.endsWith(".jsx")).map(file => ({ name: "the website, in " + file, words: () => wordsInJsx(read("src/" + file)) })),
  { name: "the page of The Other End", words: () => wordsInHtml(read("movie/1778991/index.html")) },
  { name: "a title's page", words: () => wordsInHtml(renderTitlePage(HOME, HEAT, "/movie/949")) },
  { name: "the iPhone app", words: () => ["ios/Movi/", "ios/Shared/", "ios/MoviCore/Sources/"].flatMap(swiftFiles).concat(whyItAsks()) },
  { name: "the iPhone app's widget", words: () => swiftFiles("ios/MoviWidget/") },
  { name: "a profile's page", words: () => wordsInHtml(renderProfilePage(HOME, "axel")) },
  { name: "a compare page", words: () => wordsInHtml(renderProfilePage(HOME, "axel", true)) },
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
  const seen = wordsInJsx(`
    // it's a comment
    const half = n / 2, quotes = /["'/]/g, card = <p title="Don't">It's {name ? \`\${name}'s \${n ? "list..." : 'Movi'}\` : null}</p>;
    console.error("Couldn't load:", e); showToast("Couldn't save");
    box.querySelector('input[type="file"]');`);
  assert.deepEqual(seen.flatMap(problems).sort(), ["Movi for Movirank: Movi", "a straight quote or apostrophe: 's", "a straight quote or apostrophe: Couldn't save",
    "a straight quote or apostrophe: Don't", "a straight quote or apostrophe: It's", "three dots for an ellipsis: list..."]);
});

test("the checker reads Swift as Swift", () => {
  const code = String.raw`// It's a "comment"
/* one /* inside "another" */ it's */
Text("Couldn't \(isTV ? "load it's" : "say \"hi\"") now...")
Text("It’s “fine”"); Text(#"a "raw" one"#); Text("\u{27}")
let long = """
  Isn't it
  """`.replaceAll("\\\\", "\\");
  const words = wordsInSwift(code);
  assert.deepEqual(words, ["load it's", 'say "hi"', "Couldn't \uFFFC now...", "It’s “fine”", 'a "raw" one', "'", "Isn't it"]);
  assert.equal(words.flatMap(problems).length, 7);
  assert.deepEqual(problems("It’s “fine”"), []);
});

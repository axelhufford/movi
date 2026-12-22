import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const names = (source, pattern) => source.match(pattern)[1].match(/[a-z]+/g).sort();

test("the website, the app and the database rules reserve the same usernames", () => {
  const website = names(read("src/core/people.mjs"), /RESERVED = new Set\(\[([\s\S]*?)\]/);
  assert.ok(website.length > 30);
  assert.deepEqual(names(read("firebase/firestore.rules"), /function RESERVED\(\) \{\s*return \[([\s\S]*?)\]/), website);
  assert.deepEqual(names(read("ios/MoviCore/Sources/MoviCore/People.swift"), /let reserved: Set(?:<String>)? = \[([\s\S]*?)\]/), website);
});

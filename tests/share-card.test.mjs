import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync(new URL("../src/app.jsx", import.meta.url), "utf8");

test("the share card's poster sizes are used nowhere else", () => {
  for (const name of ["CARD_IMG", "CARD_IMG_NEIGHBOR"]) {
    const size = src.match(new RegExp(`const ${name} = "https://image\\.tmdb\\.org/t/p/(w\\d+)"`))[1];
    assert.equal(src.split(`t/p/${size}"`).length - 1, 1, `${size} is also used for something else`);
    const uses = src.split("\n").filter((l) => new RegExp(`\\b${name}\\b`).test(l) && !l.includes(`const ${name}`));
    assert.ok(uses.length > 0 && uses.every((l) => l.includes("loadImageCORS(")), name);
  }
});

test("every poster the card loads asks for permission and uses a card size", () => {
  const loads = src.split("\n").filter((l) => l.includes("loadImageCORS(") && !l.includes("function loadImageCORS"));
  assert.equal(loads.length, 3);
  for (const l of loads) assert.match(l, /CARD_IMG/);
});

test("app.js is built from the current source", () => {
  assert.match(readFileSync(new URL("../app.js", import.meta.url), "utf8"), /(?:const|var) CARD_IMG = "https:\/\/image\.tmdb\.org\/t\/p\/w780"/);
});

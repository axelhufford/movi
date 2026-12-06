import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countGenres, moveRows, parseGenres, titleGenres, wholeListMove } from "../src/core/genres.mjs";

const cases = JSON.parse(readFileSync(new URL("../shared/fixtures/genres.json", import.meta.url)));

test("genres still match the fixtures the app replays", () => {
  for (const c of cases) {
    const look = id => c.known[id];
    assert.deepEqual(countGenres(c.list, look), c.counted);
    assert.deepEqual(c.list.map((t, i) => titleGenres(t, look(t.id)).includes(c.genre) ? i : -1).filter(i => i >= 0), c.shown);
    for (const m of c.moves) {
      const move = wholeListMove(m.source, m.destination, c.shown);
      assert.deepEqual(move && { ...move, ids: moveRows(c.list, move.source, move.destination).map(t => t.id) }, m.moved);
    }
  }
});

test("a title shows under every genre looked up, else the one it keeps", () => {
  assert.deepEqual(titleGenres({ genre: "Comedy" }, ["Comedy", "Drama", "Romance"]), ["Comedy", "Drama", "Romance"]);
  assert.deepEqual(titleGenres({ genre: "Comedy" }, undefined), ["Comedy"]);
  assert.deepEqual(titleGenres({ genre: "Comedy" }, []), ["Comedy"]);
  assert.deepEqual(titleGenres({ genre: "Horror, Comedy ," }, undefined), ["Horror", "Comedy"]);
  assert.deepEqual(titleGenres({}, undefined), []);
});

test("TMDB's genres get the website's names", () => {
  const names = { 12: "Adventure", 878: "Sci-Fi" };
  assert.deepEqual(parseGenres({ id: 11, genres: [{ id: 12, name: "Adventure" }, { id: 878, name: "Science Fiction" }, { id: 5, name: "New" }, { id: 12, name: "Adventure" }] }, names),
    ["Adventure", "Sci-Fi", "New"]);
  assert.deepEqual(parseGenres({ id: 2 }, names), []);
  // TMDB's error answers aren't "no genres".
  assert.equal(parseGenres({ success: false, status_code: 34 }, names), null);
  assert.equal(parseGenres(null, names), null);
});

test("a title dragged within a genre lands next to the one it was dropped by", () => {
  const list = ["A", "b", "C", "d", "E", "f"];
  const drag = (source, destination) => {
    const move = wholeListMove([source], destination, [0, 2, 4]);
    return move ? moveRows(list, move.source, move.destination) : list;
  };
  assert.deepEqual(drag(2, 0), ["E", "A", "b", "C", "d", "f"]);
  assert.deepEqual(drag(0, 2), ["b", "C", "d", "A", "E", "f"]);
  assert.deepEqual(drag(0, 3), ["b", "C", "d", "E", "A", "f"]);
  // Dropped where it was: nothing moves, not even past hidden titles.
  assert.equal(wholeListMove([0], 1, [0, 2, 4]), null);
  assert.equal(wholeListMove([0], 0, [0, 2, 4]), null);
});

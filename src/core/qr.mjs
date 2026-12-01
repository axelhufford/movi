// A QR code for a short link: byte mode, error correction M, versions 1-6 (up to
// 106 bytes). Returns rows of booleans, true = dark, without the quiet border.

// [data codewords per block, blocks, error codewords per block, alignment centre]
const VERSIONS = [null, [16, 1, 10, 0], [28, 1, 16, 18], [44, 1, 26, 22], [32, 2, 18, 26], [43, 2, 24, 30], [27, 4, 16, 34]];

const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function errorWords(data, count) {
  let gen = [1];
  for (let i = 0; i < count; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]); });
    gen = next;
  }
  const rest = [...data, ...new Array(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i];
    if (lead) gen.forEach((g, j) => { rest[i + j] ^= mul(g, lead); });
  }
  return rest.slice(data.length);
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0, r => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function penalty(m) {
  const n = m.length;
  let score = 0, dark = 0;
  const line = get => {
    let run = 1;
    const bits = Array.from({ length: n }, (_, i) => get(i));
    for (let i = 1; i <= n; i++) {
      if (i < n && bits[i] === bits[i - 1]) run++;
      else { if (run >= 5) score += run - 2; run = 1; }
    }
    const text = bits.map(b => (b ? 1 : 0)).join("");
    for (let i = 0; i + 11 <= n; i++) { const s = text.slice(i, i + 11); if (s === "10111010000" || s === "00001011101") score += 40; }
  };
  for (let i = 0; i < n; i++) { line(j => m[i][j]); line(j => m[j][i]); }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (m[r][c]) dark++;
    if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3;
  }
  return score + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}

export function qr(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const version = VERSIONS.findIndex(v => v && bytes.length + 2 <= v[0] * v[1]);
  if (version < 0) throw new Error("Too long for a QR code");
  const [perBlock, blocks, ecCount, align] = VERSIONS[version];
  const size = 17 + 4 * version;

  // Data: mode 0100, 8-bit length, bytes, terminator, padding.
  let bits = "0100" + bytes.length.toString(2).padStart(8, "0") + bytes.map(b => b.toString(2).padStart(8, "0")).join("") + "0000";
  const words = bits.match(/.{1,8}/g).map(b => parseInt(b.padEnd(8, "0"), 2)).slice(0, perBlock * blocks);
  for (let pad = 0xec; words.length < perBlock * blocks; pad ^= 0xec ^ 0x11) words.push(pad);
  const data = Array.from({ length: blocks }, (_, i) => words.slice(i * perBlock, (i + 1) * perBlock));
  const ec = data.map(d => errorWords(d, ecCount));
  const stream = [];
  for (let i = 0; i < perBlock; i++) data.forEach(d => stream.push(d[i]));
  for (let i = 0; i < ecCount; i++) ec.forEach(e => stream.push(e[i]));

  // Fixed patterns. undefined = free for data.
  const base = Array.from({ length: size }, () => new Array(size).fill(undefined));
  const finder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      if (base[r0 + r] === undefined || c0 + c < 0 || c0 + c >= size) continue;
      base[r0 + r][c0 + c] = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r % 6 === 0 || c % 6 === 0 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
    }
  };
  finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
  if (align) for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) base[align + r][align + c] = Math.max(Math.abs(r), Math.abs(c)) !== 1;
  for (let i = 8; i < size - 8; i++) { base[6][i] = i % 2 === 0; base[i][6] = i % 2 === 0; }
  const formatCells = [];
  for (let i = 0; i < 15; i++) {
    const a = i < 6 ? [i, 8] : i < 8 ? [i + 1, 8] : i === 8 ? [8, 7] : [8, 14 - i];
    const b = i < 8 ? [8, size - 1 - i] : [size - 15 + i, 8];
    formatCells.push([a, b]);
    base[a[0]][a[1]] = false;
    base[b[0]][b[1]] = false;
  }
  base[size - 8][8] = true;

  const free = [];
  for (let col = size - 1, up = true; col > 0; col -= 2, up = !up) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const r = up ? size - 1 - i : i;
      for (const c of [col, col - 1]) if (base[r][c] === undefined) free.push([r, c]);
    }
  }
  bits = stream.map(w => w.toString(2).padStart(8, "0")).join("").padEnd(free.length, "0");

  let best = null;
  MASKS.forEach((mask, id) => {
    const m = base.map(row => [...row]);
    free.forEach(([r, c], i) => { m[r][c] = (bits[i] === "1") !== mask(r, c); });
    // Level M is 00; 15-bit format with its own error code.
    let rem = id << 10;
    for (let i = 14; i >= 10; i--) if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
    const format = ((id << 10) | rem) ^ 0x5412;
    formatCells.forEach((cells, i) => cells.forEach(([r, c]) => { m[r][c] = ((format >> i) & 1) === 1; }));
    const score = penalty(m);
    if (!best || score < best.score) best = { m, score };
  });
  return best.m;
}

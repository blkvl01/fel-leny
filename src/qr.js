// Kis QR-kódoló: bájt mód, L hibajavítás, 1-5. verzió (legfeljebb 106 bájt).
const DATA = [0, 19, 34, 55, 80, 108];
const ECC = [0, 7, 10, 15, 20, 26];

const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function ecc(data, n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const h = new Array(g.length + 1).fill(0);
    g.forEach((c, j) => { h[j] ^= c; h[j + 1] ^= mul(c, EXP[i]); });
    g = h;
  }
  const r = new Array(n).fill(0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    for (let i = 0; i < n; i++) r[i] ^= mul(g[i + 1], f);
  }
  return r;
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0, r => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (((r / 2) | 0) + ((c / 3) | 0)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

export function qr(text, forceMask) {
  const bytes = [...new TextEncoder().encode(text)];
  let v = 1;
  while (v < 6 && bytes.length + 2 > DATA[v]) v++;
  if (v > 5) throw new Error('Túl hosszú a QR-kód szövege');
  const bits = [];
  const put = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach(b => put(b, 8));
  put(0, Math.min(4, DATA[v] * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => a * 2 + b, 0));
  for (let p = 0xec; data.length < DATA[v]; p ^= 0xec ^ 0x11) data.push(p);
  const stream = [...data, ...ecc(data, ECC[v])].flatMap(b => [7, 6, 5, 4, 3, 2, 1, 0].map(i => (b >> i) & 1));

  const n = 17 + 4 * v;
  const m = Array.from({ length: n }, () => new Array(n).fill(null));
  const finder = (r0, c0) => {
    for (let r = -1; r < 8; r++) for (let c = -1; c < 8; c++) {
      const y = r0 + r, x = c0 + c;
      if (y < 0 || x < 0 || y >= n || x >= n) continue;
      const k = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      m[y][x] = k !== 2 && k < 4 ? 1 : 0;
    }
  };
  finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
  if (v > 1) {
    for (let r = -2; r < 3; r++) for (let c = -2; c < 3; c++) m[n - 7 + r][n - 7 + c] = Math.max(Math.abs(r), Math.abs(c)) !== 1 ? 1 : 0;
  }
  for (let i = 8; i < n - 8; i++) m[6][i] = m[i][6] = i % 2 ? 0 : 1;
  const format = (g, mask) => {
    const d = (1 << 3) | mask;                       // 01 = L szint
    let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    const f = ((d << 10) | rem) ^ 0x5412;
    const b = i => (f >> i) & 1;
    for (let i = 0; i < 6; i++) g[i][8] = b(i);
    g[7][8] = b(6); g[8][8] = b(7); g[8][7] = b(8);
    for (let i = 9; i < 15; i++) g[8][14 - i] = b(i);
    for (let i = 0; i < 8; i++) g[8][n - 1 - i] = b(i);
    for (let i = 8; i < 15; i++) g[n - 15 + i][8] = b(i);
    g[n - 8][8] = 1;
  };
  format(m, 0);
  const slots = [];
  for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) {
    if (c === 6) c--;
    for (let i = 0; i < n; i++) for (const x of [c, c - 1]) {
      const y = up ? n - 1 - i : i;
      if (m[y][x] === null) slots.push([y, x]);
    }
  }
  const build = k => {
    const g = m.map(r => r.slice());
    slots.forEach(([y, x], i) => { g[y][x] = (stream[i] || 0) ^ (MASKS[k](y, x) ? 1 : 0); });
    format(g, k);
    return g;
  };
  if (forceMask !== undefined) return build(forceMask);
  let best = null, low = Infinity;
  for (let k = 0; k < 8; k++) {
    const g = build(k), p = penalty(g);
    if (p < low) { low = p; best = g; }
  }
  return best;
}

function penalty(g) {
  const n = g.length;
  let p = 0, dark = 0;
  for (let i = 0; i < n; i++) for (const row of [g[i], g.map(r => r[i])]) {
    let run = 1;
    for (let j = 1; j <= n; j++) {
      if (j < n && row[j] === row[j - 1]) run++;
      else { if (run > 4) p += run - 2; run = 1; }
    }
    const s = row.join('');
    for (const pat of ['10111010000', '00001011101']) for (let k = s.indexOf(pat); k >= 0; k = s.indexOf(pat, k + 1)) p += 40;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    dark += g[y][x];
    if (y && x && g[y][x] === g[y - 1][x] && g[y][x] === g[y][x - 1] && g[y][x] === g[y - 1][x - 1]) p += 3;
  }
  return p + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

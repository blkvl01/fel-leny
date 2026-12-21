// Pályák: a magból mindkét telefon ugyanazt a szobát építi fel.
export const CELL = 2.3;
const PX = 14;          // távolságmező felbontása egységenként
const MARGIN = 1.7;
const WALL = 0.24;

export const KINDS = ['jarat', 'alvo', 'res'];
export const kindOf = d => KINDS[(d - 1) % 3];
export const cycleOf = d => Math.floor((d - 1) / 3);

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export function makeRoom(d, seed) {
  const kind = kindOf(d);
  const c = cycleOf(d);
  const r = rng(seed);
  if (kind === 'res') {
    return {
      kind, d, seed,
      need: Math.min(14, 8 + 2 * c),
      hold: Math.max(3, 7 - 0.7 * c),
      speed: 6.5 + 0.5 * c,
      orbFrom: c ? 0 : 4,      // ennyi elkapás után indul a tüske a két telefon között
      drift: c >= 2 ? 0.5 + 0.1 * c : 0,
    };
  }
  return makeMaze(d, seed, kind, c, r);
}

function makeMaze(d, seed, kind, c, r) {
  const cols = c >= 2 ? 4 : 3;
  const rows = Math.min(9, 4 + c + (kind === 'alvo' ? 1 : 0));
  const id = (x, y) => y * cols + x;
  const n = cols * rows;
  const open = new Set();                       // átjárható cellapárok
  const key = (a, b) => (a < b ? a * 1000 + b : b * 1000 + a);
  const seen = new Uint8Array(n);
  const start = id(Math.floor(cols / 2), 0);
  const stack = [start];
  seen[start] = 1;
  const free = (i, onlyNew) => {
    const x = i % cols, y = (i / cols) | 0, out = [];
    for (const [dx, dy] of DIRS) {
      const a = x + dx, b = y + dy;
      if (a < 0 || b < 0 || a >= cols || b >= rows) continue;
      const j = id(a, b);
      if (onlyNew ? !seen[j] : !open.has(key(i, j))) out.push(j);
    }
    return out;
  };
  while (stack.length) {
    const i = stack[stack.length - 1];
    const o = free(i, true);
    if (!o.length) { stack.pop(); continue; }
    const j = o[(r() * o.length) | 0];
    open.add(key(i, j)); seen[j] = 1; stack.push(j);
  }
  const links = i => {
    const x = i % cols, y = (i / cols) | 0, out = [];
    for (const [dx, dy] of DIRS) {
      const a = x + dx, b = y + dy;
      if (a >= 0 && b >= 0 && a < cols && b < rows && open.has(key(i, id(a, b)))) out.push(id(a, b));
    }
    return out;
  };
  const dist = bfs(n, links, start);
  let goal = start;
  for (let i = 0; i < n; i++) if (dist[i] > dist[goal]) goal = i;
  // Néhány zsákutcát kinyitunk, hogy több út legyen.
  for (let i = 0; i < n; i++) {
    if (i === goal || i === start || links(i).length > 1 || r() > 0.4) continue;
    const o = free(i, false).filter(j => j !== goal);
    if (o.length) open.add(key(i, o[(r() * o.length) | 0]));
  }

  const pos = i => [((i % cols) + 0.5) * CELL, (((i / cols) | 0) + 0.5) * CELL];
  const fromGoal = bfs(n, links, goal);
  const route = [start];
  while (route[route.length - 1] !== goal) {
    const i = route[route.length - 1];
    route.push(links(i).reduce((a, b) => (fromGoal[b] < fromGoal[a] ? b : a)));
  }

  // Álkapuk: ugyanolyanok, mint a valódi, csak a Test érzi a különbséget.
  const gates = [{ x: pos(goal)[0], y: pos(goal)[1], real: true, cell: goal }];
  if (c >= 1) {
    const cand = [...Array(n).keys()]
      .filter(i => i !== goal && i !== start && !route.includes(i))
      .sort((a, b) => links(a).length - links(b).length || dist[b] - dist[a]);
    for (const i of cand.slice(0, Math.min(2, c))) {
      gates.push({ x: pos(i)[0], y: pos(i)[1], real: false, cell: i });
    }
  }
  const used = new Set([start, ...gates.map(g => g.cell)]);

  // Alvók: két nem összekötött cella közti falba vájt fülkében fekszenek.
  const sleepers = [];
  if (kind === 'alvo') {
    const want = c >= 1 ? 2 : 1;
    const spots = [];
    route.slice(1, -1).forEach(i => {
      for (const j of free(i, false)) if (!used.has(j)) spots.push([i, j]);
    });
    while (sleepers.length < want && spots.length) {
      const [i, j] = spots.splice((r() * spots.length) | 0, 1)[0];
      const a = pos(i), b = pos(j);
      const s = { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, cell: i };
      if (sleepers.every(q => Math.hypot(q.x - s.x, q.y - s.y) > 3)) {
        sleepers.push(s); used.add(i); used.add(j);
      }
    }
  }

  // Tüskék: álló, keresztben járó és folyosón őrjáratozó.
  const hazards = [];
  const spots = [];
  for (let i = 0; i < n; i++) {
    if (used.has(i)) continue;
    spots.push(i);
  }
  shuffle(spots, r);
  spots.sort((a, b) => route.includes(b) - route.includes(a));
  const count = Math.min(7, kind === 'alvo' ? 1 + c : 2 + 2 * c);
  for (const i of spots) {
    if (hazards.length >= count) break;
    const [x, y] = pos(i);
    const ls = links(i);
    const j = ls[(r() * ls.length) | 0];
    const q = pos(j);
    const ux = Math.sign(q[0] - x), uy = Math.sign(q[1] - y);
    const type = hazards.length % 3 === 0 ? 1 : hazards.length % 3 === 1 ? 0 : 2;
    let side = r() < 0.5 ? -1 : 1;
    // Oldalra állított tüske csak fal mellé kerülhet, különben elzárná a leágazást.
    const branch = q => ls.includes(i + (-uy * q) + ux * q * cols);
    if (type !== 1 && branch(side)) side = -side;
    if (type !== 1 && branch(side)) continue;
    if (type === 2 && c === 0) continue;
    const speed = (type === 2 ? 0.9 : 1.25) + 0.12 * c;
    hazards.push({
      type, x, y, ux, uy, side, speed,
      phase: r() * 6.28,
      r: type === 0 ? 0.3 : 0.27,
      far: used.has(j) ? 0.6 : CELL,
    });
  }

  // Lámpások a falak mellett, hogy a Szem lássa a pályát.
  const lamps = [];
  for (let y = 0; y < rows; y++) {
    const x = (r() * cols) | 0;
    const i = id(x, y);
    const o = free(i, false);
    const p = pos(i);
    let dx = 0, dy = 0.75;
    if (o.length) {
      const q = pos(o[(r() * o.length) | 0]);
      dx = Math.sign(q[0] - p[0]) * 0.72; dy = Math.sign(q[1] - p[1]) * 0.72;
    }
    lamps.push([p[0] + dx, p[1] + dy]);
  }

  const room = {
    kind, d, seed, cols, rows, links, pos, start, goal, gates, sleepers, hazards, lamps,
    w: cols * CELL, h: rows * CELL,
  };
  room.field = buildField(room, open, key, id, r);
  return room;
}

function shuffle(a, r) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (r() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
}

export function bfs(n, links, from) {
  const dist = new Int16Array(n).fill(-1);
  dist[from] = 0;
  const q = [from];
  for (let k = 0; k < q.length; k++) {
    for (const j of links(q[k])) if (dist[j] < 0) { dist[j] = dist[q[k]] + 1; q.push(j); }
  }
  return dist;
}

function buildField(room, open, key, id, r) {
  const { cols, rows, w, h, sleepers } = room;
  const segs = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = id(x, y);
    if (x + 1 < cols && !open.has(key(i, id(x + 1, y)))) segs.push([(x + 1) * CELL, y * CELL, 0, CELL]);
    if (y + 1 < rows && !open.has(key(i, id(x, y + 1)))) segs.push([x * CELL, (y + 1) * CELL, CELL, 0]);
  }
  const ph = [r() * 9, r() * 9, r() * 9, r() * 9];
  const fw = Math.ceil((w + 2 * MARGIN) * PX), fh = Math.ceil((h + 2 * MARGIN) * PX);
  const data = new Float32Array(fw * fh), sg = new Float32Array(segs.flat()), ns = sg.length;
  for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) {
    const X = (i + 0.5) / PX - MARGIN, Y = (j + 0.5) / PX - MARGIN;
    // A falak szélét enyhén meggyűrjük, hogy kivájt kőnek hasson.
    const x = X + 0.09 * Math.sin(Y * 2.1 + ph[0]) + 0.045 * Math.sin(Y * 5.3 + X * 1.7 + ph[1]);
    const y = Y + 0.09 * Math.sin(X * 2.3 + ph[2]) + 0.045 * Math.sin(X * 4.9 - Y * 1.9 + ph[3]);
    let m = Math.min(x, y, w - x, h - y);
    let mm = m > 0 ? m * m : -1;
    for (let k = 0; mm > 0 && k < ns; k += 4) {
      const ex = x - sg[k], ey = y - sg[k + 1], bx = sg[k + 2], by = sg[k + 3];
      let t = (ex * bx + ey * by) / (CELL * CELL);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = ex - bx * t, dy = ey - by * t, dd = dx * dx + dy * dy;
      if (dd < mm) mm = dd;
    }
    if (m > 0) m = Math.sqrt(mm);
    let v = m - WALL;
    for (const s of sleepers) v = Math.max(v, 0.92 - Math.hypot(X - s.x, Y - s.y));
    data[j * fw + i] = v;
  }
  return { data, w: fw, h: fh, x0: -MARGIN, y0: -MARGIN, sx: fw / PX, sy: fh / PX };
}

export function sample(f, x, y) {
  const u = Math.max(0, Math.min(f.w - 1.001, (x - f.x0) * PX - 0.5));
  const v = Math.max(0, Math.min(f.h - 1.001, (y - f.y0) * PX - 0.5));
  const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * f.w + i, D = f.data;
  return (D[k] * (1 - a) + D[k + 1] * a) * (1 - b) + (D[k + f.w] * (1 - a) + D[k + f.w + 1] * a) * b;
}

export function grad(f, x, y) {
  const e = 0.08;
  const gx = sample(f, x + e, y) - sample(f, x - e, y);
  const gy = sample(f, x, y + e) - sample(f, x, y - e);
  const l = Math.hypot(gx, gy) || 1;
  return [gx / l, gy / l];
}

// Végig lehet-e jutni? Időben terjedő elérhetőség a mozgó tüskék között, emberi tempóval.
// Csak a házigazda futtatja, a másik telefon a kész magot kapja.
function solvable(room) {
  const g = 0.15, dt = 0.1, w = Math.ceil(room.w / g), h = Math.ceil(room.h / g);
  const base = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = (i + 0.5) * g, y = (j + 0.5) * g;
    base[j * w + i] = sample(room.field, x, y) >= 0.31
      && room.sleepers.every(s => Math.hypot(s.x - x, s.y - y) > 0.95)
      && room.gates.every(k => k.real || Math.hypot(k.x - x, k.y - y) > 0.55) ? 1 : 0;
  }
  const at = p => ((p[1] / g) | 0) * w + ((p[0] / g) | 0);
  const goal = at(room.pos(room.goal));
  let cur = new Uint8Array(w * h);
  cur[at(room.pos(room.start))] = 1;
  for (let t = 0; t < 60; t += dt) {
    const nx = new Uint8Array(w * h);
    for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
      const k = j * w + i;
      if (base[k] && (cur[k] || cur[k - 1] || cur[k + 1] || cur[k - w] || cur[k + w])) nx[k] = 1;
    }
    for (const c of room.hazards) {
      const [cx, cy] = hazardAt(c, t), q = c.r + 0.31;
      for (let j = Math.max(0, ((cy - q) / g) | 0); j <= Math.min(h - 1, ((cy + q) / g) | 0); j++)
        for (let i = Math.max(0, ((cx - q) / g) | 0); i <= Math.min(w - 1, ((cx + q) / g) | 0); i++) {
          const x = (i + 0.5) * g - cx, y = (j + 0.5) * g - cy;
          if (x * x + y * y < q * q) nx[j * w + i] = 0;
        }
    }
    cur = nx;
    if (cur[goal]) return true;
  }
  return false;
}

export function findSeed(d) {
  for (let k = 0; ; k++) {
    const seed = (Math.random() * 2 ** 31) | 0;
    if (kindOf(d) === 'res' || k > 14 || solvable(makeRoom(d, seed))) return seed;
  }
}

// A mozgó tüskék helye csak az időtől függ, ezért nem kell hálózaton küldeni.
export function hazardAt(h, t) {
  const s = Math.sin(t * h.speed + h.phase);
  const px = -h.uy, py = h.ux;
  if (h.type === 0) return [h.x + px * h.side * 0.62, h.y + py * h.side * 0.62];
  if (h.type === 1) return [h.x + px * s * 0.62, h.y + py * s * 0.62];
  const k = (s * 0.5 + 0.5) * h.far;
  return [h.x + h.ux * k + px * h.side * 0.5, h.y + h.uy * k + py * h.side * 0.5];
}

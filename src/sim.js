// Játékszabályok. Csak a házigazda telefonja futtatja, a másik az állapotot kapja.
import { makeRoom, sample, grad, hazardAt, bfs, CELL } from './world.js';

export const MAX_MUT = 7;
export const R = 0.33;           // a lény sugara
const SLEEPER_R = 0.52;
const FREEZE = 2.6;

export class Sim {
  constructor(emit) {
    this.emit = emit;
    this.mut = 0;
    this.body = 1;               // melyik játékos a Test (0: házigazda, 1: vendég)
    this.input = [{ x: 0, y: 0, noise: 0, mic: false, drag: 0 }, { x: 0, y: 0, noise: 0, mic: false, drag: 0 }];
    this.hy = 4.5;
  }

  load(d, seed) {
    this.d = d;
    this.room = makeRoom(d, seed);
    this.t = 0;
    this.freeze = 1.3;           // amíg a kamera felemelkedik
    this.inv = 1;
    this.done = false;
    this.vx = this.vy = this.z = 0;
    this.gateMask = 0;
    this.bumpCd = 0;
    if (this.room.kind === 'res') {
      this.side = 0;
      this.plat = [{ y: 0, r: 0.95, ty: 0 }, { y: 0, r: 0.95, ty: 0 }];
      this.hold = this.room.hold + 3;
      this.fly = false;
      this.catches = 0;
      this.x = -2.5; this.y = 0;
      this.sleepers = [];
    } else {
      [this.x, this.y] = this.room.pos(this.room.start);
      this.trail = [[this.x, this.y]];
      this.trailT = 0;
      this.sleepers = this.room.sleepers.map(s => ({ x: s.x, y: s.y, hx: s.x, hy: s.y, cell: s.cell, wake: 0, awake: 0 }));
    }
  }

  step(dt) {
    if (this.done) return;
    this.t += dt;
    this.bumpCd -= dt;
    if (this.freeze > 0) { this.freeze -= dt; this.vx = this.vy = 0; return; }
    this.inv = Math.max(0, this.inv - dt);
    if (this.room.kind === 'res') this.stepRes(dt); else this.stepMaze(dt);
  }

  stepMaze(dt) {
    const f = this.room.field;
    const inp = this.input[this.body];
    let ix = inp.x, iy = inp.y;
    const l = Math.hypot(ix, iy);
    if (l > 1) { ix /= l; iy /= l; }
    this.vx += (ix * 12 - this.vx * 4.2) * dt;
    this.vy += (iy * 12 - this.vy * 4.2) * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    const w = sample(f, this.x, this.y);
    if (w < R) {
      const [gx, gy] = grad(f, this.x, this.y);
      this.x += gx * (R - w); this.y += gy * (R - w);
      const vn = this.vx * gx + this.vy * gy;
      if (vn < 0) {
        this.vx -= gx * vn; this.vy -= gy * vn;
        if (vn < -0.9 && this.bumpCd <= 0) { this.bumpCd = 0.35; this.emit({ e: 'bump', v: Math.min(1, -vn / 2.5) }); }
      }
    }

    // Biztonságos nyom, ide kerül vissza sebzés után.
    this.trailT += dt;
    if (this.trailT > 0.2) {
      this.trailT = 0;
      this.trail.push([this.x, this.y]);
      if (this.trail.length > 40) this.trail.shift();
    }

    this.near = 9;
    for (const h of this.room.hazards) {
      const [hx, hy] = hazardAt(h, this.t);
      const g = Math.hypot(hx - this.x, hy - this.y) - h.r - R * 0.8;
      this.near = Math.min(this.near, g);
      if (g < 0) return this.hit();
    }
    if (this.stepSleepers(dt)) return;

    for (let i = 0; i < this.room.gates.length; i++) {
      const g = this.room.gates[i];
      if (this.gateMask & (1 << i)) continue;
      if (Math.hypot(g.x - this.x, g.y - this.y) > 0.5) continue;
      if (g.real) { this.done = true; this.emit({ e: 'clear' }); return; }
      if (this.inv > 0) continue;
      this.gateMask |= 1 << i;
      return this.hit(true);
    }
  }

  stepSleepers(dt) {
    const mic = this.input[0].mic || this.input[1].mic;
    const speed = Math.hypot(this.vx, this.vy);
    const noise = mic
      ? Math.max(this.input[0].noise, this.input[1].noise)
      : Math.max(0, (speed - 1.3) / 1.5);
    this.noise = Math.min(1, noise);
    const c = Math.floor((this.d - 1) / 3);
    for (const s of this.sleepers) {
      const dx = this.x - s.x, dy = this.y - s.y, D = Math.hypot(dx, dy);
      this.near = Math.min(this.near, D - SLEEPER_R - R + (s.awake > 0 ? 0 : 0.5));
      if (s.awake > 0) {
        s.awake -= dt;
        this.walk(s, this.x, this.y, 1.35 + 0.12 * c, dt);
        if (D < SLEEPER_R + R * 0.8 && this.inv <= 0) { s.awake = 0; s.wake = 0; return this.hit(); }
        if (s.awake <= 0) s.wake = 0;
        continue;
      }
      if (Math.hypot(s.x - s.hx, s.y - s.hy) > 0.08) this.walk(s, s.hx, s.hy, 1.6, dt);
      const reach = Math.max(0.35, Math.min(1.3, 1.6 - D / 6));
      const push = this.noise > 0.3 ? (this.noise - 0.2) * reach * 1.1 : -0.22;
      s.wake = Math.max(0, s.wake + push * dt);
      if (D < SLEEPER_R + R) {            // nekimentek: attól is ébredezik
        s.wake += 0.9 * dt;
        const k = (SLEEPER_R + R - D) / (D || 1);
        this.x += dx * k; this.y += dy * k;
      }
      if (s.wake >= 1) { s.wake = 1; s.awake = 6 + c * 0.6; this.emit({ e: 'wake' }); }
    }
    return false;
  }

  // Cellánként a legrövidebb úton megy a cél felé.
  walk(s, tx, ty, v, dt) {
    const { cols, rows, links, pos } = this.room;
    const cell = (x, y) => Math.max(0, Math.min(rows - 1, (y / CELL) | 0)) * cols + Math.max(0, Math.min(cols - 1, (x / CELL) | 0));
    const home = Math.hypot(s.x - s.hx, s.y - s.hy) < 1.2;
    const from = home ? s.cell : cell(s.x, s.y);
    const to = tx === s.hx && ty === s.hy ? s.cell : cell(tx, ty);
    let gx = tx, gy = ty;
    if (from !== to) {
      const D = bfs(cols * rows, links, to);
      const next = links(from).reduce((a, b) => (D[b] < D[a] ? b : a));
      const a = pos(from), b = pos(next);
      // Előbb a cella közepére áll, aztán lép tovább.
      const off = Math.abs(b[0] - a[0]) > 0.1 ? Math.abs(s.y - a[1]) : Math.abs(s.x - a[0]);
      [gx, gy] = off > 0.3 ? a : b;
    } else if (home && !(tx === s.hx && ty === s.hy) && Math.hypot(s.x - s.hx, s.y - s.hy) < 0.3) {
      [gx, gy] = pos(s.cell);
    }
    const dx = gx - s.x, dy = gy - s.y, D = Math.hypot(dx, dy) || 1;
    const k = Math.min(1, (v * dt) / D);
    s.x += dx * k; s.y += dy * k;
  }

  stepRes(dt) {
    const room = this.room;
    const lim = this.hy - 1.2;
    const other = 1 - this.side;
    const A = this.plat[this.side], B = this.plat[other];
    B.ty = Math.max(-lim, Math.min(lim, this.input[other].drag));
    B.y += Math.max(-7 * dt, Math.min(7 * dt, B.ty - B.y));
    B.r += (0.95 - B.r) * Math.min(1, dt * 4);
    this.near = 9;
    const orb = this.orbY();
    if (!this.fly) {
      if (room.drift) A.y = Math.max(-lim, Math.min(lim, A.y + Math.sin(this.t * 1.1) * room.drift * dt));
      this.hold -= dt;
      A.r = 0.42 + 0.53 * Math.max(0, Math.min(1, this.hold / room.hold));
      this.x = this.side ? 2.5 : -2.5; this.y = A.y; this.z = 0;
      this.near = this.hold * 0.4;
      if (this.hold <= 0) return this.hit();
      return;
    }
    this.x += this.vx * dt; this.y += this.vy * dt;
    this.flyT += dt;
    const bx = other ? 2.5 : -2.5;
    this.z = Math.max(0, Math.sin(Math.min(1, this.flyT / this.flyMax) * Math.PI)) * 0.9;
    if (this.catches >= room.orbFrom && Math.hypot(this.x, this.y - orb) < 0.32 + R * 0.8) return this.hit();
    if (Math.hypot(this.x - bx, this.y - B.y) < B.r) {
      this.side = other; this.fly = false; this.vx = this.vy = this.z = 0;
      this.hold = room.hold;
      this.catches++;
      this.input[1 - other].drag = this.plat[1 - other].y;
      this.emit({ e: 'catch', n: this.catches });
      if (this.catches >= room.need) { this.done = true; this.emit({ e: 'clear' }); }
      return;
    }
    if (Math.abs(this.x) > 5 || Math.abs(this.y) > this.hy + 0.3 || this.flyT > 2.5) this.hit();
  }

  orbY() { return Math.sin(this.t * 1.15) * (this.hy - 1.4); }

  fling(player, dx, dy) {
    if (this.room?.kind !== 'res' || this.fly || this.freeze > 0 || this.done || player !== this.side) return;
    const l = Math.hypot(dx, dy);
    if (l < 0.01 || (this.side === 0 ? dx : -dx) < l * 0.25) return;
    this.vx = (dx / l) * this.room.speed;
    this.vy = (dy / l) * this.room.speed;
    this.fly = true;
    this.flyT = 0;
    this.flyMax = 5 / Math.abs(this.vx);
    this.emit({ e: 'throw' });
  }

  hit(decoy) {
    if (this.inv > 0) return false;
    this.mut++;
    const fx = this.x, fy = this.y;
    if (this.room.kind === 'res') {
      if (this.fly) this.side = 1 - this.side;
      this.fly = false;
      this.hold = this.room.hold + 1;
      const p = this.plat[this.side];
      p.r = 0.95;
      this.x = this.side ? 2.5 : -2.5; this.y = p.y; this.z = 0;
    } else {
      const back = [...this.trail].reverse().find(p =>
        Math.hypot(p[0] - fx, p[1] - fy) > 1.1 &&
        this.sleepers.every(s => Math.hypot(p[0] - s.x, p[1] - s.y) > 1.3)) || this.room.pos(this.room.start);
      [this.x, this.y] = back;
      this.trail = [[...back]];
      this.body = 1 - this.body;
    }
    this.vx = this.vy = 0;
    this.input[0].x = this.input[0].y = this.input[1].x = this.input[1].y = 0;
    this.freeze = this.room.kind === 'res' ? 1.4 : FREEZE;
    this.inv = 1.6;
    const over = this.mut >= MAX_MUT;
    if (over) this.done = true;
    this.emit({ e: over ? 'over' : 'hit', m: this.mut, b: this.body, x: fx, y: fy, decoy: !!decoy });
    return true;
  }

  snapshot() {
    const q = v => Math.round(v * 1000) / 1000;
    const s = {
      t: 's', T: q(this.t), x: q(this.x), y: q(this.y), z: q(this.z), vx: q(this.vx), vy: q(this.vy),
      m: this.mut, b: this.body, f: q(Math.max(0, this.freeze)), g: this.gateMask, n: q(this.near ?? 9), v: q(this.noise || 0),
    };
    if (this.room.kind === 'res') {
      s.r = { s: this.side, p: this.plat.map(p => [q(p.y), q(p.r)]), h: q(this.hold), c: this.catches, fl: this.fly, hy: q(this.hy) };
    } else {
      s.a = this.sleepers.map(o => [q(o.x), q(o.y), q(o.wake), o.awake > 0 ? 1 : 0]);
    }
    return s;
  }
}

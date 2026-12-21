// A lény teste: láncba fűzött törzs, lépkedő lábak, himbálózó lámpás és a torzulások.
const lerp = (a, b, k) => a + (b - a) * k;
const LEGS = [
  // törzsrész, előre, oldalra, lépéscsoport
  [0, 0.16, 1, 0], [0, 0.16, -1, 1], [1, 0.06, 1, 1], [1, 0.06, -1, 0], [2, -0.05, 1, 0], [2, -0.05, -1, 1],
];

export class Rig {
  constructor(x = 0, y = 0) {
    this.B = new Float32Array(32); this.A = new Float32Array(88); this.Z = new Float32Array(88); this.E = new Float32Array(32);
    this.reset(x, y);
  }

  reset(x, y, h = Math.PI / 2) {
    this.h = h;
    const c = Math.cos(h), s = Math.sin(h);
    this.t = this.t || 0;
    this.seg = [0, 0.27, 0.5, 0.74].map(k => [x - c * k, y - s * k]);
    this.feet = LEGS.map(() => ({ x, y, fx: x, fy: y, k: 1 }));
    this.lure = [x + c * 0.4, y + s * 0.4, 0.8];
    this.lv = [0, 0, 0];
    this.look = [0, 1];
    this.grow = this.grow || new Float32Array(8);
    this.turn = 0;
  }

  // aim: merre fordul; eye: merre néz, ha nem előre
  update(dt, x, y, z, vx, vy, mut, aim, eye = aim) {
    this.t += dt;
    const T = this.t, sp = Math.hypot(vx, vy);
    const lookTo = sp > 0.25 ? Math.atan2(vy, vx) : aim ? Math.atan2(aim[1], aim[0]) : this.h;
    let da = Math.atan2(Math.sin(lookTo - this.h), Math.cos(lookTo - this.h));
    da = Math.max(-5 * dt, Math.min(5 * dt, da * Math.min(1, dt * (sp > 0.25 ? 9 : 3))));
    this.h += da;
    for (let i = 0; i < 8; i++) this.grow[i] = lerp(this.grow[i], mut > i ? 1 : 0, Math.min(1, dt * 1.6));
    const g = this.grow;
    const c = Math.cos(this.h), s = Math.sin(this.h);
    const S = this.seg;
    if (Math.hypot(x - S[0][0], y - S[0][1]) > 1.6) { this.reset(x, y, this.h); }
    S[0][0] = x; S[0][1] = y;
    const gap = [0, 0.27, 0.23, 0.24];
    for (let i = 1; i < 4; i++) {
      // A törzs a fej mögött igyekszik maradni, így nem csuklik össze.
      const tx = S[i - 1][0] - c * gap[i], ty = S[i - 1][1] - s * gap[i];
      S[i][0] = lerp(S[i][0], tx, Math.min(1, dt * (i === 1 ? 7 : 4)));
      S[i][1] = lerp(S[i][1], ty, Math.min(1, dt * (i === 1 ? 7 : 4)));
      const dx = S[i][0] - S[i - 1][0], dy = S[i][1] - S[i - 1][1], D = Math.hypot(dx, dy) || 1;
      S[i][0] = S[i - 1][0] + (dx / D) * gap[i]; S[i][1] = S[i - 1][1] + (dy / D) * gap[i];
    }
    const br = 1 + 0.035 * Math.sin(T * 2.6);
    const bob = 0.012 * Math.sin(T * 11) * Math.min(1, sp);
    let nb = 0, nl = 0, ne = 0;
    const B = (a, b, e, r) => { this.B.set([a, b, e, r], nb++ * 4); };
    const L = (a, ra, b, rb) => { this.A.set([a[0], a[1], a[2], ra], nl * 4); this.Z.set([b[0], b[1], b[2], rb], nl++ * 4); };
    const E = (a, r) => { this.E.set([a[0], a[1], a[2], r], ne++ * 4); };
    // helyi (előre, oldalra, fel) → világ, az adott törzsrészhez
    const at = (i, f, w, u) => [S[i][0] + c * f - s * w, S[i][1] + s * f + c * w, z + u];

    B(S[0][0], S[0][1], z + 0.27 + bob, 0.205 * br);
    B(S[1][0], S[1][1], z + 0.25 - bob, (0.158 + 0.03 * g[2]) * br);
    B(S[2][0], S[2][1], z + 0.21, 0.138 * br);
    B(S[3][0], S[3][1], z + 0.15, 0.068 + 0.02 * g[4]);
    const wagT = 0.09 * Math.sin(T * 2.2 + sp * 2);
    L(at(3, 0, 0, 0.14), 0.062, at(3, -0.27, wagT, 0.09), 0.014);
    if (g[1] > 0.02) { const p = at(1, 0.02, 0.17, 0.33); B(p[0], p[1], p[2], 0.135 * g[1]); }            // púp
    if (g[5] > 0.02) { const p = at(0, -0.02, -0.19, 0.24); B(p[0], p[1], p[2], 0.14 * g[5]); }           // második fej

    // Lábak: a talp a földön marad, amíg a test túl messze nem ér.
    const stepping = [0, 0];
    this.feet.forEach((f, i) => { if (f.k < 1) stepping[LEGS[i][3]]++; });
    LEGS.forEach(([si, f, w, grp], i) => {
      const long = i === 0 ? 1 + 0.45 * g[3] : 1;                                                         // túlnőtt láb
      const ft = this.feet[i];
      const rest = at(si, f + Math.min(0.12, sp * 0.05), w * (0.37 - si * 0.03) * long, 0);
      if (z > 0.05) { ft.x = rest[0]; ft.y = rest[1]; ft.k = 1; }
      const off = Math.hypot(ft.x - rest[0], ft.y - rest[1]);
      if (ft.k >= 1 && off > 0.17 && (!stepping[1 - grp] || off > 0.32)) { ft.fx = ft.x; ft.fy = ft.y; ft.k = 0; stepping[grp]++; }
      if (ft.k < 1) {
        ft.k = Math.min(1, ft.k + dt * (7 + sp * 2.5));
        const e = ft.k * ft.k * (3 - 2 * ft.k);
        ft.x = lerp(ft.fx, rest[0] + vx * 0.05, e); ft.y = lerp(ft.fy, rest[1] + vy * 0.05, e);
      }
      const lift = Math.sin(Math.min(1, ft.k) * Math.PI) * 0.09;
      const th = i === 0 ? 0.018 * g[3] : 0;
      const hip = at(si, f * 0.6, w * 0.10, 0.22), foot = [ft.x, ft.y, z + 0.028 + lift];
      const elbow = [lerp(hip[0], foot[0], 0.55), lerp(hip[1], foot[1], 0.55), z + 0.29 * (1 + 0.25 * (long - 1)) + lift];
      L(hip, 0.05 + th, elbow, 0.031 + th); L(elbow, 0.031 + th, foot, 0.022 + th);
    });

    // Lámpás: rugós inga a fej előtt.
    const goal = at(0, 0.40, 0.05 * Math.sin(T * 1.3), 0.74 + 0.03 * Math.sin(T * 1.9));
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let k = 0; k < n; k++) for (let j = 0; j < 3; j++) {
      this.lv[j] += ((goal[j] - this.lure[j]) * 120 - this.lv[j] * 11) * h;
      this.lure[j] += this.lv[j] * h;
    }
    const root = at(0, 0.06, 0, 0.46), mid = at(0, 0.17, 0, 0.76);
    mid[0] = lerp(mid[0], this.lure[0], 0.25); mid[1] = lerp(mid[1], this.lure[1], 0.25);
    L(root, 0.034, mid, 0.019); L(mid, 0.019, this.lure, 0.012);

    // Hátgerinc-tüskék és elágazó farok.
    if (g[2] > 0.02) for (let i = 0; i < 3; i++) {
      const k = g[2] * (0.2 - i * 0.03);
      const a = i < 2 ? at(1, 0.1 - i * 0.16, 0, 0.42) : at(2, 0, 0, 0.32);
      L(a, 0.045, [a[0] - c * k * 0.7, a[1] - s * k * 0.7, a[2] + k], 0.004);
    }
    if (g[4] > 0.02) for (const w of [1, -1]) {
      const wag = 0.1 * Math.sin(T * 3 + w);
      L(at(3, 0, 0, 0.15), 0.055, at(3, -0.24 * g[4], w * 0.15 + wag, 0.12), 0.014);
    }

    // Szemek; pislog, és a mozgás felé néz.
    const bt = T % 4.3;
    this.blink = bt < 0.24 ? Math.sin(bt / 0.24 * Math.PI) : 0;
    this.look[0] = lerp(this.look[0], eye ? eye[0] : c, Math.min(1, dt * 6));
    this.look[1] = lerp(this.look[1], eye ? eye[1] : s, Math.min(1, dt * 6));
    E(at(0, 0.125, 0.115, 0.385 + bob), 0.076);
    E(at(0, 0.125, -0.115, 0.385 + bob), 0.076);
    if (g[0] > 0.02) E(at(0, 0.0, 0.03, 0.475 + bob), 0.062 * g[0]);
    if (g[1] > 0.02) E(at(1, 0.03, 0.21, 0.435), 0.058 * g[1]);
    if (g[5] > 0.02) { E(at(0, 0.05, -0.27, 0.32), 0.055 * g[5]); E(at(0, -0.05, -0.25, 0.36), 0.04 * g[5]); }
    if (g[6] > 0.02) E(at(2, 0, 0.02, 0.33), 0.07 * g[6]);
    this.nb = nb; this.nl = nl; this.ne = ne;
    const mx = (S[0][0] + S[2][0]) / 2, my = (S[0][1] + S[2][1]) / 2;
    this.bound = [lerp(mx, x, 0.4), lerp(my, y, 0.4), z + 0.38, 1.02];
  }
}

// Lebegő por a lámpás fényében, és szikrák az eseményeknél.
const MOTES = 70, SPARKS = 110;
const R = Math.random;

export class Dust {
  constructor() {
    this.data = new Float32Array((MOTES + SPARKS) * 8);
    this.n = 0;
    this.motes = Array.from({ length: MOTES }, () => ({ u: R(), v: R(), z: 0.1 + R() * 1.5, r: 0.005 + 0.010 * R() ** 3, p: R() * 6.28, s: 0.5 + R() }));
    this.sparks = [];
  }

  burst(x, y, z, col, n, v = 2, life = 0.9, size = 0.018) {
    for (let i = 0; i < n; i++) {
      if (this.sparks.length >= SPARKS) this.sparks.shift();
      const a = R() * 6.283, k = v * (0.25 + R());
      this.sparks.push({ x, y, z, vx: Math.cos(a) * k, vy: Math.sin(a) * k, vz: (R() - 0.1) * v * 0.8, col, t: 0, life: life * (0.5 + R()), r: size * (0.5 + R()) });
    }
  }

  // view: a kamera középpontja és mérete; lights: [x, y, erő, r, g, b]
  update(dt, time, view, lights) {
    const d = this.data, bw = view.width * 1.3, bh = bw / view.asp;
    let k = 0;
    const put = (x, y, z, r, c, a) => { d[k++] = x; d[k++] = y; d[k++] = z; d[k++] = r; d[k++] = c[0]; d[k++] = c[1]; d[k++] = c[2]; d[k++] = a; };
    const near = Math.min(1.6, Math.max(0.55, view.width / 3));
    for (const m of this.motes) {
      m.u += dt * m.s * 0.02 * Math.sin(time * 0.3 + m.p) / bw * 4;
      m.v += dt * m.s * 0.03 / bh * 2;
      // A világhoz rögzítve sodródik; a kép szélén a túloldalon jön vissza.
      const fx = m.u - view.cx / bw, fy = m.v - view.cy / bh;
      const x = view.cx + (fx - Math.floor(fx) - 0.5) * bw, y = view.cy + (fy - Math.floor(fy) - 0.5) * bh;
      let r = 0, g = 0, b = 0;
      for (const l of lights) { const q = l[2] / (0.12 + (x - l[0]) ** 2 + (y - l[1]) ** 2); r += l[3] * q; g += l[4] * q; b += l[5] * q; }
      const tw = 0.55 + 0.45 * Math.sin(time * m.s * 1.7 + m.p * 3);
      put(x, y, m.z, m.r * near, [Math.min(r, 3), Math.min(g, 3), Math.min(b, 3)], tw);
    }
    const drag = Math.exp(-dt * 2.4);
    this.sparks = this.sparks.filter(s => (s.t += dt) < s.life);
    for (const s of this.sparks) {
      s.vx *= drag; s.vy *= drag; s.vz = s.vz * drag - dt * 0.7;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z = Math.max(0.02, s.z + s.vz * dt);
      const q = 1 - s.t / s.life;
      put(s.x, s.y, s.z, s.r * (0.4 + 0.6 * q), s.col, q * q * 3);
    }
    this.n = k / 8;
    return this;
  }
}

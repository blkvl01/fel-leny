import * as S from './shaders.js';
import { hazardAt } from './world.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('webgl');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('webgl');
    gl.getExtension('OES_texture_float_linear');
    this.vao = gl.createVertexArray();
    this.dots = gl.createVertexArray();
    this.dotBuf = gl.createBuffer();
    gl.bindVertexArray(this.dots);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dotBuf);
    for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); }
    gl.bindVertexArray(this.vao);
    this.p = {};
    this.src = { height: S.FS_HEIGHT, tex: S.FS_TEX, field: S.FS_FIELD, vis: S.FS_VIS, main: S.FS_MAIN, down: S.FS_DOWN, up: S.FS_UP, out: S.FS_OUT, dot: S.FS_DOT };
    this.raw = Object.entries(this.src).map(([k, fs]) => [k, this.compile(fs, k === 'dot' ? S.VS_DOT : S.VS)]);
    this.par = gl.getExtension('KHR_parallel_shader_compile');
  }

  // Az árnyalók a háttérben fordulnak, közben a felület már használható.
  async load() {
    const gl = this.gl;
    if (this.par) while (!this.raw.every(([, p]) => gl.getProgramParameter(p, this.par.COMPLETION_STATUS_KHR))) await new Promise(r => setTimeout(r, 40));
    for (const [k, p] of this.raw) this.p[k] = this.reflect(p, k);
    this.hash = this.texture(512, 512, gl.R32F, gl.RED, gl.FLOAT, gl.NEAREST, gl.REPEAT, S.hashTable());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);   // a lebegőpontos textúra csak így teljes minden telefonon
    this.floor = this.stone(0);
    this.wall = this.stone(1);
    this.top = this.stone(2);
    gl.deleteTexture(this.hash);
    this.maze = gl.createTexture();
    this.mazeR = [0, 0, 1, 1];
    this.scale = 1;            // felbontásszorzó, a képkockaidőhöz igazodik
    this.slow = this.fast = 0;
    this.live = true;
    if (this.room) this.setRoom(this.room);
  }

  compile(fs, vs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    return p;
  }

  reflect(p, name) {
    const gl = this.gl;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(name + ': ' + gl.getProgramInfoLog(p) + gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join(' '));
    const u = {};
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const a = gl.getActiveUniform(p, i);
      u[a.name.replace('[0]', '')] = { loc: gl.getUniformLocation(p, a.name), type: a.type };
    }
    return { p, u };
  }

  // Egyenérték-beállítás a deklarált típus szerint; a nem használt nevek kimaradnak.
  set(prog, vals) {
    const gl = this.gl;
    let unit = 0;
    gl.useProgram(prog.p);
    for (const [k, v] of Object.entries(vals)) {
      const u = prog.u[k];
      if (!u) continue;
      if (u.type === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(u.loc, unit++); }
      else if (u.type === gl.INT) gl.uniform1i(u.loc, v);
      else if (u.type === gl.FLOAT) gl.uniform1f(u.loc, v);
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.loc, v);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.loc, v);
      else gl.uniform4fv(u.loc, v);
    }
  }

  texture(w, h, internal, format, type, filter, wrap, data = null) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }

  target(w, h) {
    const gl = this.gl;
    const tex = this.texture(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  }

  drop(t) { if (t) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fb); } }

  draw(prog, to, vals) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fb : null);
    gl.viewport(0, 0, to ? to.w : this.canvas.width, to ? to.h : this.canvas.height);
    this.set(prog, vals);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  stone(kind) {
    const gl = this.gl, n = 1024, out = [];
    const ht = this.target(n, n);
    gl.bindTexture(gl.TEXTURE_2D, ht.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    this.draw(this.p.height, ht, { uRes: [n, n], uKind: kind, uHa: this.hash });
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    const an = gl.getExtension('EXT_texture_filter_anisotropic');
    for (let i = 0; i < 2; i++) {
      const t = this.texture(n, n, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT);
      if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
      out.push(t);
    }
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, n, n);
    this.set(this.p.tex, { uRes: [n, n], uKind: kind, uHt: ht.tex, uHa: this.hash });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.drop(ht);
    gl.deleteFramebuffer(fb);
    for (const t of out) { gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); }
    return out;
  }

  setRoom(room) {
    this.room = room;
    if (!room.field || !this.live) return;
    const gl = this.gl, f = room.field;
    gl.deleteTexture(this.maze);
    const lin = gl.getExtension('OES_texture_float_linear');
    this.maze = lin
      ? this.texture(f.w, f.h, gl.R32F, gl.RED, gl.FLOAT, gl.LINEAR, gl.CLAMP_TO_EDGE, f.data)
      : this.texture(f.w, f.h, gl.R16F, gl.RED, gl.FLOAT, gl.LINEAR, gl.CLAMP_TO_EDGE, f.data);
    this.mazeR = [f.x0, f.y0, f.sx, f.sy];
  }

  resize() {
    const c = this.canvas;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(c.clientWidth * dpr)), h = Math.max(2, Math.round(c.clientHeight * dpr));
    const base = Math.min(1, Math.sqrt(1.15e6 / (w * h)));     // legfeljebb kb. 1,15 millió képpont
    const rw = Math.max(2, Math.round(w * base * this.scale)), rh = Math.max(2, Math.round(h * base * this.scale));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    if (this.rw === rw && this.rh === rh) return;
    this.rw = rw; this.rh = rh;
    this.drop(this.hdr); this.hdr = this.target(rw, rh);
    (this.mips || []).forEach(m => this.drop(m));
    this.mips = [];
    for (let i = 1; i <= 5; i++) this.mips.push(this.target(Math.max(2, rw >> i), Math.max(2, rh >> i)));
    (this.ups || []).forEach(m => this.drop(m));
    this.ups = this.mips.slice(0, 4).map(m => this.target(m.w, m.h));
  }

  // Lassú telefonon csökkenti, gyorson visszaemeli a felbontást.
  adapt(ms) {
    if (!this.live) return;
    if (ms > 24) { this.slow++; this.fast = 0; } else if (ms < 17.6) { this.fast++; this.slow = Math.max(0, this.slow - 1); }
    // Egyből a mért időhöz ugrik, így gyenge telefonon sem akadozik másodpercekig.
    if (this.slow > 10 && this.scale > 0.45) { this.scale = Math.max(0.45, this.scale * Math.max(0.7, Math.min(0.9, Math.sqrt(19 / ms)))); this.slow = 0; }
    if (this.fast > 600 && this.scale < 1) { this.scale = Math.min(1, this.scale * 1.08); this.fast = 0; }
  }

  // v: { cx, cy, width, tilt, blind, time, rig, look, pulse, hurt, fade, amb, gates, sleepers, islands, hazards, lamps, warm, lure, grain }
  render(v) {
    if (!this.live) return;
    this.resize();
    const gl = this.gl, { rw, rh } = this;
    const hx = v.width / 2, hy = hx * (rh / rw);
    const D = v.width * 1.75;
    const tilt = v.tilt ?? 0.3;
    const cam = [v.cx, v.cy - D * Math.sin(tilt), D * Math.cos(tilt)];
    const mx = hx * 1.22 + 0.6 + tilt * 0.6, my = hy * (1.1 + tilt) + 0.9;
    const R = [v.cx - mx, v.cy - my, mx * 2, my * 2];
    const voidMode = !!v.islands;

    const fw = Math.min(420, Math.round(rw * 0.62)), fh = Math.min(900, Math.round((fw * my) / mx));
    if (!this.field || this.field.w !== fw || this.field.h !== fh) {
      this.drop(this.field); this.drop(this.vis);
      this.field = this.target(fw, fh); this.vis = this.target(fw, fh);
    }

    const hz = new Float32Array(32);
    let nh = 0;
    for (const h of v.hazards || []) { hz.set(h, nh * 4); if (++nh === 8) break; }
    const rig = v.rig;
    const LP = new Float32Array(12), LC = new Float32Array(9);
    const li = (v.lure ?? 1) * (0.93 + 0.07 * v.pulse);
    LP.set([rig.lure[0], rig.lure[1], rig.lure[2], v.blind ? 3 : 9]);
    LC.set([2.3 * li, 1.12 * li, 0.42 * li]);
    const near = (list) => list.map(p => [Math.hypot(p[0] - v.cx, (p[1] - v.cy) * 0.8), p]).sort((a, b) => a[0] - b[0]);
    if (v.gates?.length && !v.blind) {
      const o = near(v.gates.filter(g => g[2] > 0.01));
      if (o.length) {
        const g = o[0][1], k = g[2] * (o[1] ? Math.min(1, (o[1][0] - o[0][0]) / 0.9) : 1);
        LP.set([g[0], g[1], 0.42, 6.5], 4); LC.set([0.22 * k, 1.55 * k, 0.85 * k], 3);
      }
    }
    if (v.lamps?.length && !v.blind) {
      const o = near(v.lamps), g = o[0][1], k = (o[1] ? Math.min(1, (o[1][0] - o[0][0]) / 1.2) : 1) * (0.94 + 0.06 * Math.sin(v.time * 7.3) * Math.sin(v.time * 3.1));
      LP.set([g[0], g[1], g[2] ?? 0.6, 7.5], 8); LC.set([(g[3] ?? 1.5) * k, (g[4] ?? 1.35) * k, (g[5] ?? 1.05) * k], 6);
    }

    const oc = new Float32Array(20);
    for (let i = 0; i < 3; i++) oc.set([rig.B[i * 4], rig.B[i * 4 + 1], rig.B[i * 4 + 3] * 0.95], i * 4);
    const sl = new Float32Array(8), sw = new Float32Array(8);
    (v.sleepers || []).forEach((s, i) => {
      sl.set([s.x, s.y, 0.58 * (1 + 0.03 * Math.sin(v.time * 1.4 + i)), 0], i * 4);
      sw.set([s.wake, s.awake, s.angle || 0, 0], i * 4);
      if (!v.blind) oc.set([s.x, s.y, 0.5, 0], 12 + i * 4);
    });
    const is = new Float32Array(12);
    (v.islands || []).forEach((p, i) => is.set(p, i * 4));
    const g = new Float32Array(12);
    (v.gates || []).forEach((p, i) => g.set([p[0], p[1], p[2], 0], i * 4));

    const F = { uR: R, uRes: [fw, fh], uVoid: voidMode ? 1 : 0, uTime: v.time };
    this.draw(this.p.field, this.field, { ...F, uMaze: this.maze, uMazeR: this.mazeR, uHz: hz, uNH: v.blind ? 0 : nh, uIs: is });
    this.draw(this.p.vis, this.vis, { ...F, uF: this.field.tex, uLP: LP, uOc: oc });
    this.draw(this.p.main, this.hdr, {
      uR: R, uF: this.field.tex, uV: this.vis.tex, uFa: this.floor[0], uFn: this.floor[1], uWa: this.wall[0], uWn: this.wall[1], uTa: this.top[0], uTn: this.top[1],
      uRes: [rw, rh], uCam: cam, uCamT: [v.cx, v.cy, 0], uHalf: [hx, hy], uTime: v.time % 1000, uDist: D,
      uLP: LP, uLC: LC, uVoid: voidMode ? 1 : 0, uBlind: v.blind ? 1 : 0, uDark: v.dark ?? 0, uSight: v.sight ?? 0.78, uFog: v.fog ?? 1, uHd: [Math.cos(rig.h), Math.sin(rig.h)], uH: voidMode ? 0 : 0.8, uAmb: v.amb ?? 1,
      uB: rig.B, uNB: rig.nb, uLa: rig.A, uLb: rig.Z, uNL: rig.nl, uE: rig.E, uNE: rig.ne, uBound: rig.bound,
      uLure: [...rig.lure, 0.062], uLook: [rig.look[0], rig.look[1], 0], uPulse: v.pulse, uBlink: rig.blink, uHurt: v.hurt || 0,
      uG: g, uNG: (v.gates || []).length, uSl: sl, uSw: sw, uNS: (v.sleepers || []).length, uHz: hz, uNH: nh,
      uWarm: v.warm || [0, 0, 0, 0],
    });

    if (v.dots?.n) {
      gl.bindVertexArray(this.dots);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dotBuf);
      gl.bufferData(gl.ARRAY_BUFFER, v.dots.data, gl.DYNAMIC_DRAW, 0, v.dots.n * 8);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr.fb);
      this.set(this.p.dot, { uCam: cam, uCamT: [v.cx, v.cy, 0], uHalf: [hx, hy], uRes: [rw, rh], uDist: D });
      gl.drawArrays(gl.POINTS, 0, v.dots.n);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(this.vao);
    }

    let src = this.hdr;
    this.mips.forEach((m, i) => { this.draw(this.p.down, m, { uS: src.tex, uPx: [1 / src.w, 1 / src.h], uTh: i ? 0 : 0.55 }); src = m; });
    for (let i = 3; i >= 0; i--) {
      this.draw(this.p.up, this.ups[i], { uS: src.tex, uT: this.mips[i].tex, uPx: [1 / src.w, 1 / src.h], uRes: [this.ups[i].w, this.ups[i].h] });
      src = this.ups[i];
    }
    this.draw(this.p.out, null, { uS: this.hdr.tex, uBl: src.tex, uRes: [this.canvas.width, this.canvas.height], uTime: v.time % 100, uFade: v.fade ?? 1, uGrain: v.grain ?? 1, uPx: [1 / rw, 1 / rh], uLid: v.grain ?? 1, uHurt: v.hurt || 0, uNear: v.near || 0 });
  }

  static hazards(room, t) {
    return room.hazards.map((h, i) => { const [x, y] = hazardAt(h, t); return [x, y, h.r * 1.12, h.type ? t * 0.9 + i : i]; });
  }
}

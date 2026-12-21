import { Renderer } from './render.js';
import { Rig } from './rig.js';
import { Dust } from './dust.js';
import { Sim, MAX_MUT } from './sim.js';
import { makeRoom, cycleOf, findSeed } from './world.js';
import { Link, newCode, cleanCode } from './net.js';
import { qr } from './qr.js';
import * as audio from './audio.js';
import * as inp from './input.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const pair = params.get('par');                      // két keret egy gépen
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let R, loaded;
const noGfx = e => { console.error(e); R = null; G.phase = 'fail'; show('fail'); };
try { R = new Renderer($('scene')); } catch (e) { console.error(e); }

const rig = new Rig(), dust = new Dust();
const AMBER = [2.4, 1.15, 0.4], RED = [2.6, 0.16, 0.1], GREEN = [0.3, 2.2, 1.1], STONE = [0.5, 0.5, 0.46];
const DOWN = -Math.PI / 2;                           // szemben a játékossal
const den = makeRoom(1, 7);                          // a kezdőképernyő: csupasz kőpadló a sötétben
den.field.data.fill(3); den.hazards = []; den.gates = []; den.lamps = [];
const denPos = () => [3.1, 3.4];
const G = {
  phase: 'home', me: 0, link: null, sim: null, room: null, d: 0, seed: 0,
  view: null, t: 0, x: 0, y: 0, z: 0, ready: [false, false], peerHidden: false,
  fade: 0, fadeTo: 1, hurt: 0, heart: 0, shake: 0, hy: [4.5, 4.5], ang: [], drag: 0, zoom: 0, zoomTo: 0,
};

// ---------- képernyők ----------
const screens = ['home', 'lobby', 'brief', 'over', 'fail'];
function show(name) {
  for (const s of screens) $(s).hidden = s !== name;
  $('hud').hidden = !(G.phase === 'play' || G.phase === 'clear');
  $('mute').hidden = name === 'fail';
  $('back').hidden = name !== 'lobby' && name !== 'over';
}

let noteTimer;
function note(title, text, ms) {
  clearTimeout(noteTimer);
  $('note').hidden = false;
  $('noteTitle').textContent = title;
  $('noteText').textContent = text || '';
  if (ms) noteTimer = setTimeout(() => { $('note').hidden = true; }, ms);
}
const unnote = () => { clearTimeout(noteTimer); $('note').hidden = true; };

function cut(fn) {                                    // sötétítés, váltás, kivilágosodás
  G.fadeTo = 0;
  setTimeout(() => { fn(); G.fadeTo = 1; }, 380);
}

const best = () => +(localStorage.getItem('fel-leny-best') || 0);

function goHome() {
  G.link?.close(); G.link = null; G.sim = null; G.phase = 'home'; G.mut = 0;
  history.replaceState(null, '', location.pathname + location.search);
  $('homeError').textContent = '';
  setBusy(false);
  setRoom(den); [G.x, G.y] = denPos(); rig.reset(G.x, G.y, DOWN);
  unnote(); show('home');
}

function setRoom(room) { G.room = room; R?.setRoom(room); G.ang = []; }

// ---------- kapcsolat ----------
function handlers() {
  return {
    ready() {},
    open() {
      unnote();
      G.link.send({ t: 'hy', v: viewHy() });
      clearTimeout(G.linkT);
      if (G.sim && G.phase !== 'over') { brief(G.d, G.seed); return; }
      if (G.phase === 'home' || G.phase === 'lobby') { G.phase = 'link'; show(null); audio.sfx.link(); buzz(30); }
      // Egymás mellé tett telefonokon egy pillanatra egész a lény.
      if (G.me === 0) G.linkT = setTimeout(() => G.link?.up && newRun(), 2200);
    },
    msg: onMsg,
    lost() {
      if (G.phase === 'over') return;
      G.lost = true;
      note('Megszakadt a kapcsolat', G.me === 0 ? `Kód: ${G.code}` : 'Újra próbálom');
    },
    error(kind) {
      if (kind === 'taken') { G.link.close(); openRoom(); return; }
      const text = {
        noroom: 'Nincs ilyen szoba.',
        broker: 'Nincs internet.',
        blocked: 'Nem látjátok egymást. Lépjetek ugyanarra a Wi-Fire, vagy egyikőtök osszon meg netet.',
      }[kind];
      if (G.me === 0) { $('lobbyState').textContent = text; return; }
      if (G.sim || G.phase !== 'home') return;
      G.link.close(); G.link = null; setBusy(false);
      $('homeError').textContent = text;
    },
  };
}

function openRoom() {
  G.me = 0;
  G.code = pair || newCode();
  G.link = new Link(handlers());
  if (pair) G.link.local(pair, true); else G.link.host(G.code);
  G.phase = 'lobby';
  const url = `${location.origin}${location.pathname}#${G.code}`;
  $('code').textContent = G.code;
  $('lobbyState').textContent = '';
  G.url = url;
  drawQr(url);
  show('lobby');
}

function joinRoom(code) {
  G.me = 1; G.code = code;
  setBusy(true);
  G.link = new Link(handlers());
  if (pair) G.link.local(pair, false); else G.link.join(code);
}

function setBusy(b) {
  $('open').disabled = $('codeIn').readOnly = b;
  $('joinForm').classList.toggle('busy', b);
}

function drawQr(url) {
  const m = qr(url), n = m.length;
  let d = '';
  m.forEach((row, y) => row.forEach((v, x) => { if (v) d += `M${x} ${y}h1v1h-1z`; }));
  $('qr').innerHTML = `<svg viewBox="-3 -3 ${n + 6} ${n + 6}" shape-rendering="crispEdges" role="img" aria-label="QR-kód a belépéshez"><path fill="#060d0f" d="${d}"/></svg>`;
}

const viewHy = () => 2.5 * (innerHeight / innerWidth);

// ---------- menet ----------
function newRun() {
  G.sim = new Sim(onSimEvent);
  G.sim.body = 1;
  const d = +(params.get('szoba') || 1);
  brief(d, findSeed(d));
}

function brief(d, seed) {                             // csak a házigazda hívja
  G.sim.load(d, seed);
  G.ready = [false, false];
  const m = { t: 'brief', d, seed, m: G.sim.mut, b: G.sim.body };
  G.link.send(m);
  onMsg(m);
}

function onMsg(m) {
  switch (m.t) {
    case 'hy': G.hy[1 - G.me] = m.v; break;
    case 'hide':
      G.peerHidden = m.v;
      if (m.v) note('Szünet'); else if (!G.lost) unnote();
      break;
    case 'brief': cut(() => enterBrief(m)); G.lost = false; break;
    case 'lit': litPeer(true); break;
    case 'ready': litPeer(true); G.ready[1] = true; G.hy[1] = m.hy; G.sim.input[1].mic = m.mic; tryGo(); break;
    case 'go': enterPlay(m); break;
    case 'i': if (G.sim) { const i = G.sim.input[1]; i.x = m.x; i.y = m.y; i.noise = m.n; if (m.g !== undefined) i.drag = m.g; } break;
    case 'fling': G.sim?.fling(1, m.x, m.y); break;
    case 's': if (!G.snapT || m.T >= G.snapT - 0.5 || m.T < 1) { G.snapT = m.T; apply(m); } break;
    case 'ev': onEvent(m); break;
    case 'again': if (G.sim) newRun(); break;
  }
}

// Eligazítás: két szó. Egy mondat csak ott jár mellé, ahol a kép nem mondja el a szabályt.
function copy(kind, moving, c, d) {
  if (kind === 'res') return ['Egymás mellé', ''];
  const line = kind === 'alvo' ? 'Suttogjatok. Hall titeket.'
    : d === 1 ? (moving ? 'Döntsd a telefont, vagy húzd az ujjad.' : 'Mondd, merre. A kijelződet ne mutasd.')
      : c === 1 ? (moving ? 'Te érzed, melyik kapu igazi.' : 'Csak egy kapu igazi.') : '';
  return [moving ? 'Te mozogsz' : 'Te látsz', line];
}

function enterBrief(m) {
  G.phase = 'brief';
  G.d = m.d; G.seed = m.seed; G.mut = m.m; G.bodyP = m.b;
  setRoom(makeRoom(m.d, m.seed));
  G.view = null; G.zoom = G.zoomTo = 0; G.snapT = 0; G.t = 0; G.near = 9; G.drag = 0; G.hurt = 0;
  const res = G.room.kind === 'res';
  const [x, y] = res ? [-2.5, 0] : G.room.pos(G.room.start);
  G.x = x; G.y = y; G.z = 0;
  rig.reset(x, y, DOWN);
  const [title, line] = copy(G.room.kind, G.bodyP === G.me, cycleOf(m.d), m.d);
  $('briefTitle').textContent = title;
  $('briefText').textContent = line;
  $('pairArt').hidden = !res;
  $('pairArt').dataset.side = G.me ? 'right' : 'left';
  $('ready').disabled = false;
  $('ready').classList.remove('lit-on');
  litPeer(false);
  $('pips').replaceChildren(...Array.from({ length: res ? G.room.need : 0 }, () => document.createElement('i')));
  unnote();
  show('brief');
  if (params.has('auto')) setTimeout(() => $('ready').click(), 300);
}

function litPeer(on) {
  $('peer').classList.toggle('lit-on', on);
  $('peer').ariaLabel = on ? 'A társad kész' : 'A társad még nincs kész';
}

async function onReady() {
  audio.start(); audio.sfx.tap();
  $('ready').disabled = true;
  $('ready').classList.add('lit-on');
  buzz(15);
  wake();
  const t = inp.askTilt();
  fullscreen();
  if (G.room.kind === 'alvo' && !params.has('auto')) await inp.askMic();
  await t;
  await loaded;
  if (G.me === 0) { G.ready[0] = true; G.hy[0] = viewHy(); G.sim.input[0].mic = inp.mic.on; G.link.send({ t: 'lit' }); tryGo(); }
  else G.link.send({ t: 'ready', hy: viewHy(), mic: inp.mic.on });
}

function tryGo() {
  if (!G.ready[0] || !G.ready[1] || G.phase !== 'brief') return;
  G.sim.hy = Math.max(2.6, Math.min(5.6, G.hy[0], G.hy[1]));
  const m = { t: 'go', b: G.sim.body };
  G.link.send(m);
  onMsg(m);
}

function enterPlay(m) {
  G.bodyP = m.b;
  // Nincs vágás: a kamera a lénytől emelkedik fel a pálya fölé.
  G.phase = 'play'; G.zoomTo = 1; show(null); hud();
  inp.calibrate();
}

function onSimEvent(ev) {
  const m = { t: 'ev', ...ev };
  G.link.send(m);
  onMsg(m);
}

function buzz(p) { try { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(p); } catch { /* nem támogatott */ } }

function onEvent(m) {
  const moving = G.bodyP === G.me;
  switch (m.e) {
    case 'bump': {
      audio.sfx.bump(m.v); if (moving) buzz(18);
      const a = Math.atan2(G.view?.vy || 0, G.view?.vx || 0);
      dust.burst(G.x + Math.cos(a) * 0.3, G.y + Math.sin(a) * 0.3, 0.3, STONE, 10, 0.9 * m.v + 0.4, 0.7);
      break;
    }
    case 'throw': audio.sfx.throw(); dust.burst(G.x, G.y, 0.1, STONE, 14, 1.6, 0.6); break;
    case 'catch': audio.sfx.catch(m.n); buzz(15); G.shake = 0.25; dust.burst(G.x, G.y, 0.15, AMBER, 22, 2.2, 0.8); break;
    case 'wake': audio.sfx.wake(); buzz([40, 60, 120]); G.shake = 0.5; break;
    case 'hit': {
      audio.sfx.hit(); buzz([90, 40, 160]);
      G.hurt = 1; G.shake = 1; G.mut = m.m;
      dust.burst(m.x, m.y, 0.4, RED, 40, 3.2, 1);
      if (G.room.kind === 'res') break;
      G.fadeTo = 0;
      setTimeout(() => {
        G.bodyP = m.b; G.fadeTo = 1; hud(); inp.calibrate(); audio.sfx.swap();
        note(G.bodyP === G.me ? 'Most te mozogsz' : 'Most te látsz', m.decoy ? 'Álkapu volt.' : '', 1700);
      }, 650);
      break;
    }
    case 'clear':
      audio.sfx.clear(); G.phase = 'clear'; G.clearT = 0;
      // A vak is meglátja a pályát, a kamera pedig visszaereszkedik a lényhez.
      G.zoomTo = 0.25; buzz([30, 60, 30]);
      dust.burst(G.x, G.y, 0.3, G.room.kind === 'res' ? AMBER : GREEN, 60, 2.6, 1.6);
      if (G.room.kind === 'res') G.mut = Math.max(0, G.mut - 1);
      if (G.me === 0) {
        if (G.room.kind === 'res') G.sim.mut = Math.max(0, G.sim.mut - 1);
        setTimeout(() => G.sim && brief(G.d + 1, findSeed(G.d + 1)), 2100);
      }
      break;
    case 'over':
      audio.sfx.hit(); buzz([200, 80, 300]); G.hurt = 1; G.mut = m.m;
      setTimeout(() => cut(() => {
        const done = G.d - 1, top = Math.max(done, best());
        localStorage.setItem('fel-leny-best', top);
        G.phase = 'over';
        setRoom(den);
        const p = denPos();
        G.x = p[0]; G.y = p[1]; rig.reset(...p, DOWN);
        $('overTitle').textContent = `${done} szoba`;
        $('overText').textContent = top > done ? `Legjobb: ${top}` : '';
        unnote(); show('over');
      }), 900);
      break;
  }
  hud();
}

function hud() {
  if (!G.room) return;
  const L = $('lives');
  if (!L.children.length) L.append(...Array.from({ length: MAX_MUT }, () => document.createElement('i')));
  [...L.children].forEach((e, i) => e.classList.toggle('shut', i >= MAX_MUT - (G.mut || 0)));
  L.ariaLabel = `${MAX_MUT - (G.mut || 0)} élet`;
  const on = G.phase === 'play';
  $('noise').hidden = !on || G.room.kind !== 'alvo';
  $('pips').hidden = !on || G.room.kind !== 'res';
  $('hint').hidden = true;
}

// Állapot átvétele: a házigazdán közvetlenül, a vendégen hálózatról.
function apply(s) {
  G.view = s;
  G.mut = s.m;
  if (Math.abs(s.T - G.t) > 0.25) G.t = s.T; else G.t += (s.T - G.t) * 0.15;
  G.age = 0;
}

// ---------- képkocka ----------
let last = performance.now(), acc = 0, sendT = 0, stepD = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const ms = now - last;
  last = now;
  const dt = Math.max(0, Math.min(0.05, ms / 1000));
  R?.adapt(ms);
  tick(dt, now / 1000);
}

function tick(dt, now) {
  G.fade += (G.fadeTo - G.fade) * Math.min(1, dt * (G.fadeTo ? 4 : 12));
  G.hurt *= Math.exp(-dt * 2.2);
  G.shake *= Math.exp(-dt * 6);
  const playing = G.phase === 'play';
  const res = G.room?.kind === 'res';

  if (playing) {
    readInput(dt, res);
    if (G.me === 0 && !G.peerHidden && !G.lost) {
      acc = Math.min(0.1, acc + dt);
      while (acc >= 1 / 120) { G.sim.step(1 / 120); acc -= 1 / 120; }
      const s = G.sim.snapshot();
      s.mc = G.sim.input[0].mic || G.sim.input[1].mic;
      apply(s);
      G.t = s.T;
      sendT += dt;
      if (sendT > 1 / 32) { sendT = 0; G.link.sendFast(s); }
    } else if (G.me === 1 && !G.lost) G.t += dt;
  }

  const v = G.view;
  if (v && (playing || G.phase === 'clear')) {
    G.age += dt;
    const k = G.me === 0 ? 1 : 1 - Math.exp(-dt * 20);
    const a = Math.min(0.12, G.age);
    const tx = v.x + v.vx * a * (G.me ? 1 : 0), ty = v.y + v.vy * a * (G.me ? 1 : 0);
    if (Math.hypot(tx - G.x, ty - G.y) > 2.2) { G.x = tx; G.y = ty; } else { G.x += (tx - G.x) * k; G.y += (ty - G.y) * k; }
    G.z += (v.z - G.z) * k;
    G.near = v.n;
    G.micAny = v.mc;
  }

  // Szívverés: a veszély közelségét mutatja.
  const danger = playing ? Math.max(0, Math.min(1, 1 - (G.near ?? 9) / 1.6)) : 0;
  G.danger = (G.danger || 0) + (danger - (G.danger || 0)) * Math.min(1, dt * 6);
  const rate = 0.95 + 2.1 * G.danger;
  const was = G.heart;
  G.heart = G.phase === 'link' ? Date.now() / 1050 % 1 : (G.heart + dt * rate) % 1;
  if (G.heart < was && playing) audio.sfx.heart(G.bodyP === G.me || res ? 0.35 + 0.65 * G.danger : 0.12 + 0.3 * G.danger);
  const pulse = Math.exp(-G.heart * 7) + 0.7 * Math.exp(-Math.abs(G.heart - 0.2) * 16);

  G.zoom += (G.zoomTo - G.zoom) * (1 - Math.exp(-dt * (G.zoomTo > G.zoom ? 2.6 : 1.8)));
  draw(dt, now, Math.min(1, pulse), res);
}

function readInput(dt, res) {
  const [sx, sy] = inp.stick(), [kx, ky] = inp.arrows();
  const noise = G.room.kind === 'alvo' ? inp.readMic(dt) : 0;
  let x = inp.tilt.x + sx + kx, y = inp.tilt.y + sy + ky;
  if (res) {
    x = y = 0;
    const p = G.view?.r;
    if (p) {
      const holder = p.s === G.me && !p.fl;
      if (holder) G.drag = p.p[G.me][0];
      else if (inp.pointer.down) G.drag = (0.5 - inp.pointer.y / innerHeight) * 2 * viewHy();
      G.drag = Math.max(-5, Math.min(5, G.drag + ky * dt * 5));
    }
  }
  const l = Math.hypot(x, y);
  if (l > 1) { x /= l; y /= l; }
  const live = G.bodyP === G.me;
  if (G.me === 0) Object.assign(G.sim.input[0], { x: live ? x : 0, y: live ? y : 0, noise, drag: G.drag });
  else {
    G.inT = (G.inT || 0) + dt;
    if (G.inT > 1 / 40) {
      G.inT = 0;
      const q = n => Math.round(n * 1000) / 1000;
      G.link.sendFast({ t: 'i', x: live ? q(x) : 0, y: live ? q(y) : 0, n: q(noise), g: res ? q(G.drag) : undefined });
    }
  }
}

function fling(dx, dy) {
  if (G.phase !== 'play' || G.room.kind !== 'res') return;
  if (G.me === 0) G.sim.fling(0, dx, dy); else G.link.send({ t: 'fling', x: dx, y: dy });
}

function draw(dt, now, pulse, res) {
  if (!R || !G.room) return;
  const asp = innerWidth / innerHeight;
  const room = G.room, v = G.view;
  const inGame = G.phase === 'play' || G.phase === 'clear';
  const close = !inGame;
  const half = asp < 1 && (G.phase === 'home' || G.phase === 'lobby' || G.phase === 'link');
  let aim = null, eye;
  if (half) {
    rig.t = Date.now() / 1000 % 1000;               // a két fél együtt lélegzik és pislog
    // Pontosan szembefordul, hogy a két telefonon a két fele összeérjen; a szeme az ujjat követi.
    const p = inp.pointer, side = G.me ? -1 : 1;
    aim = [0, -1];
    eye = p.x || p.y ? norm((p.x / innerWidth - (G.me ? 0 : 1)) * 1.1, (0.36 - p.y / innerHeight) * 1.6, now) : [-side * 0.45 * (0.5 + 0.5 * Math.sin(now * 0.5)), -0.5];
    if (G.phase === 'link') eye = [0, -0.4];
  } else if (close) {
    const p = inp.pointer, ax = (p.x / innerWidth - 0.5) * 2, ay = (0.36 - p.y / innerHeight) * 2;
    aim = p.x || p.y ? norm(ax, ay, now) : norm(Math.sin(now * 0.4) * 0.8, -0.8 + 0.5 * Math.sin(now * 0.23), now);
  } else if (Math.hypot(v?.vx || 0, v?.vy || 0) < 0.2) aim = [Math.cos(rig.h), Math.sin(rig.h)];
  rig.update(dt, G.x, G.y, G.z, inGame ? v?.vx || 0 : 0, inGame ? v?.vy || 0 : 0, G.mut || 0, aim, eye);

  // Lépések hangja
  const sp = Math.hypot(v?.vx || 0, v?.vy || 0);
  if (G.phase === 'play' && !res && sp > 0.4) { stepD += sp * dt; if (stepD > 0.3) { stepD = 0; audio.sfx.step(Math.min(1, sp / 2.6) * 0.8); } }

  const sh = calm.matches ? 0 : G.shake * 0.12;
  const jx = sh * Math.sin(now * 71), jy = sh * Math.sin(now * 83 + 1);
  const o = { time: now, rig, pulse, hurt: G.hurt, near: G.danger * (0.25 + 0.5 * pulse), fade: G.fade, lure: 1, grain: calm.matches ? 0 : 1 };
  let breath = 0;

  // Közelkép: ezzel nyit minden szoba, és innen emelkedik fel a kamera.
  const C = {};
  if (half) {
    C.width = 0.98; C.tilt = 0.98; C.cx = G.x + (G.me ? 1 : -1) * C.width / 2; C.cy = G.y - 0.22; C.amb = 0.42; C.lure = 0.6;
  } else {
    C.width = asp > 1 ? 2.6 * asp : Math.max(2.1, 3.6 * asp);
    C.tilt = 0.72; C.amb = 0.6; C.lure = 0.7;
    C.cx = G.x - (asp > 1 ? C.width * 0.17 : 0); C.cy = G.y - (asp > 1 ? 0.1 : C.width / asp * 0.17);
  }
  const P = { dark: 0 }, bare = room === den;
  if (res) {
    const r = v?.r;
    P.width = 5; P.cx = G.me ? 2.5 : -2.5; P.cy = 0; P.tilt = 0.4; P.amb = 1.1; P.lure = 0.9;
    const pl = r ? r.p : [[0, 0.95], [0, 0.95]];
    G.py = r && G.py ? G.py : [0, 0];
    pl.forEach((p, i) => { G.py[i] += (p[0] - G.py[i]) * (G.me === 0 ? 1 : Math.min(1, dt * 22)); });
    const crack = r && !r.fl ? Math.max(0, 1 - r.h / 2.2) : 0;
    const jit = i => (r && r.s === i && !r.fl && !calm.matches ? crack * 0.04 * Math.sin(now * 60) : 0);
    if (crack && Math.random() < crack * dt * 40) dust.burst(G.x + (Math.random() - 0.5) * 1.4, G.y - 0.7, 0, STONE, 1, 0.5, 1.2);
    o.islands = [[-2.5 + jit(0), G.py[0], pl[0][1], 0], [2.5 + jit(1), G.py[1], pl[1][1], 2], [0, 0, 0, 0]];
    const to = r ? (r.fl ? 1 - r.s : r.s) : 0;
    o.lamps = [[to ? 2.5 : -2.5, G.py[to] + 0.8, 1.3, 1.1, 1.05, 0.85]];
    if (r) {
      if (r.c >= room.orbFrom) o.hazards = [[0, Math.sin(G.t * 1.15) * ((r.hy || 4.5) - 1.4), 0.36, now]];
      if (G.phase === 'play') {
        [...$('pips').children].forEach((e, i) => e.classList.toggle('got', i < r.c));
        // Az első két elkapásig a mozdulatot mutatja, szöveg nélkül.
        const g = G.d > 3 || r.c > 1 ? '' : r.s === G.me && !r.fl ? (G.me ? 'balra' : 'jobbra') : 'huz';
        $('hint').hidden = !g;
        if (g && $('hint').dataset.g !== g) $('hint').dataset.g = g;
      }
    }
  } else {
    const mover = G.bodyP === G.me && G.phase !== 'over' && !half, blind = mover && G.phase !== 'clear';
    o.blind = blind;
    if (mover) {
      P.width = Math.max(3.3, 4.6 * asp); P.cx = G.x; P.cy = G.y; P.tilt = 0.32; P.dark = 1; P.amb = 0.16; P.lure = 0.8;
      const g = room.gates[0], dx = g.x - G.x, dy = g.y - G.y, l = Math.hypot(dx, dy) || 1;
      if (blind) o.warm = [dx / l, dy / l, 0, G.phase === 'play' ? G.zoom : 0];
    } else {
      P.width = Math.max(room.w + 0.7, 8.5 * asp);
      const hh = P.width / 2 / asp;
      const low = (room.kind === 'alvo' ? 0.08 : 0.04) * 2 * hh + 0.4;       // ennyit takar az alsó sáv
      const loY = hh - low, hiY = room.h - hh + 0.07 * 2 * hh + 0.4;
      const cy = loY > hiY ? (loY + hiY) / 2 : Math.max(loY, Math.min(hiY, G.y));
      G.cy = G.cyRoom === room ? G.cy + (cy - G.cy) * Math.min(1, dt * 4) : cy;
      G.cyRoom = room;
      P.cx = room.w / 2; P.cy = G.cy; P.tilt = 0.2; P.amb = 1; P.lure = 1;
    }
    if (G.phase !== 'over' && !half) {
      o.hazards = Renderer.hazards(room, G.t);
      o.gates = room.gates.map((g, i) => [g.x, g.y, v && v.g & (1 << i) ? 0 : 1]);
      for (const g of blind ? [] : o.gates) if (g[2] && Math.random() < dt * 7) dust.burst(g[0] + (Math.random() - 0.5) * 0.7, g[1] + (Math.random() - 0.5) * 0.7, 0.05, GREEN, 1, 0.35, 1.8, 0.014);
    }
    o.lamps = room.lamps.map(p => [p[0], p[1], 0.62]);
    if (v?.a && inGame) {
      o.sleepers = v.a.map((a, i) => {
        const to = a[3] || a[2] > 0.4 ? Math.atan2(G.y - a[1], G.x - a[0]) : -0.6;
        const cur = G.ang[i] ?? to;
        G.ang[i] = cur + Math.atan2(Math.sin(to - cur), Math.cos(to - cur)) * Math.min(1, dt * 3);
        const s = { x: a[0], y: a[1], wake: a[2], awake: a[3], angle: G.ang[i] };
        const D = Math.hypot(a[0] - G.x, a[1] - G.y);
        breath = Math.max(breath, (0.5 + 0.5 * Math.sin(now * (a[3] ? 7 : 1.4) + i)) * Math.max(0, 1 - D / 6) * (a[3] ? 0.5 : 0.16));
        return s;
      });
      $('noiseBar').style.transform = `scaleX(${Math.max(0.01, Math.min(1, v.v || 0)).toFixed(3)})`;
      $('noise').classList.toggle('loud', (v.v || 0) > 0.3);
    }
  }
  const k = inGame ? G.zoom * G.zoom * (3 - 2 * G.zoom) : 0, mix = (a, b) => a + (b - a) * k;
  o.width = C.width * (P.width / C.width) ** k;                 // egyenletesnek látszó távolodás
  const pan = (o.width - C.width) / (P.width - C.width || 1);   // a lény végig a képen marad
  o.cx = C.cx + (P.cx - C.cx) * pan + jx; o.cy = C.cy + (P.cy - C.cy) * pan + jy;
  o.sight = bare ? 0.5 : 0.78; o.fog = bare ? 0.12 : mix(0.2, 1); o.tilt = mix(C.tilt, P.tilt); o.amb = mix(C.amb, P.amb); o.lure = mix(C.lure, P.lure); o.dark = bare ? 0.88 : mix(0, P.dark);
  if (G.phase === 'clear') { G.clearT += dt; o.fade = G.fade * Math.max(0, 1 - Math.max(0, G.clearT - 1.6) / 0.5); }

  const lights = [[rig.lure[0], rig.lure[1], 0.10, 1.6, 0.8, 0.3]];
  if (!o.blind) {
    for (const p of o.lamps || []) lights.push([p[0], p[1], 0.05, 0.9, 0.9, 0.75]);
    for (const p of o.gates || []) if (p[2]) lights.push([p[0], p[1], 0.05, 0.1, 1.2, 0.6]);
  }
  o.dots = dust.update(dt, now, { cx: o.cx, cy: o.cy, width: o.width, asp }, lights);
  audio.ambience(inGame ? (room.kind === 'alvo' ? 0.35 : 1) : 0.6, breath);
  R.render(o);
}

const norm = (x, y) => { const l = Math.hypot(x, y); return l > 1 ? [x / l, y / l] : l < 0.05 ? [0, -0.05] : [x, y]; };

function fullscreen() {
  if (pair || !matchMedia('(pointer: coarse)').matches || document.fullscreenElement) return;
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('portrait')).catch(() => {});
}

async function wake() {
  try { G.lock = await navigator.wakeLock?.request('screen'); } catch { /* nem támogatott */ }
}

// ---------- indulás ----------
document.addEventListener('visibilitychange', () => {
  G.link?.send({ t: 'hide', v: document.hidden });
  if (!document.hidden && G.phase !== 'home') wake();
  last = performance.now();
});
addEventListener('pagehide', () => G.link?.close());
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
$('open').onclick = () => { audio.start(); audio.sfx.tap(); openRoom(); };
$('joinForm').onsubmit = e => {
  e.preventDefault();
  const c = cleanCode($('codeIn').value);
  if (G.link || c.length !== 5) return;
  audio.start();
  $('homeError').textContent = '';
  $('codeIn').blur();
  joinRoom(c);
};
$('codeIn').oninput = () => { if (cleanCode($('codeIn').value).length === 5) $('joinForm').requestSubmit(); };
$('share').onclick = () => {
  if (navigator.share) navigator.share({ title: 'Fél lény', url: G.url }).catch(() => {});
  else navigator.clipboard?.writeText(G.url).then(() => note('Kimásolva', '', 900)).catch(() => {});
};
$('ready').onclick = onReady;
$('back').onclick = goHome;
$('again').onclick = () => { audio.sfx.tap(); if (G.me === 0) newRun(); else G.link.send({ t: 'again' }); };
$('mute').onclick = () => {
  audio.setMuted(!audio.isMuted());
  $('mute').ariaPressed = String(!audio.isMuted());
};
inp.bindPointer($('scene'), fling);
inp.bindKeys(() => fling(G.me ? -1 : 1, 0), pair ? new BroadcastChannel('fel-leny-keys-' + pair) : null);

if (!R) { G.phase = 'fail'; show('fail'); } else {
  G.fadeTo = 0;
  loaded = R.load().then(() => { G.fadeTo = 1; }, noGfx);
  goHomeKeepHash();
  requestAnimationFrame(frame);
}

function goHomeKeepHash() {
  const code = cleanCode(location.hash);
  setRoom(den);
  const p = denPos();
  G.x = p[0]; G.y = p[1]; rig.reset(...p, DOWN);
  show('home');
  if (pair) { if (params.has('host')) openRoom(); else joinRoom(pair); return; }
  if (code.length === 5) { $('codeIn').value = code; joinRoom(code); }
}

if (params.has('teszt')) window.__game = { onMsg, G, R, rig, inp, tick, audio };

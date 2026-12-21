import { Renderer } from './render.js';
import { Rig } from './rig.js';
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

const rig = new Rig();
const den = makeRoom(1, 7);                          // a kezdőképernyő barlangja
// Olyan cella, amely alatt nincs fal: ott a lény szabadon látszik.
const denCell = [...Array(den.cols * den.rows).keys()].find(i => i >= den.cols && den.links(i).includes(i - den.cols) && !den.links(i).includes(i + den.cols));
const denPos = () => { const p = den.pos(denCell ?? den.start); return [p[0], p[1] - 0.45]; };
const G = {
  phase: 'home', me: 0, link: null, sim: null, room: null, d: 0, seed: 0,
  view: null, t: 0, x: 0, y: 0, z: 0, ready: [false, false], peerHidden: false,
  fade: 0, fadeTo: 1, hurt: 0, heart: 0, shake: 0, hy: [4.5, 4.5], ang: [], flash: [], drag: 0,
};

// ---------- képernyők ----------
const screens = ['home', 'lobby', 'brief', 'over', 'fail'];
function show(name) {
  for (const s of screens) $(s).hidden = s !== name;
  $('hud').hidden = !(G.phase === 'play' || G.phase === 'clear');
  $('mute').hidden = name === 'fail';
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
  setRoom(den); [G.x, G.y] = denPos(); rig.reset(G.x, G.y);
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
      if (G.me === 0) { if (G.sim && G.phase !== 'over') brief(G.d, G.seed); else newRun(); }
    },
    msg: onMsg,
    lost() {
      if (G.phase === 'over') return;
      G.lost = true;
      note('Megszakadt a kapcsolat', G.me === 0 ? `A társad a ${G.code} kóddal vissza tud jönni.` : 'Újra próbálom.');
    },
    error(kind) {
      if (kind === 'taken') { G.link.close(); openRoom(); return; }
      const text = {
        noroom: 'Nincs ilyen szoba. Nézd meg a kódot a társad kijelzőjén.',
        broker: 'Nem érem el a közvetítőt. Nézd meg, van-e internet.',
        blocked: 'A két telefon nem látja egymást. Lépjetek ugyanarra a Wi-Fire, vagy egyikőtök osszon meg netet a másiknak.',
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
  $('lobbyState').textContent = 'Várok a társadra';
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
  $('join').disabled = $('open').disabled = b;
  $('join').textContent = b ? 'Belépek' : 'Belépés';
}

function drawQr(url) {
  const m = qr(url), n = m.length;
  let d = '';
  m.forEach((row, y) => row.forEach((v, x) => { if (v) d += `M${x} ${y}h1v1h-1z`; }));
  $('qr').innerHTML = `<svg viewBox="-3 -3 ${n + 6} ${n + 6}" width="200" height="200" shape-rendering="crispEdges" role="img" aria-label="QR-kód a belépéshez"><path fill="#0c1a1c" d="${d}"/></svg>`;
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
      if (m.v) note('Szünet', 'A társad kilépett a játékból. Megvárjuk.'); else if (!G.lost) unnote();
      break;
    case 'brief': cut(() => enterBrief(m)); G.lost = false; break;
    case 'ready': G.ready[1] = true; G.hy[1] = m.hy; G.sim.input[1].mic = m.mic; tryGo(); break;
    case 'go': enterPlay(m); break;
    case 'i': if (G.sim) { const i = G.sim.input[1]; i.x = m.x; i.y = m.y; i.noise = m.n; if (m.g !== undefined) i.drag = m.g; } break;
    case 'fling': G.sim?.fling(1, m.x, m.y); break;
    case 's': if (!G.snapT || m.T >= G.snapT - 0.5 || m.T < 1) { G.snapT = m.T; apply(m); } break;
    case 'ev': onEvent(m); break;
    case 'again': if (G.sim) newRun(); break;
  }
}

const COPY = {
  jarat: {
    see: (c, first) => ['Te látsz', [
      'Mondd a társadnak, merre menjen. A zöld kapuhoz kell eljutnotok.',
      c ? 'Több zöld kapu van, de csak egy igazi. A társad érzi, merre.' : 'A vörös tüske sebez. Ha hozzáértek, szerepet cseréltek.',
    ]],
    move: c => ['Te mozogsz', [
      'Döntsd a telefont, vagy húzd az ujjad. A társad mondja, merre.',
      c ? 'A zöld derengés az igazi kapu felé húz. Mondd el a társadnak.' : 'A zöld derengés mutatja, merre van a kapu. A falakat csak ő látja.',
    ]],
  },
  alvo: {
    see: () => ['Te látsz', ['Valami alszik az úton. Vezesd el mellette a társad.', 'Suttogjatok. Ha hangosak vagytok, felébred, és üldözni kezd.']],
    move: () => ['Te mozogsz', ['Döntsd a telefont, vagy húzd az ujjad. A társad súgja, merre.', 'Suttogjatok. Ha hangosak vagytok, valami felébred.']],
  },
  res: {
    left: () => ['Tegyétek egymás mellé', ['Ez a bal oldali telefon. A lény nálad kezd: pöccintsd át a társadhoz.', 'Amikor ő dob, húzd a sziklád a lény alá.']],
    right: () => ['Tegyétek egymás mellé', ['Ez a jobb oldali telefon. A társad átdobja a lényt: húzd alá a sziklád.', 'Amikor nálad van, pöccintsd vissza, mielőtt leomlik alatta a kő.']],
  },
};

function enterBrief(m) {
  G.phase = 'brief';
  G.d = m.d; G.seed = m.seed; G.mut = m.m; G.bodyP = m.b;
  setRoom(makeRoom(m.d, m.seed));
  G.view = null; G.snapT = 0; G.t = 0; G.near = 9; G.drag = 0; G.hurt = 0;
  const res = G.room.kind === 'res';
  const [x, y] = res ? [-2.5, 0] : G.room.pos(G.room.start);
  G.x = x; G.y = y; G.z = 0;
  rig.reset(x, y);
  const c = cycleOf(m.d);
  const key = res ? (G.me ? 'right' : 'left') : (G.bodyP === G.me ? 'move' : 'see');
  const [title, lines] = COPY[G.room.kind][key](c);
  $('briefRoom').textContent = `${m.d}. szoba`;
  $('briefTitle').textContent = title;
  $('briefText').replaceChildren(...lines.map(l => Object.assign(document.createElement('p'), { textContent: l })));
  $('briefTip').textContent = m.d === 1 ? 'Üljetek úgy, hogy ne lássátok egymás kijelzőjét.' : '';
  $('briefTip').hidden = m.d !== 1;
  $('pairArt').hidden = !res;
  $('pairArt').dataset.side = G.me ? 'right' : 'left';
  $('ready').disabled = false;
  $('ready').textContent = G.room.kind === 'alvo' && !inp.mic.asked ? 'Mikrofon be, kész vagyok' : 'Kész vagyok';
  unnote();
  show('brief');
  if (params.has('auto')) setTimeout(() => $('ready').click(), 300);
}

async function onReady() {
  audio.start(); audio.sfx.tap();
  $('ready').disabled = true;
  $('ready').textContent = 'Várok a társadra';
  wake();
  const t = inp.askTilt();
  if (G.room.kind === 'alvo' && !params.has('auto')) await inp.askMic();
  await t;
  await loaded;
  if (G.me === 0) { G.ready[0] = true; G.hy[0] = viewHy(); G.sim.input[0].mic = inp.mic.on; tryGo(); }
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
  cut(() => { G.phase = 'play'; show(null); hud(); });
  inp.calibrate();
}

function onSimEvent(ev) {
  const m = { t: 'ev', ...ev };
  G.link.send(m);
  onMsg(m);
}

function buzz(p) { try { navigator.vibrate?.(p); } catch { /* nem támogatott */ } }

function onEvent(m) {
  const moving = G.bodyP === G.me;
  switch (m.e) {
    case 'bump': audio.sfx.bump(m.v); G.squash = m.v; if (moving) buzz(18); break;
    case 'throw': audio.sfx.throw(); break;
    case 'catch': audio.sfx.catch(m.n); buzz(15); G.shake = 0.25; break;
    case 'wake': audio.sfx.wake(); buzz([40, 60, 120]); G.shake = 0.5; break;
    case 'hit': {
      audio.sfx.hit(); buzz([90, 40, 160]);
      G.hurt = 1; G.shake = 1; G.mut = m.m;
      if (G.room.kind === 'res') { note('Torzult egyet', `${MAX_MUT - m.m} maradt`, 1300); break; }
      G.fadeTo = 0;
      setTimeout(() => {
        G.bodyP = m.b; G.fadeTo = 1; hud(); inp.calibrate(); audio.sfx.swap();
        note(G.bodyP === G.me ? 'Most te mozogsz' : 'Most te látsz', m.decoy ? 'Ez nem az igazi kapu volt' : 'Szerepet cseréltetek', 1700);
      }, 650);
      break;
    }
    case 'clear':
      audio.sfx.clear(); G.phase = 'clear'; G.clearT = 0;
      note(`${G.d}. szoba megvan`, G.room.kind === 'res' && G.mut > 0 ? 'Egy torzulás begyógyult' : '', 1900);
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
        G.x = p[0]; G.y = p[1]; rig.reset(...p);
        $('overTitle').textContent = done ? `${done} szobán jutottatok át` : 'Az első szoba kifogott rajtatok';
        $('overText').textContent = top > done ? `Hétszer torzult, ez lett belőle. A legjobbatok ${top} szoba.` : 'Hétszer torzult, ez lett belőle.';
        unnote(); show('over');
      }), 900);
      break;
  }
  hud();
}

function hud() {
  if (!G.room) return;
  $('hudRoom').textContent = `${G.d}. szoba`;
  $('hudMut').textContent = `Torzulás ${G.mut || 0}/${MAX_MUT}`;
  const res = G.room.kind === 'res';
  if (!res) $('hudRole').textContent = G.bodyP === G.me ? 'Te mozogsz' : 'Te látsz';
  $('noise').hidden = G.room.kind !== 'alvo';
  $('noiseLabel').textContent = G.view && !G.micAny ? 'Zaj (lassan mozogjatok)' : 'Zaj';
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
  G.heart = (G.heart + dt * rate) % 1;
  if (G.heart < was && playing) audio.sfx.heart(G.bodyP === G.me || res ? 0.35 + 0.65 * G.danger : 0.12 + 0.3 * G.danger);
  const pulse = Math.exp(-G.heart * 7) + 0.7 * Math.exp(-Math.abs(G.heart - 0.2) * 16);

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
  let aim = null;
  if (close) {
    const p = inp.pointer, ax = (p.x / innerWidth - 0.5) * 2, ay = (0.36 - p.y / innerHeight) * 2;
    aim = p.x || p.y ? norm(ax, ay, now) : norm(Math.sin(now * 0.4) * 0.8, -0.8 + 0.5 * Math.sin(now * 0.23), now);
  } else if (Math.hypot(v?.vx || 0, v?.vy || 0) < 0.2) aim = [Math.cos(rig.h), Math.sin(rig.h)];
  rig.update(dt, G.x, G.y, G.z, inGame ? v?.vx || 0 : 0, inGame ? v?.vy || 0 : 0, G.mut || 0, aim);

  // Lépések hangja
  const sp = Math.hypot(v?.vx || 0, v?.vy || 0);
  if (G.phase === 'play' && !res && sp > 0.4) { stepD += sp * dt; if (stepD > 0.3) { stepD = 0; audio.sfx.step(Math.min(1, sp / 2.6) * 0.8); } }

  const sh = calm.matches ? 0 : G.shake * 0.12;
  const jx = sh * Math.sin(now * 71), jy = sh * Math.sin(now * 83 + 1);
  const o = { time: now, rig, pulse, hurt: G.hurt, fade: G.fade, lure: 1, grain: calm.matches ? 0 : 1 };
  let breath = 0;

  if (close) {
    o.width = Math.max(2.7, 4 * asp);
    if (asp > 1) o.width = 3 * asp;
    const hh = o.width / 2 / asp;
    o.cx = G.x + 0.02; o.cy = G.y - 0.15 - hh * (asp > 1 ? 0.05 : 0.5); o.tilt = 0.5;
    if (asp > 1) o.cx = G.x - o.width * 0.17;
    o.amb = 0.55;
    o.lure = 1.15;
    if (room.kind === 'res') o.islands = [[-2.5, 0, 1.1, now * 0.05], [2.5, 0, 1.1, 1], [0, 0, 0, 0]];
    else { o.lamps = room.lamps.map(p => [p[0], p[1], 0.6]); }
  } else if (res) {
    const r = v?.r;
    o.width = 5; o.cx = (G.me ? 2.5 : -2.5) + jx; o.cy = jy; o.tilt = 0.4; o.amb = 1.1; o.lure = 0.9;
    const P = r ? r.p : [[0, 0.95], [0, 0.95]];
    G.py = G.py || [0, 0];
    P.forEach((p, i) => { G.py[i] += (p[0] - G.py[i]) * (G.me === 0 ? 1 : Math.min(1, dt * 22)); });
    const crack = r && !r.fl ? Math.max(0, 1 - r.h / 2.2) : 0;
    const jit = i => (r && r.s === i && !r.fl && !calm.matches ? crack * 0.04 * Math.sin(now * 60) : 0);
    o.islands = [[-2.5 + jit(0), G.py[0], P[0][1], 0], [2.5 + jit(1), G.py[1], P[1][1], 2], [0, 0, 0, 0]];
    const to = r ? (r.fl ? 1 - r.s : r.s) : 0;
    const mine = r && (r.fl ? 1 - r.s === G.me : r.s === G.me);
    const job = !r ? '' : `${r.fl ? (mine ? 'Húzd alá a sziklád' : 'Repül') : mine ? 'Pöccintsd át' : 'Készülj, neked dobja'}, ${r.c}/${room.need}`;
    if ($('hudRole').textContent !== job) $('hudRole').textContent = job;
    o.lamps = [[to ? 2.5 : -2.5, G.py[to] + 0.8, 1.3, 1.1, 1.05, 0.85]];
    if (r && r.c >= room.orbFrom) o.hazards = [[0, Math.sin(G.t * 1.15) * ((r?.hy || 4.5) - 1.4), 0.36, now]];
  } else {
    const blind = G.bodyP === G.me;
    if (blind) {
      o.width = Math.max(3.3, 4.6 * asp); o.cx = G.x + jx; o.cy = G.y + jy; o.tilt = 0.32; o.blind = true; o.amb = 0.16; o.lure = 0.8;
      const g = room.gates[0], dx = g.x - G.x, dy = g.y - G.y, l = Math.hypot(dx, dy) || 1;
      o.warm = [dx / l, dy / l, 0, G.phase === 'play' ? 1 : 0];
    } else {
      const want = room.w + 0.7;
      o.width = Math.max(want, 8.5 * asp);
      const hh = o.width / 2 / asp;
      const low = (room.kind === 'alvo' ? 0.115 : 0.07) * 2 * hh + 0.4;       // ennyit takar az alsó sáv
      const loY = hh - low, hiY = room.h - hh + 0.07 * 2 * hh + 0.4;
      const cy = loY > hiY ? (loY + hiY) / 2 : Math.max(loY, Math.min(hiY, G.y));
      G.cy = G.cyRoom === room ? G.cy + (cy - G.cy) * Math.min(1, dt * 4) : cy;
      G.cyRoom = room;
      o.cx = room.w / 2 + jx; o.cy = G.cy + jy; o.tilt = 0.2;
    }
    o.hazards = Renderer.hazards(room, G.t);
    o.gates = room.gates.map((g, i) => [g.x, g.y, v && v.g & (1 << i) ? 0 : 1]);
    o.lamps = room.lamps.map(p => [p[0], p[1], 0.62]);
    if (v?.a) {
      o.sleepers = v.a.map((a, i) => {
        const to = a[3] || a[2] > 0.4 ? Math.atan2(G.y - a[1], G.x - a[0]) : -0.6;
        const cur = G.ang[i] ?? to;
        G.ang[i] = cur + Math.atan2(Math.sin(to - cur), Math.cos(to - cur)) * Math.min(1, dt * 3);
        const s = { x: a[0], y: a[1], wake: a[2], awake: a[3], angle: G.ang[i] };
        const D = Math.hypot(a[0] - G.x, a[1] - G.y);
        breath = Math.max(breath, (0.5 + 0.5 * Math.sin(now * (a[3] ? 7 : 1.4) + i)) * Math.max(0, 1 - D / 6) * (a[3] ? 0.5 : 0.16));
        return s;
      });
      $('noiseBar').style.transform = `scaleX(${Math.min(1, v.v || 0).toFixed(3)})`;
      $('noise').classList.toggle('loud', (v.v || 0) > 0.3);
      const nl = v.mc ? 'Zaj' : 'Zaj, lassan mozogjatok';
      if ($('noiseLabel').textContent !== nl) $('noiseLabel').textContent = nl;
    }
  }
  if (G.phase === 'clear') { G.clearT += dt; o.fade = G.fade * Math.max(0, 1 - Math.max(0, G.clearT - 1.2) / 0.8); }
  audio.ambience(inGame ? (room.kind === 'alvo' ? 0.35 : 1) : 0.6, breath);
  R.render(o);
}

const norm = (x, y) => { const l = Math.hypot(x, y); return l > 1 ? [x / l, y / l] : l < 0.05 ? [0, -0.05] : [x, y]; };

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
  audio.start();
  const c = cleanCode($('codeIn').value);
  if (c.length !== 5) { $('homeError').textContent = 'A kód 5 betű. A társad kijelzőjén látod.'; $('codeIn').focus(); return; }
  $('homeError').textContent = '';
  joinRoom(c);
};
$('ready').onclick = onReady;
$('leaveLobby').onclick = goHome;
$('leaveOver').onclick = goHome;
$('again').onclick = () => { audio.sfx.tap(); if (G.me === 0) newRun(); else G.link.send({ t: 'again' }); };
$('mute').onclick = () => {
  audio.setMuted(!audio.isMuted());
  $('mute').textContent = audio.isMuted() ? 'Hang be' : 'Hang ki';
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
  G.x = p[0]; G.y = p[1]; rig.reset(...p);
  show('home');
  if (pair) { if (params.has('host')) openRoom(); else joinRoom(pair); return; }
  if (code.length === 5) { $('codeIn').value = code; joinRoom(code); }
}

if (params.has('teszt')) window.__game = { G, R, rig, inp, tick, audio };

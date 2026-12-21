// Döntés, érintés, billentyűzet és mikrofon.
const RAD = Math.PI / 180;

export const tilt = { on: false, x: 0, y: 0, raw: null, zero: null };

export async function askTilt() {
  const D = window.DeviceOrientationEvent;
  if (!D || tilt.granted) return;
  // Az engedély nélküli böngésző egyszerűen nem küld eseményt, ezért a válasz bármi lehet, figyelni akkor is érdemes.
  if (typeof D.requestPermission === 'function') {
    try { tilt.granted = await D.requestPermission() === 'granted'; } catch { /* nem kérhető */ }
  } else tilt.granted = true;
  if (tilt.bound) return;
  tilt.bound = true;
  addEventListener('deviceorientation', e => {
    if (e.beta === null || e.gamma === null) return;
    tilt.on = true;
    const b = e.beta * RAD, g = e.gamma * RAD;
    // A kijelző elforgatását is figyelembe vesszük.
    const a = (screen.orientation?.angle ?? window.orientation ?? 0) * RAD;
    const sx = Math.cos(b) * Math.sin(g), sy = -b;
    tilt.raw = [sx * Math.cos(a) - sy * Math.sin(a), sx * Math.sin(a) + sy * Math.cos(a)];
    tilt.zero ??= [...tilt.raw];
    const f = v => { const m = Math.max(0, Math.abs(v) - 0.035) / 0.30; return Math.sign(v) * Math.min(1, m); };
    tilt.x = f(tilt.raw[0] - tilt.zero[0]);
    tilt.y = f(tilt.raw[1] - tilt.zero[1]);
  });
}

// Szerepváltáskor az aktuális kéztartás lesz a vízszintes.
export const calibrate = () => { tilt.zero = tilt.raw && [...tilt.raw]; tilt.x = tilt.y = 0; };

export const pointer = { down: false, x: 0, y: 0, sx: 0, sy: 0, fresh: false };

export function bindPointer(el, onSwipe) {
  el.addEventListener('pointerdown', e => {
    Object.assign(pointer, { down: true, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, fresh: true, id: e.pointerId });
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', e => {
    if (!pointer.down) { pointer.x = e.clientX; pointer.y = e.clientY; return; }
    if (e.pointerId !== pointer.id) return;
    pointer.x = e.clientX; pointer.y = e.clientY;
    const dx = pointer.x - pointer.sx, dy = pointer.y - pointer.sy;
    if (pointer.fresh && Math.hypot(dx, dy) > 44) { pointer.fresh = false; onSwipe(dx, -dy); }
  });
  const up = e => { if (e.pointerId === pointer.id) pointer.down = false; };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

// Húzás: képernyőn lévő botkormány ott, ahová az ujj leér.
export function stick() {
  if (!pointer.down) return [0, 0];
  const dx = (pointer.x - pointer.sx) / 60, dy = -(pointer.y - pointer.sy) / 60, l = Math.hypot(dx, dy);
  if (l < 0.12) return [0, 0];
  return l > 1 ? [dx / l, dy / l] : [dx, dy];
}

const keys = new Set();
const KEYMAP = { ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', Space: 'go' };

export function bindKeys(onGo, channel) {
  const set = (k, down) => { if (down) { if (k === 'go' && !keys.has(k)) onGo(); keys.add(k); } else keys.delete(k); };
  const handle = down => e => {
    const k = KEYMAP[e.code];
    if (!k || e.target.closest?.('input,button,a')) return;
    e.preventDefault();
    if (e.repeat) return;
    set(k, down);
    channel?.postMessage([k, down]);
  };
  addEventListener('keydown', handle(true));
  addEventListener('keyup', handle(false));
  addEventListener('blur', () => { keys.clear(); });
  if (channel) channel.onmessage = e => set(...e.data);
}

export function arrows() {
  const x = keys.has('r') - keys.has('l'), y = keys.has('u') - keys.has('d'), l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

export const mic = { on: false, asked: false, level: 0 };

export async function askMic() {
  if (mic.on || mic.asked) return mic.on;
  mic.asked = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    await ctx.resume();
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);
    mic.an = an; mic.buf = new Float32Array(an.fftSize); mic.floor = -50; mic.on = true;
  } catch { mic.on = false; }
  return mic.on;
}

// 0..1: mennyivel hangosabb a szoba alapzajánál.
export function readMic(dt) {
  if (!mic.on) return 0;
  mic.an.getFloatTimeDomainData(mic.buf);
  let s = 0;
  for (const v of mic.buf) s += v * v;
  const db = 10 * Math.log10(s / mic.buf.length + 1e-9);
  mic.floor += (Math.max(-66, db) - mic.floor) * Math.min(1, dt * (db < mic.floor ? 4 : 0.06));
  const v = Math.max(0, Math.min(1, (db - mic.floor - 12) / 22));
  mic.level += (v - mic.level) * Math.min(1, dt * (v > mic.level ? 14 : 5));
  return mic.level;
}

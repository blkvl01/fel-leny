// Minden hang helyben készül, hangfájl nélkül.
let ctx, out, noiseBuf, drone, breath, muted = false;

export function start() {
  if (ctx) { ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  out = ctx.createGain();
  out.gain.value = muted ? 0 : 1;
  out.connect(comp).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < d.length; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = b * 6; }

  // Barlangzúgás
  drone = ctx.createGain(); drone.gain.value = 0;
  for (const [f, g] of [[41.2, 0.5], [61.9, 0.22], [82.9, 0.08]]) {
    const o = ctx.createOscillator(), a = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f; a.gain.value = g;
    o.connect(a).connect(drone); o.start();
  }
  const wind = loop(260, 0.5); wind.connect(drone);
  drone.connect(out);

  breath = ctx.createGain(); breath.gain.value = 0;
  loop(420, 1.4).connect(breath); breath.connect(out);
}

function loop(freq, gain) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; s.loop = true; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = gain;
  s.connect(f).connect(g); s.start();
  return g;
}

export function setMuted(m) { muted = m; if (out) out.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.05); }
export const isMuted = () => muted;

function tone(f0, f1, len, vol, type = 'sine', delay = 0, pan = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g); panned(g, pan); o.start(t); o.stop(t + len + 0.05);
}

function burst(freq, q, len, vol, pan = 0, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; s.loop = true;
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(f).connect(g); panned(g, pan); s.start(t, Math.random()); s.stop(t + len + 0.05);
}

function panned(node, pan) {
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); node.connect(p).connect(out); }
  else node.connect(out);
}

export const sfx = {
  heart(v) { tone(68, 38, 0.16, 0.5 * v); tone(58, 34, 0.18, 0.36 * v, 'sine', 0.17); },
  step(v) { burst(900 + Math.random() * 900, 1.2, 0.05, 0.35 * v); },
  bump(v) { tone(110, 45, 0.18, 0.5 * v); burst(500, 0.8, 0.14, 1.1 * v); },
  hit() { tone(180, 32, 0.9, 0.8, 'triangle'); tone(233, 58, 0.7, 0.22, 'sawtooth'); burst(1400, 0.7, 0.4, 1.6); },
  swap() { tone(196, 294, 0.5, 0.2, 'triangle', 0.7); tone(294, 196, 0.5, 0.16, 'triangle', 0.8); },
  clear() { [220, 277.2, 329.6, 440, 554.4].forEach((f, i) => tone(f, f, 1.5 - i * 0.12, 0.17, 'triangle', i * 0.09)); },
  wake() { tone(52, 88, 1.1, 0.7, 'sawtooth'); burst(240, 0.8, 1.1, 2.2); },
  throw() { burst(1600, 0.7, 0.28, 0.9); tone(240, 520, 0.22, 0.14); },
  catch(n = 0) { const f = 220 * 2 ** (((n * 2) % 12) / 12); tone(f, f, 0.5, 0.26, 'triangle'); tone(90, 50, 0.16, 0.5); burst(700, 0.8, 0.1, 0.9); },
  link() { [146.8, 220, 293.7].forEach((f, i) => tone(f, f * 1.003, 1.6, 0.16, 'triangle', i * 0.16)); },
  tap() { tone(330, 300, 0.09, 0.14, 'triangle'); },
};

export function ambience(level, sleeper) {
  if (!ctx) return;
  drone.gain.setTargetAtTime(level * 0.2, ctx.currentTime, 0.6);
  breath.gain.setTargetAtTime(Math.max(0, sleeper), ctx.currentTime, 0.12);
}

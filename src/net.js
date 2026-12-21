// Kapcsolat a két telefon között. A WebRTC-hez csak az egymásra találáskor kell
// közvetítő: a nyilvános PeerJS-kiszolgáló. Játék közben a telefonok közvetlenül beszélnek.
const BROKER = 'wss://0.peerjs.com/peerjs';
const PREFIX = 'fel-leny-v1-';
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
// A kiszolgáló eldobja azt az üzenetet, amelyből hiányzik ezek valamelyike.
const META = { type: 'data', connectionId: 'dc_fel', browser: 'unknown' };
const OFFER = { ...META, label: 'dc_fel', reliable: true, serialization: 'json' };
const ALPHABET = 'ABCDEFGHJKLMNPRSTUVWXYZ';

const random = (n, abc) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => abc[b % abc.length]).join('');
export const newCode = () => random(5, ALPHABET);
export const cleanCode = s => (s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);

export class Link {
  // on: { open(), msg(obj), lost(), error(kind) }
  constructor(on) {
    this.on = on;
    this.last = 0;
    this.up = false;
    this.timer = setInterval(() => this.tick(), 1000);
  }

  host(code) { this.isHost = true; this.code = code; this.signal(PREFIX + code); }

  join(code) {
    this.isHost = false; this.code = code;
    this.signal(PREFIX + code + '-' + random(6, ALPHABET));
  }

  // Ugyanazon a gépen, két keretben: közvetítő és hálózat nélkül.
  local(code, isHost) {
    this.isHost = isHost;
    this.bc = new BroadcastChannel(PREFIX + code);
    this.bc.onmessage = e => {
      const m = e.data;
      if (m.to !== isHost) return;
      if (m.hello) { if (isHost) this.bc.postMessage({ to: false, hello: 1 }); this.opened(); return; }
      this.got(m.d);
    };
    if (!isHost) {
      const knock = setInterval(() => (this.up ? clearInterval(knock) : this.bc.postMessage({ to: true, hello: 1 })), 250);
    }
  }

  signal(id) {
    if (this.dead) return;
    const ws = new WebSocket(`${BROKER}?key=peerjs&id=${id}&token=${random(10, ALPHABET)}&version=1.5.4`);
    this.ws = ws;
    let opened = false;
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.type === 'OPEN') { opened = true; this.on.ready?.(); if (!this.isHost) { this.offer(); this.again(); } }
      else if (m.type === 'ID-TAKEN') this.on.error('taken');
      else if (m.type === 'OFFER') this.answer(m.src, m.payload);
      else if (m.type === 'ANSWER') this.remote(m.payload.sdp);
      else if (m.type === 'CANDIDATE') this.candidate(m.src, m.payload.candidate);
      else if (m.type === 'EXPIRE' && !this.up) this.on.error('noroom');
    };
    ws.onclose = () => {
      if (this.dead || this.ws !== ws) return;
      if (!opened) this.on.error('broker');
      if (this.isHost || !this.up) setTimeout(() => this.ws === ws && this.signal(id), 3000);
    };
  }

  tell(type, dst, payload) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ type, dst, payload }));
  }

  peer(dst) {
    this.pc?.close();
    this.queue = [];
    this.hasRemote = false;
    this.dst = dst;
    const pc = this.pc = new RTCPeerConnection({ iceServers: ICE });
    pc.onicecandidate = e => e.candidate && this.tell('CANDIDATE', dst, { candidate: e.candidate.toJSON(), type: META.type, connectionId: META.connectionId });
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'failed') { if (this.up) this.lost(); else this.on.error('blocked'); }
    };
    return pc;
  }

  channel(ch) {
    if (ch.label === 'fast') { this.fast = ch; ch.onmessage = e => this.got(JSON.parse(e.data)); return; }
    this.main = ch;
    ch.onmessage = e => this.got(JSON.parse(e.data));
    ch.onopen = () => this.opened();
    ch.onclose = () => this.main === ch && this.lost();
  }

  async offer() {
    const pc = this.peer(PREFIX + this.code);
    this.channel(pc.createDataChannel('main'));
    this.channel(pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
    await pc.setLocalDescription(await pc.createOffer());
    this.tell('OFFER', this.dst, { sdp: pc.localDescription, ...OFFER });
  }

  async answer(src, payload) {
    // A szobában már ketten vannak. Ha viszont a társ elhallgatott, ez ő lehet új lappal.
    if (this.up && src !== this.dst && performance.now() - this.last < 2500) return;
    if (this.up) this.lost();
    const pc = this.peer(src);
    pc.ondatachannel = e => this.channel(e.channel);
    await this.remote(payload.sdp);
    await pc.setLocalDescription(await pc.createAnswer());
    this.tell('ANSWER', src, { sdp: pc.localDescription, ...META });
  }

  async remote(sdp) {
    await this.pc.setRemoteDescription(sdp);
    this.hasRemote = true;
    for (const c of this.queue.splice(0)) this.pc.addIceCandidate(c).catch(() => {});
  }

  candidate(src, c) {
    if (src !== this.dst || !this.pc) return;
    if (this.hasRemote) this.pc.addIceCandidate(c).catch(() => {}); else this.queue.push(c);
  }

  opened() {
    if (this.up) return;
    this.up = true;
    this.tries = 0;
    this.last = performance.now();
    this.on.open();
  }

  got(d) {
    this.last = performance.now();
    if (d.t !== 'ping') this.on.msg(d);
  }

  lost() {
    if (!this.up) return;
    this.up = false;
    this.pc?.close();
    this.pc = null;
    this.on.lost();
    if (!this.isHost && !this.bc) this.retry();
  }

  again() { clearTimeout(this.wait); this.wait = setTimeout(() => this.retry(), 8000); }

  retry() {
    if (this.up || this.dead) return;
    this.tries = (this.tries || 0) + 1;
    if (this.tries === 2) this.on.error('blocked');
    if (this.dead) return;
    if (this.ws?.readyState === 1) this.offer(); else this.signal(PREFIX + this.code + '-' + random(6, ALPHABET));
    this.again();
  }

  tick() {
    if (!this.up) return;
    this.send({ t: 'ping' });
    if (!this.bc && !document.hidden && performance.now() - this.last > 7000) this.lost();
  }

  send(d) {
    if (this.bc) this.bc.postMessage({ to: !this.isHost, d });
    else if (this.main?.readyState === 'open') this.main.send(JSON.stringify(d));
  }

  sendFast(d) {
    if (this.bc) this.send(d);
    else if (this.fast?.readyState === 'open') { if (this.fast.bufferedAmount < 20000) this.fast.send(JSON.stringify(d)); }
    else this.send(d);
  }

  close() {
    this.dead = true;
    clearTimeout(this.wait);
    clearInterval(this.timer);
    this.pc?.close(); this.ws?.close(); this.bc?.close();
  }
}

// Sound effects. Nothing plays during the flight itself — the player's voice is the soundtrack,
// and the microphone would hear it. The comedy sounds come at the crash: a bonk, a slide whistle,
// a tape-rewind before the slow-motion replay.

const FILES = ['pop'];

export class Sfx {
  constructor(ctx, base = 'assets/sfx/') {
    this.ctx = ctx; this.on = true; this.buf = {};
    this.out = ctx.createGain(); this.out.gain.value = 0.85;
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 6000;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    this.out.connect(tone); tone.connect(comp); comp.connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 1.4), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    this.verb = ctx.createConvolver(); this.verb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.22; this.verb.connect(wet); wet.connect(tone);
    this.ready = Promise.all(FILES.map(async (n) => {
      try { const a = await (await fetch(base + n + '.wav')).arrayBuffer(); this.buf[n] = await new Promise((res, rej) => ctx.decodeAudioData(a, res, rej)); } catch (e) { /* stays silent */ }
    }));
  }

  get now() { return this.ctx.currentTime; }

  _tone(freq, t0, dur, { type = 'sine', vol = 0.2, attack = 0.004, glide = null, wet = false, vibrato = 0 } = {}) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (glide) o.frequency.exponentialRampToValueAtTime(glide, t0 + dur);
    if (vibrato) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 7; lg.gain.value = vibrato; l.connect(lg); lg.connect(o.frequency); l.start(t0); l.stop(t0 + dur); }
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.out); if (wet) g.connect(this.verb);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  _noise(t0, dur, f0, f1, vol, q = 1) {
    const c = this.ctx, n = Math.floor(c.sampleRate * dur), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(); s.buffer = b;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + dur * 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(this.out); s.start(t0); s.stop(t0 + dur);
  }

  _sample(name, t0, rate = 1, vol = 0.5) {
    const b = this.buf[name]; if (!b) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = b; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g); g.connect(this.out); s.start(t0);
  }

  click() { if (this.on) this._sample('pop', this.now, 1.25, 0.4); }

  bonk() {            // a hollow wooden knock
    if (!this.on) return;
    const t = this.now;
    this._tone(300, t, 0.2, { vol: 0.85, glide: 150 });
    this._tone(520, t, 0.1, { vol: 0.35, glide: 340 });
    this._noise(t, 0.06, 1500, 400, 0.4, 0.7);
    this._sample('pop', t, 0.6, 0.8);
  }

  whistle() {         // the cartoon fall
    if (!this.on) return;
    this._tone(1250, this.now + 0.14, 0.9, { type: 'sine', vol: 0.1, attack: 0.06, glide: 230, vibrato: 12, wet: true });
  }

  rewind() {          // tape spinning back before the replay
    if (!this.on) return;
    const t = this.now;
    this._noise(t, 0.5, 4200, 380, 0.12, 2.2);                      // time winding down
    this._tone(1300, t, 0.5, { type: 'triangle', vol: 0.07, glide: 180 });
  }

  crickets(seconds, delay = 0) {  // the awkward silence of a replay with nothing (more) in it
    if (!this.on || seconds < 0.6) return;
    const t0 = this.now + 0.3 + delay;
    for (let k = 0; k < seconds / 0.85; k++) {
      const t = t0 + k * 0.85 + (k % 2) * 0.12;
      for (let i = 0; i < 3; i++) this._tone(4300 + (k % 3) * 60, t + i * 0.045, 0.03, { vol: 0.05, attack: 0.003 });
    }
  }

  fanfare() {         // a new best
    if (!this.on) return;
    const t = this.now;
    [392, 523.25, 659.25, 783.99].forEach((f, i) => { this._tone(f, t + i * 0.09, 1.2, { vol: 0.08, wet: true }); this._tone(f * 2, t + i * 0.09, 0.5, { vol: 0.025, wet: true }); });
  }
}

// Microphone → loudness → lift for the bird, plus a rolling recording of the last seconds
// (kept only in memory on this device) for the slow-motion replay of a crash.
// No set-up screen: the crow flies at once and the game tunes itself while it flies.
// · The room's noise floor is read all the time from the pauses between sounds: a low percentile
//   of the last seconds (any sound the player makes sits above it, breathing pauses reveal it).
// · The player's normal level is learned from the first half-second of sound in every flight —
//   any sound will do: a hum, a "la-la", a whistle. Their normal sound holds the height,
//   louder climbs, a lot louder climbs hard, silence drops — on any microphone.
import { clamp } from './util.js?v=202612201439';
import { KarDetector } from './kar.js?v=202612201439';

const FLOOR_WINDOW = 480, FLOOR_MIN = 30, TALK_TIME = 0.5, RING_SECONDS = 6;   // floor window ~8 s of frames; ~0.5 s before it is trusted

export class Voice {
  constructor() {
    this.ok = false;
    this.env = -100;          // smoothed level, dBFS
    this.floor = -62;
    this.talk = null;
    this.sens = 0;            // -1 … +1; + means a quieter voice is enough
    this.phase = 'off';       // off → on (the microphone works)
    this.learning = false;    // listening for the player's normal level (the start of a flight)
    this.peak = 0;            // loudest level of the current flight, 0..1.25
    this.lastVoiced = -1e9;   // audio-clock time the player was last clearly heard
    this._hist = []; this._floorT = 0; this._learn = [];
    this.deafUntil = 0;       // audio-clock time: until then the room is not read (the title's own music is playing)
    this.kars = 0;            // «КАР!» heard so far (kar.js reads the raw sound); the game compares it with the last count
    this._setLevels(this._guess());
  }

  // until the player has been heard: a normal sound is about 26 dB above the room
  _guess() { return this.floor + 26; }

  // keepLevels: the microphone came back after the phone took it away (a call, the app in the
  // background) — the same player in the same room, so no new calibration
  async start(ctx, keepLevels = false) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no-media');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
    });
    this._teardown();
    this.stream = stream;
    this.ctx = ctx;
    const src = ctx.createMediaStreamSource(this.stream); this._src = src;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 120;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3800;
    this.an = ctx.createAnalyser(); this.an.fftSize = 1024; this.an.smoothingTimeConstant = 0;
    const mute = ctx.createGain(); mute.gain.value = 0;      // keeps the graph pulled in every browser
    src.connect(hp); hp.connect(lp); lp.connect(this.an); this.an.connect(mute); mute.connect(ctx.destination);
    this.buf = new Float32Array(this.an.fftSize);
    // rolling recording: the unfiltered voice, newest samples overwrite the oldest
    this.ring = new Float32Array(Math.floor(ctx.sampleRate * RING_SECONDS)); this.ringAt = 0; this.ringFilled = 0;
    const tap = ctx.createScriptProcessor(2048, 1, 1);
    this.kar = new KarDetector(ctx.sampleRate); this.kar.minDb = this.hoverDb - 6;
    this.kar.onKar = () => { if (ctx.currentTime >= this.deafUntil) this.kars++; };
    tap.onaudioprocess = (e) => {
      const d = e.inputBuffer.getChannelData(0), r = this.ring;
      this.kar.push(d);
      for (let i = 0; i < d.length; i++) { r[this.ringAt] = d[i]; this.ringAt = (this.ringAt + 1) % r.length; }
      this.ringFilled = Math.min(r.length, this.ringFilled + d.length);
    };
    src.connect(tap); tap.connect(mute); this._tap = tap; this._mute = mute;
    this.ok = true;
    if (!keepLevels || this.phase === 'off') this.beginCalibration();
    this.phase = 'on';
  }

  // the microphone track still delivers sound (iOS ends it on a phone call or in the background)
  alive() { const t = this.stream && this.stream.getAudioTracks()[0]; return !!t && t.readyState === 'live'; }

  _teardown() {
    for (const n of [this._src, this._tap, this._mute]) { try { if (n) n.disconnect(); } catch (e) { /* gone */ } }
    if (this._tap) this._tap.onaudioprocess = null;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this._src = this._tap = this._mute = null;
  }

  // forget the room and the player (the pause menu's "set up again")
  beginCalibration() { this._hist = []; this.talk = null; this.floor = -62; this._setLevels(this._guess()); this.learnTalk(); }
  // listen for the player's normal level again (every flight starts with it)
  learnTalk() { this.learning = true; this._learn = []; }

  update(dt) {
    if (!this.ok) return;
    this.an.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
    const db = 20 * Math.log10(Math.sqrt(sum / this.buf.length) + 1e-7);
    // the first real reading starts the level where it is (a ramp up from -100 would look like a dead-quiet room)
    if (db > -99 && !this._hist.length) this.env = db;
    const k = db > this.env ? 1 - Math.exp(-dt / 0.015) : 1 - Math.exp(-dt / 0.075);    // hears a sound start in ~15 ms, its end in ~75 ms
    this.env += (db - this.env) * k;

    const deaf = this.ctx && this.ctx.currentTime < this.deafUntil;    // our own music: not the room, not the player
    if (db > -99 && !deaf) {             // real sound from the microphone (not the silence before it starts)
      this._hist.push(this.env); if (this._hist.length > FLOOR_WINDOW) this._hist.shift();
      this._floorT += dt;
      if (this._floorT > 0.25 && this._hist.length >= FLOOR_MIN) {
        this._floorT = 0;
        let f = clamp(percentile(this._hist, 0.1), -85, -32);
        if (this.talk != null) f = Math.min(f, this.talk - 14);      // a long hum must not become "silence"
        if (Math.abs(f - this.floor) > 0.2) { this.floor = f; this._setLevels(this.talk ?? this._guess()); }
      }
    }
    if (this.learning && !deaf && this._hist.length >= FLOOR_MIN) {   // first the room, then the player
      if (this.env > this.floor + 12) this._learn.push(this.env);
      if (this._learn.length * dt >= TALK_TIME) {
        const t = median(this._learn);
        this.talk = this.talk == null ? t : (this.talk + t) / 2;      // the player of the last flights, adjusted a bit
        this.learning = false; this._setLevels(this.talk);
      }
    }
    const n = this.level();
    if (n > this.peak) this.peak = n;
    if (n >= 0.3) this.lastVoiced = this.ctx.currentTime;
  }

  _setLevels(talk) {
    const t = Math.max(talk, this.floor + 14), shift = -this.sens * 6;
    this.gateDb = this.floor + 7;                               // below this: silence
    this.hoverDb = Math.max(t - 4 + shift, this.gateDb + 4);    // a soft voice holds altitude
    this.screamDb = Math.min(t + 10 + shift, -5);               // a scream
    if (this.screamDb < this.hoverDb + 6) this.screamDb = this.hoverDb + 6;
    this.maxDb = this.screamDb + 6;
    if (this.kar) this.kar.minDb = this.hoverDb - 6;      // a «КАР!» at least about as loud as the player's normal sound
  }

  setSensitivity(s) { this.sens = clamp(s, -1, 1); this._setLevels(this.talk ?? this._guess()); }

  // 0 = silence, 0.5 = holds altitude, 1 = scream, up to 1.25
  level() {
    if (!this.ok || this._hist.length < FLOOR_MIN) return 0;
    const e = this.env;
    if (e <= this.gateDb) return 0;
    if (e <= this.hoverDb) return 0.12 + (0.38 * (e - this.gateDb)) / (this.hoverDb - this.gateDb);
    if (e <= this.screamDb) return 0.5 + (0.5 * (e - this.hoverDb)) / (this.screamDb - this.hoverDb);
    return Math.min(1.25, 1 + (0.25 * (e - this.screamDb)) / (this.maxDb - this.screamDb));
  }

  secondsSinceVoice() { return this.ctx ? this.ctx.currentTime - this.lastVoiced : 1e9; }

  // the last `seconds` of the microphone, oldest first
  snapshot(seconds) {
    if (!this.ring) return null;
    const n = Math.min(this.ringFilled, Math.floor(this.ctx.sampleRate * seconds));
    if (n < this.ctx.sampleRate * 0.3) return null;
    const out = new Float32Array(n), r = this.ring;
    let at = (this.ringAt - n + r.length) % r.length;
    for (let i = 0; i < n; i++) { out[i] = r[at]; at = (at + 1) % r.length; }
    return out;
  }

  // plays a recorded clip; rate 0.5 = slow motion, an octave lower. Returns its length in seconds.
  play(samples, rate = 1, volume = 0.9) {
    if (!samples) return 0;
    this.stopClip();
    const b = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate); b.getChannelData(0).set(samples);
    let peak = 0.02; for (let i = 0; i < samples.length; i += 7) peak = Math.max(peak, Math.abs(samples[i]));
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = b; s.playbackRate.value = rate; g.gain.value = Math.min(volume / peak, 12) * 0.7;   // quiet takes are lifted, loud ones not clipped
    s.connect(g); g.connect(this.ctx.destination); s.start();
    this._clip = s;
    return samples.length / this.ctx.sampleRate / rate;
  }

  stopClip() { if (this._clip) { try { this._clip.stop(); } catch (e) { /* already ended */ } this._clip = null; } }
  stop() { if (this.stream) this.stream.getTracks().forEach((t) => t.stop()); this.ok = false; }
}

function percentile(a, q) {
  const v = [...a].sort((x, y) => x - y);
  return v[Math.min(v.length - 1, Math.floor(v.length * q))];
}

function median(a) {
  if (!a.length) return -60;
  const v = [...a].sort((x, y) => x - y);
  return v[Math.floor(v.length / 2)];
}

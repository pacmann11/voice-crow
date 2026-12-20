// «КАР!» — the crow's superpower (owner 19.12: «суперсила КАР, которая нейтрализует орлов, надо крикнуть кар»).
// Not speech recognition — the shape of the sound. A shouted «кар» / "caw" is a hard «к»: the mouth closes for a
// moment (near-silence), opens with a short hissy click of high-frequency noise (10–40 ms), and a loud voiced vowel
// follows at once. A long «а-а-а», a hum, «ля-ля», a song or «ура» have no such click; «ха-ха» starts with a long
// hiss and is turned down; a cough or a clap has no vowel after it.
// Works on the raw microphone samples in 5 ms frames: loudness, how high the sound sits (fe), how voiced it is.

const FRAME = 0.005;            // s
const VOICED = 0.55;            // autocorrelation of a voiced frame
const VOWEL_MIN = 14;           // frames (70 ms) of loud voiced sound: a vowel
const HISS_MAX = 17;            // frames: the click of a «к» lasts 10–40 ms (an English "caw" breathes up to ~85 ms); a «х» is longer
const KEEP = 60;                // frames kept to look back (300 ms)
export class KarDetector {
  constructor(sr) {
    this.sr = sr; this.N = Math.max(48, Math.round(sr * FRAME));
    this.k = Math.max(1, Math.round(sr / 8000)); this.dsr = sr / this.k;
    this.x = new Float32Array(this.N); this.n = 0; this.last = 0;
    this.dec = new Float32Array(1024); this.dAt = 0; this.dAcc = 0; this.dCnt = 0;
    this.W = Math.round(this.dsr * 0.02);                                         // 20 ms of voicing window
    this.lagMin = Math.round(this.dsr / 900); this.lagMax = Math.round(this.dsr / 75);
    this.hist = [];                 // the last frames: { db, fe, v }
    this.run = 0; this.runMax = -200;
    this.floor = -70; this._dbs = []; this._fl = 0;    // the room's noise in frame loudness: a low percentile of the last 2 s
    this.minDb = -50;               // a «кар» must be at least this loud at its peak (set from the voice's levels)
    this.t = 0;                     // frames seen
    this.onKar = null;              // callback(timeSeconds)
    this.trace = null;              // an array to fill with frames (tests)
  }

  push(data) {
    const N = this.N, x = this.x;
    for (let i = 0; i < data.length; i++) {
      const s = data[i];
      x[this.n++] = s;
      // decimated copy for the voicing check: plain averaging is enough of a low-pass here
      this.dAcc += s; if (++this.dCnt === this.k) { this.dec[this.dAt] = this.dAcc / this.k; this.dAt = (this.dAt + 1) & 1023; this.dAcc = 0; this.dCnt = 0; }
      if (this.n === N) { this._frame(); this.n = 0; }
    }
  }

  _voicing() {
    const W = this.W, d = this.dec, end = this.dAt, L = this.lagMax;
    const at = (i) => d[(end - W - L + i + 2048) & 1023];
    let best = 0;
    for (let lag = this.lagMin; lag <= L; lag++) {
      let xy = 0, xx = 0, yy = 0;
      for (let i = L; i < L + W; i++) { const a = at(i), b = at(i - lag); xy += a * b; xx += a * a; yy += b * b; }
      const r = xy / Math.sqrt(xx * yy + 1e-12);
      if (r > best) best = r;
    }
    return best;
  }

  _frame() {
    const x = this.x, N = this.N;
    let e = 0, d = 0, p = this.last;
    for (let i = 0; i < N; i++) { const s = x[i]; e += s * s; const q = s - p; d += q * q; p = s; }
    this.last = p; e /= N; d /= N;
    const db = 10 * Math.log10(e + 1e-12);
    const fe = (this.sr / Math.PI) * Math.asin(Math.min(1, Math.sqrt(d / (e + 1e-12)) / 2));
    const v = db > this.minDb - 25 ? this._voicing() : 0;
    const f = { db, fe, v };
    if (this.trace) this.trace.push({ t: +(this.t * FRAME).toFixed(3), db: +db.toFixed(1), fe: Math.round(fe), v: +v.toFixed(2) });
    this._dbs.push(db); if (this._dbs.length > 400) this._dbs.shift();
    if (++this._fl >= 40) { this._fl = 0; const v2 = [...this._dbs].sort((a, b) => a - b); this.floor = v2[Math.floor(v2.length * 0.1)]; }
    this.cur = f; this._step(f);
    this.hist.push(f); if (this.hist.length > KEEP) this.hist.shift();
    this.t++;
  }

  // Called for every frame. A vowel has just been going for VOWEL_MIN frames: look at what came right before it.
  // A vowel: loud, low, and voiced — a rough scream is less periodic, so a low enough sound counts even when it isn't.
  _step(f) {
    const vowel = f.db >= this.minDb - 10 && f.fe <= 2600 && (f.v >= VOICED || f.fe <= 1600);
    if (vowel && this.run && f.db >= this.runMax - 12) { this.run++; this.runMax = Math.max(this.runMax, f.db); }
    else if (vowel) { this.run = 1; this.runMax = f.db; }
    else this.run = 0;
    if (this.run === VOWEL_MIN) this._judge();
  }

  // Looking back from the vowel: each frame is a hiss (H: sounding and well above the vowel's pitch of sound), quiet
  // (S: the room's own noise, or a deep dip) or voice (V). A «кар» reads, from the vowel back: up to two frames of
  // the mouth opening (V), the click with maybe a quiet bit of breath in it (H…S…H, at least 3 H, ≤ 90 ms), then
  // the closed mouth (S S).
  _judge() {
    const h = this.hist, start = h.length - VOWEL_MIN + 1;              // the vowel: h[start…] and this frame
    const vow = h.slice(start).concat([this.cur]);
    const vDb = median(vow.map((q) => q.db)), vFe = median(vow.map((q) => q.fe));
    const thr = Math.max(1000, 1.6 * vFe);                                 // the click sits well above its vowel
    const sound = (q) => q.db >= Math.max(this.floor + 6, vDb - 45);       // above the room's own noise
    const kind = (q) => (sound(q) && q.fe >= thr ? 'H' : !sound(q) || q.db <= vDb - 20 ? 'S' : q.db > vDb - 15 ? 'V' : 'M');
    let i = start - 1, n = 0;
    while (i >= 0 && n < 2 && kind(h[i]) === 'V') { i--; n++; }          // the mouth opening into the vowel
    const hiss = []; let quiet = 0, first = -1, why = null;
    for (; i >= 0; i--) {
      const k = kind(h[i]);
      if (k === 'H') { hiss.push(h[i]); first = i; quiet = 0; }
      else if (k === 'S') { if (++quiet >= 2 && first >= 0) break; }
      else if (k === 'M') quiet = 0;                                       // a breathy bit of the consonant
      else { why = first >= 0 ? 'noclosure' : 'noclick'; break; }       // voice right before: no closed mouth, no click
      if (start - i > HISS_MAX + 2) { why = 'hisslong'; break; }
    }
    if (!why && i < 0) why = 'short';
    const span = first >= 0 ? start - first : 0, before = first > 0 ? h[first - 1] : null;
    const e2 = hiss.length ? hiss.slice(-2) : [], top = e2.length ? Math.max(...e2.map((q) => q.db)) : -200;
    const hDb = hiss.length ? median(hiss.map((q) => q.db)) : 0;
    if (!why) {
      why = hiss.length < 3 ? 'noclick' : span > HISS_MAX ? 'hisslong'
        // the click is sharp from its first moments — a «х» or an English "h" fades in over tens of milliseconds
        : !(top - before.db >= 10 || top >= this.floor + 16) ? 'slow'
        : hDb > vDb - 9 ? 'sibilant' : vDb < this.minDb ? 'soft' : null;      // «ч», «ш», «с» hiss almost as loud as the vowel
    }
    if (this.trace) this.trace.push({ judge: why || 'KAR', t: +(this.t * FRAME).toFixed(3), span, hiss: hiss.length, floor: +this.floor.toFixed(1), top: +top.toFixed(1), before: before ? +before.db.toFixed(1) : null, vDb: +vDb.toFixed(1), vFe: Math.round(vFe), hDb: +hDb.toFixed(1) });
    if (!why && this.onKar) this.onKar(this.t * FRAME);
  }
}

function median(a) { const v = [...a].sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; }

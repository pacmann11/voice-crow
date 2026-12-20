// The calm loop on the title (owner 19.12: «а озвучка есть? какая-нибудь не напряжная?» → «сделай для заставки»).
// Only on the title: in flight the microphone would hear it (the crow would climb by itself, the «тсс…» stretches
// would break), and on the result a shout restarts the game. While it plays the room's noise is not read (Voice.deafUntil).
// Made by tools/make_music.py: <name>.mp3 holds the loop and then its first half second again; <name>.json says how
// long the loop is. The loop runs from where the sound begins (an mp3 decoder may put a little silence first).

const VOL = 0.38;           // softer than the clicks and the fanfare: a background, not a tune to listen to

export class TitleMusic {
  constructor(ctx, base) {
    this.ctx = ctx; this.base = base; this.src = null; this.buf = null; this.loading = null; this.want = false;
    this.gain = ctx.createGain(); this.gain.gain.value = 0; this.gain.connect(ctx.destination);
  }

  load() {
    if (!this.loading) {
      this.loading = (async () => {
        const [meta, data] = await Promise.all([
          fetch(this.base + '.json').then((r) => r.json()), fetch(this.base + '.mp3').then((r) => r.arrayBuffer())]);
        const buf = await new Promise((res, rej) => this.ctx.decodeAudioData(data, res, rej));
        const ch = buf.getChannelData(0); let i = 0;
        while (i < ch.length && Math.abs(ch[i]) < 1e-4) i++;
        this.a = i / buf.sampleRate; this.b = Math.min(this.a + meta.loop, buf.duration); this.buf = buf;
      })().catch(() => { this.loading = null; });          // no music this time; the next title tries again
    }
    return this.loading;
  }

  get playing() { return !!this.src; }

  async play() {
    this.want = true;
    if (this.src) { this._fade(VOL, 0.8); return; }
    await this.load();
    if (!this.want || this.src || !this.buf) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.buf; s.loop = true; s.loopStart = this.a; s.loopEnd = this.b;
    s.connect(this.gain); s.start(0, this.a); this.src = s;
    this._fade(VOL, 2.0);
  }

  // returns when the sound is gone (the room may be listened to from then on)
  stop(fade = 0.25) {
    this.want = false;
    if (!this.src) return this.ctx.currentTime;
    const s = this.src; this.src = null; this._fade(0, fade);
    const end = this.ctx.currentTime + fade + 0.05;
    try { s.stop(end); } catch (e) { /* already stopped */ }
    return end;
  }

  _fade(v, sec) {
    const g = this.gain.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(v, t + sec);
  }
}

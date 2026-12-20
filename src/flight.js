// Flight: the bird's physics, the endless course of gates, collisions against the painted rocks'
// outlines, and an autopilot. Pure logic — the same code runs the game, the title-screen demo and
// the headless fairness check (tools/check_flight.mjs).
import { clamp, lerp, mulberry32 } from './util.js?v=202612201439';

export const H = 1080;            // logical screen height; everything is laid out in these units
export const STEP = 1 / 120;
export const PX_PER_M = 60;

export const F = {
  // owner 18.12: «реакция заторможенная» — the bird answers the voice about twice as fast now: stronger
  // gravity and lift with stronger air drag (velocity settles in ~0.2 s instead of ~0.5 s); the top climb
  // and fall speeds stay about the same (G / DRAG ≈ 560 px/s)
  G: 2700, DRAG: 4.8,
  HOVER: 0.5,                     // voice level that holds altitude; below it the bird sinks, above it climbs
  N_MAX: 1.25,                    // a full scream
  SPEED0: 400, SPEED1: 540, RAMP_M: 1500,
  HIT_R: 19,                      // the body only — tail streamers and wing tips don't count
  GAP0: 450, GAP1: 345,
  CUT: 70, MAX_W: 440,
  INTRO: 1500,                    // free air before the first rock (~3.7 s; was 1900)
};

// Eagles: in a wide stretch between two gates an eagle flies slowly toward the crow and drifts to its
// height, trying to block the way. Close up it stops adjusting (commits), so there is always time to
// go over or under it. Only its body is lethal, like the crow's.
export const E = {
  RX: 52, RY: 26,                 // body ellipse
  VX: -60,                        // flies slowly toward the crow (world px/s)
  TRACK: 100,                     // how fast it drifts to the crow's height, px/s — far slower than the crow
  COMMIT: 420,                    // closer than this it holds its height
  WAKE: 1700,                     // starts moving when the crow is this far
  ZONE: 640,                      // extra free air given to a gate with an eagle
  // owner 20.12 «убедись, что достаточное количество орлов за игру»: before, half the flights met their first eagle only
  // after 23 s (most flights are shorter) → the first one now always comes at gate FIRST_K (~7 s in), then one at least
  // EVERY gates apart with chance P0 + P1·difficulty, and from PAIR_D on sometimes two in a row (a slalom; one «КАР!»
  // scares both)
  FIRST_K: 2, EVERY: 4, P0: 0.3, P1: 0.16,
  PAIR_D: 0.12, PAIR_P0: 0.22, PAIR_P1: 0.3, PAIR_DX: 440,
};

export const speedAt = (x) => lerp(F.SPEED0, F.SPEED1, clamp(x / (F.RAMP_M * PX_PER_M), 0, 1));
// off: where on the course the flight starts (a later world, owner 19.12); x counts from the start of this flight.
// g: the world's gravity (Space is lighter)
export const newBird = (off = 0) => ({ x: 0, y: H * 0.5, vy: 0, off, g: 1 });
// how far the bird moves vertically in t seconds from level flight, heading for terminal speed vt
const travel = (vt, t) => vt * (t - (1 - Math.exp(-F.DRAG * t)) / F.DRAG);

export function stepBird(b, n, dt = STEP, ceiling = 26) {
  b.vy += F.G * (b.g || 1) * (1 - clamp(n, 0, F.N_MAX) / F.HOVER) * dt;
  b.vy -= b.vy * F.DRAG * dt;
  b.y += b.vy * dt;
  if (b.y < ceiling) { b.y = ceiling; if (b.vy < 0) b.vy = 0; }      // the sky has a soft ceiling
  b.x += speedAt(b.x + (b.off || 0)) * dt;
}

export class Course {
  // sprites: { top: [...], bottom: [...] } sorted short → long, each { w, h, tip, prof }
  // ext: the visible sky, { top, bot } in logical px — 0…1080 on a wide screen, taller on an upright phone.
  // The gates always sit inside 0…1080; on a tall screen only the rocks get longer.
  // intro: free air before the first rock (longer for a player who has never been heard yet).
  // worlds: [{ x0, sp, grav, hush }] — where each world starts on the course, its rocks, its gravity, whether it asks
  // for silence more often; or just one set of rocks (one world, as before). off: where on the course this flight
  // starts — a flight from a later world is as hard and as fast as that world. Rocks and gates keep flight
  // coordinates (from 0); difficulty, speed and the world come from off + x.
  constructor(seed, worlds, ext = { top: 0, bot: H }, intro = F.INTRO, off = 0) {
    this.r = mulberry32(seed); this.ext = ext; this.intro = intro; this.off = off;
    this.worlds = Array.isArray(worlds) ? worlds : [{ x0: 0, sp: worlds, grav: 1 }];
    this.ready = (wi) => true;               // the scene tells which worlds' pictures have come; others borrow rocks
    this.obs = []; this.gates = []; this.eagles = [];
    this.x = intro - 480; this.c = H * 0.5; this.k = 0; this.quiet = 0; this.id = 0;      // x of the last gate placed
    this.lastEagle = -99;
  }

  rand(a, b) { return a + (b - a) * this.r(); }
  ensure(xAhead) { while (this.x < xAhead) this._gate(); }
  prune(xBehind) {
    this.obs = this.obs.filter((o) => o.left + o.w > xBehind);
    this.gates = this.gates.filter((g) => g.x > xBehind);
    this.eagles = this.eagles.filter((e) => e.x > xBehind && !(e.stun > 3));
  }

  // the eagles move (only those the crow is about to meet)
  update(b, dt) {
    for (const e of this.eagles) {
      if (e.stun) {                                // scared off by a «КАР!»: tumbles away and falls out of the sky
        e.stun += dt; e.vy += 1700 * dt; e.y += e.vy * dt; e.x += e.vx * dt; e.rot += e.spin * dt; e.t += dt;
        continue;
      }
      const ahead = e.x - b.x;
      if (!e.awake && ahead < E.WAKE) e.awake = true;
      if (!e.awake) continue;
      e.x += E.VX * dt; e.t += dt;
      if (ahead > E.COMMIT) e.y += clamp(clamp(b.y, e.lo, e.hi) - e.y, -E.TRACK * dt, E.TRACK * dt);
    }
  }

  // «КАР!» (owner 19.12): every eagle on screen ahead of the crow — or just behind it — is scared off. → how many
  scare(b, ahead = 1900) {
    let n = 0;
    for (const e of this.eagles) {
      const d = e.x - b.x;
      if (e.stun || d < -260 || d > ahead) continue;
      const R = Math.random;                         // not the course's own dice: the same seed keeps the same course
      e.stun = 1e-4; e.awake = true; e.vy = -520 - R() * 160; e.vx = 150 + R() * 120; e.rot = 0; e.spin = (R() < 0.5 ? -1 : 1) * (7 + R() * 4);
      n++;
    }
    return n;
  }

  worldOf(x) { let i = 0; while (i < this.worlds.length - 1 && this.off + x >= this.worlds[i + 1].x0) i++; return i; }

  _gate() {
    const wx = this.off + this.x, d = clamp(wx / (PX_PER_M * 1500), 0, 1), speed = speedAt(wx);
    const W = this.worlds[this.worldOf(this.x)], G = F.G * (W.grav || 1);
    const gap = lerp(F.GAP0, F.GAP1, d) * this.rand(0.96, 1.08);
    let spacing = lerp(545, 415, d) * this.rand(0.93, 1.12), dc, cue = null, eagle = false;
    const prevX = this.x, prevC = this.c;
    // a new world begins between this gate and the next: a breath of free air (its name is on screen), nothing tricky
    const next = this.worlds.find((w) => w.x0 > wx && w.x0 <= wx + spacing + 700);
    if (next) {
      spacing = next.x0 - wx + 700;
      this.quiet = 0;
      dc = this.rand(-1, 1) * 60;
    }
    this.quiet++;
    if (!next && this.k > 3 && this.quiet >= 4 && this.k - this.lastEagle >= 2 && this.r() < 0.22 + 0.12 * d + (W.hush ? 0.12 : 0)) {
      // a conductor's moment: a sudden climb ("scream!") or a sudden dive ("shh…"); the Library asks for silence more
      const up = this.c > H * 0.56 ? true : this.c < H * 0.42 ? false : this.r() < (W.hush ? 0.3 : 0.55);
      dc = (up ? -1 : 1) * this.rand(250, 320);
      cue = up ? 'scream' : 'hush'; this.quiet = 0;
      // room to make it: a scream climbs faster than silence sinks
      const vt = up ? (G * (1.15 / F.HOVER - 1)) / F.DRAG : G / F.DRAG;
      let t = 0.5; while (0.62 * travel(vt, t) < Math.abs(dc) && t < 3) t += 0.05;
      spacing = Math.max(spacing, speed * t + 170);
    } else if (!next) {
      // an eagle: never next to a sudden cue, and the gate after it comes later
      eagle = (this.k === E.FIRST_K && this.lastEagle < 0)
        || (this.k > E.FIRST_K && this.k - this.lastEagle >= E.EVERY && this.quiet >= 2 && this.r() < E.P0 + E.P1 * d);
      if (eagle) {
        spacing += E.ZONE; this.lastEagle = this.k;            // (the cues keep their own count: no cue right after an eagle)
        // pairs only where the crow is as quick as usual (Space's light gravity makes it slower to swerve)
        if (d >= E.PAIR_D && (W.grav || 1) >= 1 && this.r() < E.PAIR_P0 + E.PAIR_P1 * d) { eagle = 2; spacing += E.PAIR_DX; }
      }
      const t = Math.max(0.2, (spacing - 170) / speed), most = 0.6 * travel(G / F.DRAG, t);   // an ordinary gate needs no shouting
      dc = this.rand(-1, 1) * Math.min(lerp(95, 185, d), most);
    }
    this.x += spacing;
    const c = clamp(this.c + dc, 300, 780), moved = c - this.c;
    const both = !next && this.k > 1 && this.r() < lerp(0.4, 0.82, d);
    const top = both || (cue ? cue === 'hush' : moved > 0), bottom = both || !top;
    if (top) this._put('top', this.x + (both ? this.rand(-26, 26) : 0), c - gap / 2);
    if (bottom) this._put('bottom', this.x + (both ? this.rand(-26, 26) : 0), c + gap / 2);
    this.gates.push({ x: this.x, c, gap, cue, top, bottom, k: this.k });
    if (eagle) {
      const lo = clamp(Math.min(prevC, c) - 230, 150, 930), hi = clamp(Math.max(prevC, c) + 230, 150, 930);
      const x1 = prevX + (spacing - (eagle === 2 ? E.PAIR_DX : 0)) * 0.58;
      this.eagles.push({ id: this.id++, x: x1, y: lerp(prevC, c, 0.58), lo, hi, awake: false, t: this.r() * 10 });
      // the second of a pair starts on the other side of the way and comes a moment later
      if (eagle === 2) {
        const mid = (lo + hi) / 2, y1 = this.eagles[this.eagles.length - 1].y;
        this.eagles.push({ id: this.id++, x: x1 + E.PAIR_DX, y: clamp(y1 < mid ? y1 + 260 : y1 - 260, lo, hi), lo, hi, awake: false, t: this.r() * 10 });
      }
    }
    this.c = c; this.k++;
  }

  _put(side, x, tip, flip = this.r() < 0.5, wi = this.worldOf(x)) {
    while (wi > 0 && !this.ready(wi)) wi--;                       // its pictures haven't come: the rocks of the world before
    const list = this.worlds[wi].sp[side], len = side === 'top' ? tip - this.ext.top : this.ext.bot - tip;
    const si = len < 300 ? 0 : len < 520 ? Math.min(1, list.length - 1) : list.length - 1, s = list[si];
    const h = len + F.CUT, w = Math.min((h * s.w) / s.h, F.MAX_W), tipU = flip ? 1 - s.tip : s.tip;
    const prof = flip ? s.prof.map((q) => q && [1 - q[1], 1 - q[0]]) : s.prof;        // mirrored rocks: twice the variety
    this.obs.push({ id: this.id++, side, x, tip, si, flip, wi, w, h, left: x - tipU * w, top: side === 'top' ? tip - h : tip, prof });
  }

  // the screen changed shape (the phone was turned): same gates, rocks rebuilt to the new edges
  relayout(ext) {
    const old = this.obs; this.ext = ext; this.obs = [];
    for (const o of old) this._put(o.side, o.x, o.tip, o.flip, o.wi);
  }
}

const RING = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [0.7, -0.7], [-0.7, 0.7], [-0.7, -0.7]];

// Does the bird's body touch this rock? Tested against the sprite's outline, row by row.
export function touches(o, bx, by, r = F.HIT_R) {
  if (bx + r < o.left || bx - r > o.left + o.w || by + r < o.top || by - r > o.top + o.h) return false;
  const n = o.prof.length;
  for (const [dx, dy] of RING) {
    const x = bx + dx * r, y = by + dy * r, v = (y - o.top) / o.h;
    if (v < 0 || v >= 1) continue;
    const row = o.prof[Math.floor(v * n)];
    if (!row) continue;
    const u = (x - o.left) / o.w;
    if (u >= row[0] && u <= row[1]) return true;
  }
  return false;
}

// does the bird's body touch the eagle's body?
export function hitsEagle(e, bx, by, r = F.HIT_R) {
  const dx = (bx - e.x) / (E.RX + r), dy = (by - e.y) / (E.RY + r);
  return dx * dx + dy * dy < 1;
}

// → null, or what ended the flight: { why: 'top' | 'bottom' | 'floor' | 'eagle', o }
export function crashOf(b, course) {
  if (b.y > course.ext.bot + 70) return { why: 'floor', o: null };
  for (const o of course.obs) if (touches(o, b.x, b.y)) return { why: o.side, o };
  for (const e of course.eagles) if (!e.stun && hitsEagle(e, b.x, b.y)) return { why: 'eagle', o: e };
  return null;
}

// Autopilot: steers like a voice would — the level can't change instantly.
export class Bot {
  constructor() { this.n = F.HOVER; this.side = new Map(); }
  target(b, course) {
    // an eagle ahead: pick a side once (toward the next gate, if there is room) and pass it with a margin
    const e = course.eagles.find((q) => !q.stun && q.x > b.x - 70 && q.x - b.x < 560);
    if (e) {
      let s = this.side.get(e.id);
      if (s === undefined) {
        const next = course.gates.find((q) => q.x > e.x), off = E.RY + F.HIT_R + 80;
        s = next && next.c < e.y ? -1 : 1;
        if (e.y + s * off < course.ext.top + 90 || e.y + s * off > Math.min(course.ext.bot, H + 40) - 60) s = -s;
        this.side.set(e.id, s);
      }
      return e.y + s * (E.RY + F.HIT_R + 80);
    }
    const g = course.gates.find((q) => q.x > b.x - 40);
    if (!g) return H * 0.5;
    return g.top && !g.bottom ? g.c + 46 : g.bottom && !g.top ? g.c - 46 : g.c;
  }
  input(b, course, dt = STEP) {
    const want = F.HOVER * (1 + (b.y - this.target(b, course)) * 0.0085 + b.vy * 0.0026);
    this.n += (clamp(want, 0, 1.15) - this.n) * Math.min(1, dt / 0.07);
    return this.n;
  }
}

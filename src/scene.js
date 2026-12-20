// Draws the flight: painted backdrop with a slow drift, cloud layers, the rocks with their coral
// danger rim, the song ribbon along the path really flown, the swallow, feathers, and the morning
// mist that opens around the bird as the voice gets louder. Logical units: height 1080.
import { mulberry32, clamp, lerp } from './util.js?v=202612201439';
import { H, E } from './flight.js?v=202612201439';
import { WORLDS } from './worlds.js?v=202612201439';

const CORAL = '#ff6a5c';
const TILE = 1800;                       // width of the repeating cloud tiles, logical px
const BIRD_W = 206;                    // on-screen width of the gliding pose; the other poses keep the same scale
const EAGLE_W = 320;                   // the eagle's gliding pose on screen: bigger than the crow
// upright phones: the view is UP_W logical px wide and the crow flies at UP_BIRD of it — about 1060 px of air ahead,
// ~2–2.7 s to react (was 1000 and 0.25: 750 px, 1.4–1.9 s — owner 18.12: «препятствия надо раньше показывать»)
const UP_W = 1250, UP_BIRD = 0.15;
// the poster title: warm yellow paper, ink, one coral accent (the same yellow as the main button)
const POSTER = '#f2c14e', INK = '#17122e', CREAM = '#fff8ee', POSTER_FONT = "'Unbounded', 'Golos', sans-serif";
// The title is variant D «Разрыв» (owner 19.12): the yellow poster with the name as a volume meter, caught at the top
// of a scream, is torn open; behind it the real flight world (rocks only at the sides — «скала не за вороной»), and the
// painted crow bursts out of it, eyes popping. Still, no animation. T_PEAK fixes the little wobbles of the letters.
const T_PEAK = 3.2;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
// One file. A weak mobile connection must never freeze the loading screen (owner 18.12: stuck on «Ворона прочищает
// горло…»): a request that fails or hangs is given up after a while and asked for again, three times in all.
const again = (src) => src.split('?')[0] + '?retry=' + Date.now();
const load = (src, tries = 3, wait = 20000) => new Promise((res, rej) => {
  const i = new Image(); let over = false;
  const end = (ok) => {
    if (over) return; over = true; clearTimeout(timer); i.onload = i.onerror = null;
    if (ok) return res(i);
    if (tries <= 1) return rej(new Error('image ' + src.split('?')[0]));
    load(again(src), tries - 1, wait * 1.5).then(res, rej);
  };
  const timer = setTimeout(() => end(false), wait);
  i.onload = () => end(true); i.onerror = () => end(false); i.src = src;
});
const getJson = (src, tries = 3, wait = 15000) => {
  const ac = typeof AbortController === 'function' ? new AbortController() : null, timer = setTimeout(() => ac && ac.abort(), wait);
  return fetch(src, ac ? { signal: ac.signal } : undefined).then((r) => { clearTimeout(timer); if (!r.ok) throw new Error(src + ' ' + r.status); return r.json(); })
    .catch((e) => { clearTimeout(timer); if (tries <= 1) throw e; return getJson(again(src), tries - 1, wait * 1.5); });
};
const counted = (p, step) => (step ? p.then((v) => { step(); return v; }) : p);

// First only the title: the crow and the world for the way the phone is held now (≈ 100 KB), so it shows quickly even
// on a slow phone. step(done, total) moves the loading bar.
const upright = () => innerHeight > innerWidth * 1.05;
export async function loadTitleAssets(step) {
  const meta = await getJson('assets/title/tear.json');
  if (step) step(1, 5);
  let k = 1;
  // a picture that never comes doesn't keep the game shut: the title then shows without it (paper, a plain sky)
  await Promise.all([meta.crow, meta.rock, meta.rock2, meta[upright() ? 'up' : 'wide']].filter(Boolean).map(async (m) => {
    m.img = await load('assets/title/' + m.f).catch((e) => { console.warn(e.message); return null; }); if (step) step(++k, 5);
  }));
  return { tear: meta };
}
// the world for the other way of holding the phone, once the title is on screen
export function loadTitleWorld(A) {
  const T = A && A.tear; if (!T) return Promise.resolve();
  return Promise.all(['up', 'wide'].filter((k) => !T[k].img).map(async (k) => { T[k].img = await load('assets/title/' + T[k].f); }));
}

// Then the flight, while the player reads the title: the crow, the eagle, the rocks' shapes of all ten worlds (so a
// flight can be laid out ahead), and the pictures of the world the flight starts in and the one after it — every
// file at once, not one after another. The other worlds come while flying (loadWorld). step(done, total) moves the
// bar under the Play button.
// hero: which character flies — 'crow', or a character from assets/chars/<id>/ (the same eight poses)
export async function loadGameAssets(step, first = [0, 1], hero = 'crow') {
  let done = 0, total = 30;
  const tick = (p) => p.then((v) => { done++; if (step) step(done, total); return v; });
  const dir = hero && hero !== 'crow' ? `assets/chars/${hero}/` : 'assets/bird/';
  const [worlds, bird, eagle] = await Promise.all([tick(getJson('assets/worlds/index.json')), tick(getJson(dir + 'meta.json')),
    tick(getJson('assets/eagle/meta.json'))]);
  const files = [...bird.map((b) => [b, dir + b.f]), ...eagle.map((e) => [e, 'assets/eagle/' + e.f])];
  const mine = [...new Set(first)].filter((i) => worlds[i]);
  total = 3 + files.length + mine.reduce((n, i) => n + 1 + worlds[i].top.length + worlds[i].bottom.length, 0);
  await Promise.all([...files.map(async ([o, src]) => { o.img = await tick(load(src)); }), ...mine.map((i) => loadWorld({ worlds }, i, tick))]);
  return { worlds, bird, eagle };
}

// another character chosen in the shop: only its eight poses
export async function loadHero(hero) {
  const dir = hero && hero !== 'crow' ? `assets/chars/${hero}/` : 'assets/bird/';
  const bird = await getJson(dir + 'meta.json');
  await Promise.all(bird.map(async (b) => { b.img = await load(dir + b.f); }));
  return bird;
}

// one world's pictures (its backdrop and rocks); the same promise for a world already on its way
export function loadWorld(A, i, tick = (p) => p) {
  const w = A.worlds && A.worlds[i];
  if (!w) return Promise.resolve();
  if (!w.loading) {
    const dir = `assets/worlds/${w.id}/`, rocks = [...w.top, ...w.bottom];
    w.loading = Promise.all([tick(load(dir + w.bg)).then((img) => { w.bgImg = img; }), ...rocks.map(async (m) => { m.img = await tick(load(dir + m.f)); })])
      .then(() => { w.ready = true; })
      .catch((e) => { w.loading = null; throw e; });
  }
  return w.loading;
}

// The eagle's wingbeat (owner 20.12: «махание крыльев орлу сделал бы более естественные»): a golden eagle soars and
// beats its wings only now and then — two slow strong beats, then a glide on level wings. A beat: the downstroke is
// quicker than the recovery; the body lifts a little on each downstroke and drifts gently while gliding. Frames (the
// wingbeat sheet, assets/eagle/f0…f5): 0 wings high · 1 high · 2 level (glide) · 3 high · 4 down · 5 half up.
const W_BEAT = 0.62, W_BEATS = 2, W_GLIDE = 1.35, W_DOWN = [0, 1, 5, 2, 4], W_UP = [4, 2, 5, 3];
const W_START = 0.6, W_END = 0.36, W_FLAP = (W_BEATS - W_START + W_END) * W_BEAT, W_CYC = W_FLAP + W_GLIDE;
function eagleWing(t, busy) {
  if (busy) {                                                         // holding its height in front of the crow: beat after beat
    const ph = (((t / W_BEAT) % 1) + 1) % 1;
    return { k: ph < 0.45 ? W_DOWN[Math.min(4, Math.floor((ph / 0.45) * 5))] : W_UP[Math.min(3, Math.floor(((ph - 0.45) / 0.55) * 4))], bob: -6 * Math.sin(2 * Math.PI * ph) };
  }
  const u = ((t % W_CYC) + W_CYC) % W_CYC;
  const env = clamp(Math.min(u, W_FLAP - u) / 0.18, 0, 1);          // the beat's lift fades in and out at the burst's edges
  const drift = 3 * Math.sin(t * 2.1) * (1 - env);
  if (u >= W_FLAP) return { k: 2, bob: drift };
  const ph = (W_START + u / W_BEAT) % 1;                             // the burst starts on the way up from level wings…
  const k = ph < 0.45 ? W_DOWN[Math.min(4, Math.floor((ph / 0.45) * 5))] : W_UP[Math.min(3, Math.floor(((ph - 0.45) / 0.55) * 4))];
  return { k, bob: -6 * Math.sin(2 * Math.PI * ph) * env + drift };  // …and ends on the way down, at level wings
}

export class Scene {
  constructor(cv, A) {
    this.cv = cv; this.g = cv.getContext('2d'); this.A = A;
    this.dressed = new Map(); this.feathers = [];
    // the still title is drawn once; a browser may wipe a canvas in the background, so it is drawn again on return
    const redraw = () => { this._tkey = null; };
    cv.addEventListener('contextrestored', redraw);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) redraw(); });
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // the buffer follows the canvas's own box on screen (the visible part of the page), not innerWidth/innerHeight
    const cw = this.cv.clientWidth || innerWidth, ch = this.cv.clientHeight || innerHeight;
    this.cv.width = Math.round(cw * dpr); this.cv.height = Math.round(ch * dpr);
    // wide screens: 1080 logical px tall. Upright phones: at least UP_W logical px wide, the sky simply gets taller.
    this.s = Math.min(this.cv.height / H, this.cv.width / UP_W); this.W = this.cv.width / this.s;
    this.Hv = this.cv.height / this.s; this.top = -(this.Hv - H) / 2; this.bot = H - this.top;
    this.upright = this.Hv > H * 1.15; this.birdX = this.W * (this.upright ? UP_BIRD : 0.3);
    this.dressed.clear();
    this._tkey = null; this._rocks = new Map();                           // a new buffer is blank: the title is drawn again
    this.fog = canvas(this.cv.width / 2, this.cv.height / 2);             // half resolution: mist is soft anyway
    this.tiles = new Map(); this.tinted = new Map();                     // per world: cloud bands and mist, the lit crow
    this.cloudFront = this._tiles(0).front;                               // the title's clouds (Dawn)
    this._prepGame();
  }

  // the flight's pictures came (they load while the title is on screen)
  addGame(G) { Object.assign(this.A, G); this._prepGame(); }

  // a world's cloud bands and mist, in its own colours (made the first time the world is drawn)
  _tiles(wi) {
    let t = this.tiles.get(wi);
    if (!t) {
      const p = WORLDS[wi].pal;
      t = { back: this._cloudTile(7, p.back, 0.3, 1), front: this._cloudTile(13, p.front, 0.2, 1.25), wisps: this._wispTile(31, p.wisp) };
      this.tiles.set(wi, t);
    }
    return t;
  }

  // the crow lit by the world's light
  _birds(wi) {
    let b = this.tinted.get(wi);
    if (!b && this.A.bird) {
      b = this.A.bird.map((m) => {
        const c = canvas(m.w, m.h), x = c.getContext('2d');
        x.drawImage(m.img, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = WORLDS[wi].pal.bird; x.fillRect(0, 0, m.w, m.h);
        return c;
      });
      this.tinted.set(wi, b);
    }
    return b;
  }

  _prepGame() {
    if (!this.A.bird) return;
    this.tinted.clear();
    // eagles carry the same danger treatment as the rocks
    const ek = EAGLE_W / this.A.eagle[1].w;
    this.eagles = this.A.eagle.map((m) => Object.assign(this._danger(m.img, m.w * ek, m.h * ek, false), { m, w0: m.w * ek, h0: m.h * ek }));
  }

  // a band of puffy cloud tops with a solid body under it, tileable left to right
  _cloudTile(seed, cols, hFrac, scale) {
    const s = this.s, top = 120 * scale, th = H * hFrac + top, c = canvas(TILE * s, th * s), g = c.getContext('2d'), r = mulberry32(seed);
    g.scale(s, s);
    const puff = (x, y, rad) => {
      for (const dx of [-TILE, 0, TILE]) {
        const rg = g.createRadialGradient(x + dx, y, 0, x + dx, y, rad);
        rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.68, 'rgba(255,255,255,0.92)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = rg; g.beginPath(); g.arc(x + dx, y, rad, 0, 7); g.fill();
      }
    };
    for (let i = 0; i < 46; i++) puff(r() * TILE, top + r() * 44 * scale, (40 + r() * 52) * scale);
    for (let i = 0; i < 46; i++) puff(r() * TILE, top + (48 + r() * 40) * scale, (50 + r() * 54) * scale);
    const body = g.createLinearGradient(0, top + 20 * scale, 0, top + 100 * scale);
    body.addColorStop(0, 'rgba(255,255,255,0)'); body.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = body; g.fillRect(0, top + 20 * scale, TILE, th);
    g.globalCompositeOperation = 'source-in';
    const gr = g.createLinearGradient(0, 0, 0, th);
    gr.addColorStop(0, cols[0]); gr.addColorStop(0.45, cols[1]); gr.addColorStop(1, cols[2]);
    g.fillStyle = gr; g.fillRect(0, 0, TILE, th);
    c.top = top; c.th = th;
    return c;
  }

  // drifting shreds of mist, tileable, drawn small and stretched
  _wispTile(seed, rgb = [240, 230, 246]) {
    const k = this.s / 2, c = canvas(TILE * k, H * k), g = c.getContext('2d'), r = mulberry32(seed);
    g.scale(k, k);
    for (let i = 0; i < 70; i++) {
      const x = r() * TILE, y = r() * H, rx = 150 + r() * 320, ry = 26 + r() * 60, a = 0.25 + r() * 0.5;
      for (const dx of [-TILE, 0, TILE]) {
        g.save(); g.translate(x + dx, y); g.scale(1, ry / rx);
        const rg = g.createRadialGradient(0, 0, 0, 0, 0, rx);
        rg.addColorStop(0, `rgba(${rgb},${a})`); rg.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = rg; g.beginPath(); g.arc(0, 0, rx, 0, 7); g.fill(); g.restore();
      }
    }
    return c;
  }

  _tile(img, offset, y, alpha = 1) {            // y = where the cloud tops sit
    const g = this.g, off = ((offset % TILE) + TILE) % TILE;
    g.globalAlpha = alpha;
    for (let x = -off; x < this.W; x += TILE) g.drawImage(img, x, y - img.top, TILE + 0.5, img.th);
    g.globalAlpha = 1;
  }

  _cover(img, panX = 0.5, panY = 0.5, zoom = 1) {
    const sc = Math.max(this.W / img.width, this.Hv / img.height) * zoom, w = img.width * sc, h = img.height * sc;
    this.g.drawImage(img, (this.W - w) * panX, this.top + (this.Hv - h) * panY, w, h);
  }

  _begin() { this.g.setTransform(this.s, 0, 0, this.s, 0, -this.top * this.s); }      // logical y = top sits at the screen's top edge

  // The one danger treatment: the painted rock, shaded slightly toward indigo, with a glowing coral rim.
  _dress(o) {
    let d = this.dressed.get(o.id);
    if (!d) { d = this._danger(this.A.worlds[o.wi][o.side][o.si].img, o.w, o.h, o.flip, WORLDS[o.wi].pal.rock); this.dressed.set(o.id, d); }
    return d;
  }

  // any painted hazard at its size on screen (logical w × h): tinted body + coral rim, and the rim alone
  // (drawn again above the mist so danger stays readable)
  _danger(img, lw, lh, flip, tint = 'rgba(54,30,104,0.24)') {
    const s = this.s, w = lw * s, h = lh * s, pad = Math.ceil(44 * s);
    const src = canvas(w, h), cx = src.getContext('2d');
    if (flip) { cx.translate(src.width, 0); cx.scale(-1, 1); }
    cx.drawImage(img, 0, 0, src.width, src.height);
    const sil = canvas(w, h), sx = sil.getContext('2d');
    sx.drawImage(src, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = CORAL; sx.fillRect(0, 0, sil.width, sil.height);
    const ring = canvas(w + pad * 2, h + pad * 2), rx = ring.getContext('2d');
    rx.shadowColor = 'rgba(255,106,92,0.85)'; rx.shadowBlur = 28 * s; rx.drawImage(sil, pad, pad); rx.shadowBlur = 0;
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; rx.drawImage(sil, pad + Math.cos(a) * 4.6 * s, pad + Math.sin(a) * 4.6 * s); }
    const full = canvas(ring.width, ring.height), fx = full.getContext('2d');
    fx.drawImage(ring, 0, 0);
    const body = canvas(w, h), bx = body.getContext('2d');
    bx.drawImage(src, 0, 0); bx.globalCompositeOperation = 'source-atop'; bx.fillStyle = tint; bx.fillRect(0, 0, body.width, body.height);
    fx.drawImage(body, pad, pad);
    rx.globalCompositeOperation = 'destination-out'; rx.drawImage(sil, pad, pad);     // rim only: stays readable inside the mist
    return { full, ring, pad: pad / s, w: full.width / s, h: full.height / s };
  }

  // logical (screen-relative x, world y) → CSS px on the page
  toCss(x, y) { const k = this.s * (this.cv.clientWidth / this.cv.width || 1); return { x: x * k, y: (y - this.top) * k }; }

  forget(alive) { for (const id of this.dressed.keys()) if (!alive.has(id)) this.dressed.delete(id); }

  burst(x, y, n, speed = 360, cols = ['#1f1f26', '#34343d', '#5b5b66', '#9a9aa4', '#c8c8cf']) {      // a hooded crow's feathers: black and ash grey
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.9);
      this.feathers.push({ x, y, vx: Math.cos(a) * v - 120, vy: Math.sin(a) * v - 140, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12,
        life: 0, max: 1.2 + Math.random() * 1.1, size: 9 + Math.random() * 13, col: cols[(Math.random() * cols.length) | 0] });
    }
  }

  update(dt) {
    for (const f of this.feathers) {
      f.life += dt; f.vy += 420 * dt; f.vx *= 1 - 1.6 * dt; f.vy *= 1 - 1.9 * dt;
      f.x += f.vx * dt + Math.sin(f.life * 7 + f.rot) * 26 * dt; f.y += f.vy * dt; f.rot += f.vr * dt;
    }
    this.feathers = this.feathers.filter((f) => f.life < f.max);
  }

  // The title (variant D «Разрыв»): the flight world, the torn edge, the yellow paper above it with the name, the
  // crow bursting out of the world onto the paper, yelling in a speech bubble. Upright: the name in the free band
  // between the kicker and the one-line rule (band: fractions of the screen height, measured from the page), the
  // tear under it, the rule and the button on the world. Wide: the words on the paper at the left, the name at the
  // right, the button on the world at the bottom. Drawn again only when something changes (size, band, words, a font
  // or a picture arriving).
  title(band = null, word = 'ГРОМЧЕ', pop = 'А-А-А!') {
    const bd = band || { a: 0.18, b: 0.7 }, T = this.A.tear, up = this.Hv > this.W * 1.05;
    const world = T && (up ? T.up : T.wide), alt = T && (up ? T.wide : T.up), have = (m) => !!(m && m.img);
    const font = !document.fonts || !document.fonts.check || document.fonts.check(`800 100px ${POSTER_FONT}`, word);
    const key = [this.cv.width, this.cv.height, bd.a.toFixed(4), bd.b.toFixed(4), word, pop, font, have(T && T.crow), have(T && T.rock), have(T && T.rock2), have(world), have(alt)].join('|');
    if (key === this._tkey) return;
    this._tkey = key;
    this._begin();
    const g = this.g, W = this.W, top = this.top, Hv = this.Hv, bot = top + Hv, pu = Math.min(W, Hv) / 393, t = T_PEAK;
    // where things go (from the mock-up concept/v4_covers/covers.html?v=d)
    let yT, R, crow, side;
    if (up) {
      const yA = top + bd.a * Hv, bH = (bd.b - bd.a) * Hv;
      yT = yA + bH * 0.59;
      R = { x0: W * 0.07, x1: W * 0.93, y0: yA + bH * 0.03, base: yA + bH * 0.31 };
      const cw = Math.min(W * 0.62, bH * 0.64);
      // a little left of the middle: the crow's weight right over the rock it sits on (owner 19.12: «ворону левее»)
      crow = { x: W * 0.5 - cw * 0.094, y: yT, w: cw, rot: -0.24 };
      // the other rock: lower and wider than the one the crow sits on, at the right edge, its slope going off screen
      side = { rk: 'rock2', x: W * 0.84, y: yT + (bot - yT) * 0.38, w: W * 0.44 };
    } else {
      yT = top + Hv * 0.6;
      R = { x0: W * 0.5, x1: W * 0.95, y0: top + Hv * 0.08, base: top + Hv * 0.37 };
      const cw = Math.min(W * 0.24, Hv * 0.5);
      crow = { x: W * 0.79 - cw * 0.094, y: top + Hv * 0.63, w: cw, rot: -0.24 };
      side = { rk: 'rock', x: W * 0.09, y: top + Hv * 0.7, w: Math.min(W * 0.11, Hv * 0.26) };
    }
    // 1. the flight world under the tear, its bottom on the screen's bottom
    const wi = have(world) ? world : have(alt) ? alt : null;
    if (wi) {
      const s = Math.max(W / wi.w, (bot - yT + 60 * pu) / wi.h), dw = wi.w * s, dh = wi.h * s;
      g.drawImage(wi.img, (W - dw) / 2, bot - dh, dw, dh);
    } else {
      const gr = g.createLinearGradient(0, yT, 0, bot); gr.addColorStop(0, '#c9bce6'); gr.addColorStop(1, '#f6d6d2'); g.fillStyle = gr; g.fillRect(-2, yT - 60 * pu, W + 4, bot - yT + 62 * pu);
    }
    // the rocks from below, as in the flight: one at the left edge, and one the crow sits on — its tip hidden right
    // behind the crow's backside (owner 19.12: «как будто ворона сидит попкой на скале»: the rock behind, the crow in front)
    const rk = T && T.rock, cm = T && T.crow;
    if (have(rk) && cm) {
      const kw = crow.w, kh = kw * cm.h / cm.w, lx = (cm.butt[0] - 0.5) * kw, ly = (cm.butt[1] - 0.5) * kh, c0 = Math.cos(crow.rot), s0 = Math.sin(crow.rot);
      const r2 = have(T[side.rk]) ? T[side.rk] : rk;
      this._rock(r2, side.x, side.y, side.w, true, bot + 40 * pu);
      this._rock(rk, crow.x + lx * c0 - ly * s0, crow.y + lx * s0 + ly * c0, up ? W * 0.24 : Math.min(W * 0.12, Hv * 0.28), false, bot + 40 * pu);
      this._tile(this.cloudFront, 0, bot - H * 0.035, 0.97);                 // the clouds wrap the feet of the rocks
    }
    // dusk at the bottom: the rule and the button stay readable on it
    { const d0 = top + Hv * 0.7, gr = g.createLinearGradient(0, d0, 0, bot); gr.addColorStop(0, 'rgba(23,18,46,0)'); gr.addColorStop(1, 'rgba(23,18,46,0.62)'); g.fillStyle = gr; g.fillRect(-2, d0, W + 4, bot - d0 + 2); }
    // 2–3. the torn edge and the yellow paper above it
    this._tornPaper(g, W, top, Hv, yT, pu, () => this._grain());
    // 4. the name as a volume meter: set tight, as wide as the space, the letters pulled up (the right ones taller)
    const L = [...word], n = L.length, bw = R.x1 - R.x0;
    g.font = `800 100px ${POSTER_FONT}`; g.textBaseline = 'alphabetic'; g.textAlign = 'center';
    const w100 = L.map((ch) => g.measureText(ch).width), track = 4, F = 100 * bw / (w100.reduce((x, y) => x + y, 0) + track * (n - 1));
    const xs = []; { let x = R.x0; w100.forEach((w) => { xs.push(x + w * F / 200); x += (w + track) * F / 100; }); }
    g.font = `800 ${F}px ${POSTER_FONT}`;
    const cap = g.measureText(L[0]).actualBoundingBoxAscent || F * 0.72;
    const kmax = clamp((R.base - R.y0) / cap, 1.4, 2.8), kmin = kmax * 0.48;
    g.fillStyle = INK;
    L.forEach((ch, i) => {
      const k = kmin + (kmax - kmin) * clamp(0.6 + 0.4 * i / Math.max(1, n - 1) + 0.05 * Math.sin(t * 11 + i * 2.3), 0, 1);
      g.save(); g.translate(xs[i], R.base); g.scale(1, k); g.fillText(ch, 0, 0); g.restore();
    });
    // 5. the crow bursting out of the world
    const c = T && T.crow; let beak = null, eyes = null;
    if (have(c)) {
      const kw = crow.w, kh = kw * c.h / c.w, c0 = Math.cos(crow.rot), s0 = Math.sin(crow.rot);
      g.save(); g.translate(crow.x, crow.y); g.rotate(crow.rot);
      g.save(); g.shadowColor = 'rgba(23,18,46,0.35)'; g.shadowBlur = kw * 0.06 * this.s; g.shadowOffsetY = kw * 0.03 * this.s;
      g.drawImage(c.img, -kw / 2, -kh / 2, kw, kh); g.restore();
      g.restore();
      const at = (fx, fy) => { const x = (fx - 0.5) * kw, y = (fy - 0.5) * kh; return { x: crow.x + x * c0 - y * s0, y: crow.y + x * s0 + y * c0 }; };
      beak = at(c.tx, c.ty);
      eyes = Math.min(...[[0.74, 0.33], [0.86, 0.29], [0.95, 0.35]].map(([fx, fy]) => at(fx, fy).y));     // the top of the popping eyes
    }
    // 6. its scream in a speech bubble from the beak (owner 19.12: a «СОСЕДИ!» sticker under the name read as part of
    // it — «Громче соседи»). Above the head when there is room under the name, else beside the beak.
    if (beak) {
      g.font = `800 100px ${POSTER_FONT}`;
      const tw = g.measureText(pop).width / 100, hwk = tw / 2 + 0.7 + 0.77, hhk = 0.95 + 0.77;      // half sizes per 1 px of type
      const fsMax = up ? W * 0.052 : Hv * 0.05, fsMin = up ? W * 0.036 : Hv * 0.034;
      const fsAbove = Math.min(fsMax, (eyes - R.base) / (2 * hhk + 0.9), W * 0.94 / (2 * hwk));
      const fsSide = Math.min(fsMax, (W * 0.975 - beak.x) / (2 * hwk + 0.25));
      let fs, cx, cy;
      if (fsAbove >= fsMin || fsAbove >= fsSide) {
        fs = fsAbove; const hw = hwk * fs, hh = hhk * fs;
        cx = clamp(beak.x + hw * 0.3, hw + W * 0.03, W * 0.97 - hw); cy = eyes - fs * 0.45 - hh;
      } else {
        fs = fsSide; const hw = hwk * fs, hh = hhk * fs;
        cx = W * 0.975 - hw; cy = beak.y - hh * 0.55;
      }
      this._sticker(cx, cy, fs, -0.06, pop, beak);
    }
  }

  // the torn poster: the paper's white core shows in an uneven band along a jagged edge at yT, with a soft shadow on the
  // world under it and fibres; the yellow paper above it (grain() lays its printed grain while clipped to the paper)
  _tornPaper(g, W, top, Hv, yT, pu, grain) {
    const r = mulberry32(21), edge = [], step = 11 * pu;
    for (let x = -6 * pu, i = 0; x <= W + 6 * pu; x += step, i++) edge.push([x, yT + Math.sin(x / W * 5.3) * 15 * pu + (r() - 0.5) * 18 * pu + (i % 2 ? 7 * pu : 0)]);
    edge.push([W + 6 * pu, edge[edge.length - 1][1]]);                     // all the way past the right edge: no sliver of the world
    const paper = new Path2D(), rim = new Path2D();
    for (const p of [paper, rim]) { p.moveTo(-6 * pu, top - 6 * pu); p.lineTo(W + 6 * pu, top - 6 * pu); }
    for (let i = edge.length - 1; i >= 0; i--) { paper.lineTo(edge[i][0], edge[i][1]); rim.lineTo(edge[i][0], edge[i][1] + (3 + 11 * Math.abs(Math.sin(i * 0.9 + 1.3)) * (0.5 + r())) * pu); }
    paper.closePath(); rim.closePath();
    g.save(); g.shadowColor = 'rgba(23,18,46,0.5)'; g.shadowBlur = 18 * pu * this.s; g.shadowOffsetY = 8 * pu * this.s; g.fillStyle = '#fbf3e4'; g.fill(rim); g.restore();
    g.save(); g.clip(rim); g.strokeStyle = 'rgba(190,170,140,0.5)'; g.lineWidth = 0.7 * pu;
    for (let k = 0, n = Math.round(0.6 * W / pu); k < n; k++) {
      const x = r() * W, y = yT - 30 * pu + r() * 60 * pu, a = (r() - 0.5) * 1.2 + 1.57, l = (3 + r() * 7) * pu;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    g.restore();
    g.save(); g.clip(paper); g.fillStyle = POSTER; g.fillRect(-2, top - 2, W + 4, Hv + 4); grain(); g.restore();
  }

  // The flight's result to send a friend (owner 19.12: «репост результата полёта со смешной вороной и призывом побить
  // рекорд — у кого горло сильнее»): the agreed poster's look on a 1080×1350 card — «МОЁ ГОРЛО ВЫДЕРЖАЛО», the metres as a
  // volume meter, the rank on a sticker, the crow with its eyes popping sitting on a rock of the world where the flight
  // ended, the challenge and the game's address. t: { head, ask, link, rank }. → a canvas
  shareCard(m, world, t) {
    const Wc = 1080, Hc = 1350, c = canvas(Wc, Hc), g = c.getContext('2d'), keep = [this.g, this.s], T = this.A.tear;
    this.g = g; this.s = 1;                                       // the drawing helpers draw on this.g, sizes × this.s
    try {
      const pu = Wc / 393, yT = 905, bot = Hc;
      // the world of the flight under the tear, its bottom on the card's bottom
      const w = this.A.worlds && this.A.worlds[world] && this.A.worlds[world].bgImg ? this.A.worlds[world] : this.A.worlds && this.A.worlds[0];
      if (w && w.bgImg) { const im = w.bgImg, sc = Math.max(Wc / im.width, (bot - yT + 80) / im.height); g.drawImage(im, (Wc - im.width * sc) / 2, bot - im.height * sc, im.width * sc, im.height * sc); }
      else { g.fillStyle = '#c9bce6'; g.fillRect(0, yT - 60, Wc, bot); }
      // the crow on its rock (as on the title), a second rock at the right edge
      const cm = T && T.crow, crow = { x: Wc * 0.31, y: yT + 6, w: 470, rot: -0.24 };
      if (T && T.rock && T.rock.img && cm) {
        const kw = crow.w, kh = kw * cm.h / cm.w, lx = (cm.butt[0] - 0.5) * kw, ly = (cm.butt[1] - 0.5) * kh, c0 = Math.cos(crow.rot), s0 = Math.sin(crow.rot);
        if (T.rock2 && T.rock2.img) this._rock(T.rock2, Wc * 0.88, yT + (bot - yT) * 0.36, Wc * 0.42, true, bot + 60);
        this._rock(T.rock, crow.x + lx * c0 - ly * s0, crow.y + lx * s0 + ly * c0, Wc * 0.22, false, bot + 60);
      }
      const gr = g.createLinearGradient(0, 1060, 0, bot); gr.addColorStop(0, 'rgba(23,18,46,0)'); gr.addColorStop(1, 'rgba(23,18,46,0.72)'); g.fillStyle = gr; g.fillRect(0, 1060, Wc, bot - 1060);
      this._tornPaper(g, Wc, 0, Hc, yT, pu, () => this._grainOn(g, Wc, Hc));
      // the words on the paper
      const fit = (text, weight, size, max, font = POSTER_FONT) => { let f = size; g.font = `${weight} ${f}px ${font}`; while (g.measureText(text).width > max && f > 12) { f -= 2; g.font = `${weight} ${f}px ${font}`; } return f; };
      g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      g.save(); g.globalAlpha = 0.85; fit('ГРОМЧЕ', 800, 40, 400); if (g.letterSpacing !== undefined) g.letterSpacing = '6px'; g.fillText(t.brand, Wc / 2, 92); g.restore();
      fit(t.head, 800, 64, 960); g.fillText(t.head, Wc / 2, 196);
      // the metres as a volume meter: set tight, as wide as the space, the letters pulled up (the right ones taller)
      const word = [...`${m}\u00a0${t.unit}`.toUpperCase()], n = word.length, x0 = 110, x1 = 970;
      g.font = `800 100px ${POSTER_FONT}`;
      const w100 = word.map((ch) => g.measureText(ch).width), F = 100 * (x1 - x0) / (w100.reduce((a, b) => a + b, 0) + 4 * (n - 1));
      const xs = []; { let x = x0; w100.forEach((wd) => { xs.push(x + wd * F / 200); x += (wd + 4) * F / 100; }); }
      g.font = `800 ${Math.min(F, 330)}px ${POSTER_FONT}`; const Fu = Math.min(F, 330), cap = g.measureText('0').actualBoundingBoxAscent || Fu * 0.72;
      const base = 610, kmax = clamp((base - 240) / cap, 1, 2.6), kmin = Math.max(1, kmax * 0.6);
      if (Fu < F) { const sh = (x1 - x0) * (1 - Fu / F) / 2; for (let i = 0; i < n; i++) xs[i] = x0 + sh + (xs[i] - x0) * Fu / F; }
      word.forEach((ch, i) => { const k = kmin + (kmax - kmin) * (0.6 + 0.4 * i / Math.max(1, n - 1)); g.save(); g.translate(xs[i], base); g.scale(1, k); g.fillText(ch, 0, 0); g.restore(); });
      // the crow, its eyes popping, ink strokes of its scream
      if (cm && cm.img) {
        const kw = crow.w, kh = kw * cm.h / cm.w;
        g.save(); g.translate(crow.x, crow.y); g.rotate(crow.rot);
        g.save(); g.shadowColor = 'rgba(23,18,46,0.35)'; g.shadowBlur = kw * 0.06; g.shadowOffsetY = kw * 0.03; g.drawImage(cm.img, -kw / 2, -kh / 2, kw, kh); g.restore();
        const bx = (cm.tx - 0.5) * kw, by = (cm.ty - 0.5) * kh; g.strokeStyle = INK; g.lineCap = 'round'; g.lineWidth = kw * 0.022;
        for (const a of [-0.55, 0, 0.55]) { const d0 = kw * 0.05, d1 = d0 + kw * 0.13; g.beginPath(); g.moveTo(bx + Math.cos(a) * d0, by + Math.sin(a) * d0); g.lineTo(bx + Math.cos(a) * d1, by + Math.sin(a) * d1); g.stroke(); }
        g.restore();
      }
      // the rank on a sticker, to the right of the crow's head
      if (t.rank) { g.font = `800 40px ${POSTER_FONT}`; const fs = Math.min(40, 40 * 440 / Math.max(1, g.measureText(t.rank).width)); this._sticker(Wc * 0.72, 700, fs, -0.06, t.rank); }
      // the challenge on the world, in cream over the dusk
      g.textAlign = 'center'; g.fillStyle = '#fff8ee'; g.shadowColor = 'rgba(23,18,46,0.75)'; g.shadowBlur = 14; g.shadowOffsetY = 3;
      fit(t.ask, 800, 58, 980); g.fillText(t.ask, Wc / 2, 1198);
      fit(t.link, 600, 34, 980, "'Golos', sans-serif"); g.fillText(t.link, Wc / 2, 1268);
    } finally { [this.g, this.s] = keep; }
    return c;
  }

  // the printed grain on any canvas (the card)
  _grainOn(g, w, h) {
    if (!this.grainTile) {
      const c = canvas(192, 192), x = c.getContext('2d'), d = x.createImageData(192, 192), r = mulberry32(11);
      for (let i = 0; i < d.data.length; i += 4) { const v = r() < 0.5 ? 0 : 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = r() * 16; }
      x.putImageData(d, 0, 0); this.grainTile = c;
    }
    g.save(); g.fillStyle = g.createPattern(this.grainTile, 'repeat'); g.fillRect(0, 0, w, h); g.restore();
  }

  // the game's rock (its own coral rim) standing from below the screen up to its tip at (tipX, tipY), w wide
  _rock(rk, tipX, tipY, w, flip, bottom) {
    const h = bottom - tipY, key = `${rk.f}:${Math.round(w)}x${Math.round(h)}x${flip}x${this.s.toFixed(3)}`;
    let d = this._rocks.get(key);
    if (!d) { d = this._danger(rk.img, w, h, flip); this._rocks.set(key, d); }
    const tf = flip ? 1 - rk.tip : rk.tip;
    this.g.drawImage(d.full, tipX - tf * w - d.pad, tipY - d.pad, d.w, d.h);
  }

  // A shout on a jagged cream bubble with an ink outline and a printed shadow, centred at (cx, cy), with a tail toward
  // `tail` if given. The outline is a rounded box with even spikes along it (a multiple of 4: a spike at each end), so a
  // long word has room all round (19.12: a stretched oval squeezed it against the edges).
  _sticker(cx, cy, fs, rot, text, tail = null) {
    const g = this.g, r = mulberry32(5);
    g.font = `800 ${fs}px ${POSTER_FONT}`;
    const tw = g.measureText(text).width, A = tw / 2 + fs * 0.7, B = fs * 0.95, spike = fs * 0.55;
    const M = 240, pts = [], len = [0], ex = 2 / 3;
    for (let i = 0; i < M; i++) {                       // a superellipse: between an oval and a box
      const a = (i / M) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pts.push([A * Math.sign(c) * Math.abs(c) ** ex, B * Math.sign(s) * Math.abs(s) ** ex]);
    }
    for (let i = 1; i <= M; i++) { const q = pts[i % M], o = pts[i - 1]; len.push(len[i - 1] + Math.hypot(q[0] - o[0], q[1] - o[1])); }
    const per = len[M], K = 4 * Math.max(5, Math.round(per / (fs * 3.1))), path = new Path2D();
    for (let k = 0, j = 0; k < K; k++) {
      const d = (k / K) * per; while (len[j + 1] < d) j++;
      const a0 = pts[j], a1 = pts[(j + 1) % M], f = (d - len[j]) / (len[j + 1] - len[j] || 1);
      let nx = a1[1] - a0[1], ny = a0[0] - a1[0]; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
      const o = k % 2 ? -spike * 0.12 * r() : spike * (0.6 + r() * 0.8) * (k % (K / 2) ? 1 : 1.25), x = a0[0] + (a1[0] - a0[0]) * f + nx * o, y = a0[1] + (a1[1] - a0[1]) * f + ny * o;
      if (k) path.lineTo(x, y); else path.moveTo(x, y);
    }
    path.closePath();
    // a speech bubble's tail: from the edge toward the point it speaks from (tail, on screen), stopping just short of it
    const parts = [path];
    if (tail) {
      const dx = tail.x - cx, dy = tail.y - cy, co = Math.cos(-rot), si = Math.sin(-rot), lx = dx * co - dy * si, ly = dx * si + dy * co;
      const dl = Math.hypot(lx, ly) || 1, k = Math.max(0, (dl - fs * 0.35) / dl), a = Math.atan2(ly / B, lx / A);
      const at = (u) => { const c = Math.cos(u), s = Math.sin(u); return [A * 0.9 * Math.sign(c) * Math.abs(c) ** ex, B * 0.9 * Math.sign(s) * Math.abs(s) ** ex]; };
      const t = new Path2D(), b0 = at(a - 0.2), b1 = at(a + 0.2);
      t.moveTo(b0[0], b0[1]); t.lineTo(lx * k, ly * k); t.lineTo(b1[0], b1[1]); t.closePath(); parts.push(t);
    }
    g.save(); g.translate(cx, cy); g.rotate(rot); g.lineJoin = 'round';
    g.save(); g.translate(fs * 0.12, fs * 0.16); g.fillStyle = INK; for (const p of parts) g.fill(p); g.restore();   // the printed shadow
    // the outline drawn twice as thick and then filled over: the bubble and its tail join without a seam
    g.lineWidth = fs * 0.22; g.strokeStyle = INK; for (const p of parts) g.stroke(p);
    g.fillStyle = CREAM; for (const p of parts) g.fill(p);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = CORAL; g.fillText(text, 0, fs * 0.06);
    g.restore();
  }

  // a faint printed grain over the flat paper (made once per size)
  _grain() {
    const g = this.g;
    if (!this.grainPat) {
      const c = canvas(192, 192), x = c.getContext('2d'), d = x.createImageData(192, 192), r = mulberry32(11);
      for (let i = 0; i < d.data.length; i += 4) { const v = r() < 0.5 ? 0 : 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = r() * 16; }
      x.putImageData(d, 0, 0); this.grainPat = g.createPattern(c, 'repeat');
    }
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = this.grainPat; g.fillRect(0, 0, this.cv.width, this.cv.height); g.restore();
  }

  // the world to draw: this one if its pictures have come, else the nearest one before it that has them
  _shown(wi) { const W = this.A.worlds; while (wi > 0 && !(W[wi] && W[wi].ready)) wi--; return wi; }

  // Into a new world: the old picture tears like the title poster — the two halves fly apart along a jagged edge
  // with the paper's cream core, and the new world is behind them (0.75 s).
  tear(t) {
    // the picture of the last frames before the crossing without the crow and its ribbon (st.nearTear), so the torn
    // halves don't carry a second crow away; the live crow is drawn over them
    let snap = this.preBird && this.preBird.fresh ? this.preBird : null;
    if (!snap) { snap = canvas(this.cv.width, this.cv.height); snap.getContext('2d').drawImage(this.cv, 0, 0); }
    if (snap === this.preBird) { this.preBird = null; }
    this.tearing = { t0: t, snap };
  }
  _tearOver(t) {
    const T = this.tearing; if (!T) return;
    const p = (t - T.t0) / 0.75;
    if (p >= 1 || p < 0) { this.tearing = null; return; }
    const g = this.g, cw = this.cv.width, ch = this.cv.height, e = p * p, r = mulberry32(17), pts = [], y0 = ch * 0.52, step = cw / 24;
    for (let x = -step, i = 0; x <= cw + step; x += step, i++) pts.push([x, y0 + Math.sin(x / cw * 7) * ch * 0.02 + (r() - 0.5) * ch * 0.035 + (i % 2 ? ch * 0.012 : 0)]);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
    for (const half of [-1, 1]) {
      const path = new Path2D(); path.moveTo(-step, half < 0 ? -10 : ch + 10);
      for (const [x, y] of pts) path.lineTo(x, y);
      path.lineTo(cw + step, half < 0 ? -10 : ch + 10); path.closePath();
      g.save();
      g.translate(0, half * e * ch * 0.62); g.rotate(half * e * 0.05);
      g.globalAlpha = 1 - Math.max(0, p - 0.7) / 0.3;
      g.save(); g.clip(path); g.drawImage(T.snap, 0, 0); g.restore();
      g.strokeStyle = '#fbf3e4'; g.lineWidth = ch * 0.012; g.lineJoin = 'round';                    // the paper's torn core
      g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
      g.restore();
    }
    g.restore();
  }

  // st: { t, cam, bird {x,y}, frame, angle, pulse, n, course, path, mist 0..1, vis, shake, flash, hideBird, world }
  draw(st) {
    const g = this.g, W = this.W;
    this._tkey = null;                     // the flight paints over the title: back on the title, draw it again
    this._begin();
    if (st.shake > 0.5) g.translate((Math.random() - 0.5) * st.shake, (Math.random() - 0.5) * st.shake);
    // far backdrop: drifts very slowly, leans a little with the bird's height — the world the crow is in
    const wi = this._shown(st.world || 0), tl = this._tiles(wi), pal = WORLDS[wi].pal;
    this._cover(this.A.worlds[wi].bgImg, 0.5 - 0.5 * Math.cos(st.cam / 9000), clamp(0.5 + (st.bird.y - H / 2) / H * 0.5, 0, 1), 1.14);
    if (pal.backA > 0) this._tile(tl.back, st.cam * 0.3 + st.t * 6, this.bot - H * 0.15, pal.backA);

    const seen = [];
    for (const o of st.course.obs) {
      const x = o.left - st.cam;
      if (x > W + 80 || x + o.w < -80) continue;
      const d = this._dress(o);
      g.drawImage(d.full, x - d.pad, o.top - d.pad, d.w, d.h);
      seen.push([d, x - d.pad, o.top - d.pad]);
    }

    this._eagles(st, seen);
    if (st.nearTear) {                     // a world ends in a moment: keep this frame without the crow for the tear
      if (!this.preBird || this.preBird.width !== this.cv.width || this.preBird.height !== this.cv.height) this.preBird = canvas(this.cv.width, this.cv.height);
      const pc = this.preBird.getContext('2d'); pc.setTransform(1, 0, 0, 1, 0, 0); pc.clearRect(0, 0, this.cv.width, this.cv.height); pc.drawImage(this.cv, 0, 0); this.preBird.fresh = true;
    }
    this._tearOver(st.t);
    this._ribbon(st);
    if (!st.hideBird) this._bird(st);
    if (st.kar && !st.hideBird) this._kar(st);
    for (const f of this.feathers) {
      const u = f.life / f.max;
      g.save(); g.translate(f.x - st.cam, f.y); g.rotate(f.rot); g.globalAlpha = 1 - u * u;
      g.fillStyle = f.col; g.beginPath(); g.ellipse(0, 0, f.size, f.size * 0.3, 0, 0, 7); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-f.size, 0); g.lineTo(f.size, 0); g.stroke();
      g.restore();
    }

    if (st.mist > 0.01) this._mist(st, seen, tl, pal);
    this._tile(tl.front, st.cam * 1.12 + st.t * 14, this.bot - H * 0.035, pal.frontA);    // wraps the feet of the peaks
    if (st.flash > 0.01) { g.fillStyle = `rgba(255,248,236,${st.flash.toFixed(3)})`; g.fillRect(-40, this.top - 40, W + 80, this.Hv + 80); }
  }

  // «КАР!» (owner 19.12): rings of the shout roll out from the beak and a comic bubble pops out of it. Without a charge
  // only the bubble — the crow was heard, but the power is still filling up.
  _kar(st) {
    const g = this.g, k = st.kar, t = k.t, x = st.bird.x - st.cam, y = st.bird.y;
    const bx = x + 64 * Math.cos(st.angle || 0), by = y + 64 * Math.sin(st.angle || 0) - 6;       // about the beak
    if (k.power) {
      g.save(); g.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const u = (t - i * 0.09) / 0.75; if (u <= 0 || u >= 1) continue;
        const r = 70 + 1500 * (1 - (1 - u) ** 3);
        g.globalAlpha = (1 - u) * 0.85; g.strokeStyle = i ? '#ffd88a' : '#fff6e0';
        g.shadowColor = 'rgba(255,200,110,0.9)'; g.shadowBlur = 24;
        g.lineWidth = 3 + 22 * (1 - u) * (i ? 0.6 : 1);
        g.beginPath(); g.arc(bx, by, r, -1.25, 1.25); g.stroke();             // a fan ahead of the beak, not a full circle
      }
      g.restore();
    }
    const pop = t < 0.12 ? (t / 0.12) * 1.15 : t < 0.2 ? 1.15 - ((t - 0.12) / 0.08) * 0.15 : 1;
    const a = clamp(1 - (t - 0.85) / 0.25, 0, 1); if (a <= 0 || pop <= 0) return;
    const fs = k.power ? 58 : 42, cx = bx + fs * 2.1, cy = Math.max(this.top + fs * 1.6, by - fs * 2.2);
    g.save(); g.globalAlpha = a; g.translate(cx, cy); g.scale(pop, pop);
    this._sticker(0, 0, fs, -0.08, st.karText || 'КАР!', { x: (bx - cx) / pop, y: (by - cy) / pop });
    g.restore();
  }

  // Eagles: wings beat while it lines up with the crow; close up it holds its height and screeches,
  // talons out. Off screen ahead, a coral mark on the right edge shows the height it comes in at.
  _eagles(st, seen) {
    if (!st.eagles) return;
    const g = this.g, W = this.W;
    for (const e of st.eagles) {
      const x = e.x - st.cam;
      if (e.stun) {                                  // scared off by «КАР!»: no danger rim any more, tumbling out of the sky
        if (x < -300 || x > W + 300 || e.y > this.bot + 300) continue;
        const d = this.eagles[3], m = d.m, a = clamp(1 - (e.stun - 1.4) / 0.6, 0, 1);
        g.save(); g.globalAlpha = a; g.translate(x, e.y); g.rotate(e.rot || 0);
        g.drawImage(m.img, -m.px * d.w0, -m.py * d.h0, d.w0, d.h0); g.restore();
        continue;
      }
      if (x > W + 160) {
        if (e.ahead < E.WAKE) {
          const a = 0.55 + 0.35 * Math.sin(st.t * 9), y = clamp(e.y, this.top + 60, this.bot - 60), X = W - 26;
          g.save(); g.globalAlpha = a; g.fillStyle = CORAL; g.shadowColor = 'rgba(255,106,92,0.9)'; g.shadowBlur = 14;
          g.beginPath(); g.moveTo(X - 22, y); g.lineTo(X, y - 17); g.lineTo(X, y + 17); g.closePath(); g.fill(); g.restore();
        }
        continue;
      }
      if (x < -200) continue;
      // far: soaring with a wingbeat now and then; nearer: beating its wings to hold its height; the last moment: talons
      // out, screeching, rocking in the air (never a frozen picture). Old sprites without the wingbeat: the old cycle.
      const near = e.ahead < E.COMMIT + 80, strike = this.eagles.length < 10 ? near : e.ahead < E.COMMIT - 120;
      const fl = strike || this.eagles.length < 10 ? null : eagleWing(e.t, near);
      const fi = fl ? 4 + fl.k : strike ? 3 : [1, 0, 1, 2][Math.floor(e.t * 4.2) % 4], d = this.eagles[fi], m = d.m;
      const rot = strike ? 0.06 * Math.sin(e.t * 6.5) : 0, bob = fl ? fl.bob : strike ? 4 * Math.sin(e.t * 6.5 + 1.2) : 0;
      const ox = x - m.px * d.w0 - d.pad, oy = e.y - m.py * d.h0 - d.pad + bob;
      if (rot) { g.save(); g.translate(x, e.y + bob); g.rotate(rot); g.drawImage(d.full, ox - x, oy - e.y - bob, d.w, d.h); g.restore(); }
      else g.drawImage(d.full, ox, oy, d.w, d.h);
      seen.push([d, ox, oy, rot, x, e.y + bob]);
    }
  }

  // The ribbon is the path actually flown; it ripples where the voice was loud.
  _ribbon(st) {
    const g = this.g, path = st.path;
    if (path.length < 4) return;
    const pts = [], head = path[path.length - 1], len = 940;
    for (let i = path.length - 1; i >= 0; i--) {
      const p = path[i], d = (head.x - p.x) / len;
      if (d > 1) break;
      const wave = Math.sin(p.x / 24) * 15 * p.n * Math.sin(Math.PI * Math.min(1, d * 1.8 + 0.1));
      pts.push([p.x - st.cam - 22, p.y + 4 + wave, 1 - d]);
    }
    if (pts.length < 3) return;
    const x1 = pts[0][0], x0 = pts[pts.length - 1][0];
    const band = (wMax, stops, dy = 0) => {
      const L = [], R = [];
      pts.forEach((q, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let nx = -(b[1] - a[1]), ny = b[0] - a[0]; const m = Math.hypot(nx, ny) || 1; nx /= m; ny /= m;
        const w = wMax * Math.pow(q[2], 0.7) * Math.min(1, 0.25 + i * 0.12);
        L.push([q[0] + nx * w, q[1] + ny * w + dy]); R.push([q[0] - nx * w, q[1] - ny * w + dy]);
      });
      const gr = g.createLinearGradient(x0, 0, x1, 0);
      stops.forEach(([o, c]) => gr.addColorStop(o, c));
      g.fillStyle = gr; g.beginPath(); g.moveTo(L[0][0], L[0][1]); L.forEach((q) => g.lineTo(q[0], q[1])); R.reverse().forEach((q) => g.lineTo(q[0], q[1])); g.closePath(); g.fill();
    };
    g.save(); g.shadowColor = 'rgba(70,36,110,0.5)'; g.shadowBlur = 16;
    band(11, [[0, 'rgba(90,50,130,0)'], [0.5, 'rgba(90,50,130,0.14)'], [1, 'rgba(90,50,130,0.28)']], 5);
    g.restore();
    g.save(); g.shadowColor = 'rgba(255,170,60,0.95)'; g.shadowBlur = 34;
    band(13, [[0, 'rgba(255,186,90,0)'], [0.45, 'rgba(255,190,96,0.55)'], [1, 'rgba(255,200,110,0.9)']]);
    g.restore();
    band(9, [[0, 'rgba(255,222,150,0)'], [0.4, 'rgba(255,226,158,0.75)'], [1, 'rgba(255,238,190,0.98)']]);
    band(3.4, [[0, 'rgba(255,255,244,0)'], [0.5, 'rgba(255,255,244,0.75)'], [1, 'rgba(255,255,248,1)']]);
  }

  _bird(st) {
    const g = this.g, m = this.A.bird[st.frame], img = this._birds(this._shown(st.world || 0))[st.frame];
    const k = BIRD_W / this.A.bird[0].w, w = m.w * k, h = m.h * k, x = st.bird.x - st.cam, y = st.bird.y;
    const scream = clamp((st.n - 0.95) / 0.3, 0, 1);
    if (scream > 0) {                                   // a scream throws thin golden streaks back along the flight
      g.save(); g.translate(x, y); g.rotate(st.angle); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
      for (let i = 0; i < 11; i++) {
        const yy = (i - 5) * 9 + Math.sin(st.t * 31 + i * 2.1) * 5, l = (70 + ((i * 53) % 120)) * (0.5 + scream), x0 = -70 - ((i * 37) % 40);
        const gr = g.createLinearGradient(x0 - l, 0, x0, 0);
        gr.addColorStop(0, 'rgba(255,214,130,0)'); gr.addColorStop(1, `rgba(255,224,150,${0.5 * scream})`);
        g.strokeStyle = gr; g.lineWidth = 1.6 + (i % 3) * 1.2; g.beginPath(); g.moveTo(x0 - l, yy); g.lineTo(x0, yy); g.stroke();
      }
      g.restore();
    }
    g.save(); g.translate(x, y); g.rotate(st.angle);
    if (scream > 0) g.translate((Math.random() - 0.5) * 7 * scream, (Math.random() - 0.5) * 7 * scream);
    g.scale(1 + (st.pulse || 0), 1 - (st.pulse || 0) * 0.7);
    if (st.pop) g.scale(1 + st.pop, 1 + st.pop);          // the impact: everything pops for a moment, the eyes most of all
    g.shadowColor = `rgba(255,214,150,${0.55 + 0.4 * scream})`; g.shadowBlur = 22 + 26 * scream;
    g.drawImage(img, -m.px * w, -m.py * h, w, h);
    g.restore();
  }

  // Mist everywhere except a pocket around the bird; the pocket's radius is st.vis.
  _mist(st, seen, tl, pal) {
    const g = this.g, f = this.fog, c = f.getContext('2d'), k = this.s / 2, W = this.W;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.clearRect(0, 0, f.width, f.height);
    c.setTransform(k, 0, 0, k, 0, -this.top * k);
    c.fillStyle = pal.mist; c.fillRect(0, this.top, W, this.Hv);
    const off = (((st.cam * 0.85 + st.t * 26) % TILE) + TILE) % TILE;
    c.globalAlpha = 0.7;
    for (let x = -off; x < W; x += TILE) c.drawImage(tl.wisps, x, this.top, TILE + 0.5, this.Hv);
    c.globalAlpha = 1; c.globalCompositeOperation = 'destination-out';
    const R = st.vis, cx = st.bird.x - st.cam + R * 0.3, cy = lerp(st.bird.y, H / 2, 0.35);
    const hole = c.createRadialGradient(cx, cy, R * 0.7, cx, cy, R);
    hole.addColorStop(0, 'rgba(0,0,0,1)'); hole.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = hole; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill();
    g.save(); g.globalAlpha = st.mist; g.drawImage(f, 0, this.top, W, this.Hv);
    g.globalAlpha = 0.62 * st.mist;                                  // fair play: danger rims show through the mist
    for (const [d, x, y, rot, cx, cy] of seen) {
      if (rot) { g.save(); g.translate(cx, cy); g.rotate(rot); g.drawImage(d.ring, x - cx, y - cy, d.w, d.h); g.restore(); }
      else g.drawImage(d.ring, x, y, d.w, d.h);
    }
    g.restore();
  }
}

// Game flow: title → microphone set-up → ready (waits for the first sound) → flight →
// crash → slow-motion replay with the player's own slowed-down scream → result.
import { Scene, loadTitleAssets, loadTitleWorld, loadGameAssets, loadWorld, loadHero } from './scene.js?v=202612201439';
import { CHARS, ITEMS, PRODUCT, ITEM_OF, priceOf, owns, grant } from './shop.js?v=202612201439';
import { WORLDS, STARTS, worldAt } from './worlds.js?v=202612201439';
import { Course, Bot, newBird, stepBird, crashOf, speedAt, STEP, PX_PER_M, F, H } from './flight.js?v=202612201439';
import { Voice } from './voice.js?v=202612201439';
import { Sfx } from './sfx.js?v=202612201439';
import { TitleMusic } from './music.js?v=202612201439';
import { clamp, lerp, smoothstep } from './util.js?v=202612201439';
import { T, LANG, applyStatic, switchLanguage, pick } from './i18n.js?v=202612201439';
import { initPlatform, micHelpKey, canOpenSettings, openSettings, openLink, setTopColor, shareResult, PLATFORM, CAN_BUY, storeStart, storeBuy, storeRestore } from './platform.js?v=202612201439';

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);

const SAVE_KEY = 'swallow_save_v1';
const parse = (s) => { try { return JSON.parse(s) || {}; } catch (e) { return {}; } };
// Inside VK or Telegram the game is a frame on someone else's site; a browser that blocks third-party storage
// (incognito, strict privacy settings) throws on the mere mention of localStorage — then the game simply
// doesn't remember the record, instead of never loading.
const read = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
// world: the furthest world reached; pick: the world the player chose to start in (-1: the furthest)
const save = Object.assign({ best: 0, sound: true, sens: 0, runs: 0, world: 0, pick: -1 }, parse(read(SAVE_KEY)));
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* storage blocked */ } };

// the shop (owner 19–20.12, «да, всё релизь»): «КАР» free once per flight everywhere; «КАР» without limits and the
// characters are sold in the iPhone app. On this computer (localhost) ?shop shows the shop with pretend purchases
// (no money) for checks, ?shop=reset forgets them, ?char=<id> flies a character. On the live site (owner 20.12: «да» to
// removing the test shop) none of that works: nothing can be bought there, so nobody owns anything there either.
const DEV = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const SHOP = CAN_BUY || (DEV && Q.has('shop')), PRETEND = !CAN_BUY && DEV && Q.has('shop');
if (PRETEND && Q.get('shop') === 'reset') { save.owned = []; save.hero = 'crow'; persist(); }
if (!CAN_BUY && !DEV && ((save.owned || []).length || (save.hero && save.hero !== 'crow'))) { save.owned = []; save.hero = 'crow'; persist(); }
const CHAR_Q = DEV && /^[a-z]+$/.test(Q.get('char') || '') ? Q.get('char') : '';
const heroDir = (id) => (id && id !== 'crow' ? `assets/chars/${id}/` : 'assets/bird/');
// the character that flies: ?char=<id> (a preview on this computer), or the one chosen in the shop
let HERO = CHAR_Q || (CHARS.includes(save.hero) && owns(save, save.hero) ? save.hero : 'crow');

// opened from a friend's shared result (?vs=127): the distance to out-shout
const VS = ((v) => (v > 0 && v < 100000 ? v : 0))(parseInt(Q.get('vs'), 10) || 0);

// the game's pages on its site (absolute: Telegram opens only full addresses, the iPhone app has no site of its own)
const SITE = 'https://pacmann11.github.io/voice-crow/', SUPPORT_URL = SITE + 'support.html', PRIVACY_URL = SITE + 'privacy.html';
// the support page needs a contact address the owner agrees to publish; until then its link stays hidden
const SUPPORT_READY = true;          // support.html has the owner's contact address (19.12)
// poses of the crow: 0 glide · 1 wings up · 2 wings down · 3 scream · 4 dive · 5 crashed · 6 impact (eyes popping) · 7 dazed
let CRASH_FRAME = 5, DAZED_FRAME = 5;
const REPLAY_MIN = 2.5, REPLAY_MAX = 4, REPLAY_RATE = 0.5;
// «КАР!» (owner 19.12): shouting «кар» scares off every eagle on screen; then the power fills up again in KAR_COOL s
const KAR_COOL = 12, KAR_FX = 1.1, KAR_POSE = 0.45;
let scene = null, A = null, actx = null, sfx = null;
const voice = new Voice(); voice.setSensitivity(save.sens);
const S = {
  mode: 'loading', control: 'voice', t: 0, acc: 0, course: null, bird: newBird(), bot: null, cam: 0,
  n: 0, path: [], hist: [], vis: 760, mist: 0, frame: 0, flap: 0, angle: 0, pulse: 0,
  shake: 0, flash: 0, runT: 0, crash: null, clip: null, rp: null, cueK: -1, yellT: 0, yellCool: 0,
  hintUntil: 0, mistHinted: false, overT: 0, shoutT: 0, listenUntil: 0, line: '', auto: Q.has('auto'),
};
window.__game = { S, voice, kar: () => doKar(), crashBy: (why) => { if (S.mode === 'play') onCrash({ why }); }, get scene() { return scene; }, get music() { return music; }, get actx() { return actx; }, F, H, Bot };      // for automated checks

function setMode(m) {
  S.mode = m; document.body.dataset.mode = m; document.body.dataset.control = S.control;
  setTopColor(m === 'title' || m === 'loading' || m === 'nomic' || m === 'shop' ? '#f2c14e' : '#2a1f52');      // the poster's yellow / the dusk sky
  syncMusic();
}

// ── audio ──
let music = null;
function ensureAudio() {
  if (!actx) {
    actx = new (window.AudioContext || window.webkitAudioContext)(); sfx = new Sfx(actx); sfx.on = save.sound;
    music = new TitleMusic(actx, 'assets/music/title');
  }
  if (actx.state !== 'running') actx.resume();
}
// the calm music plays only on the title, with the sounds on, the page in front and no flight being started; while
// it is audible the microphone does not take it for the room's noise
function syncMusic() {
  if (!music) return;
  if ((S.mode === 'title' || S.mode === 'shop') && save.sound && !document.hidden && !S.starting && !Q.has('nomusic')) { voice.deafUntil = Infinity; music.play(); }
  else voice.deafUntil = music.stop();
}
const play = (name) => { if (sfx) sfx[name](); };

// Nobody touches the screen while flying by voice, so the phone would dim and lock it after
// half a minute: keep it awake from the first flight until the player is back in the menu.
let wake = null;
async function keepAwake(on) {
  try {
    if (on && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
    else if (!on && wake) { const w = wake; wake = null; await w.release(); }
  } catch (e) { wake = null; }   // not supported here, or refused (low battery): the game still runs
}

// ── screens ──
function showTitle() {
  voice.stopClip(); keepAwake(false);
  hideHint(); showPick(); setMode('title');
  $('vsTitle').classList.toggle('off', !VS); if (VS) $('vsTitle').textContent = T.vsTitle(VS);
}

// ── the result to a friend (owner 19.12): a card with the metres, the rank and the crow, sent the best way the place
// has, with a link that carries the challenge (?vs=metres) ──
function makeShare(m, rank) {
  const card = scene.shareCard(m, S.world, { brand: T.shareBrand, head: T.shareHead, unit: T.shareUnit, ask: T.shareAsk, link: T.shareLink, rank });
  const dataURL = card.toDataURL('image/jpeg', 0.9), bin = atob(dataURL.split(',')[1]), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  S.share = { m, dataURL, file: new File([bytes], LANG === 'ru' ? 'gromche.jpg' : 'louder.jpg', { type: 'image/jpeg' }) };
}
async function onShare() {
  play('click');
  if (!S.share) makeShare(S.resM, $('rank').textContent);
  const m = S.share.m, res = await shareResult({ file: S.share.file, dataURL: S.share.dataURL, text: T.shareText(m), url: `${SITE}?vs=${m}` });
  if (res === 'saved') toast(T.shareSaved);
}

// ── worlds (owner 19.12): ten in a row, a set time of flight each; a flight starts in the furthest world reached, or
// in any opened one the player picks on the title ──
const startWorld = () => (Q.has('world') ? clamp(+Q.get('world') | 0, 0, WORLDS.length - 1)      // ?world=N: checks and store frames
  : save.pick >= 0 ? Math.min(save.pick, save.world) : save.world);
function showPick() {
  const el = $('worldPick'); el.classList.toggle('off', !(save.world > 0));
  if (!(save.world > 0)) return;
  const w = startWorld(); $('wpName').textContent = WORLDS[w].name[LANG];
  $('wpPrev').disabled = w <= 0; $('wpNext').disabled = w >= save.world;
}
function stepPick(d) {
  const w = clamp(startWorld() + d, 0, save.world); save.pick = w === save.world ? -1 : w; persist(); play('click'); showPick();
  if (A && A.worlds) { loadWorld(A, w).catch(() => {}); loadWorld(A, w + 1).catch(() => {}); }
}
const courseWorlds = () => WORLDS.map((w, i) => ({ x0: STARTS[i], sp: A.worlds[i], grav: w.grav || 1, hush: !!w.hush }));
function showWorldCard(wi) {
  $('worldName').textContent = WORLDS[wi].name[LANG]; $('worldJoke').textContent = WORLDS[wi].joke[LANG];
  const el = $('worldCard'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
}
// the crow crossed into the next world: the picture tears, the name shows, the furthest world is remembered and the
// world after it starts loading (20 s ahead)
function enterWorld(wi) {
  S.world = wi; S.bird.g = WORLDS[wi].grav || 1;
  scene.tear(S.t); showWorldCard(wi); play('fanfare');
  if (wi > save.world) { save.world = wi; persist(); }
  loadWorld(A, wi + 1).catch(() => {});
}
// past the end of Home: the crow is home, the flight ends well
function reachHome() {
  setMode('win'); hideHint(); $('cue').className = 'cue'; $('shout').classList.remove('on');
  S.won = true; S.line = T.winLine; S.n = 0; S.clip = null;
  save.runs++; persist();
  play('fanfare'); setTimeout(showResult, 700);
}

function newRun() {
  voice.stopClip(); keepAwake(true);
  // the very first flight gives more free air: the player reads the line and tries their first sounds
  const intro = S.control === 'voice' && voice.talk == null ? F.INTRO + 500 : F.INTRO;
  const w0 = startWorld();
  S.world = w0; S.won = false; S.vsPassed = false; S.share = null;
  S.course = new Course(Q.has('seed') ? +Q.get('seed') : (Math.random() * 2 ** 31) | 0, courseWorlds(), { top: scene.top, bot: scene.bot }, intro, STARTS[w0]);
  S.course.ready = (i) => !!(A.worlds[i] && A.worlds[i].ready);
  S.bird = newBird(STARTS[w0]); S.bird.g = WORLDS[w0].grav || 1; S.bot = S.auto ? new Bot() : null;
  loadWorld(A, w0 + 1).catch(() => {});
  if (w0 > 0) showWorldCard(w0);
  S.path = []; S.hist = []; S.vis = 760; S.mist = 0; S.runT = 0; S.cueK = -1; S.crash = null; S.clip = null; S.rp = null;
  S.fallT = 0; S.cueT = -9; S.hushX = -1; $('shout').classList.remove('on');
  S.karLeft = owns(save, 'kar') ? Infinity : 1;                    // free: once per flight
  S.karCharge = 1; S.karSeen = voice.kars; S.karFx = null; S.karPose = 0; S.scared = 0; S.karHinted = new Set();
  S.n = 0; S.angle = 0; S.shake = 0; S.flash = 0; S.acc = 0; S.mistHinted = false; S.pop = 0;
  voice.peak = 0; scene.feathers = []; scene.dressed.clear();
  S.course.ensure(S.bird.x + scene.W + 2400);
  $('hudBest').textContent = save.best > 0 ? T.bestShort(save.best) : '';
  const v = S.control === 'voice';
  $('sensRow').classList.toggle('off', !v); $('btnRecalib').classList.toggle('off', !v);
  // the crow flies at once; the game learns the player's normal sound in the first moments. After the
  // first flight it waits a little: a run restarted by a shout must not learn the shout as "normal".
  S.learnAt = v ? (voice.talk == null ? 0 : 0.7) : Infinity;
  takeOff();
}

async function onVoice() {
  ensureAudio(); play('click');
  S.starting = true; syncMusic();                         // the music goes before the microphone listens
  try { await startVoice(); } finally { S.starting = false; syncMusic(); }
}
async function startVoice() {
  if (!voice.ok || !voice.alive()) {
    // first time: ask for the microphone and calibrate; a microphone the phone took away comes back as it was
    $('btnVoice').disabled = true; $('btnMicRetry').disabled = true;
    try { await voice.start(actx, voice.ok); } catch (e) { $('btnVoice').disabled = false; $('btnMicRetry').disabled = false; return showNoMic(e); }
    $('btnVoice').disabled = false; $('btnMicRetry').disabled = false;
  }
  if (!A.bird || !(A.worlds[startWorld()] && A.worlds[startWorld()].ready)) {   // pressed before the flight's pictures came: the button says so and waits
    const btn = $('btnVoice'), label = btn.querySelector('span');
    btn.disabled = true; label.textContent = T.loadingShort;
    try { await ensureGame(); await loadWorld(A, startWorld()); } catch (e) { toast(T.loadFailed); btn.disabled = false; label.textContent = T.playVoice; return; }
    finally { btn.disabled = false; label.textContent = T.playVoice; }
    if (S.mode !== 'title') return;
  }
  S.control = 'voice';
  newRun();
}

// The microphone was refused (or there is none): explain how to allow it, nothing else to play with.
function showNoMic(e) {
  $('micHow').textContent = T[micHelpKey()].replace('{name}', T.title);
  // in the iPhone app a refused microphone comes back only in Settings — the button goes there
  $('btnMicSettings').classList.toggle('off', !canOpenSettings);
  $('btnMicRetry').classList.toggle('primary', !canOpenSettings); $('btnMicRetry').classList.toggle('glass', canOpenSettings);
  window.__lastMicError = e && (e.name || e.message);
  setMode('nomic');
}

// the phone took the microphone away (a call, the app in the background): get it back quietly,
// keeping the calibration — the same player in the same room
let reviving = null;
function reviveMic() {
  if (!voice.ok || voice.alive() || reviving || !actx) return reviving;
  reviving = voice.start(actx, true).catch((e) => showNoMic(e)).finally(() => { reviving = null; });
  return reviving;
}

// ── input: only the voice moves the crow (the autopilot exists for automated checks only) ──
function inputLevel(dt) {
  if (S.bot) return S.bot.input(S.bird, S.course, dt);
  return S.control === 'voice' && voice.ok ? voice.level() : 0;
}

// keys only for the menus: Escape pauses, Enter/Space start again on the result screen
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if ((e.code === 'Enter' || e.code === 'Space') && S.mode === 'result') { e.preventDefault(); again(); }
  if (e.code === 'Escape' && S.mode === 'shop') { closeShop(); return; }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (S.mode === 'play') pause(); else if (S.mode === 'pause') resume(); else if (S.mode === 'replay') skipReplay(); }
});

// ── flight ──
function takeOff() {
  setMode('play'); S.runT = 0; S.bird.vy = -120;
  showHint(T.hintHow, 5);
}

// the first seconds are free air, and the crow can't get lost in them: whatever the player does,
// it stays in the band where the rocks will leave a way through
const SAFE_TOP = 230, SAFE_BOT = 780;
function flightStep() {
  const b = S.bird, n = inputLevel(STEP);
  S.n = n;
  stepBird(b, n, STEP, scene.top + 26);
  if (b.x < S.course.intro - 300) {
    if (b.y > SAFE_BOT) { b.y = SAFE_BOT; if (b.vy > 0) b.vy = 0; }
    if (b.y < SAFE_TOP) { b.y = SAFE_TOP; if (b.vy < 0) b.vy = 0; }
  }
  S.course.update(b, STEP);
  const last = S.path[S.path.length - 1];
  if (!last || b.x - last.x >= 9) { S.path.push({ x: b.x, y: b.y, n: Math.min(n, 1.2) }); if (S.path.length > 300) S.path.shift(); }
  const c = crashOf(b, S.course);
  if (c) onCrash(c);
}

function onCrash(c) {
  const b = S.bird;
  setMode('crash'); hideHint(); $('cue').className = 'cue';
  S.crash = { why: c.why, t: 0, vx: speedAt(b.x + b.off) * (c.why === 'eagle' ? -0.12 : 0.28), spin: c.why === 'top' ? 11 : -13 };
  b.vy = c.why === 'top' ? 240 : c.why === 'eagle' ? -300 : -520;
  S.flash = 0.6; S.shake = 22; S.n = 0;
  scene.burst(b.x, b.y, 18);
  play('bonk'); play('whistle');
  S.line = pick([...T.death[c.why], ...T.death.any]);
}

function crashTick(dt) {
  const b = S.bird, c = S.crash;
  c.t += dt;
  // eyes pop out on impact: a short freeze with a comic squash, then the dazed tumble
  const stuck = c.t < 0.32;
  if (!stuck) { b.vy += 2000 * dt; b.y += b.vy * dt; b.x += c.vx * dt; c.vx *= 1 - 1.4 * dt; S.angle += c.spin * dt; }
  S.frame = stuck ? CRASH_FRAME : DAZED_FRAME;
  S.pop = stuck ? 0.3 * Math.sin(Math.min(1, c.t / 0.32) * Math.PI) : 0;
  if (c.t > 1) afterCrash();
}

function afterCrash() {
  save.runs++; persist();
  // the replay reaches back to the last time the player was heard, so a death by silence still has a voice in it
  S.replayLen = clamp(voice.ok ? voice.secondsSinceVoice() + 0.8 : REPLAY_MIN, REPLAY_MIN, REPLAY_MAX);
  S.clip = S.control === 'voice' && voice.ok ? voice.snapshot(S.replayLen) : null;
  if (S.clip && S.runT > 3 && !Q.has('noreplay')) startReplay(); else showResult();
}

// ── the slow-motion replay: last seconds of the flight, the player's scream an octave lower ──
function startReplay() {
  const len = S.clip.length / voice.ctx.sampleRate, end = S.hist[S.hist.length - 1].t, frames = S.hist.filter((f) => f.t >= end - len);
  let peak = 0, lastVoice = 0;
  for (let i = 0; i < S.clip.length; i += 11) { const a = Math.abs(S.clip[i]); if (a > peak) peak = a; if (a > 0.03) lastVoice = i; }
  const voiceEnds = lastVoice / voice.ctx.sampleRate / REPLAY_RATE;              // when, in the replay, the voice stops
  S.rp = { t: -0.45, dur: len / REPLAY_RATE, frames, started: false, hit: false, silent: peak < 0.03, voiceEnds };
  scene.feathers = [];
  $('replayLine').textContent = S.line;
  setMode('replay'); play('rewind');
}

function replayTick(dt) {
  const r = S.rp; r.t += dt;
  if (!r.started && r.t >= 0) {
    r.started = true;
    if (r.silent) { if (sfx) sfx.crickets(r.dur); }
    else { voice.play(S.clip, REPLAY_RATE); if (sfx) sfx.crickets(r.dur - r.voiceEnds - 0.4, r.voiceEnds + 0.4); }
  }
  const f = r.frames[Math.floor(clamp(r.t / r.dur, 0, 1) * (r.frames.length - 1))];
  if (f.crashed && !r.hit) { r.hit = true; scene.burst(f.x, f.y, 18, 300); S.flash = 0.45; S.shake = 14; }
  scene.update(dt * REPLAY_RATE);
  if (r.t > r.dur + 0.3) showResult();
  return f;
}
function skipReplay() { if (S.mode === 'replay') { voice.stopClip(); showResult(); } }

function rankOf(m, peak, hasVoice) {
  if (m < 60) return 'warmup';
  if (hasVoice && peak > 1.1 && m < 400) return 'siren';
  if (hasVoice && peak < 0.8 && m >= 300) return 'ninja';
  if (m >= 1000) return hasVoice && peak > 1.05 ? 'diva' : 'captain';
  if (hasVoice && peak > 1.05) return 'alarm';
  return 'tourist';
}

function showResult() {
  const m = Math.floor(S.bird.x / PX_PER_M), hasVoice = S.control === 'voice' && voice.ok, record = m > save.best;
  if (record) { save.best = m; persist(); }
  const rk = S.won ? 'home' : rankOf(m, voice.peak, hasVoice), rank = T.ranks[rk];
  $('rank').textContent = rank;
  $('rankWhy').textContent = T.rankWhy[rk];          // what the title was given for (the crash joke stays on the replay)
  $('vsLine').classList.toggle('off', !VS);
  if (VS) $('vsLine').textContent = m > VS ? T.vsWin(m - VS) : T.vsLose(Math.max(1, VS - m));
  S.resM = m; S.share = null;
  setTimeout(() => { if (S.mode === 'result' && !S.share) makeShare(m, rank); }, 400);     // ready before a tap (Safari shares only right after one)
  $('statDist').innerHTML = `${m} <small>${T.m}</small>`;
  $('statBest').innerHTML = `${save.best} <small>${T.m}</small>`;
  const p = $('statPeak'); p.className = 'words';
  p.textContent = hasVoice ? T.loud[voice.peak < 0.6 ? 0 : voice.peak < 0.95 ? 1 : voice.peak < 1.15 ? 2 : 3] : T.noMicPeak;
  $('newBest').classList.toggle('off', !record);
  // the shop preview: an eagle got the crow after the free «КАР» was spent — «КАР» without limits, right here
  const offer = SHOP && !owns(save, 'kar') && !S.won && S.crash && S.crash.why === 'eagle' && S.karLeft <= 0;
  $('offerKar').classList.toggle('off', !offer);
  if (offer) { $('offerKarImg').src = heroDir(HERO) + 'c3.webp'; $('offerKarPrice').textContent = priceText('kar'); }
  $('btnListen').classList.toggle('off', !S.clip);
  $('shoutAgain').classList.toggle('off', !hasVoice);
  S.overT = 0; S.shoutT = 0; S.listenUntil = 0; S.flash = 0; S.shake = 0;
  setMode('result');
  if (record && m > 0) play('fanfare');
}
function again() { ensureAudio(); play('click'); reviveMic(); newRun(); }

// ── «КАР!» ──
// The crow caws (scream pose, a bubble); with a full charge the shout rolls out and every eagle on screen tumbles away.
function doKar() {
  if (S.mode !== 'play') return;
  const b = S.bird, power = S.karCharge >= 1 && S.karLeft > 0;
  S.karFx = { t: 0, power }; S.karPose = KAR_POSE;
  if (!power) return;
  S.karCharge = 0; S.karLeft--;
  const n = S.course.scare(b, scene.W - scene.birdX + 400);
  S.scared += n;
  S.shake = Math.max(S.shake, n ? 10 : 5);
  for (const e of S.course.eagles) if (e.stun && e.stun < 0.01) scene.burst(e.x, e.y, 10, 300, ['#3a2614', '#5b3b1e', '#7a5229', '#a8793f', '#e2b45c']);
  if (n) { save.karHits = (save.karHits || 0) + 1; persist(); if ($('hintText').textContent === T.hintKar) hideHint(); }
  // the free one is spent: say so the first times (the badge shows a lock)
  if (S.karLeft <= 0 && (save.karOnceHints || 0) < 3) { save.karOnceHints = (save.karOnceHints || 0) + 1; persist(); showHint(T.karOnce, 2.6); }
}
function karTick(dt) {
  if (voice.kars !== S.karSeen) { S.karSeen = voice.kars; doKar(); }
  if (S.auto && Q.has('karbot') && S.karCharge >= 1 && S.course.eagles.some((e) => !e.stun && e.awake && e.x - S.bird.x < 700 && e.x > S.bird.x)) doKar();
  const locked = S.karLeft <= 0;
  if (!locked) S.karCharge = Math.min(1, S.karCharge + dt / KAR_COOL);
  if (S.karFx && (S.karFx.t += dt) > KAR_FX) S.karFx = null;
  if (S.karPose > 0) S.karPose -= dt;
  // the first times an eagle shows up with the power ready: tell the player what to shout
  const seenX = S.bird.x - scene.birdX + scene.W - 40;
  const e = S.course.eagles.find((q) => !q.stun && q.awake && q.x < seenX && q.x > S.bird.x + 150);
  const hot = !!e && S.karCharge >= 1 && !locked;
  const el = $('kar'); el.style.setProperty('--p', locked ? '0' : S.karCharge.toFixed(3));
  el.classList.toggle('ready', S.karCharge >= 1 && !locked); el.classList.toggle('hot', hot); el.classList.toggle('locked', locked);
  if (hot && !S.karHinted.has(e.id) && (save.karHits || 0) < 2 && (save.karHints || 0) < 6) {
    S.karHinted.add(e.id); save.karHints = (save.karHints || 0) + 1; persist(); showHint(T.hintKar, 2.6);
  }
}

// ── the shop ──
const charName = (id) => T.chars[id][0];
const itemName = (id) => (id === 'kar' ? T.shopKarName : id === 'flock' ? T.packName : charName(id));
// the App Store's price in the player's currency (kept from the last time, for a start without the network); the
// browser preview shows the planned prices
const prices = Object.assign({}, save.prices);
const priceText = (id) => (CAN_BUY ? prices[PRODUCT(id)] || '…' : priceOf(id)[LANG]);
function onStore(m) {
  if (m.type === 'products') {
    for (const it of m.items || []) prices[it.id] = it.price;
    save.prices = prices; persist();
  } else if (m.type === 'owned') {
    // the App Store's signed transactions are the truth: a refund takes a purchase away, a new phone gets it back
    save.owned = (m.ids || []).map(ITEM_OF).filter(Boolean);
    if (HERO !== 'crow' && !CHAR_Q && !owns(save, HERO)) { save.hero = 'crow'; setHero('crow'); }
    persist();
    if (m.restored) toast(save.owned.length ? T.restored : T.restoreNone);
  } else if (m.type === 'bought') {
    const id = ITEM_OF(m.id); S.buying = null;
    if (id) { grant(save, id); persist(); toast(T.boughtItem(itemName(id))); if (CHARS.includes(id)) pickHero(id); }
    $('offerKar').classList.add('off');
  } else {                                       // cancel · pending · error
    if (m.type === 'pending') toast(T.buyPending);
    else if (m.type === 'error' && m.op !== 'load') toast(m.op === 'restore' ? T.restoreFailed : T.buyFailed);
    S.buying = null;
  }
  if (S.mode === 'shop') renderShop();
  if (S.mode === 'result' && !$('offerKar').classList.contains('off')) $('offerKarPrice').textContent = priceText('kar');
}
function tag(el, text, cls) { el.textContent = text; el.className = `tag ${cls || ''}`; }
function renderShop() {
  $('shopKarImg').src = heroDir(HERO) + 'c3.webp';
  const kar = owns(save, 'kar'); tag($('shopKarPrice'), kar ? T.owned : priceText('kar'), kar ? 'own' : '');
  $('shopKar').disabled = kar;
  $('shopGrid').innerHTML = CHARS.map((id) => {
    const mine = owns(save, id), on = id === HERO;
    const t = on ? `<i class="tag own">✓ ${T.picked}</i>` : mine ? `<i class="tag pick">${T.pick}</i>` : `<i class="tag">${priceText(id)}</i>`;
    return `<button class="shop-char${on ? ' on' : ''}" data-id="${id}"><span class="sky"><img src="${heroDir(id)}c0.webp" alt=""></span>
      <b>${charName(id)}</b><small>${T.chars[id][1]}</small>${t}</button>`;
  }).join('');
  $('shopFlockPics').innerHTML = CHARS.slice(1).map((id) => `<img src="${heroDir(id)}c0.webp" alt="">`).join('');
  const all = (save.owned || []).includes('flock');
  $('shopFlockWas').textContent = all || CAN_BUY ? '' : priceOf('flock').was[LANG];     // in the app: only the App Store's own prices
  tag($('shopFlockPrice'), all ? T.owned : priceText('flock'), all ? 'own' : '');
  $('shopFlock').disabled = all;
}
function openShop() { play('click'); renderShop(); setMode('shop'); $('shop').scrollTop = 0; }
function closeShop() { play('click'); showTitle(); }
// in the iPhone app the App Store's own window asks and takes the money; the browser preview only pretends
function buy(id) {
  play('click');
  if (CAN_BUY) { if (S.buying) return; S.buying = id; storeBuy(PRODUCT(id)); setTimeout(() => { if (S.buying === id) S.buying = null; }, 60000); return; }
  grant(save, id); persist(); toast(T.boughtTest);
  if (CHARS.includes(id)) pickHero(id); else renderShop();
}
function pickHero(id) {
  save.hero = id; persist(); setHero(id); renderShop();
}
function setHero(id) {
  HERO = id;
  ensureGame().then(() => loadHero(id)).then((bird) => {
    if (HERO !== id) return;                     // another one was chosen meanwhile
    A.bird = bird; scene.addGame({ bird });
    if (A.bird.length >= 8) { CRASH_FRAME = 6; DAZED_FRAME = 7; }
  }).catch(() => toast(T.loadFailed));
}
function onShopTap(e) {
  const c = e.target.closest('.shop-char'); if (!c) return;
  const id = c.dataset.id;
  if (owns(save, id)) { if (id !== HERO) { play('click'); pickHero(id); } } else buy(id);
}

// ── hints, commands, meter ──
function showHint(text, seconds) {
  $('hintText').textContent = text; const el = $('hint');
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  S.hintUntil = seconds ? S.t + seconds : Infinity;
}
function hideHint() { $('hint').classList.remove('on'); S.hintUntil = 0; }
let toastTimer = 0;
function toast(text) { const el = $('toast'); el.textContent = text; el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 3200); }

function conduct() {      // "SCREAM!" before a sudden climb, "shh…" before a sudden dive
  const b = S.bird, lead = speedAt(b.x + b.off) * 1.5;
  const g = S.course.gates.find((q) => q.cue && q.k > S.cueK && q.x > b.x && q.x - b.x < lead);
  if (!g) return;
  S.cueK = g.k; S.cueT = S.t;
  if (g.cue === 'hush') S.hushX = g.x + 250;       // the conductor asked for silence: no «SHOUT!» until that gate is passed
  const el = $('cue'); el.textContent = g.cue === 'scream' ? T.cueScream : T.cueHush;
  el.className = 'cue'; void el.offsetWidth; el.className = `cue on ${g.cue}`;
}

// «SHOUT!» when the crow falls in silence or hangs low and quiet; gone the moment the voice is back.
// Not in the first second, not right after a conductor cue, never while a «shh…» asks for silence.
function shoutTick(dt) {
  const b = S.bird, el = $('shout');
  const quiet = S.n < 0.35, sinking = b.vy > 160 || b.y > H * 0.68;
  const hushed = b.x < S.hushX || S.t - S.cueT < 1.3;
  S.fallT = S.control === 'voice' && S.runT > 1 && quiet && sinking && !hushed ? S.fallT + dt : 0;
  const on = S.fallT > 0.3;
  if (on !== el.classList.contains('on')) el.classList.toggle('on', on);
  if (on) {
    const p = scene.toCss(b.x - S.cam + 150, b.y - 120);
    el.style.left = `${clamp(p.x, 70, innerWidth - 70).toFixed(1)}px`; el.style.top = `${clamp(p.y, 90, innerHeight - 60).toFixed(1)}px`;
  }
}

let lastDist = -1;
function hud(dt) {
  const m = Math.max(0, Math.floor(S.bird.x / PX_PER_M));
  if (m !== lastDist) { lastDist = m; $('dist').innerHTML = `${m} <small>${T.m}</small>`; }
  const pct = `${(clamp(S.n / F.N_MAX, 0, 1) * 100).toFixed(1)}%`;
  $('meterFill').style.height = `calc(${pct} - 4px)`; $('meterKnob').style.bottom = pct;
  if (S.mode === 'play' && S.n >= 1.14) {
    S.yellT += dt;
    if (S.yellT > 0.35 && S.t > S.yellCool) { S.yellCool = S.t + 4.5; const el = $('neighbours'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }
  } else S.yellT = 0;
  if (S.hintUntil && S.t > S.hintUntil) hideHint();
  if (VS && !S.vsPassed && S.mode === 'play' && m > VS) { S.vsPassed = true; showHint(T.vsPassed, 3); play('fanfare'); }
  // the next world in seconds of flight, and how far into this one the crow is
  const wx = S.bird.x + S.bird.off, wi = S.world, a = STARTS[wi], z = STARTS[wi + 1];
  const sec = Math.max(0, Math.ceil((z - wx) / speedAt(wx)));
  const txt = `${wi < WORLDS.length - 1 ? WORLDS[wi + 1].to[LANG] : T.toDoor} ${sec} ${T.sec}`;
  if (txt !== hudNextTxt) { hudNextTxt = txt; $('hudNextText').textContent = txt; }
  $('hudNextBar').style.width = `${(clamp((wx - a) / (z - a), 0, 1) * 100).toFixed(1)}%`;
}
let hudNextTxt = '';

function setRing(el, r, v) { const c = 2 * Math.PI * r; el.style.strokeDasharray = c.toFixed(2); el.style.strokeDashoffset = (c * (1 - clamp(v, 0, 1))).toFixed(2); }

// ── pause ──
function pause() { if (S.mode !== 'play') return; setMode('pause'); }
function resume() { if (S.mode !== 'pause') return; ensureAudio(); reviveMic(); setMode('play'); }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (!Q.has('nopause')) pause(); }
  else { reviveMic(); if (S.mode !== 'title' && S.mode !== 'loading' && S.mode !== 'nomic') keepAwake(true); }   // the lock ends when the page is hidden
  syncMusic();
});
// a browser lets sound start only after the first touch: that touch starts the title's music (the iPhone app may play
// it at once). A first touch on «Играть» starts the flight instead — the music then never begins.
document.addEventListener('pointerdown', () => { ensureAudio(); syncMusic(); }, { capture: true, once: true });
// ?audiodebug: the sound's state in the page title, readable from outside (the iPhone app has no console)
if (Q.has('audiodebug')) setInterval(() => { document.title = `ctx:${actx ? actx.state : 'none'} music:${music ? music.playing : '-'} gain:${music ? music.gain.gain.value.toFixed(2) : '-'}`; }, 500);

const liveEagles = (b) => S.course.eagles.filter((e) => e.awake).map((e) => ({ x: e.x, y: e.y, t: e.t, ahead: e.x - b.x, stun: e.stun, rot: e.rot }));
const karShown = () => (S.karFx ? { t: S.karFx.t, power: S.karFx.power } : null);

// the free part of the poster between the kicker and the one-line rule on the title screen, as fractions of the
// canvas height (upright layout); kept from the last time the title was on screen, so it doesn't jump under the
// microphone panel
let band = null;
function titleBand() {
  const top = document.querySelector('#title .title-top'), low = document.querySelector('#title .title-bottom'), ch = $('cv').clientHeight;
  if (top && low && ch && low.offsetHeight) {
    const a = top.getBoundingClientRect().bottom / ch, b = low.getBoundingClientRect().top / ch;
    if (b > a) band = { a, b };
  }
  return band;
}

// ── main loop ──
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  S.t += dt;
  voice.update(dt);
  if (S.mode === 'title' || S.mode === 'loading' || S.mode === 'nomic' || S.mode === 'shop') {
    if (scene) scene.title(titleBand(), T.title.toUpperCase(), T.titleYell);
    requestAnimationFrame(frame); return;
  }

  const b = S.bird;
  let shown = null;                              // a recorded frame, while replaying
  if (S.mode === 'play') {
    S.runT += dt; S.acc = Math.min(S.acc + dt, 0.1);
    if (S.runT >= S.learnAt) { S.learnAt = Infinity; voice.learnTalk(); }
    while (S.acc >= STEP && S.mode === 'play') { flightStep(); S.acc -= STEP; }
    if (S.mode === 'play') {
      const wx = b.x + b.off, wi = worldAt(wx);
      if (wx >= STARTS[WORLDS.length]) reachHome();
      else if (wi !== S.world) enterWorld(wi);
    }
    if (S.mode === 'play') {
      conduct(); shoutTick(dt); karTick(dt);
      if (!S.mistHinted && save.runs < 3 && b.x > 2300) { S.mistHinted = true; showHint(T.hintMist, 4.5); }
    }
  } else if (S.mode === 'win') {                  // home: the crow glides on, level, while the result comes up
    b.x += speedAt(b.x + b.off) * dt; b.y += (H * 0.45 - b.y) * Math.min(1, dt * 2); S.frame = 0; S.angle *= 1 - Math.min(1, dt * 4);
  } else if (S.mode === 'crash') crashTick(dt);
  else if (S.mode === 'replay') shown = replayTick(dt);
  else if (S.mode === 'result') {
    S.overT += dt;
    const loud = S.control === 'voice' && voice.ok && S.t > S.listenUntil && voice.level() >= 1;
    S.shoutT = loud && S.overT > 1.4 ? S.shoutT + dt : 0;
    if (S.shoutT > 0.3 && !S.buying) again();          // not while the App Store's purchase window is up
  }

  if (S.mode === 'play') {
    // wings: glide when quiet, flap faster the louder it gets, sweep back on a scream
    S.flap += dt * lerp(4.5, 13, clamp(S.n, 0, 1));
    // poses: 0 glide · 1 wings up · 2 wings down · 3 scream · 4 tucked dive · 5 crashed
    S.frame = S.n >= 1.02 || S.karPose > 0 ? 3 : S.n > 0.16 ? ((Math.floor(S.flap) & 1) ? 1 : 2) : (S.mode === 'play' && b.vy > 300 ? 4 : 0);
    const aim = clamp(Math.atan2(b.vy, speedAt(b.x + b.off)) * 0.75, -0.6, 0.7);
    S.angle += (aim - S.angle) * Math.min(1, dt * 10);
    S.pulse = S.n >= 1.02 ? 0.05 * Math.sin(S.t * 38) : 0;
    // the mist: a loud voice opens it wide, silence lets it close in
    const want = 540 + 800 * smoothstep(clamp(S.n, 0, 1));
    S.vis += (want - S.vis) * Math.min(1, dt * (want > S.vis ? 5 : 0.9));
    S.mist = clamp((b.x - 900) / 900, 0, 1);
  }
  if (S.mode !== 'pause' && S.mode !== 'replay') scene.update(dt);
  S.shake *= Math.exp(-dt * 7); S.flash *= Math.exp(-dt * 9);

  if (S.mode !== 'replay' && S.mode !== 'result' && S.mode !== 'pause') {
    S.cam = b.x - scene.birdX;
    S.course.ensure(S.cam + scene.W + 2000);
    S.course.prune(S.cam - 5000);                // rocks stay long enough for the replay
    if (S.mode === 'play' || S.mode === 'crash') {
      // the eagles near the crow are recorded too, so the replay shows them where they were
      const eg = S.course.eagles.filter((e) => e.awake && Math.abs(e.x - b.x) < 2400).map((e) => ({ x: e.x, y: e.y, t: e.t, ahead: e.x - b.x, stun: e.stun, rot: e.rot }));
      S.hist.push({ t: S.t, cam: S.cam, x: b.x, y: b.y, frame: S.frame, angle: S.angle, pulse: S.pulse, pop: S.pop, n: S.n, vis: S.vis, mist: S.mist, eg, crashed: S.mode === 'crash', world: S.world, kar: S.mode === 'play' ? karShown() : null });
      if (S.hist.length > 480) S.hist.shift();
    }
  }

  const f = shown;
  scene.draw(f
    ? { t: S.t, cam: f.cam, bird: f, frame: f.frame, angle: f.angle, pulse: f.pulse, pop: f.pop, n: f.n, course: S.course, eagles: f.eg, path: S.path.filter((p) => p.x <= f.x), mist: f.mist, vis: f.vis, shake: S.shake, flash: S.flash, world: f.world, kar: f.kar, karText: T.kar }
    : { t: S.t, cam: S.cam, bird: b, frame: S.frame, angle: S.angle, pulse: S.pulse, pop: S.pop, n: S.n, course: S.course, eagles: liveEagles(b), path: S.path, mist: S.mist, vis: S.vis, shake: S.shake, flash: S.flash, hideBird: S.mode === 'result', world: S.world,
        nearTear: S.mode === 'play' && STARTS[S.world + 1] - (b.x + b.off) < speedAt(b.x + b.off) * 0.12, kar: S.mode === 'play' ? karShown() : null, karText: T.kar });
  if (S.mode !== 'replay' && S.mode !== 'result') hud(dt);
  requestAnimationFrame(frame);
}

// ── wiring ──
initPlatform();
applyStatic();
$('btnVoice').onclick = onVoice;
$('btnMicRetry').onclick = onVoice;
$('btnMicBack').onclick = () => { play('click'); showTitle(); };
$('btnMicSettings').onclick = () => { play('click'); openSettings(); };
$('lnkSupport').onclick = () => openLink(SUPPORT_URL);
document.querySelector('.pages').classList.toggle('nosupport', !SUPPORT_READY);
$('lnkPrivacy').onclick = () => openLink(PRIVACY_URL);
$('btnLang').onclick = switchLanguage;
$('wpPrev').onclick = () => stepPick(-1);
$('wpNext').onclick = () => stepPick(1);
$('btnPause').onclick = () => { play('click'); pause(); };
$('btnResume').onclick = () => { play('click'); resume(); };
$('btnAgain').onclick = again;
$('btnSkip').onclick = skipReplay;
$('replay').addEventListener('pointerdown', skipReplay);
$('btnListen').onclick = () => { ensureAudio(); S.listenUntil = S.t + voice.play(S.clip, 1) + 0.4; };
$('btnMenu').onclick = () => { play('click'); showTitle(); };
$('btnShare').onclick = onShare;
$('btnShop').classList.toggle('off', !SHOP); document.body.classList.toggle('shop-on', SHOP);
$('btnShop').onclick = openShop;
$('btnShopClose').onclick = closeShop;
$('shopKar').onclick = () => { if (!owns(save, 'kar')) buy('kar'); };
$('shopFlock').onclick = () => { if (!(save.owned || []).includes('flock')) buy('flock'); };
$('shopGrid').onclick = onShopTap;
$('btnRestore').onclick = () => {
  play('click');
  if (CAN_BUY) return storeRestore();
  save.owned = []; persist(); toast(T.restoredTest); if (HERO !== 'crow') pickHero('crow'); else renderShop();      // the preview: start over
};
if (CAN_BUY) storeStart(ITEMS.map(PRODUCT), onStore);
$('offerKar').onclick = () => { buy('kar'); if (!CAN_BUY) $('offerKar').classList.add('off'); };      // the app hides it once bought
$('btnPauseMenu').onclick = () => { play('click'); showTitle(); };
$('btnRecalib').onclick = () => { play('click'); voice.beginCalibration(); newRun(); };
$('sens').value = save.sens;
$('sens').oninput = (e) => { save.sens = +e.target.value; voice.setSensitivity(save.sens); persist(); };
const soundBtn = $('btnSound'); soundBtn.classList.toggle('on', save.sound);
soundBtn.onclick = () => { save.sound = !save.sound; soundBtn.classList.toggle('on', save.sound); if (sfx) sfx.on = save.sound; persist(); play('click'); syncMusic(); };
addEventListener('resize', () => {        // the phone was turned: same flight, the sky and rocks are rebuilt for the new shape
  if (!scene) return;
  scene.resize();
  if (S.course) { S.course.relayout({ top: scene.top, bot: scene.bot }); S.cam = S.bird.x - scene.birdX; }
});

// ── loading: the title screen first, the flight's pictures while the player reads it ──
// The bar under the Play button shows it (owner 19.12: «под кнопкой… пусть лучше там будет полоса загрузки»); it
// appears only if the loading takes a moment and goes away when the flight is ready — then nothing is under the button.
let gameLoad = null;
function ensureGame() {          // → a promise of the flight's pictures; a failed load is simply tried again
  if (A && A.bird) return Promise.resolve();
  if (!gameLoad) {
    const box = $('gameBarBox'), bar = $('gameBar'); let shown = 0;
    bar.style.width = '6%'; box.classList.add('on');
    gameLoad = loadGameAssets((k, n) => { shown = Math.max(shown, Math.round((k / n) * 100)); bar.style.width = `${Math.max(6, shown)}%`; }, [startWorld()], HERO).then((G) => {
      Object.assign(A, G); scene.addGame(G);
      if (A.bird.length >= 8) { CRASH_FRAME = 6; DAZED_FRAME = 7; }
      box.classList.remove('on');
      loadWorld(A, startWorld() + 1).catch(() => {});        // the next world while the player reads the title
    }).catch((e) => { gameLoad = null; throw e; });
  }
  return gameLoad;
}
function loadingTrouble(text) {      // the loading screen offers a reload (also shown by the watchdog in index.html)
  const el = $('loading'); el.classList.add('slow'); if (text) $('loadSlow').textContent = text;
}

requestAnimationFrame(frame);
// the poster draws the name with the page's own font: wait for it a moment (never long), so the first frame isn't
// drawn in a stand-in face
const fontReady = document.fonts && document.fonts.load
  ? Promise.race([document.fonts.load("800 100px 'Unbounded'", T.title.toUpperCase()), new Promise((r) => setTimeout(r, 2500))]).catch(() => {})
  : Promise.resolve();
Promise.all([loadTitleAssets((k, n) => { $('loadBar').style.width = `${Math.max(8, Math.round((k / n) * 100))}%`; }), fontReady]).then(([ta]) => {
  A = ta; scene = new Scene($('cv'), A);
  if (PLATFORM === 'app') ensureAudio();                  // the app needs no touch before sound (WKWebView setting)
  showTitle();
  loadTitleWorld(A).catch(() => {});                     // the world for the other way of holding the phone
  const g = ensureGame();
  g.catch(() => {});                                     // a failure is reported when Play is pressed
  if (S.auto) g.then(() => { S.control = 'auto'; newRun(); });          // ?auto=1: the autopilot flies, for automated checks
}).catch((e) => { loadingTrouble(T.loadFailed); console.error(e); });

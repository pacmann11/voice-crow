// Where the game runs: the iPhone app, a Telegram mini app, a VK mini app, or a plain browser.
// Each platform gets its launch signal (without it VK keeps its loading screen), the player's
// language, and its own words on how to allow the microphone. Nothing here is needed to play:
// if a platform script fails to load, the game still runs.
const Q = new URLSearchParams(location.search);

function tgSession() { try { return sessionStorage.getItem('__telegram__initParams') || ''; } catch (e) { return ''; } }
const inApp = !!(window.__crowApp && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.crowApp);
const inVk = !inApp && (Q.has('vk_app_id') || Q.has('vk_platform'));
const inTg = !inApp && !inVk && (/tgWebApp(Data|Platform|Version)=/.test(location.hash) || !!window.TelegramWebviewProxy || tgSession().includes('tgWebApp'));

export const PLATFORM = inApp ? 'app' : inVk ? 'vk' : inTg ? 'telegram' : 'web';

const ua = navigator.userAgent;
const iosDevice = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in document);
// the device under the platform: ios · android · desktop
export const DEVICE = iosDevice ? 'ios' : /Android/.test(ua) ? 'android' : 'desktop';

// Telegram passes its launch data in the address hash (and keeps a copy in sessionStorage after a reload)
function tgParams() {
  if (/tgWebApp/.test(location.hash)) return new URLSearchParams(location.hash.slice(1));
  try { return new URLSearchParams(JSON.parse(tgSession()) || {}); } catch (e) { return new URLSearchParams(); }
}

// the player's language as the platform knows it ('ru' | 'en' | null)
export function platformLang() {
  const ruish = (code) => (code ? (/^(ru|uk|be|kk)/i.test(code) ? 'ru' : 'en') : null);
  if (inVk) return ruish(Q.get('vk_language'));
  if (inTg) {
    try { const user = JSON.parse(new URLSearchParams(tgParams().get('tgWebAppData') || '').get('user') || 'null'); return ruish(user && user.language_code); } catch (e) { return null; }
  }
  return null;
}

// which "how to allow the microphone" text fits here (a key of the i18n tables)
export function micHelpKey() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return 'micHowNone';
  if (inApp) return 'micHowApp';
  if (inTg) return DEVICE === 'ios' ? 'micHowTgIOS' : DEVICE === 'android' ? 'micHowTgAndroid' : 'micHowTgDesktop';
  if (inVk) return DEVICE === 'desktop' ? 'micHowDesktop' : 'micHowVkPhone';
  return DEVICE === 'ios' ? 'micHowIOS' : DEVICE === 'android' ? 'micHowAndroid' : 'micHowDesktop';
}

// the iPhone app can open its page in the Settings app (the only place a refused microphone comes back)
export const canOpenSettings = inApp;
export function openSettings() { if (inApp) window.webkit.messageHandlers.crowApp.postMessage({ cmd: 'settings' }); }

// a web page (support, privacy) in the platform's own way
export function openLink(url) {
  try {
    if (inApp) return window.webkit.messageHandlers.crowApp.postMessage({ cmd: 'open', url });
    const tg = window.Telegram && window.Telegram.WebApp;
    if (inTg && tg && tg.openLink) return tg.openLink(url);
  } catch (e) { /* fall through to a new tab */ }
  window.open(url, '_blank', 'noopener');
}

const safe = (f) => { try { const p = f(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* old client */ } };

// The flight's result to a friend (owner 19.12: «возможность пригласить друга… репост результата полёта»), the best way
// each place has: the iPhone app and phone browsers — the system share sheet with the picture; VK — a story with the
// picture and a «go to» link (else VK's own share); Telegram — its «share to a chat» with the words and the link (it
// takes no picture from a mini app); a computer — the picture saved as a file and the words with the link copied.
// file: the card as a File, made beforehand (Safari lets a page share only right after a tap: nothing slow before it);
// dataURL: the same card for the app and VK. → what was done: app · vk-story · vk-share · native · tg · native-text ·
// saved · cancel
export async function shareResult({ file, dataURL, text, url }) {
  const all = `${text} ${url}`;
  try {
    if (inApp && dataURL) { window.webkit.messageHandlers.crowApp.postMessage({ cmd: 'share', image: dataURL, text: all }); return 'app'; }
    if (inVk && window.vkBridge && window.vkBridge.send) {
      try { await window.vkBridge.send('VKWebAppShowStoryBox', { background_type: 'image', blob: dataURL, attachment: { text: 'go_to', type: 'url', url } }); return 'vk-story'; }
      catch (e) { try { await window.vkBridge.send('VKWebAppShare', { link: url }); return 'vk-share'; } catch (e2) { /* below */ } }
    }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text: all }); return 'native'; } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
    }
    const tg = window.Telegram && window.Telegram.WebApp;
    if (inTg && tg && tg.openTelegramLink) { tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`); return 'tg'; }
    if (navigator.share) { try { await navigator.share({ text, url }); return 'native-text'; } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; } }
  } catch (e) { /* the fallback below */ }
  // a computer: the card as a file, the words with the link in the clipboard
  if (file) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
  try { await navigator.clipboard.writeText(all); } catch (e) { /* no clipboard: the file is enough */ }
  return 'saved';
}
// ── purchases: only the iPhone app sells (StoreKit 2 in CrowApp.swift). Telegram allows digital goods only for its Stars,
// VK only for votes — there the game has no shop ──
export const CAN_BUY = inApp;
const post = (m) => { try { window.webkit.messageHandlers.crowApp.postMessage(m); } catch (e) { /* no app */ } };
// ids: the App Store product ids; onMsg({ type: products|owned|bought|cancel|pending|error, … })
export function storeStart(ids, onMsg) {
  if (!inApp) return;
  window.__crowStore = (m) => { try { onMsg(m); } catch (e) { console.error(e); } };
  post({ cmd: 'store', op: 'load', ids });
}
export function storeBuy(id) { post({ cmd: 'store', op: 'buy', id }); }
export function storeRestore() { post({ cmd: 'store', op: 'restore' }); }

function load(src, done, fail) {
  const s = document.createElement('script');
  s.src = src; s.async = true; s.onload = done; s.onerror = fail;
  document.head.appendChild(s);
}

// the bars around the game take the colour of the screen: the yellow poster on the title, the dusk sky in flight
const POSTER_TOP = '#f2c14e';
let topColor = POSTER_TOP;
export function setTopColor(c) {
  if (c === topColor) return; topColor = c;
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = c;
  const tg = inTg && window.Telegram && window.Telegram.WebApp;
  if (tg && tg.isVersionAtLeast && tg.isVersionAtLeast('6.9')) { safe(() => tg.setHeaderColor(c)); safe(() => tg.setBackgroundColor(c)); }
  const b = inVk && window.vkBridge;
  if (b && b.send && DEVICE === 'android') safe(() => b.send('VKWebAppSetViewSettings', { status_bar_style: c === POSTER_TOP ? 'dark' : 'light', action_bar_color: c }));
}

// ── Telegram: ready, full height, no closing by a swipe down, colours of the game ──
let tgDone = false;
function tgRaw(type) {      // the same messages telegram-web-app.js sends, if the script did not load
  try {
    if (window.TelegramWebviewProxy) window.TelegramWebviewProxy.postEvent(type, JSON.stringify(''));
    else if (window.parent !== window) window.parent.postMessage(JSON.stringify({ eventType: type, eventData: '' }), '*');
  } catch (e) { /* nowhere to send */ }
}
function tgFallback() { if (tgDone) return; tgDone = true; tgRaw('web_app_ready'); tgRaw('web_app_expand'); }
function startTg() {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (!tg || !tg.isVersionAtLeast) return tgFallback();
  tgDone = true;
  safe(() => tg.ready());
  safe(() => tg.expand());
  if (tg.isVersionAtLeast('6.9')) { safe(() => tg.setHeaderColor(topColor)); safe(() => tg.setBackgroundColor(topColor)); }
  if (tg.isVersionAtLeast('7.7')) safe(() => tg.disableVerticalSwipes());
}

// ── VK: the launch signal VKWebAppInit (VK shows the game only after it) ──
let vkDone = false;
function vkRaw() {          // the bridge did not load (or hangs): send the signal directly
  if (vkDone) return; vkDone = true;
  try {
    if (window.AndroidBridge && window.AndroidBridge.VKWebAppInit) window.AndroidBridge.VKWebAppInit('{}');
    else if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.VKWebAppInit) window.webkit.messageHandlers.VKWebAppInit.postMessage({});
    else if (window.parent !== window) window.parent.postMessage({ handler: 'VKWebAppInit', params: {}, type: 'vk-connect' }, '*');
  } catch (e) { /* nowhere to send */ }
}
function startVk() {
  const b = window.vkBridge;
  if (!b || !b.send) return vkRaw();
  if (!vkDone) { vkDone = true; safe(() => b.send('VKWebAppInit')); }
  if (DEVICE === 'android') safe(() => b.send('VKWebAppSetViewSettings', { status_bar_style: topColor === POSTER_TOP ? 'dark' : 'light', action_bar_color: topColor }));
}
const VK_BRIDGE = '@vkontakte/vk-bridge@3.0.2/dist/browser.min.js';

export function initPlatform() {
  document.body.dataset.platform = PLATFORM;
  if (inTg) {
    load('https://telegram.org/js/telegram-web-app.js', startTg, tgFallback);
    setTimeout(tgFallback, 2500);            // a hanging script must not keep the game hidden
  } else if (inVk) {
    load(`https://cdn.jsdelivr.net/npm/${VK_BRIDGE}`, startVk, () => load(`https://unpkg.com/${VK_BRIDGE}`, startVk, vkRaw));
    setTimeout(vkRaw, 2500);
  }
}

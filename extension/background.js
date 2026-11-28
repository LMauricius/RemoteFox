// Background (MV3 event page). Hub between content scripts and the native host.
//
// Native messages (JSON, length-prefixed by Firefox):
//   host -> ext : {type:"hello", url}          controller URL (for QR); resent when the LAN IP changes
//                 {type:"fw", fw}              firewall fix command, or null if open/unknown
//                 {type:"clients", n}          connected phones (SSE streams)
//                 {type:"error", msg}          fatal host error (e.g. port in use), host exits after
//                 {type:"cmd", ...}            phone command, forwarded to target frame
//                 {type:"ping"}                keepalive; incoming events keep the event page awake
//   ext  -> host: {type:"state", state}        full controller state (see docs/PROTOCOL.md)
//                 {type:"features", features}  target frame's feature lists, sent only on change
//                 {type:"blob", kind:"art"|"icon", hash, mime, b64}   image the host serves to the phone
"use strict";

// ========== Utilities ==========

const ART_PX = 512, ICON_PX = 128;
const DEFAULT_COLORS = { bg: "#121212", fg: "#ffffff", accent: "#8ab4f8" };
// Pinned element fills the viewport. Ancestors lose anything that would trap position:fixed
// (transform, filter, contain...) and get raised so no sibling stacking context covers the video.
const PIN_CSS = `
[data-rf-pin] { position: fixed !important; inset: 0 !important; width: 100vw !important;
  height: 100vh !important; min-width: 0 !important; min-height: 0 !important; max-width: none !important;
  max-height: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important;
  transform: none !important; z-index: 2147483647 !important; background: #000 !important;
  object-fit: contain !important; visibility: visible !important; opacity: 1 !important; }
:has(> [data-rf-pin]), :has([data-rf-pin]) { transform: none !important; filter: none !important;
  backdrop-filter: none !important; contain: none !important; perspective: none !important;
  will-change: auto !important; z-index: 2147483647 !important; overflow: visible !important; }
html:has([data-rf-pin]) { overflow: hidden !important; }`;

/** sRGB channel (0-255) -> linear light. Averaging and luminance are only correct in linear space. */
const toLin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** Linear light -> CSS colour. */
const css = (rgb) => `rgb(${rgb.map((l) => Math.round(255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055))).join(" ")})`;
/** WCAG relative luminance of a linear colour; drives the contrast guarantees in palette(). */
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** Hostname without "www."; site label when the media sits in a cross-site iframe. */
const hostName = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

/** Fetch an image with extension privileges (bypasses page CORS, sends cookies), downscale to
 *  <= px and re-encode as JPEG (art) or PNG (icon, keeps transparency). Needed because artwork may
 *  be cookie-gated or huge, and re-encoding guarantees the host only ever serves real images. */
async function loadImage(url, px, withColors) {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  if (blob.size > 16 << 20) throw new Error("image too large");
  const src = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const w = img.naturalWidth || px, h = img.naturalHeight || px; // SVG without intrinsic size
    const k = Math.min(1, px / Math.max(w, h));
    const c = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const mime = withColors ? "image/jpeg" : "image/png";
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: mime, quality: 0.85 })).arrayBuffer());
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).toHex().slice(0, 16);
    return { hash, mime, b64: bytes.toBase64(), colors: withColors ? palette(img) : null };
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** Colours from the artwork: dominant colour averaged in linear light, weighted toward saturated
 *  pixels (grey borders and letterboxing shouldn't win). bg = dominant darkened to luminance
 *  <= 0.025; accent = dominant lifted toward white to >= 0.35. Guarantees: white on bg >= 14:1,
 *  accent vs bg >= 5:1 (play button icon uses bg on accent). */
function palette(img) {
  const c = new OffscreenCanvas(24, 24), g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, 24, 24);
  const d = g.getImageData(0, 0, 24, 24).data;
  const acc = [0, 0, 0];
  let ws = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const w = 1 + (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])) / 16;
    for (let j = 0; j < 3; j++) acc[j] += toLin(d[i + j]) * w;
    ws += w;
  }
  if (!ws) return DEFAULT_COLORS;
  const dom = acc.map((v) => v / ws), L = lum(dom);
  const dark = Math.min(1, 0.025 / Math.max(L, 1e-6));
  const lift = L >= 0.35 ? 0 : (0.35 - L) / (1 - L); // linear mix with white: lum = L + lift(1 - L)
  return { bg: css(dom.map((v) => v * dark)), fg: "#ffffff", accent: css(dom.map((v) => v + lift * (1 - v))) };
}

// ========== Images ==========
// One current image per kind. Loads are async; a result is dropped if the source changed meanwhile.
// Small LRU of load promises: switching back and forth between tabs doesn't refetch.

const images = { art: { key: "" }, icon: { key: "" } }; // {key, data?: loadImage() result}
const imgCache = new Map();
let hostHas = {}; // kind -> hash the current host process already holds

function cachedLoad(url, px, withColors) {
  const k = `${px}|${url}`;
  let p = imgCache.get(k);
  if (p) imgCache.delete(k);
  else p = loadImage(url, px, withColors);
  imgCache.set(k, p);
  if (imgCache.size > 8) imgCache.delete(imgCache.keys().next().value);
  return p;
}

/** Make `urls` (candidates, best first) the current image of `kind`; publishes when loaded. */
function ensureImage(kind, urls) {
  const key = urls.join("\n");
  if (images[kind].key === key) return;
  images[kind] = { key };
  (async () => {
    for (const url of urls) {
      try {
        const data = await cachedLoad(url, kind === "art" ? ART_PX : ICON_PX, kind === "art");
        if (images[kind].key !== key) return;
        images[kind].data = data;
        sendBlob(kind);
        return schedule();
      } catch {} // next candidate
    }
  })();
}

/** Blob before state: the phone must never request a hash the host doesn't hold yet. */
function sendBlob(kind) {
  const d = images[kind].data;
  if (!port || !d || hostHas[kind] === d.hash) return;
  port.postMessage({ type: "blob", kind, hash: d.hash, mime: d.mime, b64: d.b64 });
  hostHas[kind] = d.hash;
}

// ========== Native host connection ==========

let port = null, hostUrl = null, hostErr = null, fw = null, clients = 0, retry = 1;

function connect() {
  port = browser.runtime.connectNative("remotefox");
  hostHas = {};
  featsSent = null;
  port.onMessage.addListener(onHost);
  port.onDisconnect.addListener((p) => {
    hostErr = hostErr || p.error?.message || "Native host disconnected";
    port = hostUrl = null;
    clients = 0;
    status();
    setTimeout(connect, retry * 1000);
    retry = Math.min(retry * 2, 30);
  });
  sendBlob("art");
  sendBlob("icon");
  schedule();
}

function onHost(m) {
  switch (m.type) {
    case "hello": hostUrl = m.url; hostErr = null; retry = 1; schedule(); break;
    case "fw": fw = m.fw; break;
    case "clients": clients = m.n; break;
    case "error": hostErr = m.msg; break;
    case "cmd": onCmd(m); return;
    case "ping": return;
  }
  status();
}

// ========== Status (popup + badge) ==========

const statusObj = () => ({ type: "status", url: hostUrl, error: hostErr, fw, clients });

/** Badge shows problems without opening the popup: red = no host, amber = firewall suspected. */
function status() {
  const bad = !hostUrl, warn = fw && !clients;
  browser.action.setBadgeText({ text: bad || warn ? "!" : "" });
  browser.action.setBadgeBackgroundColor({ color: bad ? "#d93025" : "#f9ab00" });
  browser.runtime.sendMessage(statusObj()).catch(() => {}); // popup may be closed
}

// ========== Target tracking ==========
// Key `${tabId}:${frameId}`. Target = frame that most recently started playing; the phone's tab
// picker or activating a media tab in Firefox overrides until the next "play" anywhere.

const frames = new Map(); // key -> {tabId, frameId, tab, snap, played, feats}
let target = null;
const keyOf = (tabId, frameId) => `${tabId}:${frameId}`;

function onSnapshot(snap, sender) {
  const { tab, frameId } = sender, key = keyOf(tab.id, frameId);
  if (!snap) frames.delete(key);
  else {
    const old = frames.get(key), played = snap.played ? Date.now() : old?.played ?? 0;
    frames.set(key, { tabId: tab.id, frameId, tab, snap, played, feats: old?.feats ?? NO_FEATS });
    if (snap.played || !frames.has(target)) target = key;
  }
  if (!frames.has(target)) retarget();
  schedule();
}

/** Content sends a new array only when its lists changed; publish() compares by identity.
 *  A frame without an entry (no snapshot yet, or just removed) has nothing to attach them to. */
function onFeatures(feats, { tab, frameId }) {
  const key = keyOf(tab.id, frameId), f = frames.get(key);
  if (!f) return;
  f.feats = Array.isArray(feats) ? feats : NO_FEATS;
  if (key === target) schedule();
}

/** Fall back to the most recently played remaining frame. */
function retarget() {
  let best = null;
  for (const [k, f] of frames) if (!best || f.played > frames.get(best).played) best = k;
  target = best;
}

/** Target the tab's most recently played frame. False when the tab has no media frames. */
function selectTab(tabId) {
  let best = null;
  for (const [k, f] of frames) if (f.tabId === tabId && (!best || f.played > frames.get(best).played)) best = k;
  if (!best) return false;
  target = best;
  schedule();
  return true;
}

function dropFrames(pred) {
  for (const [k, f] of frames) if (pred(f)) frames.delete(k);
  if (!frames.has(target)) retarget();
  schedule();
}

browser.tabs.onActivated.addListener(({ tabId }) => selectTab(tabId));
browser.tabs.onRemoved.addListener((tabId) => {
  if (pinned?.tabId === tabId) unpin(false);
  dropFrames((f) => f.tabId === tabId);
});
// A navigated frame lost its content script; top-level navigation takes all subframes with it.
// A pin on a lost frame is over too (its media and the injected CSS are gone).
browser.webNavigation.onCommitted.addListener(({ tabId, frameId }) => {
  const lost = (f) => f.tabId === tabId && (frameId === 0 || f.frameId === frameId);
  if (pinned && lost(pinned)) unpin(true);
  dropFrames(lost);
});

// ========== State assembly ==========
// Throttled to <= 10/s. Position is extrapolated here, on the clock that produced `at`;
// the phone uses arrival time as its base, so PC/phone clock skew never matters.

const NO_FEATS = Object.freeze([]); // shared empty list: idle and adapter-less frames never resend
let pubTimer = 0, lastPub = 0, featsSent = null;

function schedule() {
  if (pubTimer) return;
  pubTimer = setTimeout(() => { pubTimer = 0; lastPub = Date.now(); publish(); },
    Math.max(0, lastPub + 100 - Date.now()));
}

/** thumb: the tab's first https artwork URL (any frame); the phone loads it straight from the site,
 *  like feature thumbnails, so no per-tab image passes through the host. */
function tabsList() {
  const seen = new Map(), cur = frames.get(target)?.tabId;
  for (const f of frames.values()) {
    let t = seen.get(f.tabId);
    if (!t) seen.set(f.tabId, t = { id: f.tabId, title: f.tab.title || "", site: hostName(f.tab.url), thumb: null, on: f.tabId === cur });
    t.thumb ??= f.snap?.art?.find((u) => u.startsWith("https://")) ?? null;
  }
  return [...seen.values()];
}

function publish() {
  if (!port || !hostUrl) return;
  const f = frames.get(target);
  let state = { idle: true, tabs: tabsList(), colors: DEFAULT_COLORS };
  if (f) {
    const s = f.snap, tab = f.tab;
    ensureImage("art", s.art);
    ensureImage("icon", tab.favIconUrl ? [tab.favIconUrl] : []);
    const t = s.playing ? s.t + ((Date.now() - s.at) / 1000) * s.rate : s.t;
    state = {
      playing: s.playing,
      t: s.dur ? Math.min(t, s.dur) : t,
      dur: s.dur,
      live: s.live,
      rate: s.rate,
      vol: s.vol,
      muted: s.muted,
      title: s.title || tab.title || "",
      artist: s.artist,
      site: f.frameId === 0 ? s.site : hostName(tab.url),
      art: images.art.data?.hash ?? null,
      icon: images.icon.data?.hash ?? null,
      colors: images.art.data?.colors ?? DEFAULT_COLORS,
      has: s.has,
      autoplay: s.autoplay,
      subs: s.subs,
      rates: s.rates,
      fs: pinned?.tabId === f.tabId && pinned.mode === "fs",
      wide: s.wide ?? (pinned?.tabId === f.tabId && pinned.mode === "wide"), // adapter's own mode first
      actions: s.actions, // reserved: no adapter provides actions yet
      tabs: tabsList(),
    };
  }
  port.postMessage({ type: "state", state });
  const feats = f?.feats ?? NO_FEATS;
  if (feats !== featsSent) port.postMessage({ type: "features", features: (featsSent = feats) });
}

// ========== Commands ==========

function onCmd(c) {
  if (c.cmd === "tab") {
    if (!selectTab(Number(c.id))) return;
    // Bring the tab to the front: activate it, then raise its window (tab may have moved windows).
    browser.tabs.update(Number(c.id), { active: true })
      .then((t) => browser.windows.update(t.windowId, { focused: true })).catch(() => {});
    return;
  }
  const f = frames.get(target);
  if (!f) return;
  if (c.cmd === "fs") return setPin(f, "fs", c.on ?? pinned?.mode !== "fs").catch(console.error);
  // Wide: the site's own mode when the adapter reports one (content.js runs it), else the pin.
  if (c.cmd === "wide" && f.snap.wide == null) return setPin(f, "wide", !!c.on).catch(console.error);
  browser.tabs.sendMessage(f.tabId, c, { frameId: f.frameId }).catch(() => {}); // host whitelisted its shape
}

// ========== Fullscreen and wide ==========
// Pinned element (see PIN_CSS) in one of two modes: "fs" also puts the window in fullscreen (and lets
// the frame use site fullscreen instead of the pin), "wide" only fills the tab.
// pinned = {mode, tabId, frameId, chain, windowId, prev} where chain = [{frameId, child}] from the
// target's parent up to the top frame. One pin at a time: entering a mode replaces the other.

let pinned = null;

/** Enter or leave `mode` for frame f. Leaving a mode that isn't active is a no-op. */
async function setPin(f, mode, on) {
  const same = pinned?.mode === mode;
  // Already on for this frame: exit + re-enter would flash the window and race the site's own exit.
  if (on && same && pinned.tabId === f.tabId && pinned.frameId === f.frameId) return schedule();
  if (!on && !same) return;
  if (pinned) await unpin(true);
  if (on) await pin(f, mode);
  schedule();
}

/** The target frame fills the window: "fs" through the fs command (site fullscreen or pin), "wide"
 *  through a plain pin. */
async function pin({ tabId, frameId }, mode) {
  const all = await browser.webNavigation.getAllFrames({ tabId });
  const parent = new Map(all.map((x) => [x.frameId, x.parentFrameId]));
  const chain = [];
  for (let c = frameId, p; (p = parent.get(c)) >= 0; c = p) chain.push({ frameId: p, child: c });
  // One inaccessible frame rejects the whole call; window fullscreen must still happen.
  await browser.scripting.insertCSS({ target: { tabId, allFrames: true }, css: PIN_CSS, origin: "USER" }).catch(console.error);
  const send = (fid, m) => browser.tabs.sendMessage(tabId, m, { frameId: fid }).catch(() => {});
  for (const x of chain) send(x.frameId, { type: "pinframe", child: x.child, on: true });
  if (mode === "wide") {
    send(frameId, { type: "pin", on: true });
    pinned = { mode, tabId, frameId, chain };
    return;
  }
  send(frameId, { type: "cmd", cmd: "fs", on: true });
  const tab = await browser.tabs.get(tabId), win = await browser.windows.get(tab.windowId);
  pinned = { mode, tabId, frameId, chain, windowId: win.id, prev: win.state };
  await browser.tabs.update(tabId, { active: true });
  if (win.state !== "fullscreen") await browser.windows.update(win.id, { state: "fullscreen" });
}

/** `alive` = tab still exists (skip page cleanup after tab close). */
async function unpin(alive) {
  const x = pinned;
  pinned = null;
  if (!x) return;
  if (alive) {
    const send = (fid, m) => browser.tabs.sendMessage(x.tabId, m, { frameId: fid }).catch(() => {});
    send(x.frameId, x.mode === "wide" ? { type: "pin", on: false } : { type: "cmd", cmd: "fs", on: false });
    for (const c of x.chain) send(c.frameId, { type: "pinframe", child: c.child, on: false });
    await browser.scripting.removeCSS({ target: { tabId: x.tabId, allFrames: true }, css: PIN_CSS, origin: "USER" }).catch(() => {});
  }
  if (x.mode === "fs" && x.prev !== "fullscreen") {
    await browser.windows.update(x.windowId, { state: x.prev === "minimized" ? "normal" : x.prev }).catch(() => {});
  }
}

// ========== Messages from content scripts and popup ==========

browser.runtime.onMessage.addListener((m, sender) => {
  switch (m.type) {
    case "state": if (sender.tab) onSnapshot(m.snap, sender); return;
    case "features": if (sender.tab) onFeatures(m.feats, sender); return;
    case "fsexit": if (pinned) unpin(true).then(schedule); return; // Esc or the site's exit; either mode
    case "popup": return Promise.resolve(statusObj());
  }
});

// ========== Startup ==========
// Event page may have been suspended and restarted: frames map is empty, ask every frame to report.

connect();
status();
browser.tabs.query({}).then((tabs) => {
  for (const t of tabs) browser.tabs.sendMessage(t.id, { type: "report" }).catch(() => {});
});

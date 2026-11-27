// Isolated world, every frame. Owns one frame's media: reports state, executes commands.
// Frames report independently; background picks the frame (tabId+frameId) that last played.
"use strict";

// ========== Utilities ==========

const MEDIA_EVENTS = ["play", "pause", "ended", "seeked", "ratechange", "volumechange",
  "durationchange", "loadedmetadata", "emptied"];
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const num = (x) => typeof x === "number" && Number.isFinite(x);

/** On-screen area; used to rank candidates (the big player beats thumbnails and previews). */
function area(el) {
  const r = el.getBoundingClientRect();
  return r.width * r.height;
}

/** Pick the "main" media element: playing > largest visible area. Needed because pages hold
 *  previews/ads/muted autoplay tiles; the user means the big one. Adapter may override.
 *  Elements with nothing loaded are ignored (empty placeholder players). */
function pickVideo() {
  const a = adapter?.video?.();
  if (a) return a;
  let best = null, score = -1;
  for (const v of document.querySelectorAll("video, audio")) {
    if (!v.currentSrc && v.readyState === 0) continue;
    const s = (v.paused || v.ended ? 0 : 1e9) + area(v); // 1e9 > any screen area in px²
    if (s > score) { best = v; score = s; }
  }
  return best;
}

/** Artwork candidates, best first: Media Session (largest) > og:image > poster.
 *  Background tries them in order (page URLs may 404 or need its cookies). blob: URLs are
 *  page-local and unreachable from background, so only http(s) and small data: URLs pass. */
function artwork(v) {
  const list = (ms.meta?.artwork ?? [])
    .map((a) => [a.src, parseInt(a.sizes) || 0])
    .sort((a, b) => b[1] - a[1])
    .map(([src]) => src);
  const og = document.querySelector('meta[property="og:image"]')?.content;
  if (og) try { list.push(new URL(og, location.href).href); } catch {}
  if (v.poster) list.push(v.poster);
  return list.filter((u) => /^https?:/.test(u) || (u.startsWith("data:image/") && u.length < 2e5)).slice(0, 3);
}

/** Site name: adapter > og:site_name > application-name > hostname without "www.". */
function siteName() {
  return adapter?.site?.()
    || document.querySelector('meta[property="og:site_name"]')?.content
    || document.querySelector('meta[name="application-name"]')?.content
    || location.hostname.replace(/^www\./, "");
}

/** Snapshot sent to background. Time is (t, at) so the receiver can extrapolate instead of
 *  us streaming timeupdate (4-66 Hz). */
function snapshot(v) {
  return {
    playing: !v.paused && !v.ended,
    t: v.currentTime,
    at: Date.now(),
    dur: num(v.duration) ? v.duration : null,
    live: v.duration === Infinity,
    rate: v.playbackRate,
    vol: v.volume,
    muted: v.muted,
    title: ms.meta?.title || "",
    artist: ms.meta?.artist || "",
    art: artwork(v),
    site: siteName(),
    has: {
      next: ms.actions.includes("nexttrack") || !!adapter?.next,
      prev: ms.actions.includes("previoustrack") || !!adapter?.prev,
    },
    actions: adapter?.actions?.() ?? [], // placeholder: always [] until adapters exist
    played,
  };
}

// ========== Media Session bridge ==========

let ms = { actions: [], meta: null };
addEventListener("rf:ms", (e) => {
  try { ms = JSON.parse(e.detail); } catch { return; }
  push();
});
const call = (action, args) =>
  dispatchEvent(new CustomEvent("rf:call", { detail: JSON.stringify({ action, ...args }) }));
const has = (action) => ms.actions.includes(action);
dispatchEvent(new CustomEvent("rf:ask")); // hook may have emitted before we listened

// ========== Site adapter (placeholder) ==========
// No adapters ship yet; rfAdapterFor() returns null and every adapter?.x() call is a no-op.

const adapter = rfAdapterFor(location);
adapter?.observe?.(() => push());

// ========== Push ==========
// Coalesced per microtask: one media action fires several events (seeked + play + ...).

let video = null, listeners = null, tick = 0;
let pinned = null, armed = 0; // pseudo-fullscreen state; declared here because scan() runs at load
let queued = false, reported = false, played = false;

function push() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    if (!video && !reported) return; // frames without media stay silent
    reported = !!video;
    browser.runtime.sendMessage({ type: "state", snap: video && snapshot(video) }).catch(() => {});
    played = false;
  });
}

/** 5 s resync while playing: fresh t corrects phone drift from buffering stalls,
 *  which fire no reliable event. */
function syncTick() {
  const want = video && !video.paused && !video.ended;
  if (want && !tick) tick = setInterval(push, 5000);
  else if (!want && tick) { clearInterval(tick); tick = 0; }
}

// ========== Video tracking ==========

function setVideo(v) {
  if (v === video) return;
  listeners?.abort();
  listeners = null;
  const wasPinned = pinned;
  unpin();
  video = v;
  if (v) {
    listeners = new AbortController();
    for (const t of MEDIA_EVENTS) v.addEventListener(t, onMedia, { signal: listeners.signal });
    if (wasPinned) pin(); // player swapped mid-fullscreen (SPA navigation): keep it pinned
  }
  syncTick();
  push();
}

function onMedia(e) {
  if (e.type === "play") played = true;
  syncTick();
  push();
}

// "play" doesn't bubble but capture sees it: instant switch to whatever the user started.
// Muted elements (hover previews) only take over from a paused, larger player... or none.
addEventListener("play", (e) => {
  const v = e.target;
  if (!(v instanceof HTMLMediaElement) || v === video) return;
  if (v.muted && video?.isConnected && (!video.paused || area(v) < area(video))) return;
  played = true;
  setVideo(v);
}, true);

// Rescan only while we have no live element; throttled because SPA pages mutate constantly.
let scanTimer = 0;
function scan() {
  scanTimer = 0;
  if (!video?.isConnected) setVideo(pickVideo());
}
new MutationObserver(() => {
  if (!scanTimer && !video?.isConnected) scanTimer = setTimeout(scan, 500);
}).observe(document, { childList: true, subtree: true });
scan();

// ========== Commands ==========
// Media Session handlers first (same path as OS media keys, keeps site app state consistent),
// element API as fallback.

function run({ cmd, to, by, id, on }) {
  const v = video;
  const end = num(v.duration) ? v.duration : Infinity;
  switch (cmd) {
    case "toggle":
      return run({ cmd: v.paused ? "play" : "pause" });
    case "play":
      return has("play") ? call("play") : void v.play().catch(() => {});
    case "pause":
      return has("pause") ? call("pause") : v.pause();
    case "seek":
      if (!num(to)) return;
      to = clamp(to, 0, end);
      return has("seekto") ? call("seekto", { seekTime: to }) : void (v.currentTime = to);
    case "skip": {
      if (!num(by)) return;
      const a = by > 0 ? "seekforward" : "seekbackward";
      return has(a) ? call(a, { seekOffset: Math.abs(by) }) : void (v.currentTime = clamp(v.currentTime + by, 0, end));
    }
    case "next":
    case "prev": {
      const a = cmd === "next" ? "nexttrack" : "previoustrack";
      return has(a) ? call(a) : void adapter?.[cmd]?.();
    }
    case "vol":
      if (!num(by)) return;
      v.volume = clamp(v.volume + by, 0, 1);
      if (by > 0) v.muted = false;
      return;
    case "mute":
      v.muted = !v.muted;
      return;
    case "fs":
      return on ? pin() : unpin();
    case "action":
      return adapter?.run?.(id); // placeholder: no adapters ship yet
  }
}

browser.runtime.onMessage.addListener((m) => {
  switch (m.type) {
    case "report": return video ? push() : scan(); // background (re)started and lost its state
    case "pinframe": return pinFrame(m.child, m.on);
    case "cmd": return video ? run(m) : undefined;
  }
});

// ========== Pseudo-fullscreen ==========
// Real requestFullscreen() needs a user gesture we don't have. We only toggle a marker attribute;
// background injects the CSS as a user-origin sheet (beats site !important + inline styles,
// immune to page CSP) and puts the window in fullscreen. Embedded players: each ancestor frame
// pins the <iframe> on the path to the target frame ("pinframe").

function pin() {
  if (!video) return;
  unpin();
  pinned = video;
  pinned.setAttribute("data-rf-pin", "");
  arm(1);
}

function unpin() {
  if (!pinned) return;
  pinned.removeAttribute("data-rf-pin");
  pinned = null;
  arm(-1);
}

function pinFrame(child, on) {
  for (const f of document.querySelectorAll("iframe, frame")) {
    if (browser.runtime.getFrameId(f) !== child || f.hasAttribute("data-rf-pin") === on) continue;
    on ? f.setAttribute("data-rf-pin", "") : f.removeAttribute("data-rf-pin");
    arm(on ? 1 : -1);
  }
}

/** Esc exits while anything in this frame is pinned (window fullscreen has no Esc exit of its own). */
function arm(d) {
  const was = armed;
  armed = Math.max(0, armed + d);
  if (!was && armed) addEventListener("keydown", onEsc, true);
  else if (was && !armed) removeEventListener("keydown", onEsc, true);
}

function onEsc(e) {
  if (e.key === "Escape") browser.runtime.sendMessage({ type: "fsexit" }).catch(() => {});
}

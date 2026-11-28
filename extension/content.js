// Isolated world, every frame. Owns one frame's media: reports state, executes commands.
// Frames report independently; background picks the frame (tabId+frameId) that last played.
"use strict";

// ========== Utilities ==========

const MEDIA_EVENTS = ["play", "pause", "ended", "seeked", "ratechange", "volumechange",
  "durationchange", "loadedmetadata", "emptied"];
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const num = (x) => typeof x === "number" && Number.isFinite(x);

/** m:ss or h:mm:ss; chapter start times shown in the Chapters tab. */
function fmt(s) {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(Math.floor(s % 60)).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
}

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
    // Previous always works (it restarts at least), so only next is reported.
    has: { next: canNext() || !!adapter?.chapters?.().length },
    autoplay: adapter?.autoplay?.() ?? null,
    subs: adapter?.subs?.() ?? null,
    wide: adapter?.wide?.() ?? null, // null: background runs the generic wide pin
    rates: adapter?.rates?.() ?? null,
    actions: adapter?.actions?.() ?? [], // reserved: no adapter provides actions yet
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
/** A next track exists: the site's handler, or the adapter's fallback when it has something to play. */
const canNext = () => has("nexttrack") || (!!adapter?.next && (adapter.canNext?.() ?? true));
dispatchEvent(new CustomEvent("rf:ask")); // hook may have emitted before we listened

// ========== Site adapter ==========
// Without a matching adapter, rfAdapterFor() returns null and every adapter?.x() call is a no-op.
// Features travel apart from snapshots: lists are large, snapshots frequent (5 s + every media event).

const adapter = rfAdapterFor(location);
let featsKey = "[]", extraKey = "";

/** Adapter output may have changed (observe() fires on any DOM churn): push a snapshot only if
 *  its adapter-derived fields differ; features check themselves. */
function refresh() {
  if (!video) return;
  const k = JSON.stringify([adapter.autoplay?.(), adapter.subs?.(), adapter.wide?.(), adapter.rates?.(), adapter.chapters?.().length, adapter.canNext?.(), adapter.actions?.()]);
  if (k !== extraKey) { extraKey = k; push(); }
  sendFeatures();
}

/** Chapters tab from adapter.chapters(); tap seeks (handled here, see run()). The playing chapter
 *  follows the snapshot cadence, so its highlight moves within 5 s of a boundary. */
function chaptersFeature() {
  const c = adapter?.chapters?.() ?? [], t = video.currentTime;
  if (!c.length) return null;
  const cur = c.findLastIndex((x) => x.t <= t);
  return {
    id: "chapters", label: "Chapters",
    items: c.map((x, i) => ({ id: String(i), title: x.title, sub: fmt(x.t), thumb: x.thumb, on: i === cur })),
  };
}

/** Send the feature lists when they differ from the last sent ones. Called after each snapshot,
 *  so background always holds the frame's entry before its features arrive. */
function sendFeatures() {
  const feats = video ? [...(adapter?.features?.() ?? []), chaptersFeature()].filter(Boolean) : [];
  const k = JSON.stringify(feats);
  if (k === featsKey) return;
  featsKey = k;
  browser.runtime.sendMessage({ type: "features", feats }).catch(() => {});
}

adapter?.observe?.(refresh);

// ========== Push ==========
// Coalesced per microtask: one media action fires several events (seeked + play + ...).

let video = null, listeners = null, tick = 0;
let pinned = null, siteFs = false, armed = 0; // fullscreen state; declared here because scan() runs at load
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
    sendFeatures();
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
// The adapter's command() first (the site's own feature), then Media Session handlers (same path as
// OS media keys, keeps site app state consistent), element API as fallback.

/** Argument check per command, done once before any handler (adapter included) sees it. The host
 *  already guarantees types; this rejects missing or out-of-range values. */
const VALID = {
  seek: (c) => num(c.to), skip: (c) => num(c.by), vol: (c) => num(c.by),
  rate: (c) => num(c.to) && c.to > 0,
};

/** Walk state of next/previous: the chapter index last jumped to, valid until `until` (ms).
 *  Chained taps step from this target, not from currentTime: a quick second tap arrives before
 *  the first seek has landed. */
let walk = null;
const WALK_MS = 1000;

/** Next (dir 1) or previous (dir -1) chapter; a video without chapters is one chapter starting
 *  at 0. A fresh previous restarts the current chapter, each chained one goes one further back.
 *  Stepping past either end changes the track; the walk then stands at the new track's start
 *  (index 0), so a chained previous goes another track back and a chained next to its second
 *  chapter. Without a track there, next does nothing and previous restarts the first chapter. */
function step(dir) {
  const c = adapter?.chapters?.().map((x) => x.t) ?? [], s = c.length ? c : [0], now = Date.now();
  const cur = Math.max(0, s.findLastIndex((t) => t <= video.currentTime + 0.5)); // 0.5 s: seeks land slightly early
  let i = walk && now < walk.until ? walk.i + dir : dir > 0 ? cur + 1 : cur;
  if (i < 0 || i >= s.length) {
    const cmd = dir > 0 ? "next" : "prev", a = dir > 0 ? "nexttrack" : "previoustrack";
    if (dir > 0 ? canNext() : has(a) || adapter?.prev) {
      has(a) ? call(a) : adapter[cmd]();
      walk = { i: 0, until: now + WALK_MS };
      return;
    }
    if (dir > 0) return;
    i = 0;
  }
  walk = { i, until: now + WALK_MS };
  run({ cmd: "seek", to: s[i] });
}

function run(c) {
  const { cmd, to, by, id, on, feat, act } = c, v = video;
  if (VALID[cmd] && !VALID[cmd](c)) return;
  if (cmd === "fs") return fullscreen(on);
  if (adapter?.command?.(c)) return;
  const end = num(v.duration) ? v.duration : Infinity;
  switch (cmd) {
    case "toggle":
      return run({ cmd: v.paused ? "play" : "pause" });
    case "play":
      return has("play") ? call("play") : void v.play().catch(() => {});
    case "pause":
      return has("pause") ? call("pause") : v.pause();
    case "seek": {
      const t = clamp(to, 0, end);
      return has("seekto") ? call("seekto", { seekTime: t }) : void (v.currentTime = t);
    }
    case "skip": {
      const a = by > 0 ? "seekforward" : "seekbackward";
      return has(a) ? call(a, { seekOffset: Math.abs(by) }) : void (v.currentTime = clamp(v.currentTime + by, 0, end));
    }
    case "next":
    case "prev":
      return step(cmd === "next" ? 1 : -1);
    case "vol":
      v.volume = clamp(v.volume + by, 0, 1);
      if (by > 0) v.muted = false;
      return;
    case "mute":
      v.muted = !v.muted;
      return;
    case "rate":
      v.playbackRate = clamp(to, 0.0625, 16); // engine-supported range
      return;
    case "autoplay":
      return adapter?.setAutoplay?.(!!on);
    case "subs":
      return adapter?.setSubs?.(!!on);
    case "wide": // sent here only when the adapter reports its own mode; else background pins
      return adapter?.setWide?.(!!on);
    case "item":
      if (feat === "chapters") return void run({ cmd: "seek", to: adapter?.chapters?.()[+id]?.t });
      return adapter?.item?.(feat, id, act);
    case "action":
      return adapter?.run?.(id); // reserved: no adapter provides actions yet
  }
}

browser.runtime.onMessage.addListener((m) => {
  switch (m.type) {
    case "report": featsKey = ""; return video ? push() : scan(); // background (re)started and lost its state
    case "pinframe": return pinFrame(m.child, m.on);
    case "pin": return m.on ? pin() : unpin(); // generic wide player
    case "cmd": return video ? run(m) : undefined;
  }
});

// ========== Fullscreen ==========
// Real requestFullscreen() needs a user gesture we don't have; background puts the window in
// fullscreen instead, and this frame fills it one of two ways (the generic wide player is the
// pinned element alone, without window fullscreen):
//   - site fullscreen: the adapter enters the site's own fullscreen, and hook.js fakes the request
//     it makes. Exit ends the fake; the site reacts to fullscreenchange as it does to Esc.
//   - pinned element: we only toggle a marker attribute; background injects the CSS as a
//     user-origin sheet (beats site !important + inline styles, immune to page CSP).
// Embedded players: each ancestor frame pins the <iframe> on the path to the target frame
// ("pinframe"), whichever way the target frame fills it.

/** Arm hook.js (it fakes the site's next fullscreen request) or disarm it and end the fake. */
const fake = (on) => dispatchEvent(new CustomEvent("rf:fs", { detail: on }));

/** The fs command: site fullscreen when the adapter can enter it, else the pinned element.
 *  Repeated "on" is ignored in site mode: exiting and re-entering would race the site's own exit. */
function fullscreen(on) {
  if (on && siteFs) return;
  if (siteFs) { siteFs = false; fake(false); arm(-1); }
  unpin();
  if (!on || !video) return;
  fake(true);
  if (adapter?.command?.({ cmd: "fs", on: true })) { siteFs = true; arm(1); }
  else { fake(false); pin(); }
}

// The site left its fake fullscreen by itself (its own button or key on the PC): restore the
// window. After our own exit siteFs is already false, so the echo is ignored.
addEventListener("rf:fsexit", () => {
  if (!siteFs) return;
  siteFs = false;
  arm(-1);
  browser.runtime.sendMessage({ type: "fsexit" }).catch(() => {});
});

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

/** Esc exits while this frame is pinned or in site fullscreen (window fullscreen and the wide pin
 *  have no Esc exit of their own). */
function arm(d) {
  const was = armed;
  armed = Math.max(0, armed + d);
  if (!was && armed) addEventListener("keydown", onEsc, true);
  else if (was && !armed) removeEventListener("keydown", onEsc, true);
}

function onEsc(e) {
  if (e.key === "Escape") browser.runtime.sendMessage({ type: "fsexit" }).catch(() => {});
}

// Background (MV3 event page). Hub between content scripts and the native host.
//
// Native messages (JSON, length-prefixed by Firefox):
//   host -> ext : {type:"hello", url}          controller URL (for QR)
//                 {type:"cmd", ...}            phone command, forwarded to target frame
//                 {type:"ping"}                keepalive; incoming events keep the event page awake
//   ext  -> host: {type:"state", ...}          full controller state (see docs/PROTOCOL.md)
//                 {type:"blob", kind:"art"|"icon", hash, mime, b64}   image the host serves to the phone

// ========== Utilities ==========

/** Fetch an image with extension privileges (bypasses page CORS, sends cookies), downscale to
 *  <=512 px JPEG/PNG. Needed because artwork may be blob:/cookie-gated/huge and the phone
 *  can't load those. Returns {hash, mime, b64, bitmap}. Cached by source URL (LRU, small). */
async function loadImage(url) {}

/** Dominant + contrast colours from a downscaled bitmap (32x32 sample, averaged in linear
 *  light, weighted toward saturated pixels). Returns {bg, fg, accent} as CSS colours with
 *  WCAG >= 4.5 contrast between fg and bg. Needed for "appropriate colours behind" the art. */
function palette(bitmap) {}

// ========== Native host connection ==========
// connect(): browser.runtime.connectNative("remotefox"); onMessage dispatch; onDisconnect ->
// store lastError, retry with backoff (1, 2, 4 ... 30 s). Keep `url` for the popup.

// ========== Target tracking ==========
// Map key `${tabId}:${frameId}` -> last snapshot. target = most recent "play" event; on tab close
// or emptied media fall back to next most recent. Phone "tab {id}" command overrides target.
// tabs list = all frames with media, deduped per tab: [{id, title, site}].

// ========== State assembly ==========
// On snapshot from target (or target change): merge snapshot + tab favicon + palette + tabs list,
// send images first (only when hash changed), then {type:"state"} to host. Throttle to <=10/s.

// ========== Commands ==========
// From host: "fs" -> browser.windows.update(target window, {state: on ? "fullscreen" : prevState})
// and forward to frame for pseudo-fullscreen pin; "tab" -> retarget; everything else ->
// browser.tabs.sendMessage(tabId, cmd, {frameId}).

// ========== Popup API ==========
// runtime.onMessage {type:"popup"} -> {url, error}.

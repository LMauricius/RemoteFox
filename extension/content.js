// Isolated world, every frame. Owns one frame's media: reports state, executes commands.
// Frames report independently; background picks the frame (tabId+frameId) that last played.

// ========== Utilities ==========

/** Pick the "main" video: playing > largest visible area > first. Needed because pages hold
 *  previews/ads/muted autoplay tiles; the user means the big one. Adapter may override. */
function pickVideo() {}

/** Snapshot sent to background. Time is sent as (t, at) so the phone interpolates locally
 *  instead of us streaming timeupdate (4-66 Hz) over the LAN. */
function snapshot(v) {}

/** Artwork fallback chain: Media Session artwork (largest) > og:image > video.poster.
 *  Returns absolute URL or null. Background fetches it (page URLs may need its cookies). */
function artworkUrl() {}

/** Site name: adapter > og:site_name > application-name > hostname without "www.". */
function siteName() {}

// ========== Media Session bridge ==========
// Listen "rf:ms" from hook.js -> cache {actions, meta}; push state on change.
// call(action, args) dispatches "rf:call".

// ========== Video tracking ==========
// MutationObserver (throttled) re-runs pickVideo() so SPA navigation / player swaps are followed.
// On the picked video attach: play, pause, seeked, ratechange, volumechange,
// durationchange, loadedmetadata, emptied -> push(); "play" also flags this frame as most recent.
// Low-rate drift tick (5 s) while playing -> push().

// ========== Push ==========
// push(): coalesce via microtask; browser.runtime.sendMessage({type:"state", ...snapshot}).

// ========== Commands ==========
// browser.runtime.onMessage {type:"cmd", cmd, ...}:
//   toggle | play | pause           -> v.play()/v.pause()  (play() promise rejection = autoplay block -> report)
//   seek {to}                       -> Media Session "seekto" if registered, else v.currentTime = to
//   skip {by}                       -> "seekforward"/"seekbackward" if registered, else currentTime += by
//   next | prev                     -> Media Session handler > adapter.next/prev > no-op (has.next=false hides button)
//   vol {by}                        -> clamp(v.volume + by, 0, 1); unmute if by > 0
//   mute                            -> v.muted = !v.muted
//   fs {on}                         -> pin/unpin video (see below); window state handled by background
//   action {id}                     -> adapter.run(id)

// ========== Pseudo-fullscreen ==========
// Real requestFullscreen() needs a user gesture we don't have. Instead: add a class that sets the
// video's nearest player container (or video itself) to position:fixed; inset:0; z-index:max;
// object-fit:contain; black backdrop. Style via one injected <style> (constructable stylesheet
// adopted on document is CSP-safe). Esc or "fs off" removes it.

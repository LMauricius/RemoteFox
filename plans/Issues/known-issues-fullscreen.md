# [Bug] Pseudo-fullscreen hides site overlays
    Severity: compat
    File: extension/background.js

Applies to sites without adapter fullscreen (YouTube uses its own fullscreen view), and equally to the generic wide player. Only the media element (or its iframe) is pinned, so subtitles and controls drawn outside the element disappear while fullscreen or the wide player is active. Pinning the player container instead would keep them, but needs a reliable generic way to find it (or a site adapter `video()` / container hook).

Useful:
- [Note] Pin CSS must be a user-origin sheet

# [Bug] Pin CSS overrides every ancestor
    Severity: latent
    File: extension/background.js

`PIN_CSS` resets `transform`, `filter`, `contain`, `overflow` and raises `z-index` on all ancestors of the pinned element via `:has()`, so `position: fixed` escapes containing blocks. Layouts relying on those properties may look broken for the duration, and the stylesheet is matched on every style recalculation while inserted.

# [Bug] Spoofed fullscreen is incomplete
    Severity: compat
    File: extension/hook.js

Only `requestFullscreen()`, `exitFullscreen()`, `document.fullscreenElement` and `document.fullscreen` are faked. The `:fullscreen` pseudo-class, the browser's own fullscreen styles, `ShadowRoot.fullscreenElement` and the prefixed `moz*` API still report the real state. YouTube needs none of them; a new adapter must be checked against its site. The patched prototypes are also visible to the page.

# [Bug] Armed fullscreen request can linger
    Severity: latent
    File: extension/content.js

If the adapter reports success but the site never calls `requestFullscreen()`, `hook.js` stays armed until the fullscreen command turns off. A fullscreen click by the user in that time is faked instead of real; the window is fullscreen anyway, so it looks the same.

Useful:
- [Note] Site fullscreen is faked, not requested

# [Bug] YouTube occasionally ignores the faked fullscreen
    Severity: runtime
    File: extension/adapters/youtube.js

Seen once in about ten end-to-end runs: `hook.js` faked the request (`document.fullscreenElement` was `<html>`), but YouTube's `isFullscreen()` stayed false and the watch page kept its normal layout inside the fullscreen window. Not reproduced since; the cause is unknown. A check of `isFullscreen()` shortly after the click, falling back to pinning, would cover it.

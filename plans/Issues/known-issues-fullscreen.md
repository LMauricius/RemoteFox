# [Bug] Pseudo-fullscreen hides site overlays
    Severity: compat
    File: extension/background.js

Only the media element (or its iframe) is pinned, so subtitles and controls drawn outside the element disappear while fullscreen is active. Pinning the player container instead would keep them, but needs a reliable generic way to find it (or a site adapter `video()` / container hook).

Useful:
- [Note] Pin CSS must be a user-origin sheet

# [Bug] Pin CSS overrides every ancestor
    Severity: latent
    File: extension/background.js

`PIN_CSS` resets `transform`, `filter`, `contain`, `overflow` and raises `z-index` on all ancestors of the pinned element via `:has()`, so `position: fixed` escapes containing blocks. Layouts relying on those properties may look broken for the duration, and the stylesheet is matched on every style recalculation while inserted.

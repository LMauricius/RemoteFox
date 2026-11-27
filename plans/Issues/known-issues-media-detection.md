# [Bug] Paused players inside shadow DOM are not found
    Severity: compat
    File: extension/content.js

`pickVideo()` uses `document.querySelectorAll`, which does not enter shadow roots. Such players are only picked up by the capture-phase `play` listener once they start playing.

# [Bug] blob artwork is unreadable
    Severity: compat
    File: extension/content.js

`blob:` URLs are page-local; background cannot fetch them. `artwork()` skips them and falls back to `og:image` or the poster, which may be stale on SPA sites.

# [Bug] Muted previews can steal a paused player
    Severity: runtime
    File: extension/content.js

A muted element that starts playing takes over when the current player is paused and the newcomer is at least as large (hover previews on video grids). The heuristic is a guess; a site adapter `video()` is the precise fix.

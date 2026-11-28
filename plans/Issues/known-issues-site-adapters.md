# [Bug] Controller loads images from any https host
    Severity: security
    File: host/remotefox_host.py

The controller CSP allows `img-src https:` so feature thumbnails load straight from the site. An adapter that passes page-provided URLs lets the page choose hosts the phone contacts, which reveals the phone's IP address and what is being browsed. No data can leave through images beyond the URL itself. Adapters should derive thumbnail URLs from IDs on known hosts, as the YouTube adapter does.

Useful:
- [Note] Phone loads site thumbnails directly

# [Bug] YouTube "Add to queue" flashes the menu on the PC
    Severity: runtime
    File: extension/adapters/youtube.js

Queueing opens the item's menu in the page and clicks the entry, so the menu appears briefly on the PC. The view-model menu entries carry no command data, so the entry is matched by its icon path, with an English label fallback; if YouTube changes both, the menu opens and closes without effect.

# [Bug] Feature lists rebuild on every change
    Severity: latent
    File: host/controller.html

`renderFeatures()` replaces the whole page when the shown feature changes (for example, the playing queue item moves). Fine at 50 rows; long lists or rows with state (expanded items) would need keyed updates.

# [Bug] Chained next/previous right after a track change
    Severity: runtime
    File: extension/content.js

After `step()` changes the track, the walk stands at the new track's first chapter. A chained next within a second reads `chapters()` while the page may still show the old video's list, so it can seek to an old chapter time. A chained previous calls `previoustrack` possibly before the restart seek has landed; a site whose handler restarts tracks past a few seconds then restarts instead of going back. Both need taps faster than the site navigates or seeks.

# [Bug] Subtitles availability is unverified and lags
    Severity: latent
    File: extension/adapters/youtube.js

`subs()` treats a hidden `.ytp-subtitles-button` as "no captions". That YouTube hides the button with `display: none` for videos without captions is unverified on the live site. Its visibility changes through `style`, which the observer does not watch, so the controller learns of it with the next snapshot (within five seconds while playing, or on the next media event while paused).

# [Bug] YouTube queue in fullscreen relies on unverified markup
    Severity: latent
    File: extension/adapters/youtube.js

YouTube's fullscreen view hides the queue panel, so `queue()` skips its visibility check while `ytd-watch-flexy` has the `[fullscreen]` attribute and trusts the panel's `[hidden]` attribute instead. Neither attribute is verified on the live site. If YouTube leaves a stale panel unhidden after the queue ends, the controller keeps showing the old queue until fullscreen ends. "Remove from queue" in fullscreen opens the menu of a hidden entry; whether YouTube still shows that popup is also unverified.

# [Note] Site feature first, Media Session second, element API last

A command goes to the adapter's `command()` first; YouTube runs volume, mute, speed and fullscreen through its player, so its controls and saved settings stay in sync. Otherwise play, pause, seeking and track changes call the page's own Media Session handlers when it registered them (captured by `extension/hook.js`). This is the path the OS media keys use, so the site's app state stays consistent. The media element API is only the fallback. Arguments are validated in `content.js` before any of the three sees them.

# [Note] Site fullscreen is faked, not requested

`requestFullscreen()` needs a user gesture, and a remote command is not one; content scripts get no exemption either. `content.js` arms `extension/hook.js`, the adapter triggers the site's own fullscreen, and the hook answers the site's request itself (fake `fullscreenElement`, `fullscreenchange`). Window fullscreen comes from background as before. Exit is generic: the hook ends the fake and fires `fullscreenchange`, and the site reacts as it does to Esc. Unarmed requests (the user's own clicks) reach the browser unchanged.

# [Note] Strings only across the Xray boundary

Events between `hook.js` (main world) and `content.js` (isolated world) carry JSON strings in `detail`. Primitive strings cross unchanged; page objects arrive Xray-wrapped and may be unreadable.

# [Note] Position never crosses devices as a timestamp

`at` stays on the PC: background extrapolates `t` right before sending, and the phone counts from the arrival time. PC/phone clock skew therefore never shifts the progress bar.

# [Note] Pin CSS must be a user-origin sheet

Sites rewrite the video's inline style (YouTube resizes constantly), and page CSP can block injected `<style>`. `scripting.insertCSS({origin: "USER"})` beats author `!important` and inline styles, and is immune to CSP. Content scripts only toggle the `data-rf-pin` attribute.

# [Note] stdout belongs to native messaging

In `host/remotefox_host.py` any stray `print()` corrupts the channel to Firefox. `sys.stdout` is redirected to stderr at startup; only `write_msg()` writes to the real stdout.

# [Note] The host serves only extension-encoded images

Artwork and icons are re-encoded by background as JPEG/PNG; the host whitelists those MIME types and sends `nosniff`. A page-chosen content type (e.g. `text/html`) must never be served from the controller's origin.

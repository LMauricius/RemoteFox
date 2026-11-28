# [Note] Native messaging host instead of an extension server

WebExtensions cannot listen on sockets. Firefox starts `host/remotefox_host.py` through native messaging; it serves the controller on the LAN and relays JSON over stdio. Alternatives rejected: a standalone daemon (separate lifecycle) and WebRTC with a public page (needs a signaling server, so not local). Python stdlib keeps it a single dependency-free file; SSE + POST avoids a WebSocket implementation.

# [Note] MV3 event page kept alive by host pings

The host sends a message every 20 seconds; incoming native messages keep Firefox's MV3 event page from suspending. Confirmed working in real use, so the MV2 persistent-background fallback was not needed. The same ping carries LAN IP changes (a fresh `hello`).

# [Note] Per-session token

The host generates a new 128-bit token on every start; nothing is persisted. A browser restart invalidates old QR codes, and the controller reports "Session ended" when its stream gets a 404.

# [Note] Firefox 133 is the minimum version

`Uint8Array.prototype.toHex()` and `toBase64()` (background image hashing and transfer) need Firefox 133. `world: "MAIN"` content scripts need 128.

# [Note] QR encoder verification

`extension/lib/qr.js` was compared bit for bit against segno 1.6.6 for versions 1 to 10, including UTF-8 input: all matrices identical for the same mask. segno pads 8 extra bits when the stream is already byte-aligned (always the case in byte mode), so its `write_padding_bits` must be patched to `(8 - length % 8) % 8` for a fair comparison. Both outputs decode. Mask choice agreed in 7 of 8 cases (penalty nuance; any mask is valid).

# [Note] Testing the host without Firefox

Spawn `host/remotefox_host.py` with dummy arguments (`/fake/manifest remotefox@local`) and `REMOTEFOX_PORT` set, speak native messaging on its stdin/stdout (4-byte native-endian length + JSON), and hit the HTTP endpoints with the token from `hello`. This covered token gating, SSE replay and push, the command whitelist, 413/415/400 responses, the blob MIME whitelist and a clean exit on stdin EOF. `remotefox_host.py --check` prints the firewall hint alone.

# [Note] Release files

Released: `extension/`, `host/`, `docs/`, `README.md`, `plans/`. Agent memory files stay out of the repository.

# [Note] Phone loads site thumbnails directly

Feature list thumbnails are fetched by the phone from the site's image host (CSP `img-src 'self' https:`), not re-encoded by the extension. This keeps the host's blob store at one image per kind and avoids bulk downloads in the background page. Artwork and icons still go through the extension, because their colours are needed and their URLs may be cookie-gated or `data:`. Trade-off: see `Issues/known-issues-site-adapters.md`.

# [Note] Testing adapters against the live site

Headless Firefox exposes WebDriver BiDi (`--remote-debugging-port`); a small Python client (`websockets`) can navigate to a page, pass the EU consent wall, and evaluate the adapter source in a sandbox realm (`script.callFunction` with `target.sandbox`). Sandboxes are Xray-wrapped like content scripts, so `wrappedJSObject` reads behave as in the extension. Probing this way found YouTube's camelCase class names and the menu click target. A preload script (`script.addPreloadScript`) stands in for `hook.js`; it verified the spoofed fullscreen on the watch page and in embeds.

# [Note] Next and previous walk from their last target

Next/previous step through chapters (a video without chapters is one chapter) and change the track past either end. A single previous restarts; repeated taps go further back. Taps are resolved in `content.js`, not counted on the phone: each tap acts at once, and one within a second of the last steps from that one's target (`walk`), because a quick second tap arrives before the first seek has landed. Phone-side counting was rejected; it would delay every single tap.

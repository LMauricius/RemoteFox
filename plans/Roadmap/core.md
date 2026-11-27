# [Feature] Core remote control
    done: true

Phone controller for arbitrary web video over the LAN: native messaging host (Python stdlib, SSE + POST, per-session token), content and hook scripts per frame, background hub, QR popup. Controls: play/pause, progress bar with elapsed and remaining/total time, previous/next, 5 s seek on release, vertical volume buttons, fullscreen. Site icon top left, site name top right, artwork background with derived colours, controls at the bottom. Released as v0.1.0.

Useful:
- [Note] Media Session first, element API second
- [Note] Position never crosses devices as a timestamp

## [Task] Native host with LAN server
    done: true

`host/remotefox_host.py`: token-gated HTTP, SSE state stream, command whitelist, image serving by hash, LAN IP refresh on ping.

Useful:
- [Note] stdout belongs to native messaging
- [Note] The host serves only extension-encoded images

## [Task] Media tracking and command execution
    done: true

`extension/content.js` and `extension/hook.js`: pick the main media element, capture Media Session handlers and metadata, report snapshots, run commands.

Useful:
- [Note] Strings only across the Xray boundary

## [Task] Background hub
    done: true

`extension/background.js`: target tracking (last played + tab picker), artwork fetch and palette, state assembly, native port with reconnect.

## [Task] Pseudo-fullscreen
    done: true

Window fullscreen plus a pinned media element; iframe chain pinning for embedded players; Esc exits.

Useful:
- [Note] Pin CSS must be a user-origin sheet

## [Task] Phone controller page
    done: true

`host/controller.html`: 1 Hz display tick with 5 s resync, drag guard, seek hold until confirmed, hold-repeat volume.

## [Task] QR popup and firewall warning
    done: true

Own QR encoder (`extension/lib/qr.js`, bit-exact against segno), popup status states, toolbar badge, firewalld/ufw detection.

## [Task] Install script
    done: true

`host/install.sh` registers the native host manifest and prints the firewall hint.

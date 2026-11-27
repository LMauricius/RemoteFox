#!/usr/bin/env python3
"""RemoteFox native messaging host.

Started by Firefox (connectNative). Serves the phone controller over LAN and relays
JSON between phone and extension. Stdlib only. Exits when Firefox closes stdin.

Phone endpoints (all under /<token>/, anything else -> 404, no info leak):
  GET  /<token>/            controller.html
  GET  /<token>/events      SSE stream of state (last state replayed on connect)
  POST /<token>/cmd         JSON command, <= 1 KiB, forwarded to extension
  GET  /<token>/art/<hash>  current artwork bytes  (immutable, cacheable by hash)
  GET  /<token>/icon/<hash> current site icon bytes
"""

# ========== Utilities ==========

def read_msg(stream):
    """Read one native message: 4-byte native-endian length + UTF-8 JSON. None on EOF.
    Needed because stdin is the only channel from Firefox."""

def write_msg(obj):
    """Write one native message to stdout under a lock (HTTP threads + main thread write).
    Host -> Firefox messages are capped at 1 MiB by Firefox; ours are tiny."""

def lan_ip():
    """Primary LAN IPv4 via UDP connect() to a public address (no packet sent).
    Needed for a URL the phone can reach; 127.0.0.1 is useless there."""

def load_token():
    """Persisted random token (secrets.token_urlsafe(16), ~128 bits) in
    $XDG_CONFIG_HOME/remotefox/token, mode 0600. Stable so the phone can bookmark the page."""

# ========== Shared state ==========
# last_state: bytes (pre-encoded SSE frame), blobs: {"art": (hash, mime, bytes), "icon": ...},
# subscribers: set of queue.Queue(maxsize=8); slow client -> queue full -> drop that client
# (never block the relay on one phone). MAX_CLIENTS = 8 caps SSE threads (LAN DoS bound).

# ========== HTTP ==========
# ThreadingHTTPServer bound to 0.0.0.0:PORT (env REMOTEFOX_PORT, default 8765; daemon threads).
# Handler: constant-time token compare (hmac.compare_digest); route table above.
# SSE: headers no-cache, keep-alive comment every 15 s (detects dead phones, beats proxies).
# POST: require Content-Type application/json, length cap, json.loads, whitelist "cmd" names,
# then write_msg({"type": "cmd", ...}).
# log_message silenced (stdout is the native channel; stray prints corrupt it -> stderr only).

# ========== Main ==========
# Start HTTP thread; write_msg hello {url}; ping thread every 20 s; loop read_msg(stdin):
#   state -> encode once, fan out to subscribers;  blob -> b64decode into blobs.
# EOF -> shutdown server, exit 0.

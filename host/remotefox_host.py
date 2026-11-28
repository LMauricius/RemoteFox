#!/usr/bin/env python3
"""RemoteFox native messaging host.

Started by Firefox (connectNative). Serves the phone controller over LAN and relays
JSON between phone and extension. Stdlib only. Exits when Firefox closes stdin.
`remotefox_host.py --check` prints the firewall hint (used by install.sh) and exits.

Phone endpoints (all under /<token>/, anything else -> 404, no info leak):
  GET  /<token>/            controller.html
  GET  /<token>/events      SSE stream, one named event per channel (latest of each replayed on connect)
  POST /<token>/cmd         JSON command, <= 1 KiB, forwarded to extension
  GET  /<token>/art/<hash>  current artwork bytes  (immutable, cacheable by hash)
  GET  /<token>/icon/<hash> current site icon bytes
"""

import base64
import hmac
import json
import math
import os
import re
import secrets
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = int(os.environ.get("REMOTEFOX_PORT", "8765"))
TOKEN = secrets.token_urlsafe(16)  # per session: a browser restart invalidates old QR codes
MAX_CLIENTS = 8
MAX_CMD = 1024
KEEPALIVE = 15
CMDS = {"toggle", "play", "pause", "seek", "skip", "next", "prev", "vol", "mute", "fs", "action", "tab",
        "item", "chapter", "rate", "autoplay", "wide"}
CHANNELS = {"state", "features"}  # extension message type == SSE event name == payload key
BLOB_KINDS = {"art", "icon"}
BLOB_MIMES = {"image/jpeg", "image/png"}  # never serve page-chosen types (e.g. text/html) from our origin
HASH_RE = re.compile(r"[0-9a-f]{1,64}")
# img-src https: lets the phone load site thumbnails directly (plans/Issues/known-issues-site-adapters.md).
CSP = ("default-src 'none'; img-src 'self' https:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; "
       "connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
PAGE = (Path(__file__).resolve().parent / "controller.html").read_bytes()

_out = sys.stdout.buffer
_out_lock = threading.Lock()

# ========== Utilities ==========

def read_msg(stream):
    """Read one native message: 4-byte native-endian length + UTF-8 JSON. None on EOF.
    Needed because stdin is the only channel from Firefox."""
    head = stream.read(4)
    if len(head) < 4:
        return None
    (n,) = struct.unpack("=I", head)
    body = stream.read(n)
    return json.loads(body) if len(body) == n else None


def write_msg(obj):
    """Write one native message to stdout under a lock (HTTP threads + main thread write).
    Host -> Firefox messages are capped at 1 MiB by Firefox; ours are tiny."""
    data = json.dumps(obj, separators=(",", ":")).encode()
    with _out_lock:
        _out.write(struct.pack("=I", len(data)) + data)
        _out.flush()


def lan_ip():
    """Primary LAN IPv4 via UDP connect() to a public address (no packet sent).
    Needed for a URL the phone can reach; 127.0.0.1 is useless there."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))  # TEST-NET-1: routable via default route, never contacted
            return s.getsockname()[0]
        except OSError:
            return "127.0.0.1"


def firewall_hint(port):
    """Best-effort check whether a local firewall blocks `port`. Returns a shell command that
    opens it, or None if open/unknown. Needed because Fedora/Ubuntu ship firewalld/ufw on by
    default and the failure is silent (phone just times out).
    firewalld: default zone's target and port list (Fedora Workstation already opens 1025-65535).
    ufw: status needs root, so only "service active" is detectable."""
    def run(*cmd):
        try:
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=2)
        except (OSError, subprocess.SubprocessError):
            return None
        return r.stdout if r.returncode == 0 else None

    if shutil.which("firewall-cmd") and (run("firewall-cmd", "--state") or "").strip() == "running":
        info = run("firewall-cmd", "--list-all")
        if info is None:
            return None  # query denied -> unknown
        fields = dict(l.strip().split(":", 1) for l in info.splitlines() if ":" in l)
        if fields.get("target", "").strip() == "ACCEPT":
            return None
        for p in fields.get("ports", "").split():
            rng, _, proto = p.partition("/")
            lo, _, hi = rng.partition("-")
            if proto == "tcp" and lo.isdigit() and int(lo) <= port <= int(hi or lo):
                return None
        return f"sudo firewall-cmd --permanent --add-port={port}/tcp && sudo firewall-cmd --reload"
    if shutil.which("ufw") and (run("systemctl", "is-active", "ufw") or "").strip() == "active":
        return f"sudo ufw allow {port}/tcp"
    return None


def clean_cmd(obj):
    """Whitelist command name and argument types; returns the message for the extension or None.
    Needed because anything on the LAN with the token can POST; the extension gets only known shapes."""
    if not isinstance(obj, dict) or obj.get("cmd") not in CMDS:
        return None
    msg = {"type": "cmd", "cmd": obj["cmd"]}
    for k in ("to", "by"):
        v = obj.get(k)
        if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v):
            msg[k] = float(v)
    if isinstance(obj.get("on"), bool):
        msg["on"] = obj["on"]
    v = obj.get("id")
    if (isinstance(v, int) and not isinstance(v, bool)) or (isinstance(v, str) and len(v) <= 64):
        msg["id"] = v
    for k in ("feat", "act"):
        v = obj.get(k)
        if isinstance(v, str) and len(v) <= 64:
            msg[k] = v
    return msg

# ========== Shared state ==========
# Each SSE client owns a mailbox with one slot per channel, holding that channel's latest frame.
# Frames are full snapshots, so a slow phone just skips intermediates, and a burst on one channel
# never displaces another channel's frame. The relay never blocks on a client.

_last = {}      # channel -> last pre-encoded SSE frame (replayed on connect)
_blobs = {}     # kind -> (hash, mime, bytes)
_subs = set()
_subs_lock = threading.Lock()  # guards _last, _subs and every Box's frames


class Box:
    __slots__ = ("frames", "ready")

    def __init__(self):
        self.frames = {}
        self.ready = threading.Event()


def broadcast(ch, frame):
    with _subs_lock:
        _last[ch] = frame
        for b in _subs:
            b.frames[ch] = frame
            b.ready.set()


def clients_changed(delta, box):
    with _subs_lock:
        if delta > 0:
            _subs.add(box)
            box.frames = dict(_last)  # under the lock: no frame broadcast meanwhile can be missed
            box.ready.set()
        else:
            _subs.discard(box)
        n = len(_subs)
    write_msg({"type": "clients", "n": n})

# ========== HTTP ==========

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "RemoteFox"
    sys_version = ""
    timeout = KEEPALIVE + 5  # socket timeout: bounds slowloris-style idle connections

    def log_message(self, *args):
        pass  # stdout is the native channel; default logging goes to stderr but is just noise

    def _send(self, code, body=b"", ctype="text/plain", headers=()):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Referrer-Policy", "no-referrer")  # token lives in the URL
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in headers:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _route(self):
        """Path segments after a valid token, or None. Constant-time compare."""
        parts = self.path.split("?", 1)[0].split("/")
        if len(parts) < 2 or not hmac.compare_digest(parts[1].encode(), TOKEN.encode()):
            return None
        return parts[2:]

    def do_GET(self):
        r = self._route()
        if r == []:  # "/<token>" -> trailing slash so relative URLs resolve under the token
            return self._send(301, headers=[("Location", f"/{TOKEN}/")])
        if r == [""]:
            return self._send(200, PAGE, "text/html; charset=utf-8",
                              [("Cache-Control", "no-store"), ("Content-Security-Policy", CSP)])
        if r == ["events"]:
            return self._events()
        if r and len(r) == 2 and r[0] in BLOB_KINDS:
            blob = _blobs.get(r[0])
            if blob and blob[0] == r[1]:
                return self._send(200, blob[2], blob[1],
                                  [("Cache-Control", "public, max-age=31536000, immutable")])
        self._send(404)

    def _events(self):
        box = Box()
        with _subs_lock:
            full = len(_subs) >= MAX_CLIENTS
        if full:
            return self._send(503)
        clients_changed(+1, box)
        self.close_connection = True
        try:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.flush()
            while True:
                if box.ready.wait(KEEPALIVE):
                    with _subs_lock:
                        box.ready.clear()
                        frames, box.frames = box.frames, {}
                    data = b"".join(frames.values())
                else:
                    data = b": k\n\n"  # comment frame: detects dead phones via write failure
                self.wfile.write(data)
                self.wfile.flush()
        except OSError:
            pass
        finally:
            clients_changed(-1, box)

    def do_POST(self):
        if self._route() != ["cmd"]:
            return self._send(404)
        # JSON content type also forces a CORS preflight for cross-origin pages; we never answer it.
        if self.headers.get_content_type() != "application/json":
            return self._send(415)
        try:
            n = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self._send(411)
        if not 0 < n <= MAX_CMD:
            return self._send(413)
        try:
            msg = clean_cmd(json.loads(self.rfile.read(n)))
        except ValueError:
            msg = None
        if msg is None:
            return self._send(400)
        write_msg(msg)
        self._send(204)

# ========== Main ==========

def on_ext_msg(m):
    t = m.get("type")
    if t in CHANNELS:
        broadcast(t, f"event: {t}\ndata: ".encode() + json.dumps(m[t], separators=(",", ":")).encode() + b"\n\n")
    elif t == "blob":
        if m.get("kind") in BLOB_KINDS and m.get("mime") in BLOB_MIMES and HASH_RE.fullmatch(m.get("hash", "")):
            _blobs[m["kind"]] = (m["hash"], m["mime"], base64.b64decode(m["b64"]))


def main():
    if sys.argv[1:2] == ["--check"]:
        print(firewall_hint(PORT) or "")
        return 0
    sys.stdout = sys.stderr  # stray print() must never corrupt the native channel

    try:
        srv = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    except OSError as e:
        write_msg({"type": "error", "msg": f"Port {PORT}: {e.strerror}"})
        return 1
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    url = lambda: f"http://{lan_ip()}:{PORT}/{TOKEN}/"
    last = url()
    write_msg({"type": "hello", "url": last})
    threading.Thread(target=lambda: write_msg({"type": "fw", "fw": firewall_hint(PORT)}), daemon=True).start()

    # Ping keeps the MV3 event page awake; doubles as LAN IP change detection (DHCP, Wi-Fi switch).
    def pinger():
        nonlocal last
        while True:
            time.sleep(20)
            u = url()
            write_msg({"type": "hello", "url": u} if u != last else {"type": "ping"})
            last = u
    threading.Thread(target=pinger, daemon=True).start()

    stdin = sys.stdin.buffer
    while (m := read_msg(stdin)) is not None:
        on_ext_msg(m)
    return 0  # Firefox closed the port; daemon threads die with the process


if __name__ == "__main__":
    sys.exit(main())

// Renders background status {url, error, fw, clients}; live-updates while open.
"use strict";

const $ = (id) => document.getElementById(id);
let shownUrl = null;

/** Crisp QR: integer module scale in CSS px, canvas backed at devicePixelRatio, 4-module quiet zone. */
function drawQR(url) {
  const m = qrMatrix(url), n = m.length + 8, k = Math.max(2, Math.floor(232 / n)), dpr = devicePixelRatio || 1;
  const c = $("qr"), g = c.getContext("2d");
  c.width = c.height = n * k * dpr;
  c.style.width = c.style.height = `${n * k}px`;
  g.scale(dpr, dpr);
  g.fillStyle = "#fff";
  g.fillRect(0, 0, n * k, n * k);
  g.fillStyle = "#000";
  m.forEach((row, y) => row.forEach((on, x) => on && g.fillRect((x + 4) * k, (y + 4) * k, k, k)));
}

function render({ url, error, fw, clients }) {
  if (url !== shownUrl) {
    shownUrl = url;
    if (url) drawQR(url);
    $("url").textContent = $("url").href = url || "";
  }
  $("qr").hidden = $("url").hidden = !url;
  $("fwcmd").hidden = !(url && fw && !clients);
  $("fwcmd").textContent = fw || "";
  $("status").className = !url ? "err" : clients ? "ok" : fw ? "warn" : "";
  $("status").textContent = !url
    ? `Native host not running (${error || "starting"}). Run host/install.sh, then restart Firefox.`
    : clients
      ? `Phone connected${clients > 1 ? ` (${clients})` : ""}.`
      : fw
        ? "Your firewall may block the phone. Open the port with:"
        : "Scan with a phone on the same network. If the page doesn't load, check your firewall.";
}

$("fwcmd").onclick = () => navigator.clipboard.writeText($("fwcmd").textContent);

// Without host access content scripts don't run anywhere (MV3 lets users withhold it).
const ALL = { origins: ["<all_urls>"] };
browser.permissions.contains(ALL).then((ok) => { $("grant").hidden = ok; });
$("grant").onclick = () => browser.permissions.request(ALL).then((ok) => { $("grant").hidden = ok; });

browser.runtime.onMessage.addListener((m) => { if (m.type === "status") render(m); });
browser.runtime.sendMessage({ type: "popup" }).then(render);

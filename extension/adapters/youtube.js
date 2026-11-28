// YouTube adapter: recommendations, the native queue/playlist panel, chapters, autoplay, subtitles,
// theater mode, and the player's own volume, mute, speed and fullscreen. Everything goes through YouTube's own UI (clicks)
// or its player API, so the site's state stays authoritative.
// API: see registry.js.
"use strict";

(() => {
  // ========== Selectors ==========
  // Recommendations use the view-model markup (camelCase classes); the queue panel and chapter
  // list are still Polymer. Verified on the live site 2026-11.
  const SEL = {
    related: "ytd-watch-next-secondary-results-renderer",
    lockup: "yt-lockup-view-model",
    link: 'a[href*="/watch?v="]',
    title: "h3",
    channel: ".ytContentMetadataViewModelMetadataText",
    badge: ".ytBadgeShapeText, ytd-thumbnail-overlay-time-status-renderer #text",
    menuBtn: ".ytLockupMetadataViewModelMenuButton button",
    menuItem: "yt-list-item-view-model, ytd-menu-service-item-renderer", // role=presentation hosts...
    menuClick: '[role="menuitem"], tp-yt-paper-item', // ...the clickable element is inside (Polymer's paper item is role=option)
    queue: "ytd-playlist-panel-renderer#playlist",
    queueItem: "ytd-playlist-panel-video-renderer",
    queueLink: "#wc-endpoint",             // no href on the playing entry, but still clickable
    queueTitle: "#video-title",
    queueSub: "#byline",
    queueMenuBtn: "ytd-menu-renderer button", // Polymer ⋮; its popup entries are ytd-menu-service-item-renderer
    chapter: 'ytd-engagement-panel-section-list-renderer[target-id^="engagement-panel-macro-markers"] ytd-macro-markers-list-item-renderer',
    chapterTitle: "h3",
    chapterTime: "#time",
    autonav: ".ytp-autonav-toggle-button",
    subsBtn: ".ytp-subtitles-button",      // [aria-pressed]; hidden when the video has no captions
    watch: "ytd-watch-flexy",              // watch page; [theater] = theater mode, [hidden] off the watch page
    sizeBtn: ".ytp-size-button",           // theater toggle
    player: "movie_player",                // element id; watch page and embeds
    fsBtn: ".ytp-fullscreen-button",       // embeds render it only once playback starts
  };
  // "Add to queue" menu entry: matched by its icon (labels are localised, and the view-model
  // entries carry no command data); the English label is the fallback for an icon redesign.
  const QUEUE_ICON = "M2 2.864v6.277", QUEUE_LABEL = /queue/i;
  // "Remove from queue/playlist": matched by label only (unverified on the live site; English only).
  const REMOVE_LABEL = /remove/i;
  const MAX_ITEMS = 50; // per feature; keeps the features frame bounded
  const QUEUE_ACT = { id: "queue", icon: "queue", label: "Add to queue" };
  // Already in the queue panel; tapping adds a duplicate.
  const QUEUED_ACT = { ...QUEUE_ACT, on: true, note: "Added to queue again, remove from the Queue tab" };
  const REMOVE_ACT = { id: "remove", icon: "remove", label: "Remove from queue" };

  // ========== Utilities ==========

  /** Trimmed text of the first match; every displayed string is read this way. */
  const text = (el, sel) => el.querySelector(sel)?.textContent.trim() ?? "";

  const VID = /^[\w-]{11}$/;
  /** Video ID of a list entry: the stable item id and the key to the thumbnail URL. Polymer data
   *  first (the playing queue entry has no href), then the watch link. wrappedJSObject reads the
   *  page's own properties (Firefox Xray waiver). */
  function videoId(el) {
    try {
      const d = el.wrappedJSObject.data?.videoId;
      if (VID.test(d)) return d;
    } catch {}
    try {
      const v = new URL(el.querySelector(SEL.link)?.href).searchParams.get("v");
      return VID.test(v) ? v : null;
    } catch {
      return null;
    }
  }

  /** Thumbnail URL derived from the ID (mqdefault = 320x180) instead of the lazy-loaded <img>,
   *  which is empty until scrolled into view. The phone loads it directly. */
  const thumb = (v) => `https://i.ytimg.com/vi/${v}/mqdefault.jpg`;

  /** Only YouTube's own image host may reach the phone (it contacts thumbnail hosts directly). */
  const ytImage = (u) => (typeof u === "string" && u.startsWith("https://i.ytimg.com/") ? u : null);

  /** "1:02:03" -> 3723; chapter times exist only as text. NaN for anything else. */
  const parseTime = (s) => (/^\d+(:\d\d){0,2}$/.test(s) ? s.split(":").reduce((a, x) => a * 60 + +x, 0) : NaN);

  /** Open an element's ⋮ menu (button `btnSel`) and click the entry that `match` accepts. The
   *  popup is created lazily and reused, so poll for a visible match (up to 1 s), then close the
   *  menu if nothing matched (second click on the same button). */
  async function menuCommand(el, btnSel, match) {
    const btn = el.querySelector(btnSel);
    if (!btn) return;
    btn.click();
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 50));
      for (const x of document.querySelectorAll(SEL.menuItem)) {
        if (x.checkVisibility() && match(x)) return void x.querySelector(SEL.menuClick)?.click(); // hidden = stale entry
      }
    }
    btn.click();
  }

  /** The player element's page-side API (setVolume, mute, setPlaybackRate...); wrappedJSObject
   *  waives Xray so its methods are callable. Primitives only cross, which is all it takes. */
  const player = () => document.getElementById(SEL.player)?.wrappedJSObject;

  const isQueueEntry = (x) =>
    x.querySelector("svg path")?.getAttribute("d")?.startsWith(QUEUE_ICON) || QUEUE_LABEL.test(x.textContent);
  const isRemoveEntry = (x) => REMOVE_LABEL.test(x.textContent);

  /** The watch page while shown; null in embeds and on other pages (the element outlives SPA navigation). */
  const watchPage = () => {
    const w = document.querySelector(SEL.watch);
    return w && !w.hidden ? w : null;
  };

  // ========== Features ==========

  /** Recommendations with a watch link (skips ads, shelves and mixes without v=); null without the
   *  recommendations column (embedded players match this adapter too). `queued`: video IDs in the
   *  queue panel, whose add buttons show as pressed. */
  function related(queued) {
    const box = document.querySelector(SEL.related);
    if (!box) return null;
    const items = [], seen = new Set();
    for (const el of box.querySelectorAll(SEL.lockup)) {
      const v = videoId(el);
      if (!v || seen.has(v)) continue; // ids must be unique for item()
      seen.add(v);
      items.push({ id: v, title: text(el, SEL.title), sub: text(el, SEL.channel), thumb: thumb(v),
        badge: text(el, SEL.badge), acts: [queued.has(v) ? QUEUED_ACT : QUEUE_ACT] });
      if (items.length >= MAX_ITEMS) break;
    }
    return items;
  }

  /** Queue or playlist panel entries; null while YouTube shows no panel. Item id is
   *  `${index}:${videoId}` so duplicates stay distinct and a stale tap can be detected. The playing
   *  entry is the page's own video (YouTube's [selected] attribute doesn't track it). */
  function queue() {
    const panel = document.querySelector(SEL.queue);
    // Visibility tells a live panel from a leftover one, but YouTube's fullscreen view hides the
    // columns, so there only the panel's own [hidden] counts.
    if (!panel || panel.hidden || (!panel.checkVisibility() && !watchPage()?.hasAttribute("fullscreen"))) return null;
    const cur = new URLSearchParams(location.search).get("v");
    return [...panel.querySelectorAll(SEL.queueItem)].slice(0, MAX_ITEMS).map((el, i) => {
      const v = videoId(el);
      return { id: `${i}:${v}`, title: text(el, SEL.queueTitle), sub: text(el, SEL.queueSub),
        thumb: v && thumb(v), badge: text(el, SEL.badge), on: !!v && v === cur, acts: [REMOVE_ACT] };
    });
  }

  /** First recommendation that can play (has a video ID); next() falls back to it. */
  const firstRelated = () => [...document.querySelectorAll(`${SEL.related} ${SEL.lockup}`)].find(videoId) ?? null;

  /** Live element behind an item id, or null when the list changed since the phone rendered it. */
  function find(feat, id) {
    if (feat === "related") {
      return [...document.querySelectorAll(`${SEL.related} ${SEL.lockup}`)].find((el) => videoId(el) === id) ?? null;
    }
    if (feat === "queue") {
      const [i, v] = String(id).split(":");
      const el = document.querySelectorAll(`${SEL.queue} ${SEL.queueItem}`)[+i];
      return el && String(videoId(el)) === v ? el : null;
    }
    return null;
  }

  // ========== Adapter ==========

  RF_ADAPTERS.push({
    match: (loc) => loc.hostname === "www.youtube.com" || loc.hostname === "m.youtube.com",

    /** Each tab only while YouTube renders its source (Queue: a queue/playlist panel). */
    features() {
      const q = queue(), r = related(new Set(q?.map((it) => it.id.split(":")[1]))), feats = [];
      if (r) feats.push({ id: "related", label: "Recommended", empty: "No recommendations", items: r });
      if (q) feats.push({ id: "queue", label: "Queue", empty: "Queue is empty", items: q });
      return feats;
    },

    /** Tap: click the entry's link; YouTube's router turns it into SPA navigation (no reload). */
    item(feat, id, act) {
      const el = find(feat, id);
      if (!el) return;
      if (act === "queue") return void menuCommand(el, SEL.menuBtn, isQueueEntry);
      if (act === "remove") return void menuCommand(el, SEL.queueMenuBtn, isRemoveEntry);
      el.querySelector(feat === "queue" ? SEL.queueLink : SEL.link)?.click();
    },

    /** No next track (no queue, or its end): play the first recommendation. */
    canNext: () => !!firstRelated(),
    next() {
      firstRelated()?.querySelector(SEL.link)?.click();
    },

    /** The engagement panel's chapter list (the description carousel repeats it). Title and
     *  thumbnail come from the entry's Polymer data, because its <img> stays empty until shown. */
    chapters() {
      const out = [];
      for (const el of document.querySelectorAll(SEL.chapter)) {
        const t = parseTime(text(el, SEL.chapterTime));
        if (!(t >= 0) || (out.length && t <= out.at(-1).t)) continue; // keep ascending, drop repeats
        let d = null;
        try { d = el.wrappedJSObject.data; } catch {}
        out.push({ t, title: d?.title?.simpleText || text(el, SEL.chapterTitle), thumb: ytImage(d?.thumbnail?.thumbnails?.at(-1)?.url) });
      }
      return out;
    },

    autoplay() {
      const b = document.querySelector(SEL.autonav);
      return b ? b.getAttribute("aria-checked") === "true" : null;
    },
    setAutoplay(on) {
      const b = document.querySelector(SEL.autonav);
      if (b && (b.getAttribute("aria-checked") === "true") !== on) b.click();
    },

    /** The player's CC button: its own toggle keeps YouTube's saved caption preference in sync. */
    subs() {
      const b = document.querySelector(SEL.subsBtn);
      return b?.checkVisibility() ? b.getAttribute("aria-pressed") === "true" : null;
    },
    setSubs(on) {
      const b = document.querySelector(SEL.subsBtn);
      if (b?.checkVisibility() && (b.getAttribute("aria-pressed") === "true") !== on) b.click();
    },

    /** Theater mode; null in embeds, so the generic wide pin takes over there. */
    wide() {
      const w = watchPage();
      return w ? w.hasAttribute("theater") : null;
    },
    setWide(on) {
      const w = watchPage();
      if (w && w.hasAttribute("theater") !== on) document.querySelector(SEL.sizeBtn)?.click();
    },

    /** The speeds YouTube's own menu offers. The page array is copied into plain numbers. */
    rates() {
      try {
        const r = Array.from(player()?.getAvailablePlaybackRates() ?? [], Number).filter((x) => x > 0 && x < 100);
        return r.length ? r.slice(0, 16) : null;
      } catch {
        return null;
      }
    },

    /** Volume, mute and speed through the player API (keeps YouTube's controls and saved volume in
     *  sync; its volume scale is 0-100, before loudness normalisation). Fullscreen: the button where
     *  it exists, because the watch page lays out its fullscreen view only on that path; the API in
     *  embeds. hook.js fakes the request either one makes. Throws (API not ready) = not handled. */
    command({ cmd, by, to }) {
      const p = player();
      if (!p) return false;
      try {
        switch (cmd) {
          case "vol":
            p.setVolume(Math.min(100, Math.max(0, p.getVolume() + by * 100)));
            if (by > 0) p.unMute();
            return true;
          case "mute":
            p.isMuted() ? p.unMute() : p.mute();
            return true;
          case "rate":
            p.setPlaybackRate(to);
            return true;
          case "fs": {
            if (!document.fullscreenEnabled) return false; // iframe without allowfullscreen: YouTube won't request
            if (p.isFullscreen()) return true;
            const b = document.querySelector(SEL.fsBtn);
            b ? b.click() : p.toggleFullscreen();
            return true;
          }
        }
      } catch {}
      return false;
    },

    /** The watched containers are created lazily by YouTube's SPA, so observe the whole document;
     *  attributes only where state lives (autoplay switch, CC button, theater mode); page changes arrive with
     *  yt-navigate-finish. content.js dedupes, so the 500 ms throttle bounds the cost of DOM churn. */
    observe(notify) {
      let t = 0;
      const kick = () => { if (!t) t = setTimeout(() => { t = 0; notify(); }, 500); };
      new MutationObserver(kick).observe(document, {
        subtree: true, childList: true, attributes: true, attributeFilter: ["aria-checked", "aria-pressed", "theater"],
      });
      addEventListener("yt-navigate-finish", kick);
    },
  });
})();

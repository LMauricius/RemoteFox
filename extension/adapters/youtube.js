// Example adapter; proves the top-area API. Keep selectors in one place: YouTube changes them often.

RF_ADAPTERS.push({
  match: (loc) => /(^|\.)youtube\.com$/.test(loc.hostname),

  // Actions: like, captions toggle, speed cycle (1 / 1.25 / 1.5 / 2).
  actions() {},

  // Clicks the matching player button; speed sets video.playbackRate directly.
  run(id) {},

  // MutationObserver on the like button's aria-pressed + captions button; calls notify().
  observe(notify) {},
});

// MAIN world, document_start. Runs before page scripts.
// Purpose: capture the page's own Media Session handlers (next/prev/seek...)
// so the remote can invoke exactly what the OS media keys would.
// Isolated content.js cannot see page-registered handlers; this bridge can.
//
// Bridge protocol (DOM CustomEvents on window, names salted to avoid page collisions):
//   page -> content : "rf:ms"   detail = { actions: string[], meta: {title, artist, album, artwork[]} | null }
//   content -> page : "rf:call" detail = { action: string, args?: object }

(() => {
  // --- Wrap setActionHandler ---
  // Keep the original, store handler per action in a closure Map (not reachable by page),
  // forward to original so site + OS behaviour is unchanged.
  // After each change emit "rf:ms" with the current action list.

  // --- Watch metadata ---
  // Wrap the `metadata` setter on MediaSession.prototype (sites replace the whole object),
  // emit "rf:ms" with plain-copied fields (CustomEvent detail must be cloneable).

  // --- Invoke handler ---
  // On "rf:call": look up handler, call with MediaSessionActionDetails-like object
  // ({action, seekTime?, seekOffset?}). Ignore unknown actions.
})();

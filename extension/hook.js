// MAIN world, document_start. Runs before page scripts.
// Purpose: capture the page's own Media Session handlers (next/prev/seek...) and metadata,
// so the remote can invoke exactly what the OS media keys would.
// Isolated content.js cannot see page-registered handlers; this bridge can.
//
// Bridge protocol (DOM CustomEvents on window; detail is a JSON string because strings cross
// the Xray boundary unchanged, objects don't):
//   page -> content : "rf:ms"   {actions: string[], meta: {title, artist, artwork: [{src, sizes}]} | null}
//   content -> page : "rf:call" {action, seekTime?, seekOffset?}
//   content -> page : "rf:ask"  (no detail) request a fresh "rf:ms"

(() => {
  const ms = navigator.mediaSession;
  if (!ms) return;
  const handlers = new Map(); // closure-private: the page can't read or replace our copy

  // Coalesce bursts (sites set metadata fields one by one) into one event per microtask.
  let queued = false;
  const emit = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const m = ms.metadata;
      const meta = m && {
        title: m.title,
        artist: m.artist,
        artwork: Array.from(m.artwork, (a) => ({ src: a.src, sizes: a.sizes })),
      };
      dispatchEvent(new CustomEvent("rf:ms", { detail: JSON.stringify({ actions: [...handlers.keys()], meta }) }));
    });
  };

  // --- Wrap setActionHandler ---
  const set = MediaSession.prototype.setActionHandler;
  MediaSession.prototype.setActionHandler = function (action, handler) {
    set.call(this, action, handler); // throws for unsupported actions: keep that contract
    if (this !== ms) return;
    handler ? handlers.set(action, handler) : handlers.delete(action);
    emit();
  };

  // --- Watch metadata ---
  // Sites either replace the whole object or mutate its fields in place; wrap both setters.
  const watch = (proto, key) => {
    const d = Object.getOwnPropertyDescriptor(proto, key);
    if (!d?.set) return;
    Object.defineProperty(proto, key, { ...d, set(v) { d.set.call(this, v); emit(); } });
  };
  watch(MediaSession.prototype, "metadata");
  for (const k of ["title", "artist", "album", "artwork"]) watch(MediaMetadata.prototype, k);

  // --- Invoke handler ---
  addEventListener("rf:call", (e) => {
    let a;
    try { a = JSON.parse(e.detail); } catch { return; }
    const h = handlers.get(a.action);
    if (h) try { h.call(ms, a); } catch (err) { console.error(err); }
  });
  addEventListener("rf:ask", emit);
  emit();
})();

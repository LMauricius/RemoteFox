// MAIN world, document_start. Runs before page scripts.
// Purpose: capture the page's own Media Session handlers (next/prev/seek...) and metadata,
// so the remote can invoke exactly what the OS media keys would. Also fakes the site's own
// element fullscreen, which the page could otherwise only enter from a user gesture.
// Isolated content.js cannot see page-registered handlers or page prototypes; this bridge can.
//
// Bridge protocol (DOM CustomEvents on window; detail is a JSON string or a primitive, because
// primitives cross the Xray boundary unchanged, objects don't):
//   page -> content : "rf:ms"     {actions: string[], meta: {title, artist, artwork: [{src, sizes}]} | null}
//   content -> page : "rf:call"   {action, seekTime?, seekOffset?}
//   content -> page : "rf:ask"    (no detail) request a fresh "rf:ms"
//   content -> page : "rf:fs"     true = fake the next requestFullscreen(); false = disarm, end the fake
//   page -> content : "rf:fsexit" (no detail) the site left the fake fullscreen by itself

// ========== Spoofed fullscreen ==========
// A remote command is no user gesture, so the site's requestFullscreen() would be rejected. Once
// armed, the next request is faked instead: the site sees its element as fullscreen and lays out
// its own fullscreen UI, inside the window that background made fullscreen. Unarmed calls (the
// user's own clicks and keys) reach the browser unchanged. Ending the fake fires fullscreenchange,
// so the site leaves its fullscreen UI exactly as it does after Esc.

(() => {
  const E = Element.prototype, D = Document.prototype;
  const request = E.requestFullscreen, exit = D.exitFullscreen;
  let armed = false, fake = null; // closure-private, like the Media Session handlers below

  /** Spec order: the event fires at the element (bubbling to document) before the promise resolves. */
  const change = (el) =>
    (el.isConnected ? el : document).dispatchEvent(new Event("fullscreenchange", { bubbles: true, composed: true }));

  E.requestFullscreen = function (...a) {
    if (!armed) return request.apply(this, a);
    armed = false;
    return Promise.resolve().then(() => { fake = this; change(this); });
  };
  D.exitFullscreen = function (...a) {
    if (!fake || this !== document) return exit.apply(this, a);
    const el = fake;
    fake = null;
    dispatchEvent(new CustomEvent("rf:fsexit"));
    return Promise.resolve().then(() => change(el));
  };

  // Only this frame's document can hold the fake (every frame runs its own hook).
  for (const k of ["fullscreenElement", "fullscreen"]) {
    const d = Object.getOwnPropertyDescriptor(D, k);
    if (!d?.get) continue;
    Object.defineProperty(D, k, {
      ...d, get() { return this === document && fake ? (k === "fullscreen" || fake) : d.get.call(this); },
    });
  }

  addEventListener("rf:fs", (e) => {
    armed = e.detail === true;
    if (armed || !fake) return;
    const el = fake;
    fake = null;
    change(el);
  });
})();

// ========== Media Session ==========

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

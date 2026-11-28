// Isolated world. Site adapter registry; loaded before content.js and every adapters/<site>.js.
// Generic behaviour (media element + Media Session) must work without any adapter.
//
// Adding an adapter: create adapters/<site>.js that does RF_ADAPTERS.push({...}),
// list it in manifest.json between registry.js and content.js.
//
// Adapter API (all members optional except `match`):
//   match(location) -> bool                 Does this adapter own the page?
//   video() -> HTMLMediaElement|null        Override generic media picking.
//   site() -> string                        Override site name shown top-right.
//   next() / prev() -> void                 Track change; fallback when Media Session has no handler.
//   canNext() -> bool                       Whether next() has something to play; absent = always.
//   actions() -> [{id, label, icon?, on?}]  Buttons for the controller's top area.
//                                           `on` = toggle state; icon = single emoji/char.
//   run(id) -> void                         Execute one of actions().
//   command(c) -> bool                      Run a controller command with the site's own feature, so
//                                           its UI and saved settings stay in sync; true = handled,
//                                           false = content.js falls back to Media Session / element.
//                                           c = {cmd, to?, by?, on?, ...}, arguments already validated.
//                                           "fs" arrives only as on: true, with hook.js armed to fake
//                                           the site's requestFullscreen(); return false when the site
//                                           can't go fullscreen (the element gets pinned instead).
//                                           Exit is generic (hook.js ends the fake).
//   chapters() -> [{t, title, thumb?}]      Chapters, ascending by start time t (seconds); thumb as
//                                           in Item. content.js builds the Chapters tab and the
//                                           next/previous buttons' chapter steps from it (generic, so a
//                                           future Media Session chapterInfo source feeds both).
//   autoplay() -> bool|null                 The site's own autoplay switch; null = not available.
//   setAutoplay(on) -> void                 Flip it.
//   subs() -> bool|null                     The site's own subtitles switch; null = no subtitles.
//   setSubs(on) -> void                     Set it.
//   wide() -> bool|null                     The site's own wide/theater mode; null = not available
//                                           (the controller's wide button then pins the element in
//                                           the tab, without window fullscreen).
//   setWide(on) -> void                     Set it.
//   rates() -> number[]|null                Playback rates the site offers, ascending; the controller's
//                                           speed picker lists them. null = its generic list.
//   features() -> [Feature]                 Tabbed lists under the hero (see below). Order = tab order;
//                                           content.js appends Chapters (feature id "chapters" is reserved).
//                                           Id "queue" is reserved for the playing list: holding next or
//                                           previous on the controller switches between it and Chapters.
//   item(feat, id, act?) -> void            Tap on an item (act undefined) or on one of its buttons.
//   observe(notify) -> void                 Call notify() when any output above changes.
//
// Feature (plain data, JSON-serialisable; every string reaches the phone as text, never HTML):
//   {id, label, kind?, empty?, items: [Item]}
//     kind   renderer name on the controller; default and only one so far: "list".
//     empty  text shown when items is empty.
//   Item: {id, title, sub?, thumb?, badge?, on?, acts?: [{id, icon, label, on?, note?}]}
//     id     stable within its feature, <= 64 chars; item() receives it back.
//     thumb  absolute http(s) image URL; background downloads and re-encodes it.
//     badge  short overlay text on the thumbnail (duration, "LIVE").
//     on     the currently playing item.
//     icon   name of a controller icon symbol ("queue", "remove"...); unknown names render nothing.
//     act on already done (e.g. queued): shown pressed; a tap still runs it.
//     note   text the controller shows briefly when a pressed act is tapped.
//
// Design notes:
//   - Adapters are data-out / command-in only; they never talk to background directly.
//     content.js owns all messaging, so adapters stay small and testable.
//   - Every getter is re-read on each push; adapters keep no state copies of their own.
//     item() re-resolves its id against the live DOM (the list may have changed since).
//   - Selectors belong in one const object at the top of each adapter (sites change markup often).

/** Global list shared by adapters (same isolated world, so a plain global is safe from the page). */
var RF_ADAPTERS = [];

/** Pick the first adapter whose match() is true; null = generic behaviour only. */
function rfAdapterFor(loc) {
  return RF_ADAPTERS.find((a) => a.match(loc)) ?? null;
}

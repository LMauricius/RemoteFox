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
//   next() / prev() -> void                 Fallback when Media Session has no handler.
//   actions() -> [{id, label, icon?, on?}]  Buttons for the controller's top area.
//                                           `on` = toggle state; icon = single emoji/char.
//   run(id) -> void                         Execute one of actions().
//   chapters() -> [{t, title, thumb?}]      Chapters, ascending by start time t (seconds); thumb as
//                                           in Item. content.js builds the Chapters tab and the
//                                           chapter button's next/previous from it (generic, so a
//                                           future Media Session chapterInfo source feeds both).
//   autoplay() -> bool|null                 The site's own autoplay switch; null = not available.
//   setAutoplay(on) -> void                 Flip it.
//   features() -> [Feature]                 Tabbed lists under the hero (see below). Order = tab order;
//                                           content.js appends Chapters (feature id "chapters" is reserved).
//   item(feat, id, act?) -> void            Tap on an item (act undefined) or on one of its buttons.
//   observe(notify) -> void                 Call notify() when any output above changes.
//
// Feature (plain data, JSON-serialisable; every string reaches the phone as text, never HTML):
//   {id, label, kind?, empty?, items: [Item]}
//     kind   renderer name on the controller; default and only one so far: "list".
//     empty  text shown when items is empty.
//   Item: {id, title, sub?, thumb?, badge?, on?, acts?: [{id, icon, label}]}
//     id     stable within its feature, <= 64 chars; item() receives it back.
//     thumb  absolute http(s) image URL; background downloads and re-encodes it.
//     badge  short overlay text on the thumbnail (duration, "LIVE").
//     on     the currently playing item.
//     icon   name of a controller icon symbol ("add", "remove"...); unknown names render nothing.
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

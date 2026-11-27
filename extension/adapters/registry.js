// Isolated world. Site adapter registry; loaded before content.js.
// No adapters ship yet. Generic behaviour (media element + Media Session) must work without them.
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
//   observe(notify) -> void                 Call notify() when actions() output changes.
//
// Design notes:
//   - Adapters are data-out / command-in only; they never talk to background directly.
//     content.js owns all messaging, so adapters stay small and testable.
//   - actions() is re-read on every push; adapters keep no state copies of their own.
//   - Selectors belong in one const object at the top of each adapter (sites change markup often).

/** Global list shared by adapters (same isolated world, so a plain global is safe from the page). */
var RF_ADAPTERS = [];

/** Pick the first adapter whose match() is true; null = generic behaviour only. */
function rfAdapterFor(loc) {
  return RF_ADAPTERS.find((a) => a.match(loc)) ?? null;
}

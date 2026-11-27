// Isolated world. Site adapter registry; loaded before every adapter and content.js.
//
// Adapter API (all members optional except `match`):
//   match(location) -> bool              Does this adapter own the page?
//   video() -> HTMLVideoElement|null     Override generic video picking.
//   site() -> {name}                     Override site name shown top-right.
//   next() / prev() -> bool              Fallback when Media Session has no handler; true = handled.
//   actions() -> [{id, label, icon?, on?}]  Site-specific buttons for the controller's top area.
//                                        `on` = toggle state (e.g. captions on). icon = single emoji/char.
//   run(id) -> void                      Execute one of actions().
//   observe(notify) -> void              Call notify() when actions()/state change (e.g. like toggled).

/** Global list shared by adapters (same isolated world, so a plain global is safe from the page). */
var RF_ADAPTERS = [];

/** Pick the first adapter whose match() is true; null = generic behaviour only. */
function rfAdapterFor(loc) {}

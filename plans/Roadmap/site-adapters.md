# [Feature] Site adapters

Per-site modules that fill the controller's reserved top area and patch gaps in generic behaviour. The API is designed and documented in `extension/adapters/registry.js`; no adapter ships yet.

- An adapter is `RF_ADAPTERS.push({match, video?, site?, next?, prev?, actions?, run?, observe?})` in `extension/adapters/<site>.js`, listed in `manifest.json` between `registry.js` and `content.js`.
- Adapters only expose data and accept commands. `content.js` owns all messaging.
- `actions()` returns `[{id, label, icon?, on?}]`, re-read on every push; it reaches the phone as `state.actions`. The phone sends `{cmd: "action", id}`.
- Selectors live in one const object at the top of each adapter.

## [Task] Render site actions in the controller

Implement `renderActions(state.actions)` at the placeholder in `host/controller.html` (`#site-area`): one button per action, `on` as pressed state, keyed re-render like `renderTabs`.

## [Feature] YouTube adapter

First adapter, proving the API: like, captions toggle, playback speed cycle (1, 1.25, 1.5, 2).

# [Feature] Site adapters

Per-site modules that fill the controller's feature tabs and footer slots, and patch gaps in generic behaviour. The API is documented in `extension/adapters/registry.js`.

- An adapter is `RF_ADAPTERS.push({match, ...})` in `extension/adapters/<site>.js`, listed in `manifest.json` between `registry.js` and `content.js`.
- Adapters only expose data and accept commands. `content.js` owns all messaging.
- `features()` returns tabbed lists (`[{id, label, kind?, empty?, items}]`). They travel on their own SSE channel, sent only on change, because they are large and snapshots are frequent. The controller picks a renderer by `kind` (only `list` exists), so new sites need no controller change.
- Item thumbnails are absolute https URLs that the phone loads directly from the site.
- `chapters()` (`[{t, title, thumb?}]`) feeds both the generic Chapters tab and the footer's chapter button; `autoplay()` / `setAutoplay()` drive the autoplay button. Both buttons stay disabled without an adapter. The speed picker is generic (`playbackRate`).
- Selectors live in one const object at the top of each adapter.

Useful:
- [Note] Phone loads site thumbnails directly

## [Task] Feature channel and list view
    done: true

Host channels (`state`, `features`) with a per-channel client mailbox; background relays the target frame's features by identity; content sends them only when their JSON changes; controller renders sticky feature tabs and the list view in the hero's scroll area.

## [Task] Footer slot buttons
    done: true

Chapter (tap next, hold previous; content.js does the math from `chapters()`), speed picker (Popover API, 0.5 to 2), site autoplay toggle.

## [Task] Chapters tab
    done: true

`content.js` builds a Chapters feature from `adapter.chapters()`: title, start time, thumbnail, playing chapter marked; tapping seeks.

## [Task] Render site actions in the controller

Implement `renderActions(state.actions)` at the placeholder between the hero and `#ftabs` in `host/controller.html`: one button per action, `on` as pressed state.

## [Feature] YouTube adapter

`extension/adapters/youtube.js`: Recommended and Playlist tabs, chapters, autoplay. Everything goes through YouTube's own UI.

### [Task] Verify YouTube selectors on the live site
    done: true

Checked in headless Firefox over WebDriver BiDi, with the adapter running in an Xray sandbox: recommendations (`yt-lockup-view-model`, camelCase classes), "Add to queue" (menu entries matched by icon, clicked on their inner `menuitem`), the queue panel (playing entry has no href; IDs from Polymer data), queue navigation, chapters from the engagement panel, and the autoplay switch.

### [Task] Remove from queue

Item act on Playlist entries: menu, then "Remove from queue". Placeholder in `queue()`.

### [Task] Like, captions and speed actions

First users of `actions()`, once site actions render.

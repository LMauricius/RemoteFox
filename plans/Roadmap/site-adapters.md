# [Feature] Site adapters

Per-site modules that fill the controller's feature tabs and footer slots, and patch gaps in generic behaviour. The API is documented in `extension/adapters/registry.js`.

- An adapter is `RF_ADAPTERS.push({match, ...})` in `extension/adapters/<site>.js`, listed in `manifest.json` between `registry.js` and `content.js`.
- Adapters only expose data and accept commands. `content.js` owns all messaging.
- `features()` returns tabbed lists (`[{id, label, kind?, empty?, items}]`). They travel on their own SSE channel, sent only on change, because they are large and snapshots are frequent. The controller picks a renderer by `kind` (only `list` exists), so new sites need no controller change.
- Item thumbnails are absolute https URLs that the phone loads directly from the site.
- `chapters()` (`[{t, title, thumb?}]`) feeds both the generic Chapters tab and the footer's chapter button; `autoplay()` / `setAutoplay()` drive the autoplay button. Both buttons stay disabled without an adapter. The speed picker lists `rates()` when the adapter has it (YouTube: `getAvailablePlaybackRates()`), else a generic 0.5 to 2.
- `command(c)` runs a controller command with the site's own feature before the generic path (Media Session, then the element). For `fs` it enters the site's fullscreen while `hook.js` fakes the request.
- Selectors live in one const object at the top of each adapter.

Useful:
- [Note] Phone loads site thumbnails directly

## [Task] Feature channel and list view
    done: true

Host channels (`state`, `features`) with a per-channel client mailbox; background relays the target frame's features by identity; content sends them only when their JSON changes; controller renders sticky feature tabs and the list view in the hero's scroll area.

## [Task] Footer slot buttons
    done: true

Speed picker (Popover API, 0.5 to 2) between the seek buttons, site autoplay toggle. Chapter skipping lives in the next/previous buttons (`step()` in content.js, from `chapters()`); holding either switches the Chapters/Queue tabs. YouTube's `next()` plays the first recommendation when no next track exists.

## [Task] Chapters tab
    done: true

`content.js` builds a Chapters feature from `adapter.chapters()`: title, start time, thumbnail, playing chapter marked; tapping seeks.

## [Task] Render site actions in the controller

Implement `renderActions(state.actions)` at the placeholder between the hero and `#ftabs` in `host/controller.html`: one button per action, `on` as pressed state.

## [Feature] YouTube adapter

`extension/adapters/youtube.js`: Recommended and Playlist tabs, chapters, autoplay, and the player's volume, mute, speed and fullscreen. Everything goes through YouTube's own UI or player API.

### [Task] Verify YouTube selectors on the live site
    done: true

Checked in headless Firefox over WebDriver BiDi, with the adapter running in an Xray sandbox: recommendations (`yt-lockup-view-model`, camelCase classes), "Add to queue" (menu entries matched by icon, clicked on their inner `menuitem`), the queue panel (playing entry has no href; IDs from Polymer data), queue navigation, chapters from the engagement panel, and the autoplay switch.

### [Task] Site-native player commands
    done: true

`command()`: volume (0-100 scale), mute and speed through the `movie_player` API; fullscreen through the player's button on the watch page (its fullscreen layout follows only that path) and `toggleFullscreen()` in embeds (no button before playback starts), with the state read from `isFullscreen()`. Verified on the live site with the spoof as a preload script: YouTube requests fullscreen on `<html>` (watch page) or `#movie_player` (embed) and uses no `:fullscreen` CSS.

Useful:
- [Note] Site fullscreen is faked, not requested

### [Task] Remove from queue
    done: true

Item act on Queue entries: the entry's Polymer menu, then the entry whose label matches "remove". Add-to-queue buttons of recommendations already in the queue show as pressed; tapping them adds a duplicate, and the controller says so.

### [Task] Theater mode
    done: true

`wide()` / `setWide()`: `ytd-watch-flexy[theater]` and the player's size button. Null in embeds, where the generic wide pin applies.

### [Task] Verify theater and queue menu selectors on the live site

`SEL.watch`, `SEL.sizeBtn`, `SEL.queueMenuBtn`, the Polymer menu entries in `SEL.menuItem` and `REMOVE_LABEL` were written without a live check. The label match is English only; an endpoint or icon match would be locale-independent.

### [Task] Subtitles
    done: true

`subs()` / `setSubs()`: the player's `.ytp-subtitles-button` (visible = available, `aria-pressed` = state). The controller shows its button below mute.

### [Task] Verify the subtitles button's visibility on the live site

`subs()` assumes the button is hidden with `display: none` for videos without captions.

### [Task] Like action

First user of `actions()`, once site actions render.

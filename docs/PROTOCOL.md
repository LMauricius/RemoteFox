# RemoteFox Protocol

RemoteFox has four parts. A content script tracks media in each frame, and the background script picks the active one. A native host serves the controller page on the local network, and the phone runs that controller. Optional site adapters extend the content script with site features.

```mermaid
flowchart LR
  Phone["Phone controller"] -- "POST /token/cmd" --> Host["Native host (Python)"]
  Host -- "SSE /token/events" --> Phone
  Host <-- "native messaging (stdio)" --> BG["Background script"]
  BG <-- "runtime messages" --> CS["Content script (isolated world)"]
  CS <-- "rf:ms / rf:call events" --> Hook["Hook (main world)"]
  CS <-- "function calls" --> Adapter["Site adapter (optional)"]
  Phone -- "thumbnails (https)" --> CDN["Site image host"]
```

## Endpoints

Every path starts with the session token. Anything else receives a plain 404.

| Method and path | Purpose |
|---|---|
| `GET /<token>/` | The controller page. |
| `GET /<token>/events` | Server-sent events on two named channels, `state` and `features`. Each message carries one full object. The latest message of each channel is replayed on connect. |
| `POST /<token>/cmd` | One command as `application/json`, at most 1 KiB. Responds with 204. |
| `GET /<token>/art/<hash>` | Current artwork (JPEG, at most 512 px). |
| `GET /<token>/icon/<hash>` | Current site icon (PNG, at most 128 px). |

## State

The `state` channel carries one object whenever something changes, at most ten times per second. During playback it also sends one every five seconds, which corrects drift caused by buffering. When nothing is playing, the state is `{idle: true, tabs, colors}`.

| Field | Type | Meaning |
|---|---|---|
| `playing` | bool | Media is playing. |
| `t` | number | Position in seconds at the moment of sending. The controller advances it locally from the arrival time, so clock differences between devices don't matter. |
| `dur` | number or null | Duration in seconds; null when unknown or live. |
| `live` | bool | The stream has no end. |
| `rate` | number | Playback rate. |
| `vol`, `muted` | number, bool | Volume (0 to 1) and mute state. |
| `title`, `artist` | string | Media Session metadata, or the tab title as a fallback. |
| `site` | string | Site name. |
| `art`, `icon` | string or null | Content hashes of the current images. |
| `colors` | `{bg, fg, accent}` | CSS colours derived from the artwork. Text in `fg` on `bg` and `bg` on `accent` both meet WCAG AA contrast. |
| `has` | `{next}` | Whether `next` can do anything: the video has chapters, or there is a next track (on YouTube, a recommendation counts). `prev` always works. |
| `autoplay` | bool or null | The site's own autoplay setting; null when the site exposes none. |
| `subs` | bool or null | The site's own subtitles are on; null when the media has none or the site exposes no switch. |
| `rates` | number array or null | Playback rates the site's own speed menu offers; null when the controller should use its default list (0.5 to 2). |
| `fs` | bool | Fullscreen is active for this tab. |
| `wide` | bool | The wide player is active: the site's own theater mode, or the media element filling the tab. |
| `actions` | `[{id, label, icon, on}]` | Site-specific actions. Reserved for site adapters; currently always empty. |
| `tabs` | `[{id, title, site, thumb, on}]` | Tabs with media; `on` marks the controlled one. `thumb` is the tab's first https artwork URL or null; the controller loads it directly from the site. |

## Features

The `features` channel carries the controlled frame's feature lists, which the controller shows as tabs below the artwork. It is sent only when the lists change, and an empty array means there are none. Features come from site adapters; their API is documented in `extension/adapters/registry.js`. When an adapter reports chapters, the content script adds a Chapters feature (id `chapters`) whose entries seek to the chapter start; the playing chapter is marked within five seconds of a boundary. The id `queue` is reserved for the list that is playing (a queue or playlist). Holding next or previous on the controller switches between the Chapters and Queue tabs.

| Field | Type | Meaning |
|---|---|---|
| `id`, `label` | string | Feature identifier and tab label. |
| `kind` | string | Renderer on the controller. Only `list` exists, and it is the default. |
| `empty` | string | Text shown when the list has no items. |
| `items` | `[{id, title, sub, thumb, badge, on, acts}]` | List entries. `thumb` is an https image URL that the phone loads directly; `badge` overlays it (for example, a duration). `on` marks the playing entry. `acts` are buttons `{id, icon, label, on, note}` beside the entry; `on` marks an action already done (for example, a video already in the queue), which can still be repeated, and `note` is shown briefly when that happens. |

## Commands

Every command is a JSON object with a `cmd` field. The host rejects unknown names and drops arguments of the wrong type.

| `cmd` | Arguments | Effect |
|---|---|---|
| `toggle`, `play`, `pause` | none | Playback control. |
| `seek` | `to` (seconds) | Absolute seek. |
| `skip` | `by` (seconds, signed) | Relative seek. |
| `next`, `prev` | none | Step through chapters; a video without chapters counts as one. `next` seeks to the following chapter, or changes to the next track from the last one. `prev` restarts the current chapter. A `next` or `prev` within one second of the last one steps from that one's target instead of the playback position, so a repeated `prev` goes one chapter further back, and past the first one to the previous track. Track changes use the site's Media Session handler, or the site adapter without one; on YouTube, `next` then plays the first recommendation. |
| `vol` | `by` (signed) | Relative volume change, clamped to 0 to 1. Raising the volume unmutes. |
| `mute` | none | Toggle mute. |
| `rate` | `to` | Playback rate. |
| `autoplay` | `on` (bool) | Set the site's autoplay. |
| `subs` | `on` (bool) | Turn the site's subtitles on or off. |
| `fs` | `on` (bool) | Fullscreen on or off. |
| `wide` | `on` (bool) | Wide player on or off. Fullscreen and the generic wide player exclude each other. |
| `action` | `id` | Run a site-specific action. Reserved for site adapters. |
| `tab` | `id` | Control another tab and bring it to the front in Firefox. The next tab that starts playing takes over again. |
| `item` | `feat`, `id`, `act` (optional) | Tap a feature entry, or one of its buttons when `act` is given. |

When a site adapter can run a command with the site's own feature, that comes first. On YouTube, volume, mute, speed, subtitles, fullscreen and the wide player (theater mode) use YouTube's player, so its controls and saved volume stay in sync. Otherwise, Media Session handlers registered by the page take priority for play, pause, seeking and track changes. This is the same path the operating system's media keys use, so the site's own state stays consistent. The media element API is the fallback.

## Fullscreen

Browsers only allow real element fullscreen in response to a user gesture, and a remote command is not one. RemoteFox therefore switches the browser window to fullscreen and fills it in one of two ways:

- **Site fullscreen.** When a site adapter supports it (YouTube does), the site enters its own fullscreen view. RemoteFox answers the site's fullscreen request itself instead of passing it to the browser, so the site keeps its controls and subtitles. Leaving fullscreen with the site's own button or key also restores the window.
- **Pinned element.** Everywhere else, the media element is pinned to the viewport with a user-origin stylesheet.

For players embedded in iframes, every frame on the path to the player pins its iframe as well. Pressing Esc in the page, or the button on the controller, restores the window.

The wide player works the same way without window fullscreen: on sites without their own theater mode, the media element (or its iframe) is pinned to fill the tab. Esc ends it too.

## Security

Each host session generates a random 128-bit token. Restarting the browser invalidates old QR codes, and the controller then shows that the session has ended. Anyone on the local network who knows the current URL can control playback, so treat the QR code like a password. The host additionally:

- compares tokens in constant time and sends `Referrer-Policy: no-referrer`;
- serves the page with a strict Content Security Policy (images may also load from https hosts, for feature thumbnails);
- serves only images that the extension re-encoded itself, with `nosniff`;
- accepts commands only as JSON, so cross-site form posts fail the CORS preflight;
- caps the number of event streams at eight.

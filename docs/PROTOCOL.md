# RemoteFox Protocol

RemoteFox has four parts. A content script tracks media in each frame, and the background script picks the active one. A native host serves the controller page on the local network, and the phone runs that controller.

```mermaid
flowchart LR
  Phone["Phone controller"] -- "POST /token/cmd" --> Host["Native host (Python)"]
  Host -- "SSE /token/events" --> Phone
  Host <-- "native messaging (stdio)" --> BG["Background script"]
  BG <-- "runtime messages" --> CS["Content script (isolated world)"]
  CS <-- "rf:ms / rf:call events" --> Hook["Hook (main world)"]
```

## Endpoints

Every path starts with the session token. Anything else receives a plain 404.

| Method and path | Purpose |
|---|---|
| `GET /<token>/` | The controller page. |
| `GET /<token>/events` | Server-sent events; each message is one full state object. The latest state is replayed on connect. |
| `POST /<token>/cmd` | One command as `application/json`, at most 1 KiB. Responds with 204. |
| `GET /<token>/art/<hash>` | Current artwork (JPEG, at most 512 px). |
| `GET /<token>/icon/<hash>` | Current site icon (PNG, at most 128 px). |

## State

The background script sends one state object whenever something changes, at most ten times per second. During playback it also sends one every five seconds, which corrects drift caused by buffering. When nothing is playing, the state is `{idle: true, tabs, colors}`.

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
| `has` | `{next, prev}` | Whether next and previous are available. |
| `fs` | bool | Fullscreen is active for this tab. |
| `actions` | `[{id, label, icon, on}]` | Site-specific actions. Reserved for site adapters; currently always empty. |
| `tabs` | `[{id, title, site, on}]` | Tabs with media; `on` marks the controlled one. |

## Commands

Every command is a JSON object with a `cmd` field. The host rejects unknown names and drops arguments of the wrong type.

| `cmd` | Arguments | Effect |
|---|---|---|
| `toggle`, `play`, `pause` | none | Playback control. |
| `seek` | `to` (seconds) | Absolute seek. |
| `skip` | `by` (seconds, signed) | Relative seek. |
| `next`, `prev` | none | The site's own Media Session handler. |
| `vol` | `by` (signed) | Relative volume change, clamped to 0 to 1. Raising the volume unmutes. |
| `mute` | none | Toggle mute. |
| `fs` | `on` (bool) | Fullscreen on or off. |
| `action` | `id` | Run a site-specific action. Reserved for site adapters. |
| `tab` | `id` | Control another tab and bring it to the front in Firefox. The next tab that starts playing takes over again. |

Media Session handlers registered by the page take priority for play, pause, seeking and track changes. This is the same path the operating system's media keys use, so the site's own state stays consistent. The media element API is the fallback.

## Fullscreen

Browsers only allow real element fullscreen in response to a user gesture, and a remote command is not one. RemoteFox therefore switches the browser window to fullscreen and pins the media element to the viewport with a user-origin stylesheet. For players embedded in iframes, every frame on the path to the player pins its iframe as well. Pressing Esc in the page, or the button on the controller, restores the window.

## Security

Each host session generates a random 128-bit token. Restarting the browser invalidates old QR codes, and the controller then shows that the session has ended. Anyone on the local network who knows the current URL can control playback, so treat the QR code like a password. The host additionally:

- compares tokens in constant time and sends `Referrer-Policy: no-referrer`;
- serves the page with a strict Content Security Policy;
- serves only images that the extension re-encoded itself, with `nosniff`;
- accepts commands only as JSON, so cross-site form posts fail the CORS preflight;
- caps the number of event streams at eight.

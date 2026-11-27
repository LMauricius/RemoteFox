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

## State

The background script sends one state object whenever something changes, at most ten times per second. The host replays the latest state to every newly connected phone.

| Field | Type | Meaning |
|---|---|---|
| `playing` | bool | Media is playing. |
| `t`, `at` | number | Position in seconds, sampled at `at` (epoch ms). The phone interpolates between updates. |
| `dur` | number | Duration in seconds; `Infinity` for live streams. |
| `rate` | number | Playback rate. |
| `vol`, `muted` | number, bool | Volume (0 to 1) and mute state. |
| `title`, `artist` | string | Media Session metadata, or the tab title as a fallback. |
| `site` | string | Site name. |
| `art`, `icon` | string or null | Content hashes; images are served at `/token/art/<hash>` and `/token/icon/<hash>`. |
| `colors` | `{bg, fg, accent}` | CSS colours derived from the artwork. |
| `has` | `{next, prev}` | Whether next and previous are available. |
| `fs` | bool | Pseudo-fullscreen is active. |
| `actions` | `[{id, label, icon, on}]` | Site-specific actions from the active adapter. |
| `tabs` | `[{id, title, site}]` | Tabs with media; the controller shows a picker when there is more than one. |

## Commands

Every command is a JSON object with a `cmd` field. The host rejects unknown names.

| `cmd` | Arguments | Effect |
|---|---|---|
| `toggle`, `play`, `pause` | none | Playback control. |
| `seek` | `to` (seconds) | Absolute seek. |
| `skip` | `by` (seconds, signed) | Relative seek. |
| `next`, `prev` | none | Media Session handler, then the adapter fallback. |
| `vol` | `by` (signed) | Relative volume change, clamped to 0 to 1. |
| `mute` | none | Toggle mute. |
| `fs` | `on` (bool) | Window fullscreen plus a video pinned to the viewport. |
| `action` | `id` | Run a site-specific action. |
| `tab` | `id` | Switch the controlled tab. |

## Security

Every URL is prefixed with a random 128-bit token, stored with mode `0600`. Requests without the token receive a plain 404. Anyone on the local network who learns the URL can control playback, so treat the QR code like a password. Delete the token file to rotate it.

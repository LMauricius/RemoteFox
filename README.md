# RemoteFox

Control video playback in Firefox from your phone. Open the extension popup, scan the QR code, and your phone becomes a remote for whatever is playing: play and pause, seeking, previous and next, volume and fullscreen. The controller shows the site's icon and name, and shows the video's artwork at the top.

Control stays on your local network. No account, no cloud service and no app install on the phone. The only exception is thumbnails in site feature lists (such as YouTube recommendations), which the phone loads directly from the site.

## Requirements

- Firefox 133 or newer (installed from your distribution or Mozilla, not as a Flatpak or Snap)
- Python 3.8 or newer
- Phone and computer on the same network

## Installation

Firefox extensions cannot accept network connections themselves, so RemoteFox ships a small helper program. Firefox starts it automatically. Register it once:

```sh
host/install.sh
```

Then load the extension. For development, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select `extension/manifest.json`.

If the popup asks for access to websites, grant it. Without it, the extension cannot see any media.

To remove the helper again, run `host/install.sh uninstall`.

## Firewall

The controller is served on TCP port 8765. Many Linux distributions enable a firewall by default; when it blocks the port, the phone simply cannot load the page. RemoteFox checks for this. Both `install.sh` and the popup print the exact command to open the port, and the toolbar icon shows an amber badge until a phone connects.

Detection covers firewalld fully. For ufw, it can only tell whether ufw is active. If the page doesn't load and no warning appears, check your firewall settings manually.

Set the `REMOTEFOX_PORT` environment variable before starting Firefox to use another port.

## Usage

1. Start a video in any tab.
2. Click the RemoteFox toolbar button and scan the QR code.
3. Control playback from the phone.

When several tabs have media, the tab that most recently started playing is controlled. A tab picker appears at the top of the controller, with each tab's artwork blurred behind its title.

At the lower corners of the play button, next and previous skip chapters on supported sites. Next moves to the following video from the last chapter, or right away when there are no chapters. On YouTube without a following video, it plays the first recommendation; when there is nothing to play, the button is hidden. Previous restarts the current chapter or video; tap it repeatedly to go further back, past the first chapter to the previous video. Hold either button to switch between the Chapters and Queue tabs. Below the progress bar you can seek, with the speed button between the seek buttons. On YouTube, autoplay sits above the next button. On the right, the volume buttons have mute and subtitles to their left, and fullscreen with the wide player below it to their right. The wide player uses YouTube's theater mode or otherwise fills the tab with the video. Subtitles appear only when the site offers them (currently YouTube). These toggles light up while they are on. On YouTube, tabs below the artwork list recommended videos and the current queue. Tap an entry to play it, add a recommendation to YouTube's queue (its button lights up once the video is queued), or remove an entry from the queue.

## How it works

The [protocol document](docs/PROTOCOL.md) describes the architecture, the messages and the security model.

## Limitations

- **Fullscreen** fills the browser window with the video rather than using the site's own fullscreen mode, because browsers reserve real fullscreen for direct user input. Site overlays such as subtitles drawn outside the video element are hidden while it is active.
- **Changing videos** with previous and next works on sites that register Media Session handlers (most video and music sites). Elsewhere, previous only restarts and next is hidden unless the video has chapters.
- **Players inside shadow DOM** are detected once they start playing, but not while paused before first playback.
- **Artwork stored as `blob:` URLs** cannot be read. The page's `og:image` or the video poster is used instead.
- Each browser restart creates a new session. Scan the QR code again afterwards.

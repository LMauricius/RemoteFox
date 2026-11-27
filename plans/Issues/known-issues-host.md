# [Known issue] QR shows the VPN address when a VPN is active
    Severity: compat
    File: host/remotefox_host.py

`lan_ip()` takes the source address of the default route. With a full-tunnel VPN that is the tunnel address, which the phone cannot reach. Fix: prefer private-range addresses of physical interfaces, or list all candidates in the popup.

# [Bug] Firewall check reads only the default zone
    Severity: compat
    File: host/remotefox_host.py

`firewall_hint()` inspects `firewall-cmd --list-all` of the default zone; an interface bound to another zone gets the wrong verdict. ufw can only be detected as active (its rules need root), so its hint may be a false alarm.

# [Known issue] Images are fully decoded before any size check
    Severity: security
    File: extension/background.js

`loadImage()` caps the download at 16 MiB but decodes before checking dimensions. A small, highly compressed image with huge dimensions can cost a lot of memory in the background page. Check `naturalWidth * naturalHeight` before drawing, or decode with `createImageBitmap` resize options.

# [Bug] Phone disconnects are noticed late
    Severity: latent
    File: host/remotefox_host.py

A dead SSE client is only detected when the next keepalive write fails (up to 15 s), so the popup's client count and the firewall badge lag behind.

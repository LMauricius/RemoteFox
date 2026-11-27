#!/bin/sh
# Registers the native host for the current user. Usage: ./install.sh [uninstall]
# Writes ~/.mozilla/native-messaging-hosts/remotefox.json pointing at remotefox_host.py
# (absolute path), allowed_extensions: ["remotefox@local"]. Makes the host executable.
# Prints (does not run) the firewall command, e.g. firewall-cmd --add-port=8765/tcp.

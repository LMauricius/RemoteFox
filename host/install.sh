#!/bin/sh
# Registers the native host for the current user. Usage: ./install.sh [uninstall]
set -eu

dir=$(cd "$(dirname "$0")" && pwd)
manifest="$HOME/.mozilla/native-messaging-hosts/remotefox.json"

if [ "${1:-}" = uninstall ]; then
    rm -f "$manifest"
    echo "Removed $manifest"
    exit 0
fi

chmod +x "$dir/remotefox_host.py"
mkdir -p "$(dirname "$manifest")"
# python writes the JSON so unusual characters in the path stay valid
python3 -c 'import json, sys; json.dump({
    "name": "remotefox",
    "description": "RemoteFox LAN controller host",
    "path": sys.argv[1],
    "type": "stdio",
    "allowed_extensions": ["remotefox@local"]}, open(sys.argv[2], "w"), indent=2)' \
    "$dir/remotefox_host.py" "$manifest"
echo "Installed $manifest"

# Changing the firewall is the user's call: warn and print the command only.
hint=$("$dir/remotefox_host.py" --check)
if [ -n "$hint" ]; then
    echo
    echo "Warning: your firewall may block the phone. To open the port, run:"
    echo "  $hint"
fi

#!/bin/sh
# Usage: ios-shot.sh <name>  → presentation/mobile/img/ios/<name>.png from the booted simulator
set -e
dir="$(cd "$(dirname "$0")/.." && pwd)/mobile/img/ios"
mkdir -p "$dir"
# simctl may not overwrite an existing file in the repo ("Operation not permitted"),
# so capture to a temp file and copy it over the old screenshot.
tmp="$(mktemp -t ios-shot).png"
xcrun simctl io booted screenshot --type=png "$tmp" >/dev/null 2>&1
cp "$tmp" "$dir/$1.png"
rm -f "$tmp"
echo "📷 mobile/img/ios/$1.png"

#!/bin/sh
# Usage: ios-shot.sh <name>  → presentation/mobile/img/ios/<name>.png from the booted simulator
set -e
dir="$(cd "$(dirname "$0")/.." && pwd)/mobile/img/ios"
mkdir -p "$dir"
xcrun simctl io booted screenshot --type=png "$dir/$1.png" >/dev/null 2>&1
echo "📷 mobile/img/ios/$1.png"

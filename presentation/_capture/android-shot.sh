#!/bin/sh
# Usage: android-shot.sh <name>  → presentation/mobile/img/android/<name>.png from the adb device
set -e
dir="$(cd "$(dirname "$0")/.." && pwd)/mobile/img/android"
mkdir -p "$dir"
# Privacy guard: refuse while any e-mail other than the demo accounts is on screen
# (e.g. Chrome's saved-password sheet on a personal phone).
leak=$(adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb exec-out cat /sdcard/ui.xml | grep -oE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+' | grep -vE '^(user|admin|flows)@demo\.com$' | head -1)
if [ -n "$leak" ]; then echo "✖ refused: foreign account on screen"; exit 1; fi
adb exec-out screencap -p > "$dir/$1.png"
echo "📷 mobile/img/android/$1.png ($(wc -c < "$dir/$1.png") bytes)"

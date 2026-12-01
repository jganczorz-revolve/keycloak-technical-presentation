#!/bin/sh
# Lists clickable/text nodes on the adb device screen with their center coordinates.
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb exec-out cat /sdcard/ui.xml | python3 -c '
import sys,re
x=sys.stdin.read()
for m in re.finditer(r"<node [^>]*>", x):
    n=m.group(0)
    t=re.search(r" text=\"([^\"]*)\"",n).group(1); d=re.search(r"content-desc=\"([^\"]*)\"",n).group(1)
    r=re.search(r"resource-id=\"([^\"]*)\"",n).group(1)
    b=list(map(int,re.findall(r"\d+",re.search(r"bounds=\"([^\"]*)\"",n).group(1))))
    if t or d or "true" in re.search(r"clickable=\"(\w+)\"",n).group(1):
        print(f"({(b[0]+b[2])//2},{(b[1]+b[3])//2}) {t!r} {d!r} {r}")
'

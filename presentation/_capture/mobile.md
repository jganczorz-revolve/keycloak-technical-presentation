# Capturing the mobile screenshots

Mobile screens were captured by hand (tap, then screenshot) with two helper scripts:

- [`ios-shot.sh <name>`](ios-shot.sh) → `xcrun simctl io booted screenshot` → `mobile/img/ios/<name>.png`
- [`android-shot.sh <name>`](android-shot.sh) → `adb exec-out screencap` → `mobile/img/android/<name>.png`. **Refuses to capture** while any e-mail address other than the demo accounts is on screen (checked with `uiautomator dump`). This guards against Chrome's saved-password sheet on a personal phone.
- [`android-ui.sh`](android-ui.sh) lists on-screen elements with tap coordinates.

## Setup

```bash
# Metro with an explicit session mode (each mode needs its own Metro, or a restart with --clear)
USE_OFFLINE_SESSION=false npm --prefix mobile start -- --port 8082 --clear

# iOS simulator: clean status bar; point the dev client at that Metro
xcrun simctl status_bar booted override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4
xcrun simctl spawn booted defaults write com.democlient.mobile RCT_jsLocation "localhost:8082"

# Android device: Keycloak, Jaeger and Metro over USB; SystemUI demo mode for a clean status bar
adb reverse tcp:8080 tcp:8080 && adb reverse tcp:4318 tcp:4318 && adb reverse tcp:8081 tcp:8082
adb shell settings put global sysui_demo_allowed 1
adb shell am broadcast -a com.android.systemui.demo -e command enter
adb shell am broadcast -a com.android.systemui.demo -e command clock -e hhmm 0941
adb shell am broadcast -a com.android.systemui.demo -e command notifications -e visible false
```

iOS passkeys need enrolled (simulated) Face ID:

```bash
xcrun simctl spawn booted notifyutil -s com.apple.BiometricKit.enrollmentChanged 1
xcrun simctl spawn booted notifyutil -p com.apple.BiometricKit.enrollmentChanged
xcrun simctl spawn booted notifyutil -p com.apple.BiometricKit_Sim.pearl.match   # "look at the phone"
```

## Screens (in order)

| # | Screen | iOS | Android |
|---|---|---|---|
| 1 | Home logged out → Log in → username → password → home | 01–05 | 01–04 |
| 2 | Token Claims | 06 | 05 |
| 3 | Profile → edit `institution` → Save | 07–08 (add B) | 06–07 (remove B) |
| 4 | Security (top / authenticators) | 09–10 | 08–09 |
| 5 | AIA: CONFIGURE_TOTP → listed | 11–12 | n/a |
| 6 | AIA: passkey register (no biometrics → error → with Face ID → label → listed) | 13–18 | 12 (page only) |
| 7 | AIA: delete_credential → removed | 19–20 | n/a |
| 7b | AIA: recovery codes → Cancel | n/a | 10–11 |
| 8 | Log out → passkey login | 21–24 | not captured (personal Google account / FLAG_SECURE) |
| 8b | *Enable Passkeys* on: username page with *Sign in with Passkey* → iOS sheet without typing → home (also retake 03–04) | 25–27 | 13 (username page only; typing the e-mail opens Chrome's saved-password sheet) |
| 9 | `USE_OFFLINE_SESSION=true`: home, claims, AIA asks to log in | 30–32 | 30–33 |

## Restore afterwards

```bash
xcrun simctl status_bar booted clear
xcrun simctl spawn booted defaults delete com.democlient.mobile RCT_jsLocation
xcrun simctl spawn booted notifyutil -s com.apple.BiometricKit.enrollmentChanged 0
xcrun simctl spawn booted notifyutil -p com.apple.BiometricKit.enrollmentChanged
adb shell am broadcast -a com.android.systemui.demo -e command exit
adb shell settings put global sysui_demo_allowed 0
adb reverse tcp:8081 tcp:8081
```

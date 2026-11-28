# MORPHIOSE for Android

A mobile-first Android app built from the same feature code as the Chrome extension (`src/features`, `src/core`, `src/infra`), wrapped with [Capacitor 8](https://capacitorjs.com/). Everything stays local-first: the library, learning, notes and credentials live on the phone.

## Build the APK

Requirements: Node 20+, JDK 21 (Gradle 8.14 does not run on newer JDKs), Android SDK platform 36 + build-tools.

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools

corepack pnpm mobile:apk          # signed release → mobile/android/app/build/outputs/apk/release/app-release.apk
corepack pnpm mobile:apk:debug    # debug build (no keystore needed)
corepack pnpm mobile:dev          # browser preview at http://localhost:5180 (network sources need the device: CORS)
corepack pnpm mobile:assets       # regenerate launcher icons, splash and notification icon
```

Install on a phone: copy the APK and open it (allow "install unknown apps"), or `adb install -r app-release.apk`.

**Signing:** release builds read `mobile/android/keystore.properties` (store file, alias and passwords) and the keystore it points to. Both are git-ignored and are **not** in this repository. To sign your own build, create a key and that file:

```bash
keytool -genkeypair -keystore mobile/android/keystore/release.jks -alias release -keyalg RSA -keysize 2048 -validity 10000
printf 'storeFile=keystore/release.jks\nstorePassword=…\nkeyAlias=release\nkeyPassword=…\n' > mobile/android/keystore.properties
```

Without that file, `mobile:apk` produces an unsigned release; use `mobile:apk:debug` for a quick installable build. Back your key up: Android only installs updates signed with the same key. Builds made with a different key than the published APK must be installed after uninstalling it.

**Debugging on a device:** `MORPHIOSE_INSPECT=1 npx cap sync android` before building enables WebView debugging (`chrome://inspect`); a normal `cap sync` turns it off again.

## How extension features map to the phone

| Extension | Android |
| --- | --- |
| Host permissions for feeds, job boards, Notion, Gemini | All requests go through native HTTP (`platform/native-fetch.ts`): no CORS; redirects across http→https are followed |
| `chrome.storage.local` | Capacitor Preferences (`platform/chrome-shim.ts`) |
| Background worker + `chrome.alarms` | Catch-up on launch / resume (news every 24h, jobs every 23h) — `platform/background.ts` |
| `chrome.notifications` reminders & Monday recap | OS-scheduled local notifications (arrive while the app is closed) |
| Popup, context menus, save shortcut | **Share → MORPHIOSE** from any app (link, title and highlighted text), plus the ＋ capture button |
| Omnibox `mo` search | Library search on the Feed |
| Product Hunting tab renderer (`chrome.scripting`) | Offscreen WebView renderer in `MorphioseNativePlugin.java`; **Verify** opens the store so you can pass bot checks once |
| File downloads (backup, Markdown, CSV, jobs JSON) | Android share sheet (save to Files / Drive / anywhere) |
| Chrome built-in Summarizer | Not available in Android WebView — Gemini summaries work |
| Reader pop-up window | Reader view inside the article sheet (sanitized article HTML), Medium through Freedium |
| Notion web clipper (Options) | Control room → Data & archive: token, database picker or “create Reading Hub”; Archive saves the full article |

Limits worth knowing: Android doesn't run the app's JavaScript while it is fully closed, so feed/job refresh happens when you open the app (or pull to refresh), not at night in the background.

## Structure

```text
mobile/
  src/platform/   native fetch, chrome.* shim, background, share target, renderer, files, links
  src/ui/         design system: motion (depth layers, reveals, text effects), kit, chrome (hero/top bar)
  src/screens/    Feed, Pulse (insights), Jobs, Hunt, Control room, Capture
  src/styles/     "Signal Glass" CSS + bundled fonts
  android/        Capacitor Android project (+ MorphioseNativePlugin.java)
```

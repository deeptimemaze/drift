# Drift: notes for Claude

Drift is an installable web app for making music with a phone: record or open a sound, loop part of it, and play it with movement and, if the user opts in, surroundings. The user has an Android phone and runs it in Chrome. `README.md` describes the features, hosting, Dropbox setup and what each file is for. Keep it up to date when those change.

## How it is built

- Plain HTML, CSS and JavaScript. No build step, no framework, no bundler. Keep it that way unless the user asks.
- Hosted by GitHub Pages from `main`, root folder: https://deeptimemaze.github.io/drift/. A push to `main` is a release.
- The sources in `SRC` (tilt, shake, loudness and so on) are mapped to the targets in `DST` (filter, speed, echo, volume) by `S.wire`, on top of the starting levels in `S.base`. `apply()` does this every frame. To add a source, add it to `SRC`, give it a default in `PLACE`, set `live.<name>`, and add it to `TWO_WAY` or `AROUND` if it belongs there. Surroundings also need an entry in `SUR` and `surOn`.
- Hand sources run from -1 to 1 (shake 0 to 1), surroundings from 0 to 1. `live` holds those values, `M` the smoothed ones. Readings go through `feel(k, reading)`, which scales them with the user's range (`ranges`, localStorage `drift-ranges`, defaults and units in `RANGE`). A new source needs a `RANGE` entry. The Android app sends raw readings (dBm, µT, hPa, lux), not 0 to 1.
- `tidy()` checks every settings object that is loaded, so old saved settings keep working. Don't rename existing sources, targets or storage keys without converting what is saved.
- A take's log is a list of rows: seconds, then one value per source in `SRC` order. Only add new sources at the end of `SRC`, or old takes replay wrongly.

## Layout and sequencer

- Five pages in `index.html` (`.page`, ids `p-play`, `p-seq`, `p-sur`, `p-map`, `p-lib`), switched by the bottom `nav` through `go(page)`. Play must fit on one phone screen without scrolling: the pad takes what is left (`flex: 1`). Check at 360×640 when changing it. `#msg` is a fixed status line above the nav, shown on every page.
- Look: black and concrete grey, one accent (`--hot`, signal orange), IBM Plex Mono, square corners, hard borders. The pad and waveform canvases use the same colours in `drawPad` and `wave`. On/off settings use `toggle()` (a `role=switch` button).
- Sound path: loop and sequencer → `node.in` → high-pass → drive → crush → `node.f` (main filter) → echo, volume → pan → compressor. `rack.js` (`Rack`, loaded after `app.js`) builds the extra filters (localStorage `drift-fx`) and the modular synth (`drift-mod`: `v: 2`, knobs, waves, the Aux source and cables as `[out jack, in jack]`; knobs saved without `v: 2` are dropped, because the pitch range changed in v8). Its Out goes in at the high-pass. If a cable leaves `in.out`, the loop no longer goes straight on. Gates from the sequencer only go to `env.gate`; `Seq.tick` calls `Rack.gate(name, time)`.
- Play has three tabs (`.stab`, `#st-mon`, `#st-fx`, `#st-mod`) in `.stage`, which takes the free height. Cables are an SVG over `#rack`, redrawn on resize and when the tab opens. On the Modular tab `#p-play` gets the class `mod`: `.sound` is hidden, the bar moves above the rack, and the page grows and scrolls instead of fitting the screen (the other tabs still fit).
- `Seq` in `app.js`: 4 channels × 8 steps, eighth notes. A lookahead scheduler (`tick` every 25 ms, 0.12 s ahead) starts one-shot sources into `node.in`, so the effects apply; a new hit on a channel cuts its last one. The pattern is in localStorage `drift-seq`, the channels' sounds in IndexedDB `kv` under `seq`.

## Android app

- `android/` is a small Kotlin app that shows the web app in a web view. The build copies the web files in from the top folder (`copyWeb` in `android/app/build.gradle.kts`), so there is one copy to edit. `sw.js` is left out: the app doesn't register it.
- The page is served from `https://appassets.androidplatform.net/assets/`, a secure address inside the app. Its storage is separate from Chrome's.
- The page and the app talk through `DriftNative` (a web message listener, limited to that address). In `app.js`, `App` is null in a browser. Messages: `start`/`stop` a source, `awake`, and `save-begin`/`save-part`/`save-end` (files go in pieces of base64). The app sends `{values: {...}}` five times a second while a source is on.
- `bt`, `wifi`, `cell`, `mag`, `air` and `light` are in `SRC` everywhere, so takes replay the same in both, but their switches (`app: true` in `SUR`) and ranges (`APP_ONLY`) only show in the app. They live in `Radios.kt`. Without a reading the radios send -127 (-140 for cell). Air pressure is sent as hPa fallen since it was turned on.
- Dropbox sign-in: the app opens Dropbox in the browser with the normal redirect address and a state starting with `app.`. On the web page, `Dbx.init` sees `app.` and sends the code back with an `intent://auth...` link (scheme `drift`, package `io.github.deeptimemaze.drift`). The app reloads the page with that query. PKCE keeps this safe: the verifier never leaves the app.
- Build: `cd android && ./gradlew assembleRelease`. It needs the Android SDK (`ANDROID_HOME`) and JDK 17 or later. GitHub Actions builds on `android-v*` tags; the tag's number is the `versionCode`.
- The signing key is only in GitHub secrets (see README). Never commit a keystore.

## Releasing

1. Raise the number in `CACHE` in `sw.js` (`drift-v2`, `drift-v3` and so on).
2. If you add a file the app needs, add it to `FILES` in `sw.js` too, or it won't work offline.
3. Commit as `v3: what changed`, then push to `main`.
4. For the Android app, the user makes a release on GitHub with a new tag `android-v2`, `android-v3` and so on (cloud sessions can't create tags or releases). The workflow attaches the APK. Web changes reach the app only through a new Android release.

## Shared address: important

Crate (`record_collection`), Lifelog (`lifelog`) and Drift are all served from `deeptimemaze.github.io`, so they share one browser storage area. An earlier bug made updates of one app delete the others' offline files, including Crate's album covers.

- Only delete caches that start with `drift-`. Crate uses `vinyl-`, Lifelog uses `lifelog-`.
- Prefix every localStorage key with `drift-`. The IndexedDB database is named `drift`.
- Never call `localStorage.clear()`, and never unregister service workers other than Drift's own.

## Dropbox

- OAuth with PKCE, in the browser, with an app folder. The app key in `dropbox.js` is public. The App secret is not used and must never be added.
- The redirect URI must match exactly, with the last slash: `https://deeptimemaze.github.io/drift/`. Sign-in from another address, such as localhost, needs that address added in the Dropbox app's settings.
- Files are not encrypted, on purpose, so other programs can play them. Crate and Lifelog do encrypt theirs.

## Privacy

Every surroundings source is off until the user turns it on. Never save or send the position: takes hold only travel speed and distance, scaled from 0 to 1.

The Bluetooth, Wi-Fi and mobile sources read only signal strength. Never read, keep or send device names or addresses, network names (SSID, BSSID) or cell IDs: together they can show where someone is.

## Details that are easy to get wrong

- Android and iOS report gravity with opposite signs. Chrome also has `DeviceMotionEvent.requestPermission`, so its presence does not mean iOS.
- Microphone, motion, location and service workers need https or localhost.
- `index.html` has a Content Security Policy (a meta tag). Only Drift's own files may run: no inline scripts, `onclick=` attributes or `style=` attributes in HTML, and no eval. The page may only connect to its own address and Dropbox. A new server (an API, a CDN) must be added to the policy, or the browser refuses it without much of a trace (look in the console for "Content Security Policy").
- The listening source hears the phone's own speaker, so it needs headphones.

## Testing

There are no tests in the repo. So far it has been tested in desktop Chrome through Playwright, with fake microphone, motion and location input and a stand-in for Dropbox. As of 22 December 2026, real phone use and a real Dropbox sign-in had not been confirmed. A real Dropbox sign-in worked in the Android app on 26 December 2026.

The Android app (first written 22 December 2026) builds and passes lint, and the page's side of `DriftNative` was tested in Playwright with a stand-in for the app. The cloud machine has no hardware virtualisation, so no emulator. On 22 December 2026 the user installed `android-v1` on their phone, and the Bluetooth source worked. On 23 December 2026 the user installed `android-v2` (the pages and sequencer), and the sequencer worked. On 26 December 2026 `android-v3` (the marker icon and the Content Security Policy) installed, and its icon showed. Dropbox sign-in in the app (through Chrome and the `drift://auth` hand-back) worked on 26 December 2026, and so did the Wi-Fi source, saving a take (to Downloads/Drift), recording a sound with the microphone, opening a file through the app's file picker, and the mobile signal source. Every feature of the Android app has now worked on the user's phone. Version 7 (26 December 2026: magnetic field, air pressure and light, tunable ranges, Play's Filters and Modular tabs) passed in Playwright and builds. On 26 December 2026 the user installed `android-v4`, and the light and magnetic field sources worked. The user found that the modular synth didn't change the sound on the phone. v8 raised the oscillators' pitch (they started near 120 Hz, which a phone speaker barely plays), gave FM depth a start above 0, made a jack tap start the sound, and added a level meter and a starter patch. On 26 December 2026 the user installed `android-v5` (v9: the synth fixes and the Modular tab taking the whole Play page), and the modular synth worked. The air pressure source, the ranges and the Filters tab had not yet been confirmed on the phone.

## Ideas for later (not decided)

- Adjust how the tilt feels once the user has tried it: the 45 degree range in `onMotion` and the smoothing in `frame`.
- More sources in the Android app, such as how many Bluetooth devices are nearby. They would go in `Radios.kt` and at the end of `SRC`. The user's original idea was sound shaped by the phone's sensors and antennas.
- More modules for the modular synth (a second envelope, a sequencer pitch output, a mixer).

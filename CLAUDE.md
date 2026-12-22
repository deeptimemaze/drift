# Drift: notes for Claude

Drift is an installable web app for making music with a phone: record or open a sound, loop part of it, and play it with movement and, if the user opts in, surroundings. The user has an Android phone and runs it in Chrome. `README.md` describes the features, hosting, Dropbox setup and what each file is for. Keep it up to date when those change.

## How it is built

- Plain HTML, CSS and JavaScript. No build step, no framework, no bundler. Keep it that way unless the user asks.
- Hosted by GitHub Pages from `main`, root folder: https://deeptimemaze.github.io/drift/. A push to `main` is a release.
- The sources in `SRC` (tilt, shake, loudness and so on) are mapped to the targets in `DST` (filter, speed, echo, volume) by `S.wire`, on top of the starting levels in `S.base`. `apply()` does this every frame. To add a source, add it to `SRC`, give it a default in `PLACE`, set `live.<name>`, and add it to `TWO_WAY` or `AROUND` if it belongs there. Surroundings also need an entry in `SUR` and `surOn`.
- Hand sources run from -1 to 1 (shake 0 to 1), surroundings from 0 to 1. `live` holds raw values, `M` the smoothed ones.
- `tidy()` checks every settings object that is loaded, so old saved settings keep working. Don't rename existing sources, targets or storage keys without converting what is saved.
- A take's log is a list of rows: seconds, then one value per source in `SRC` order. Only add new sources at the end of `SRC`, or old takes replay wrongly.

## Releasing

1. Raise the number in `CACHE` in `sw.js` (`drift-v2`, `drift-v3` and so on).
2. If you add a file the app needs, add it to `FILES` in `sw.js` too, or it won't work offline.
3. Commit as `v3: what changed`, then push to `main`.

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

## Details that are easy to get wrong

- Android and iOS report gravity with opposite signs. Chrome also has `DeviceMotionEvent.requestPermission`, so its presence does not mean iOS.
- Microphone, motion, location and service workers need https or localhost.
- The listening source hears the phone's own speaker, so it needs headphones.

## Testing

There are no tests in the repo. So far it has been tested in desktop Chrome through Playwright, with fake microphone, motion and location input and a stand-in for Dropbox. As of 22 December 2026, real phone use and a real Dropbox sign-in had not been confirmed.

## Ideas for later (not decided)

- Adjust how the tilt feels once the user has tried it: the 45 degree range in `onMotion` and the smoothing in `frame`.
- A native Android version, for what a web page can't read: strength of nearby Bluetooth devices, Wi-Fi networks and mobile signal, plus the magnetic field, air pressure and light sensors. They would be new sources in the same mapping. The user's original idea was sound shaped by the phone's sensors and antennas.

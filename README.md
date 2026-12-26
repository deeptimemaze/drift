# Drift

A small installable web app for making music with your phone. Record a sound or open a music or video file, loop part of it, and play it by moving the phone. If you want, let your surroundings change the sound too.

## Features

- **Pages:** *Play* (the loop and the sound, with tabs for the pad, more filters and a modular synth), *Seq* (the sequencer), *Around* (surroundings), *Map* (connections, ranges, starting levels and saved settings) and *Library* (with Dropbox). Play and Seq each fit on one screen.
- **Play by hand:** tilt, turn or shake the phone, or drag the marker. **Set this as centre** makes the way you hold the phone the neutral position.
- **Sound:** record up to a minute with the microphone, or open a music or video file (MP4, MP3, M4A, WAV, OGG, FLAC; the first 15 minutes, up to 300 MB). Tap the waveform to choose where the loop starts. Loops are 0.05 to 30 seconds, forwards or in reverse.
- **Sequencer:** four channels of eight steps, each an eighth note, at 60 to 200 BPM. **Load** puts a copy of the current loop on a channel. Each channel has a mute and a volume. The sequencer plays through the same effects, so movement shapes it too, and it is in takes. The pattern and the channels' sounds are kept on the phone.
- **Effects:** low-pass filter, speed, echo and volume, moved by the sources. The *Filters* tab on Play adds a high-pass filter, resonance, drive, bit crush, echo time and repeats, and pan.
- **Modular synth:** the *Modular* tab takes over the Play page (the loop's controls are hidden, Play loop, Play seq and Take stay at the top, and the page scrolls). It has two oscillators, an LFO, noise, a filter (VCF), an amplifier (VCA), an envelope, the loop, and Drift's movement as control voltages. Tap one jack, then another, to connect them with a cable; tap an input to unplug it. **Starter patch** wires up a simple synth voice to start from, and a bar on Out shows how loud the synth is. The oscillators run from 55 Hz to 3.5 kHz; a phone speaker plays little below about 200 Hz, so headphones help. The sequencer's steps can trigger the envelope. Out goes through all the effects, and into takes. Patching *Loop in* takes the loop and sequencer through the synth instead of straight on.
- **Connections:** choose what each source changes, and by how much. Left of the middle reverses it.
- **Ranges:** for every source, the reading that counts as its bottom and its top (degrees, dB, dBm, µT, hPa, lux and so on), shown next to what it reads now. Swap them to reverse a source.
- **Surroundings (opt in):** loudness around you, how fast you travel, how far you are from where you turned it on, and your connection speed. In the Android app also Bluetooth nearby, Wi-Fi signal, mobile signal, magnetic field, air pressure and light. Each one is off until you turn it on. The app turns them off again when it closes.
- **Settings:** save your connections and levels under a name. *Wah*, *Tape*, *Cave* and *Walk* are included.
- **Takes:** record what you play, up to five minutes, from Play or Seq. Starting a take doesn't start the loop. A take keeps its sound, its movement and its settings. **Replay movement** plays a take's movement on whatever sound is loaded.
- **Library:** takes, recorded sounds and the music files you keep stay on the phone. Save takes and sounds as MP3 or WAV.
- **Dropbox:** new library items upload by themselves, and you can open files from your Dropbox folder.

## Hosting

1. In the repository, go to **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, and save.
3. Open https://deeptimemaze.github.io/drift/ in Chrome on your phone.
4. Open the menu and choose **Add to Home screen** or **Install app**.

## Android app

The Android app is the same web app, built into an app, plus six sources a web page can't read. The ranges below are where they start; change them under *Ranges* on Map.

| Source | What it reads | 0 is | 1 is |
| --- | --- | --- | --- |
| Bluetooth nearby | The strongest Bluetooth device heard in the last 4 seconds | -100 dBm, or nothing nearby | -40 dBm, right next to the phone |
| Wi-Fi signal | The Wi-Fi network the phone is on | -90 dBm, or not connected | -30 dBm |
| Mobile signal | The mobile network | -120 dBm | -70 dBm |
| Magnetic field | How strong the magnetic field is, in all directions. Metal, magnets and electronics change it | 20 µT | 100 µT |
| Air pressure | How far the air pressure has fallen since it was turned on: going up a floor or a hill raises it, about 8 m per hPa | 1 hPa higher | 1 hPa lower |
| Light | The light sensor, on a log scale | 1 lux | 10 000 lux |

Only the strength is read. Device names and addresses, network names and cell IDs are never read, kept or sent.

### Installing

1. On the phone, open the repository's **Releases** page and the newest **Drift for Android**.
2. Tap the `.apk` file. Chrome asks to let it install apps the first time: allow it.
3. Later versions install over the old one, keeping your library, as long as they are signed with the same key.

The app keeps its own library and settings, apart from Chrome's. Connect Dropbox in both to share takes, sounds and settings.

### Making a release

1. On GitHub, open **Releases → Draft a new release**. Under **Choose a tag**, type a new tag, `android-v1`, `android-v2` and so on, on `main`. The tag gives the version number.
2. Give it a title, such as *Drift for Android 2*, and press **Publish release**.
3. **Actions → Android app** builds the app and attaches the APK to the release, in a few minutes. Pushing a tag with git does the same.

The workflow can also be run by hand from the Actions page, for a test build without a release.

### Signing key

A key in the repository's secrets signs every build, so each version can update the last. A release (a tag) stops if the key is missing. A build run by hand without it is signed with a test key, and has to be uninstalled before a signed build can go on. The secrets are:

| Secret | Contents |
| --- | --- |
| `DRIFT_KEYSTORE_BASE64` | The keystore file, in base64 |
| `DRIFT_KEYSTORE_PASSWORD` | Its password |
| `DRIFT_KEY_ALIAS` | The key's name in it |
| `DRIFT_KEY_PASSWORD` | The key's password |

Never commit the keystore. Keep a copy somewhere safe: without it, no later version can update the installed app.

### Dropbox in the app

The app signs in through Chrome, with the same redirect address as the web app, so the Dropbox app needs no change. Dropbox sends the sign-in to the Drift web page, which hands it back to the app with a `drift://auth` link. Press **Back to the Drift app** if the app doesn't open by itself.

## Dropbox

The Dropbox app needs:

- **Access type:** App folder.
- **Permissions:** `files.metadata.read`, `files.content.read` and `files.content.write`. Press **Submit** after ticking them.
- **Redirect URI:** `https://deeptimemaze.github.io/drift/`
- Its **App key** is `DBX_KEY_BUILTIN` in `dropbox.js`. It is public. The App secret is not used: never put it here.

Files are stored as ordinary files, **not encrypted**, so other programs can open them:

| Folder | Contents |
| --- | --- |
| `Takes` | Takes (`.wav`) and their movement (`.csv`) |
| `Sounds` | Microphone recordings |
| `Music` | Music and video files you keep. You can add your own here |
| `settings.json` | Your named settings |

Deleting something in the app leaves the Dropbox copy.

## Privacy

Nothing leaves the phone except what you store in your own Dropbox. Your position is never saved. A take's movement file holds only travel speed and distance, as numbers from 0 to 1.

## Files

| File | Purpose |
| --- | --- |
| `index.html`, `style.css`, `app.js` | The app |
| `rack.js` | Play's *Filters* and *Modular* tabs |
| `capture.js` | Records on the audio thread |
| `dropbox.js` | Dropbox sign-in and files |
| `sw.js` | Opens the app offline. Raise the number in `CACHE` with each new version |
| `manifest.webmanifest`, `icon*` | Name, colours and icons: Drift's marker, an orange square with a small black rectangle. `icon-maskable-512.png` has a smaller square, for home screens that crop icons into a circle |
| `vendor/lame.min.js` | [lamejs](https://github.com/zhuker/lamejs) 1.2.1, MP3 encoder, LGPL-3.0 |
| `android/` | The Android app. Its build copies the web app in from the top folder. Its icon is in `res/drawable` and `res/mipmap-*` |
| `android/app/src/main/java/.../MainActivity.kt` | Shows the web app, asks for permissions, opens files, hands the Dropbox sign-in back, and passes messages to and from the page |
| `android/app/src/main/java/.../Radios.kt` | Bluetooth, Wi-Fi, mobile signal, magnetic field, air pressure and light |
| `android/app/src/main/java/.../Saves.kt` | Saves takes and sounds in Downloads/Drift |
| `.github/workflows/android.yml` | Builds the app and makes releases |

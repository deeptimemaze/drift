# Drift

A small installable web app for making music with your phone. Record a sound or open a music or video file, loop part of it, and play it by moving the phone. If you want, let your surroundings change the sound too.

## Features

- **Play by hand:** tilt, turn or shake the phone, or drag the bubble. **Set this as centre** makes the way you hold the phone the neutral position.
- **Sound:** record up to a minute with the microphone, or open a music or video file (MP4, MP3, M4A, WAV, OGG, FLAC; the first 15 minutes, up to 300 MB). Tap the waveform to choose where the loop starts. Loops are 0.05 to 30 seconds, forwards or in reverse.
- **Effects:** low-pass filter, speed, echo and volume.
- **Connections:** choose what each source changes, and by how much. Left of the middle reverses it.
- **Surroundings (opt in):** loudness around you, how fast you travel, how far you are from where you turned it on, and your connection speed. Each one is off until you turn it on. The app turns them off again when it closes.
- **Settings:** save your connections and levels under a name. *Wah*, *Tape*, *Cave* and *Walk* are included.
- **Takes:** record what you play, up to five minutes. A take keeps its sound, its movement and its settings. **Replay movement** plays a take's movement on whatever sound is loaded.
- **Library:** takes, recorded sounds and the music files you keep stay on the phone. Save takes and sounds as MP3 or WAV.
- **Dropbox:** new library items upload by themselves, and you can open files from your Dropbox folder.

## Hosting

1. In the repository, go to **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, and save.
3. Open https://deeptimemaze.github.io/drift/ in Chrome on your phone.
4. Open the menu and choose **Add to Home screen** or **Install app**.

## Dropbox

The Dropbox app needs:

- **Access type:** App folder.
- **Permissions:** `files.metadata.read`, `files.content.read` and `files.content.write`. Press **Submit** after ticking them.
- **Redirect URI:** `https://deeptimemaze.github.io/drift/`
- Its **App key** goes in `DBX_KEY_BUILTIN` in `dropbox.js`, or is pasted into the app. It is public. The App secret is not used: never put it here.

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
| `capture.js` | Records on the audio thread |
| `dropbox.js` | Dropbox sign-in and files |
| `sw.js` | Opens the app offline. Raise the number in `CACHE` with each new version |
| `manifest.webmanifest`, `icon*` | Name, colours and icons |
| `vendor/lame.min.js` | [lamejs](https://github.com/zhuker/lamejs) 1.2.1, MP3 encoder, LGPL-3.0 |

# VanityTV

A web client for a self-hosted Jellyfin server, with its own interface.

- `packages/core` – Jellyfin communication and app logic: auth, library queries, playback negotiation, progress reporting, types. Plain TypeScript with no DOM or React dependency, so a React Native app can import it.
- `packages/web` – the React UI. It talks to the server only through `core`.

## Run

```bash
pnpm install
cp .env.example .env.local   # optional: development settings
pnpm dev                     # http://localhost:5173
```

## Check

```bash
pnpm typecheck
pnpm test
pnpm build                   # output in packages/web/dist
```

## Configuration

Set these in `.env.local` (git-ignored). Never commit credentials.

| Variable | Purpose |
|---|---|
| `VITE_SERVER_URL` | Points a development build at a different server than the built-in one. |
| `VANITYTV_BUILD_TARGET` | Browser engines the build is compiled for. Default `chrome68` (webOS 5 / Tizen 5.5 era TVs). Comma-separated, e.g. `chrome79,safari13`. |

## Remote control and keyboard

Every screen works with arrow keys, Enter and Back.

| Key | Action |
|---|---|
| Arrows | Move focus |
| Enter | Activate |
| Escape, Backspace, TV Back | Close a menu, or go back a screen |

In the player, with the controls hidden: Enter plays/pauses, Left/Right seek 10 seconds, Up/Down show the controls. Space or K play/pause, F toggles full screen, M mutes. Media keys on TV remotes are supported.

## Things to know

- **HTTPS pages cannot call HTTP servers.** If VanityTV is served over `https://`, the Jellyfin server address must be `https://` too. `http://localhost` and packaged apps are not affected.
- **The server must accept cross-origin requests** from wherever the web app is served. Jellyfin does by default.
- **Styling for old TV engines:** `packages/web/src/styles/global.css` starts with a list of CSS features to avoid.
- **SDK version:** `@jellyfin/sdk` is pinned in `packages/core/package.json`. Pick the release that matches the server version.

## Packaged apps

The same web build is wrapped for each platform; neither wrapper contains app logic.

- `packages/desktop` – Electron shell for Windows, macOS and Linux.
- `packages/android` – Capacitor shell for Android phones and tablets (Android 8+).

### Releases and updates

The **Package apps** workflow (`.github/workflows/package.yml`) builds the installers on every push. A push to `main`, or a manual run of the workflow, also publishes them as a GitHub release numbered `0.2.<run number>`. Downloads are on the repository's Releases page.

Installed apps ask GitHub for the latest release at launch and every six hours, and offer newer versions in an "Update available" dialog:

- Windows downloads the installer, runs it and restarts.
- macOS downloads the disk image and opens it; drag the app into Applications to replace the old one. (Replacing the app silently needs an Apple Developer ID signature.)
- Android hands the APK to the browser to download; open it to install.

The version check is in `packages/core/src/updates.ts`; the repository it reads is set in `packages/web/src/app/config.ts`.

The Android APK is signed with the key in `packages/android/android/app/vanitytv-release.jks` so each build installs over the last. The key is public with the repository: it is fine for sideloading, not for a store listing.

### Offline downloads

The desktop and Android apps can save a movie, an episode or a whole show and play it without the server (Download on a detail page, then the Downloads screen). A browser tab cannot store files, so the feature is hidden there.

- `packages/core/src/downloads.ts` keeps the list and the queue and decides what to fetch: the original file when this device can play it, otherwise a copy the server converts to H.264/AAC MP4.
- The shells only move bytes into files: `packages/desktop/downloads.cjs` (the app's data folder) and `DownloadsPlugin.java` in the Android project (app-specific storage, removed with the app).
- Offline playback has no subtitle or audio-track choice, and progress made offline is kept on the device, not sent to the server.

### Android Auto

The Android app also shows up in Android Auto. On the car screen you can browse
Continue, your movie and show libraries and Favorites, and **listen** to a
title: the server sends the sound only. Cars do not let a phone app put video
on the screen, so there is no picture. Where you stop is saved, so you can pick
up in the app later with video.

Because the app is installed from GitHub and not from the Play Store, Android
Auto hides it until you allow it once:

1. On the phone open **Settings → Connected devices → Android Auto**.
2. Scroll to **Version** and tap it about ten times until it offers developer settings; accept.
3. Tap the three dots (top right) → **Developer settings** → switch on **Unknown sources**.
4. Open VanityTV on the phone once and sign in, then reconnect the phone to the car.

## Server address

The Jellyfin server address is built in (`packages/web/src/app/config.ts`); the app connects to it by itself. `VITE_SERVER_URL` in `.env.local` overrides it for development.

### Building locally

```
pnpm package:desktop          # installer for the OS you run it on, in packages/desktop/release
pnpm desktop                  # run the desktop app without packaging
pnpm --filter @vanitytv/android apk   # needs Node 24+, JDK 21 and the Android SDK
```

The builds are not signed by a registered developer. Windows SmartScreen shows "More info → Run anyway". A macOS app downloaded from the internet is blocked by Gatekeeper until allowed under System Settings → Privacy & Security.

# VanityTV

A web client for a self-hosted Jellyfin server, with its own interface.

- `packages/core` – Jellyfin communication and app logic: auth, library queries, playback negotiation, progress reporting, types. Plain TypeScript with no DOM or React dependency, so a React Native app can import it.
- `packages/web` – the React UI. It talks to the server only through `core`.

## Run

```bash
pnpm install
cp .env.example .env.local   # optional: prefill your server address
pnpm dev                     # http://localhost:5173
```

## Check

```bash
pnpm typecheck
pnpm test
pnpm build                   # output in packages/web/dist
```

## Configuration

Set these in `.env.local` (git-ignored). Never commit a server address or credentials.

| Variable | Purpose |
|---|---|
| `VITE_DEFAULT_SERVER_URL` | Prefills the Connect screen during development. |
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

Every push to `main` runs the **Package apps** workflow (`.github/workflows/package.yml`), which uploads a Windows installer, macOS disk images (Apple Silicon and Intel) and an Android APK as build artifacts on the run's page under the repository's Actions tab.

Build on your own machine:

```
pnpm package:desktop          # installer for the OS you run it on, in packages/desktop/release
pnpm desktop                  # run the desktop app without packaging
pnpm --filter @vanitytv/android apk   # needs Node 24+, JDK 21 and the Android SDK
```

The builds are unsigned. Windows SmartScreen shows "More info → Run anyway". A macOS app downloaded from the internet is blocked by Gatekeeper until allowed under System Settings → Privacy & Security; an app built locally with `pnpm package:desktop` opens without that step. The Android APK is a debug build to sideload.

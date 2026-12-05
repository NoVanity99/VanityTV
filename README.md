# VanityTV

A web client for a self-hosted Jellyfin server.

- `packages/core` – Jellyfin communication and app logic. Plain TypeScript, no DOM, reusable from React Native.
- `packages/web` – React UI. Talks to the server only through `core`.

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
pnpm build
```

The production build targets `chrome68` by default; set `VANITYTV_BUILD_TARGET` in `.env.local` to change it.

# lift-client (web)

Next.js 16 + React 19 + Tailwind. Local-first: workouts, exercises, sets, settings, gyms, and notes all live in local browser storage. Storage uses OPFS where the browser supports it, with an IndexedDB fallback. A store saved in IndexedDB moves into OPFS once the browser supports writing there. Only one tab edits the store at a time, guarded through a Web Lock (`lift:store-editor`). Auth and snapshot sync go through the Cloudflare Worker in [cloudflare/](../cloudflare/).

The shared store, sync transport, and FitNotes import/export logic live in [`@lift/core`](../packages/core). The Rust engine runs only in the mobile app.

## Dev

```bash
npm install
npm run dev          # http://localhost:3215
```

The Worker must be running on `http://localhost:8787` (see [cloudflare/README.md](../cloudflare/README.md)). To point elsewhere, set `NEXT_PUBLIC_API_BASE_URL` in `.env.local`.

## Build

```bash
npm run build
npm run start
```

There is no `typecheck` script. Run `npx tsc --noEmit` directly. `npm run lint`
runs eslint.

Dev and build scripts automatically bundle `lib/store/snapshot.worker.ts` into
`public/workers/snapshot.js` (gitignored). The worker handles JSON encoding and
gzip for disk saves, uploads and recovery copies. If running Next directly,
first run `node scripts/build-snapshot-worker.mjs` from the repository root.

## Notable paths

- `app/`: App Router pages and layouts.
  - `/settings/rest-timer`: Rest timer preferences (enable/disable and cutoff duration selector).
- `components/`: UI primitives (`ui/`), feature components, providers (`auth/`, `settings/`, `categories/`).
  - `workouts/` holds the set logger (with live PR prediction badges), the "since last set" `RestTicker`, and the `LastTimePanel` (last session plus top weights by set position).
  - `store/` holds `StoreProvider` (configures and hydrates the store per account) and `StoreOwner` (the `lift:store-editor` Web Lock that keeps a second tab from editing).
  - `sync/` holds the cloud conflict prompt, the restore screen, and `LocalRestorePoints`.
- `lib/api.ts`: auth + profile network calls only. Everything else is local.
- `lib/store/`: re-exports `@lift/core/store`. `setupWebStore.ts` injects the browser storage adapter; `storage/` holds the OPFS and IndexedDB backends and `recovery.ts` (restore point slots); `restorePoints.ts` lists and restores them.
- `lib/syncStorage.ts`: device-local sync state (R2 etag, "last synced", device id) in localStorage. Best-effort: writes may throw in private mode.
- `lib/fitnotes/`: FitNotes `.csv` / `.fitnotesdb` import/export glue.
- `lib/exports/`: DOM-only download helpers. Serialization itself lives in `@lift/core/export`.

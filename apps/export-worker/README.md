# @reelchain/export-worker

Headless-Chrome export worker that produces an MP4 **byte-for-byte identical
to the live iframe preview**, by playing the same CSS animations in a real
Chrome and capturing frames via the compositor instead of rasterizing the
DOM in JS.

This worker is **additive**. It coexists with `apps/web/src/lib/deterministicExport.ts`.
Ship them side-by-side, A/B them on the same reel, and only retire the in-app
path once worker output matches preview across your 18-card v0.29 matrix.

---

## Why this exists

The in-app export pipeline has to fight the browser for parity:

- `html-to-image` re-implements rasterization in JS → canvas taint (Fix G),
  font cloning quirks, pane-video stalls.
- `cssAnimationCanvasFallback.ts` re-implements 18+ CSS animations in canvas 2D
  → 3,445 lines of parallel maintenance that has to stay byte-for-byte in
  sync with `cssAnimationLibrary.ts`.

This worker doesn't fight. It opens the same baked reel HTML in real Chrome,
calls `document.getAnimations().forEach(a => a.currentTime = t*1000)` per frame,
and `page.screenshot()`s the result. Chrome's compositor paints the frame; no
JS reimplementation, no canvas to taint.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│  apps/web (browser)                                             │
│                                                                 │
│  AssembleStep                                                   │
│   │                                                             │
│   ├── existing path: deterministicExport.ts ──► MP4 (in-app)    │
│   │                                                             │
│   └── new path: exportViaWorker.ts                              │
│         │                                                       │
│         │  POST /jobs { stageHtml, durationSec, masterVideoUrl }│
│         ▼                                                       │
└─────────────────────────────────────────────────────────────────┘
                    │
                    │  HTTP (internal network)
                    ▼
┌─────────────────────────────────────────────────────────────────┐
│  apps/export-worker (Docker, any Linux host or NAS)            │
│                                                                 │
│  Fastify ──► BullMQ ──► Playwright(headless Chrome)             │
│                            │                                    │
│                            ├─ page.goto(/stage/<jobId>/index.html)│
│                            ├─ ready(): fonts, imgs, videos      │
│                            ├─ for t in 0..duration:             │
│                            │    setTime(t) → screenshot         │
│                            └─ ffmpeg: PNGs + audio → MP4        │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
                    │
                    │  GET /jobs/:id/output (MP4 stream)
                    ▼
            apps/web downloads, presents to user
```

---

## Wiring it up

### 1. Add the page-side hook to your baked reel HTML

The worker drives the page through `window.__reelchainExportWorker`. This API
must be installed in the baked HTML that the worker loads. Two-line change to
`bakePlayerScript`:

```ts
// packages/shared/src/render/bakePlayerScript.ts (or wherever you bake)

import { installExportWorkerHook } from "apps/web/src/lib/exportWorkerHook";
//                                                                  ^^^^^^^^^^^^^^^^^^^^^^^
// If your bake step can't import TS directly, copy the file into
// packages/shared and import from there, OR inline the compiled JS
// into the baked HTML as a <script> tag.

// At the END of the script you bake into the reel HTML:
installExportWorkerHook({
  getDurationSec: () => REEL_DURATION_SEC,           // your existing var
  getSize:        () => ({ width: 1080, height: 1920 }),
  getMasterVideoUrl: () => MASTER_VIDEO_URL ?? null, // your existing var
  getVideoElements: () => Array.from(document.querySelectorAll("video")),
  waitForReady: async () => {
    // Whatever your scene-mount lifecycle already exposes. Example:
    if ((window as any).__reelchainScenesReady instanceof Promise) {
      await (window as any).__reelchainScenesReady;
    }
  },
});
```

The hook is dormant unless `?exportMode=worker` is in the URL, so this is
safe to ship into your normal preview HTML — it does nothing for end users.

### 2. Tag pane videos with their scene start time

The hook seeks every `<video>` per frame. For scene-local videos (pane clips
that start partway through the reel), the hook reads `data-reelchain-scene-start`:

```tsx
<video
  src={pane.assetUrl}
  data-reelchain-scene-start={scene.startSec}
  // ...
/>
```

Master videos (or videos that should play in lockstep with the reel timeline)
need no attribute — they're seeked to `t` directly.

### 3. Add a feature flag in the UI

In your `AssembleStep` export button:

```ts
import { exportReelViaWorker } from "@/lib/exportViaWorker";
import { exportReelDeterministic } from "@/lib/deterministicExport";

const useWorker =
  new URLSearchParams(location.search).get("exporter") === "worker" ||
  localStorage.getItem("reelchain.exporter") === "worker";

if (useWorker) {
  const result = await exportReelViaWorker({
    workerBaseUrl: import.meta.env.VITE_EXPORT_WORKER_URL, // "http://worker.local:8080"
    reelId: piece.id,
    durationSec: piece.assembledReel.durationSec,
    stageHtml: piece.assembledReel.html,
    masterVideoUrl: piece.assembledReel.masterUrl,
    onProgress: setProgress,
    onStatus: setStatus,
  });
  downloadBlob(result.blob, `reel-${piece.id}.mp4`);
} else {
  // existing path
  const result = await exportReelDeterministic({ /* ... */ });
}
```

### 4. Deploy the worker (Docker)

```bash
# In apps/export-worker/
npm install
npm run build

# Build the Docker image
docker build -t reelchain-export-worker:0.31 .

# Run it (assumes Redis is already reachable from this host)
docker run -d \
  --name reelchain-export-worker \
  --restart unless-stopped \
  -p 8080:8080 \
  -e REDIS_URL=redis://host.docker.internal:6379 \
  -e PUBLIC_ORIGIN=http://localhost:8080 \
  -e CHROME_CHANNEL=chrome \
  -e CONCURRENCY=1 \
  -v $PWD/exports:/data/exports \
  --shm-size=1g \
  reelchain-export-worker:0.31
```

Notes:

- `--shm-size=1g` is critical. Docker's default 64 MB `/dev/shm` will crash
  Chrome on viewports > 1080.
- `CHROME_CHANNEL=chrome` uses the Chrome build with H.264/AAC codecs.
  Bundled Chromium **cannot** decode H.264, so your master video would
  render as a black rectangle.
- The Microsoft Playwright Docker image (~1.5 GB) already has Chrome installed.

### 5. Point the web app at the worker

In `apps/web/.env.local`:

```
VITE_EXPORT_WORKER_URL=http://worker.local:8080
```

Use whatever hostname your worker is reachable at. The browser must be able
to reach the worker — same-LAN setups need either a real hostname or CORS
allowing your app origin.

---

## API

### `POST /jobs`

Enqueue an export.

```json
{
  "reelId": "piece_abc123",
  "durationSec": 40.0,
  "stageHtml": "<!doctype html><html>...full baked reel HTML...",
  "masterVideoUrl": "https://r2.example.com/masters/abc.mp4",
  "fps": 30,
  "width": 1080,
  "height": 1920,
  "crf": 20
}
```

Response: `{ "jobId": "12" }`.

### `GET /jobs/:id`

```json
{
  "id": "12",
  "state": "active",
  "progress": 47,
  "returnvalue": null,
  "failedReason": null,
  "finishedOn": null
}
```

States: `waiting | active | completed | failed | delayed | paused`.

### `GET /jobs/:id/output`

Streams the final MP4 once the job is `completed`. 410 Gone if the file has
been pruned.

### `GET /jobs/:id/logs`

Per-job log lines emitted by the worker (frame progress, ffmpeg output,
page console warnings). Useful when debugging parity bugs.

### `GET /healthz`

`{ "ok": true }`.

---

## Parity validation workflow

The point of building this is the rewrite-free promise. Validate it:

1. Pick a reel that exercises one of your 18 v0.29 animated card types.
2. Export with **the old path** (`?exporter=` unset). Save as `old.mp4`.
3. Export with **the worker** (`?exporter=worker`). Save as `new.mp4`.
4. Visually diff:
   ```bash
   ffmpeg -i new.mp4 -i old.mp4 \
     -filter_complex "blend=all_mode=difference,format=yuv420p" \
     diff.mp4
   ```
   The difference should be mostly black. Bright pixels = parity bugs to chase.
5. Also dump frame 0/halfway/last from both as PNG and look at them in
   Preview/an image diff tool.
6. When the worker matches preview better than the old path does, you're
   done. Flip the default flag.

Once parity is confirmed across all card types, you can delete:

- `apps/web/src/lib/cssAnimationCanvasFallback.ts` (3,445 lines)
- The taint-streak / global-taint-mode logic in `deterministicExport.ts`
- The html-to-image clone-walk hardening (Fix E/F/G plumbing)
- The canvas-side caption + emphasis fallback renderers

---

## Gotchas / known limits (v0.31.0 starter)

- **No remote cancellation yet.** Closing the browser tab stops polling but
  the worker continues to completion (then the result is just unclaimed).
  Add a `DELETE /jobs/:id` route + signal Playwright when you need it.
- **No auth.** Internal-network only. Add a shared-secret header check
  before exposing publicly.
- **Single worker → single concurrent export by default.** Raise
  `CONCURRENCY` after you've measured RAM. Each Chrome instance is
  ~600–900 MB.
- **Master audio is fetched by the worker** via ffmpeg, not by the browser.
  The URL must be reachable from the worker's network (R2 signed URL, public
  CDN). `blob:` URLs from the client won't work — extract the real URL.
- **rAF-driven JS animations** (if any) won't freeze on `setTime`. The hook
  passes `t` to your optional `onSetTime` callback — use it to drive any
  custom JS animations. Pure CSS/WAAPI animations are handled automatically.
- **Web Animations API on shadow roots:** `getAnimations({ subtree: true })`
  covers light DOM. If you use shadow roots, call the hook with
  `getAnimationRoot` set to the shadow's owner document or walk manually.

---

## File map

```
apps/export-worker/
├── Dockerfile               # Microsoft Playwright base + ffmpeg
├── package.json             # bullmq, fastify, playwright, ioredis
├── tsconfig.json
├── README.md                # this file
└── src/
    ├── config.ts            # env config (PORT, REDIS_URL, ...)
    ├── types.ts             # ExportJob, ExportResult
    ├── index.ts             # HTTP server + stage-html static serving
    ├── queue.ts             # BullMQ queue + worker
    ├── exportReel.ts        # core: Playwright loop + page hook drive
    └── mux.ts               # ffmpeg wrapper

apps/web/src/lib/
├── exportWorkerHook.ts      # page-side hook (installs window.__reelchainExportWorker)
└── exportViaWorker.ts       # client dispatcher (POST + poll + download)
```

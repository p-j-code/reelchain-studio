// apps/export-worker/src/exportReel/pageGlobals.d.ts
//
// Ambient declarations for the page-side surface installed by
// pageHook.js + addInitScript injections in exportReel/index.ts.
// Every property here is set by the worker (via Playwright's
// addInitScript) OR by the page hook itself, then consumed inside
// page.evaluate bodies that run in the browser context.
//
// Keep this file in sync with pageHook.js. If you add a window.*
// property to the hook, add it here. The .d.ts is type-only — it
// does not produce runtime code.
//
// v0.38-phaseC1 — moved into exportReel/ alongside pageHook.js and
// the orchestrator. PageTimingSnapshot now lives in ./timing.js (it
// was previously re-exported from the monolithic exportReel.ts).

import type { PageTimingSnapshot } from "./timing.js";

declare global {
  interface Window {
    // Installed by pageHook.js. The worker drives the export through
    // this API: ready() awaits fonts/images/videos, setTime(t) seeks
    // master + freezes animations + seeks panes for frame t.
    __reelchainExportWorker: {
      ready: () => Promise<void>;
      setTime: (t: number) => Promise<void>;
      getDuration: () => Promise<number>;
      getMasterVideoUrl: () => Promise<string | null>;
      getSize: () => Promise<{ width: number; height: number }>;
    };

    // Set by pageHook.js at install time. Read by the canonical
    // player script to bail out of normal playback.
    __reelchainExportMode?: "worker" | "preview";

    // Injected by exportReel/index.ts via addInitScript BEFORE
    // pageHook.js runs, so the hook's findSceneStartForNode can
    // resolve scene-relative animation timing.
    __reelchainExportSceneMeta?: Array<{
      index: number;
      startSec: number;
      endSec: number;
    }>;

    // v0.36-phase-B7 — page-side timing accumulator. Initialised by
    // pageHook.js, accumulated inside setTime, read ONCE by the
    // worker after the frame loop via page.evaluate.
    __reelchainExportTimingSnapshot?: PageTimingSnapshot;

    // v0.36-phase-B7 — flag the worker sets to gate timing reads
    // inside the hook. When false/undefined, every timing branch in
    // setTime is a no-op.
    __reelchainExportTimingEnabled?: boolean;

    // v0.36-phase-B10.4 — scene-activation entrypoint exposed by
    // player script v5+. The worker's Phase 1 calls this every frame
    // when the B10 fast path is engaged. When undefined (v4 player),
    // the worker falls back to dispatching a synthetic timeupdate
    // event on the master <img>.
    __reelchainPlayerSetActiveScene?: (t: number) => void;

    // v0.36-phase-B10 — pre-extracted master frame URL list and fps.
    // Injected by exportReel/index.ts via addInitScript when
    // pre-extract succeeds. Read by pageHook.js's setTime to drive
    // the <img>.src swap fast path. Absent → legacy <video>.currentTime
    // path.
    MASTER_FRAME_URLS?: string[];
    MASTER_FRAME_FPS?: number;
  }
}

export {};

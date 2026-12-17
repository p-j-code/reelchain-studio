// apps/export-worker/src/exportReel.ts
//
// v0.38-phaseC1 — re-export shim. The exportReel implementation was
// decomposed into focused modules under exportReel/ in this phase;
// every consumer that imported from "./exportReel.js" (queue.ts, the
// smoke tests reading worker source as text, the dist/exportReel.js
// resolution path) sees the same public surface through this shim.
//
// Adding a new public type/class? Add it to exportReel/index.ts's
// exports, then re-export it here. Adding internal helpers? They stay
// in their concern module; do NOT add them to this shim.

export {
  exportReel,
  ExportAbortedError,
  type ExportContext,
  type PageTimingSnapshot,
} from "./exportReel/index.js";

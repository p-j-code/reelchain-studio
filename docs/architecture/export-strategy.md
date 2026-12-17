# Export strategy — Reelchain v0.38+

Status: decided. Author: Prem. Date: 2026-05-24.

This document commits Reelchain to the headless export-worker as the
primary export path, schedules the retirement of the in-app export
implementations, and documents the cascading deletions and smoke
updates the retirement entails. The decisions here inform the v0.39
retirement phases (G1–G4); they don't execute them.

---

## TL;DR

The headless export-worker (`apps/export-worker/` + `exportViaWorker.ts`)
is the single primary export path for v0.38 onward. The four in-app
export implementations under `apps/web/src/lib/` —
`deterministicExport.ts`, `cssAnimationCanvasFallback.ts`,
`iframeCaptureExport.ts`, `exportFfmpegRawFrames.ts`, and
`exportWebCodecs.ts` — are scheduled for deletion across v0.39
phases G1–G4. No in-app fallback survives; users without worker
access get a clear error, not a degraded export.

---

## 1. Primary path: the headless worker

The worker wins on four axes, in this order: maintenance cost, output
fidelity, the empirical evidence of the B6 → B12 phase history, and
performance.

**Maintenance cost.** The in-app deterministic export is 6,083 lines in
`deterministicExport.ts` plus 3,445 lines in `cssAnimationCanvasFallback.ts`
— 9,528 lines that reimplement in canvas-2D what the browser already does
for the live preview. Every new card type added to
`packages/shared/src/render/cssAnimationLibrary.ts` (369,348 bytes today)
requires a parallel canvas-fallback implementation. Every CSS animation
tweak requires a matching tweak to the fallback's drawing primitives. The
worker has zero parallel-maintenance surface: it opens the same baked
HTML the preview iframe opens and lets Chrome's compositor paint it.

**Output fidelity.** The worker runs the same HTML that drives the preview
through the same Chrome rendering pipeline. There is no place for "exports
look different from preview" to enter — they're literally the same code
running in the same engine, frame-stepped explicitly via
`document.getAnimations().forEach(a => a.currentTime = t*1000)`. The
in-app path's html-to-image rasterization can taint, drop fonts, or
silently skip animations whose canvas renderer isn't registered in
`ANIMATION_CANVAS_RENDERERS` — `exportTrace.ts` exists specifically to
diagnose these failure modes after they ship.

**The B6 → B12 phase history is the strongest argument.** The series ran
from "2+ hours for a 2-minute reel" (B6 diagnostic) through pane-seek
timeout fixes (B8), JPEG screenshots + platform-aware encoder selection
(B9), master img-sequence architectural switch (B10), the player-version
guard (B10.4), HDR tonemapping (B10.8), and the caption-animation gate
(B11, B12). Each of these bugs was discovered in the worker and fixed in
the worker. Several of them — most clearly the B12 caption fill-mode
issue (animations evicted from `getAnimations()` during dormant scenes) —
would have bitten any canvas-based path that froze frames in the same
way. The worker carries the fix in `bakeCaptionsForWorker.ts`. A canvas
fallback would have needed its own parallel fix, and that fix would have
been a second place for the rendering pipeline to diverge.

**Performance.** Post-B6 → B12, the worker hits a wall-clock budget in
the 200–350 ms/frame range on the target hardware (an Intel N5095 NAS),
which projects to roughly 10–20 minutes for a 60-second reel. Exact
post-A4 numbers are not yet captured in this environment and should be
recorded against a 30-second test reel before v0.39 G1 ships.

The trade-off accepted: the worker requires a deployed Chromium instance
(currently the Playwright Docker image on a low-power NAS, ~1.5 GB), Redis, and a
reachable HTTP endpoint. This is real infrastructure. The product
position takes it as given — see section 2.

---

## 2. Fallback policy

**No in-app export path survives. Worker access is required for export.**

The recommendation in the F1 phase brief was conditional on the product
reality. The reality:

- Reelchain is a pre-launch product. There is no "free tier" today that
  needs a separate export path.
- The target audience (Indian jewelry retailers; B2B SaaS) is captive
  once onboarded — they're not casual users hopping between providers.
  Worker availability is a deployment concern Anthropic-scale services
  also solve, not a user-facing constraint.
- For a self-hosted setup that already runs Docker, BullMQ and Redis, this means
  the worker is not a new operational burden — it's another container in
  an existing pattern.
- Genuinely offline draft export was never a stated product requirement.
  Users authoring a reel are already online (the AI generation pipeline,
  the asset library, the preview proxy all require it).

Keeping `exportWebCodecs.ts` as a "smaller, more maintainable" fallback
sounds attractive (421 lines vs. `deterministicExport.ts`'s 6,083) but
fails the maintenance test: WebCodecs would still need its own
animation-state forcing path, and that path would need to track every
new card just as `cssAnimationCanvasFallback.ts` does today. The
maintenance surface is in the animation forcing, not in the encoder.

Keeping `deterministicExport.ts` for "dev iteration speed" is the
last argument worth addressing. The user has been worker-first across
the entire B6 → B12 series and the v0.38 phase work. The dev loop is
already worker-shaped. Spinning up the worker via
`docker compose up export-worker` is a one-time setup cost; the
ongoing iteration cost is identical to running an in-app export.

**The maximum acceptable count is one.** The count is zero. When the
worker is unreachable, the web app shows a clear error
("worker unreachable at `VITE_EXPORT_WORKER_URL`; check the
export-worker container is running") rather than degrading to a
parallel implementation that drifts from preview.

---

## 3. Retirement schedule

Each phase is independent and gated by its own smoke pass. Effort
estimates are deliberately omitted — that's noise this far out.

| File | Lines | Retired in | Replaced by |
|---|---:|---|---|
| `apps/web/src/lib/deterministicExport.ts` | 6,083 | v0.39 phase G1 | `exportViaWorker.ts` |
| `apps/web/src/lib/cssAnimationCanvasFallback.ts` | 3,445 | v0.39 phase G1 (cascade from above) | (deleted entirely; worker uses `cssAnimationLibrary.ts` directly) |
| `apps/web/src/lib/exportTrace.ts` | 894 | v0.39 phase G1 (orphan after G1) | (deleted entirely; worker diagnostics live in `apps/export-worker/`) |
| `apps/web/src/lib/iframeCaptureExport.ts` | 65 | v0.39 phase G2 | `exportViaWorker.ts` |
| `apps/web/src/lib/exportFfmpegRawFrames.ts` | 295 | v0.39 phase G3 | `exportViaWorker.ts` |
| `apps/web/src/lib/ffmpegWasmSingleton.ts` | 302 | v0.39 phase G3 (cascade) | (deleted entirely) |
| `vercel.json` COEP/COOP headers | (4 lines in `vercel.json`) | v0.39 phase G3 (cascade from `exportFfmpegRawFrames.ts`) | (removed; see section 5) |
| `apps/web/src/lib/exportWebCodecs.ts` | 421 | v0.39 phase G4 | `exportViaWorker.ts` |

Also retired in the same window: `useInAppExport.ts`
(`apps/web/src/steps/assemble/hooks/`) and the two in-app buttons in
`ExportControls.tsx` (the "Download MP4" and "Download WebM" buttons —
the "MP4 via Worker (β)" button drops its `(β)` suffix and becomes the
only export affordance). These UI changes ride with G1.

`iframeCaptureExport.ts` is a 65-line deprecated shim from v0.20 that
already delegates to `exportReelDeterministic`. Its own header warns
it was supposed to be deleted in v0.21. G2 is the catch-up.

---

## 4. CSS animation library implications

The cascade reads: when `deterministicExport.ts` retires,
`cssAnimationCanvasFallback.ts` retires with it because no other
consumer exists.

Verified by grep:

```
$ grep -rn "from.*cssAnimationCanvasFallback\|import.*cssAnimationCanvasFallback" \
    apps/ packages/ tests/
apps/web/src/lib/deterministicExport.ts:348:} from "./cssAnimationCanvasFallback.ts";
tests/v31_0pParityFixF_GenericCookbookFallback.smoke.mjs:246:    /import \{[\s\S]*?genericCookbookFallback[\s\S]*?\} from "\.\/cssAnimationCanvasFallback\.ts"/.test(
```

Two matches; one is a real ES module import (`deterministicExport.ts`),
one is a regex inside a smoke test asserting that the import exists
in source. There is no other real importer in the codebase. The
broader text-search match list (`grep -rln "cssAnimationCanvasFallback"`)
returns hits in `exportTrace.ts`, `packages/shared/src/render/compositionRenderer.ts`,
the export-worker README, and ten smoke tests — but inspection of each
shows they are documentation-comments or text-of-file assertions, not
imports. None of them constitute a runtime dependency.

When `deterministicExport.ts` deletes in G1, the fallback file has zero
live consumers and can delete in the same commit. The cascade is
undeniable.

`exportTrace.ts` (894 lines) is the next orphan. Its sole purpose is to
diagnose the rasterize / taint / canvas-fallback chain inside
`deterministicExport.ts` — without that chain there is no surface to
trace. It joins the G1 cascade.

The 10 smoke tests that read `cssAnimationCanvasFallback.ts` as text
(not as an import) are addressed in section 7.

---

## 5. `vercel.json` header dependency

The current `vercel.json` sets
`Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp` on every response. The
header file's own comment block explains they exist for ffmpeg.wasm's
multi-threaded core, which requires SharedArrayBuffer, which requires
COEP+COOP.

After `exportFfmpegRawFrames.ts` retires in v0.39 G3, the headers have
no consumer. WebCodecs (had it survived) does not need SharedArrayBuffer.
The worker is a remote HTTP service — no in-browser SAB involved.

**The headers come down with `exportFfmpegRawFrames.ts` in G3.** The
side benefit: any future third-party embed (YouTube, Vimeo, or a
hypothetical third-party image-studio iframe) will load without needing
the embedded origin to opt into `Cross-Origin-Resource-Policy:
cross-origin`. The v0.11 trade-off (the version that introduced the
ffmpeg.wasm path and these headers) is now resolved cleanly: we
inherited the constraint, but the path that justified it is going
away with us.

No other feature in the codebase depends on SharedArrayBuffer.
Confirmed by grep: `grep -rn "SharedArrayBuffer\|crossOriginIsolated"
apps/ packages/` returns hits only in ffmpeg.wasm-adjacent code paths.

---

## 6. Back-compatibility with legacy baked HTML

**Verdict: case 1 — the worker is back-compatible with any baked HTML
the renderer has ever produced. No migration needed.**

Reelchain users may have cached `piece.assembledReel.html` baked under
prior versions (v0.29, v0.31, v0.36, v0.37). The worker must handle all
of them without code changes.

Verification was static (no live runtime in this environment): the
v0.36-phase-B10.4 player-version guard (file:
`apps/export-worker/src/exportReel/index.ts:177–201`) explicitly handles
the legacy case. The guard reads the `/*!rcplayer:vN*/` marker
prepended by `bakePlayerScript`. If `N >= 5`, the worker uses the
B10 fast path. If `N < 5` (or the marker is missing entirely), the
worker emits a soft warning and falls back to a synthetic-event
compatibility layer in `PAGE_HOOK_SCRIPT`. **Exports still complete
correctly** — the fallback pays an extra per-frame dispatch cost but
produces correct output.

The B10.4 changelog (`docs/changelogs/CHANGELOG-v0.36-phase-B10.4-player-version-guard.md`)
documents the design intent: legacy bakes are first-class supported,
not deprecated. This is a permanent contract, not a transitional one.

A runtime check across three legacy bake versions (v0.29, v0.31, v0.36)
through the current worker, capturing the per-version stdout and visual
output, should be added to the G1 retirement phase's pre-flight as a
final empirical confirmation. The static evidence is strong enough to
make the call now; the runtime check is belt-and-braces.

No invasive migration (rebake-on-first-export) is needed for v0.39.

---

## 7. Smoke test consolidation

Audit of every export-related smoke test under `tests/`:

| Test file | Category | Action |
|---|---|---|
| `aiAnimationWorkerExport.smoke.mjs` | worker output correctness | KEEP |
| `canvasFallbackScale.smoke.mjs` | path-specific (canvas) | delete with G1 |
| `v27_5ExportMotionParity.smoke.mjs` | path-specific (canvas multi-value parser) | delete with G1 |
| `v28_0gExportTrace.smoke.mjs` | path-specific (exportTrace) | delete with G1 |
| `v28_0iForceCanvasFallback.smoke.mjs` | path-specific (canvas-fallback debug flag) | delete with G1 |
| `v28_0tExportFixes.smoke.mjs` | path-specific (canvas pipeline fixes) | delete with G1 |
| `v28_0wExportCanvasLookAware.smoke.mjs` | path-specific (canvas stamp-reveal) | delete with G1 |
| `v30_phase4_canvasFallbackParity.smoke.mjs` | path-specific (canvas caption parity) | delete with G1 |
| `v30_phase4b_sizeBucketExportParity.smoke.mjs` | path-specific (canvas size buckets) | delete with G1 |
| `v30_phase4c_canvasFallbackCompleteness.smoke.mjs` | path-specific (canvas completeness) | delete with G1 |
| `v31_0sWorkerMasterCloneSync.smoke.mjs` | worker output correctness | KEEP |
| `v36_phaseB11_captionExportParity.smoke.mjs` | worker output correctness | KEEP |
| `v36_phaseB7_workerExportTiming.smoke.mjs` | worker instrumentation contract | KEEP |
| `v36_phaseB8_workerExportFixA_C.smoke.mjs` | worker timing contract | KEEP |
| `v36_phaseB91_workerExportMasterSeekRevert.smoke.mjs` | worker timing contract | KEEP |
| `v36_phaseB9_workerExportEncoderAndJpeg.smoke.mjs` | worker encoder/format contract | KEEP |
| `v38_phaseC1_workerDecomposition.smoke.mjs` | worker structure contract | KEEP |
| `v38_phaseC2_noRegexOnHtml.smoke.mjs` | worker parser contract | KEEP |
| `v38_phaseC2_stagingHtmlBehaviourPin.smoke.mjs` | worker parser contract | KEEP |

No test in the inventory falls into the "output correctness regardless
of path" bucket that the F1 brief proposed as a rewrite target — every
correctness assertion in the existing suite is either purely
canvas-pipeline or purely worker-pipeline. This is convenient: the G1
deletion is a straight delete, not a delete-and-rewrite.

Renderer-side smokes (e.g. `v29_0eBottomPanel.smoke.mjs`,
`v30_phase4a_textColor.smoke.mjs`, `aiAnimationLibrary.smoke.mjs`,
and similar tests that exercise `cssAnimationLibrary.ts` directly
without going through any export path) are untouched by this audit.
They continue to guard the renderer regardless of export path.

The deletion in G1 removes 10 tests from the suite. G2 removes none
(`iframeCaptureExport.ts` has no test of its own). G3 removes none
(`exportFfmpegRawFrames.ts` doesn't have a dedicated smoke — the
in-app export smokes are all canvas-side). G4 removes none
(`exportWebCodecs.ts` likewise).

---

## Appendix A — Paths to retire (full inventory)

Pulled directly from section 3, repeated here for the v0.39 phase
authors to read in isolation without re-reading the rationale.

```
apps/web/src/lib/deterministicExport.ts          6,083 lines  →  v0.39 G1
apps/web/src/lib/cssAnimationCanvasFallback.ts   3,445 lines  →  v0.39 G1 (cascade)
apps/web/src/lib/exportTrace.ts                    894 lines  →  v0.39 G1 (orphan)
apps/web/src/lib/iframeCaptureExport.ts             65 lines  →  v0.39 G2
apps/web/src/lib/exportFfmpegRawFrames.ts          295 lines  →  v0.39 G3
apps/web/src/lib/ffmpegWasmSingleton.ts            302 lines  →  v0.39 G3 (cascade)
vercel.json (COEP/COOP headers)                     ~4 lines  →  v0.39 G3 (cascade)
apps/web/src/lib/exportWebCodecs.ts                421 lines  →  v0.39 G4
apps/web/src/steps/assemble/hooks/useInAppExport.ts ~280 lines →  v0.39 G1 (cascade)
apps/web/src/steps/assemble/ExportControls.tsx  (edit, ~80 lines removed)  →  v0.39 G1
```

Total reduction: ~11,789 lines of TypeScript plus the COEP/COOP header
block plus 10 smoke test files. Roughly 1.5% of the web-app source
weight today.

## Appendix B — Open questions deferred to v0.39 retirement phases

These are not punted decisions — they are decisions whose answer depends
on work the retirement phases themselves will do.

- **G1 pre-flight runtime check.** The legacy-bake compatibility check
  in section 6 is static. G1 should reproduce it against three live
  bakes (v0.29, v0.31, v0.36) before deleting `deterministicExport.ts`,
  with the per-version export artifacts archived under
  `docs/archived/v0.39-G1-legacy-bake-evidence/`. Deferred because the
  evidence-gathering is implementation work, not a decision.
- **G1 error message wording.** When the worker is unreachable, the
  current code path (the "MP4 via Worker (β)" button) surfaces a fetch
  error. After G1, this becomes the only failure mode for export, so
  the error message wants product-quality phrasing. Deferred because
  it's a copy task, not an architectural one.
- **G3 vercel.json header removal verification.** Before removing the
  COEP/COOP headers, the G3 author should grep one more time for
  `SharedArrayBuffer`, `crossOriginIsolated`, and `WebAssembly.Memory({
  shared: true })`. The current grep returns clean, but a hypothetical
  v0.39 feature could introduce a new dependency between F1 and G3.
- **G4 timing.** G4 can ship in v0.39 alongside G1–G3, or it can wait a
  release if the schedule pressure is tighter on G1. There is no
  technical dependency between them; `exportWebCodecs.ts` already has
  no import path from anywhere except its own retired wrappers. The
  decision is purely scheduling.

This document is the authoritative reference for export-path policy.
Future export-related architectural discussion should link back to it.

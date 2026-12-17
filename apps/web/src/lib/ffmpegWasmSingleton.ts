// apps/web/src/lib/ffmpegWasmSingleton.ts
//
// v0.37.0b — Phase 2. Extracted from normalizeMasterClient.ts so the
// new previewProxyClient.ts can share the same ffmpeg.wasm core
// instance and avoid double-loading the ~25 MB wasm core. Both
// runners now import { loadFFmpeg, type FFmpegHandle } from here.
//
// v0.37.0c — Phase 3. Extended to support user-initiated cancellation
// of the active normalize / preview-proxy run. See Area B of
// SPEC-v0.37.0c-phase-3-progress-and-cancel.md. Five new methods on
// the handle:
//
//   setProgressHandler / setLogHandler
//     Single-owner handler transfer. Calling setProgressHandler(h)
//     atomically off()s the previous handler before on()ing the new
//     one — no stacking, no leaked listeners. Pass null to detach.
//     The previous pattern of paired on()/off() calls in runners
//     still works (the interface keeps the raw on/off overloads) but
//     is more error-prone for the progress-per-exec case Phase 3
//     introduces.
//
//   terminate
//     Synchronously drops module-scope refs (so a concurrent
//     loadFFmpeg() races onto a clean state, not the dying
//     instance), wakes any whenDisposed() watchers, then calls the
//     underlying FFmpeg.terminate(). The wrapper is async-typed so
//     callers can `await` it even though @ffmpeg/ffmpeg 0.12.x's
//     terminate is sync void; the await leaves room for future
//     cleanup steps without a signature change.
//
//   isDisposed / whenDisposed
//     The runner-side cancel-detection API. Runners poll
//     isDisposed() between exec() boundaries and also race exec()
//     against whenDisposed() so a hung Promise doesn't keep the
//     cancel from being observed. whenDisposed() never rejects;
//     callers don't need a catch.
//
// The critical post-terminate behaviour is in loadFFmpeg: it must
// reset the `disposed` flag at the top of its allocation path,
// otherwise a freshly-loaded instance after a prior terminate would
// immediately report isDisposed() === true. This is the easy-to-miss
// bit the spec calls out (B.4) and the smoke explicitly covers.
//
// Deliberate non-divergence: apps/web/src/lib/mp4Transcode.ts keeps
// its own private singleton (Phase 1 chose duplication; see the
// comment block at the top of mp4Transcode.ts). Phase 2 holds that
// line — migrating mp4Transcode.ts is out of scope and would expand
// blast radius without solving a called-out problem. Phase 3 also
// holds it: cancel applies only to the master/proxy runners that
// consume this shared singleton; the private singletons in
// mp4Transcode.ts / extractAudio.ts / exportFfmpegRawFrames.ts are
// intentionally NOT touched by cancelMasterInflight.
//
// The browser's HTTP cache absorbs the 25 MB wasm-core fetch across
// the duplicated singletons because both files request the SAME
// unpkg URL (`https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd`). If
// either callsite ever drifts off that URL, the second-load
// cache-hit benefit is lost.
//
// Module-level singleton state is private to this file. Callers
// only touch loadFFmpeg() and the FFmpegHandle interface.
//
// This file is for the LOADER ONLY. Higher-level helpers
// (probeMaster, etc.) deliberately do NOT live here — see the
// JSDoc on probeMaster in normalizeMasterClient.ts for rationale.

// v0.37.0c — Public handler types. Exposed alongside FFmpegHandle so
// runners can declare their callback shapes against the same names
// the singleton uses, keeping setProgressHandler / setLogHandler's
// argument types unambiguous.
export type ProgressHandler = (p: { progress: number }) => void;
export type LogHandler = (p: { message: string }) => void;

export interface FFmpegHandle {
  on(event: "progress", cb: ProgressHandler): void;
  off(event: "progress", cb: ProgressHandler): void;
  on(event: "log", cb: LogHandler): void;
  off(event: "log", cb: LogHandler): void;
  writeFile(name: string, data: Uint8Array): Promise<void>;
  readFile(name: string): Promise<Uint8Array | string>;
  deleteFile(name: string): Promise<void>;
  exec(args: string[]): Promise<number>;
  ffprobe?(args: string[]): Promise<number>;

  // ── v0.37.0c — Phase 3 cancel surface. See file header. ─────────
  /**
   * Install (or replace, or detach) the progress event handler.
   * Single-owner — the previous handler, if any, is off()ed before
   * the new one is on()ed. Pass null to detach without installing a
   * replacement. Used by the normalize runner to swap handlers
   * between the per-exec phases (probe → tonemap/transcode) without
   * leaking listeners across phase boundaries.
   */
  setProgressHandler(handler: ProgressHandler | null): void;
  /** Same single-owner semantics as setProgressHandler, for "log". */
  setLogHandler(handler: LogHandler | null): void;
  /**
   * Drop module-scope refs synchronously, wake whenDisposed()
   * watchers, then tear down the underlying FFmpeg. Idempotent —
   * second call is a no-op. The async return type is for future
   * cleanup hooks; the current body does NOT await the underlying
   * terminate() (0.12.x's is sync void).
   */
  terminate(): Promise<void>;
  /**
   * True ⇔ terminate() has been called and the next loadFFmpeg()
   * will allocate a fresh instance. Reset to false at the top of
   * loadFFmpeg's allocation path. Runners poll between exec()
   * boundaries to bail early without consuming a hung Promise.
   */
  isDisposed(): boolean;
  /**
   * Promise that resolves when this handle is disposed (terminated).
   * Resolves immediately if already disposed. Never rejects — runners
   * race against it via Promise.race without needing a catch. See
   * normalizeMasterClient.ts's exec-race pattern for the canonical
   * use site.
   */
  whenDisposed(): Promise<void>;
}

// ──────────────────────────────────────────────────────────────────
// Module-private singleton state.
//
// `ffmpegInstance` holds the raw @ffmpeg/ffmpeg FFmpeg object; we
// need it inside terminate() to call the underlying .terminate().
// `ffmpegHandle` is the wrapped adapter returned to callers — kept
// separate so we don't re-allocate the adapter on every cache-hit
// loadFFmpeg() call. Both are nulled on disposal; both are set
// together at the end of the load body.
//
// `disposed` is the source of truth for whether the current load is
// alive. It is CRITICAL that loadFFmpeg() reset this to false at the
// top of its allocation path — see B.4 in the spec.
//
// `disposeWatchers` holds the one-shot resolve fns from outstanding
// whenDisposed() Promises. Cleared on terminate(); each watcher is
// invoked in a try/catch so a misbehaving watcher can't block the
// others or the underlying .terminate().
// ──────────────────────────────────────────────────────────────────
let ffmpegInstance: unknown | null = null;
let ffmpegHandle: FFmpegHandle | null = null;
let ffmpegLoadPromise: Promise<FFmpegHandle> | null = null;
let currentProgressHandler: ProgressHandler | null = null;
let currentLogHandler: LogHandler | null = null;
let disposed = false;
let disposeWatchers: Array<() => void> = [];

async function terminate(): Promise<void> {
  if (disposed) return;
  disposed = true;
  const inst = ffmpegInstance;
  // Synchronously drop refs BEFORE touching the underlying FFmpeg so
  // a concurrent loadFFmpeg() doesn't race onto the dying instance.
  ffmpegInstance = null;
  ffmpegHandle = null;
  ffmpegLoadPromise = null;
  currentProgressHandler = null;
  currentLogHandler = null;
  // Wake any runners racing against this disposal. Each watcher
  // resolves a whenDisposed() Promise; they're all wrapped in
  // try/catch so one throw doesn't block the rest.
  const watchers = disposeWatchers;
  disposeWatchers = [];
  for (const w of watchers) {
    try {
      w();
    } catch {
      /* a watcher's throw doesn't block the others or terminate */
    }
  }
  if (inst) {
    try {
      (inst as { terminate: () => void }).terminate();
    } catch (err) {
      // 0.12.x's terminate is typically sync void but defensive: a
      // throw here doesn't roll back our state — the singleton is
      // already gone from this module's POV.
      // eslint-disable-next-line no-console
      console.warn("[reelchain/ffmpeg] terminate() threw:", err);
    }
  }
}

function whenDisposed(): Promise<void> {
  if (disposed) return Promise.resolve();
  return new Promise<void>((resolve) => {
    disposeWatchers.push(resolve);
  });
}

/**
 * Build the public adapter for a freshly-loaded raw FFmpeg. The
 * adapter forwards on/off/writeFile/readFile/deleteFile/exec/ffprobe
 * directly to the raw, and implements the v0.37.0c methods against
 * module-scope state. One allocation per load (cached as
 * `ffmpegHandle`).
 *
 * The on/off implementation signatures use `any` because the
 * interface declares overloads (one per event) and TypeScript's
 * pattern for implementing overloaded methods in an object literal
 * is a single signature compatible with all overloads. External
 * callers still see the typed overloads via FFmpegHandle.
 */
function makeHandle(raw: unknown): FFmpegHandle {
  type Raw = {
    on(event: "progress", cb: ProgressHandler): void;
    on(event: "log", cb: LogHandler): void;
    off(event: "progress", cb: ProgressHandler): void;
    off(event: "log", cb: LogHandler): void;
    writeFile(name: string, data: Uint8Array): Promise<void>;
    readFile(name: string): Promise<Uint8Array | string>;
    deleteFile(name: string): Promise<void>;
    exec(args: string[]): Promise<number>;
    ffprobe?(args: string[]): Promise<number>;
  };
  const ff = raw as Raw;

  const handle: FFmpegHandle = {
    on(event: any, cb: any): void {
      (ff.on as (e: any, c: any) => void)(event, cb);
    },
    off(event: any, cb: any): void {
      (ff.off as (e: any, c: any) => void)(event, cb);
    },
    writeFile: (name, data) => ff.writeFile(name, data),
    readFile: (name) => ff.readFile(name),
    deleteFile: (name) => ff.deleteFile(name),
    exec: (args) => ff.exec(args),
    ffprobe:
      typeof ff.ffprobe === "function"
        ? (args) => ff.ffprobe!(args)
        : undefined,

    setProgressHandler(handler: ProgressHandler | null): void {
      // Single-owner transfer: off the previous before on the new.
      if (currentProgressHandler) {
        try {
          ff.off("progress", currentProgressHandler);
        } catch {
          /* if off() throws because the handler wasn't installed, ignore */
        }
      }
      currentProgressHandler = handler;
      if (handler) ff.on("progress", handler);
    },
    setLogHandler(handler: LogHandler | null): void {
      if (currentLogHandler) {
        try {
          ff.off("log", currentLogHandler);
        } catch {
          /* see setProgressHandler */
        }
      }
      currentLogHandler = handler;
      if (handler) ff.on("log", handler);
    },
    terminate,
    isDisposed: () => disposed,
    whenDisposed,
  };

  return handle;
}

export async function loadFFmpeg(): Promise<FFmpegHandle> {
  // Cache hit: a previously-loaded handle is alive and not disposed.
  // The `!disposed` guard is belt-and-braces — terminate() nulls
  // ffmpegHandle synchronously alongside flipping disposed, so the
  // two conditions are always in sync — but it makes the contract
  // explicit at the read site.
  if (ffmpegHandle && !disposed) return ffmpegHandle;
  if (!ffmpegLoadPromise) {
    // ── The critical reset (Area B.4). Without this, a freshly-
    // loaded instance after a prior terminate() would still report
    // isDisposed() === true and runners would short-circuit to
    // {kind: "cancelled"} before the first exec().
    disposed = false;
    ffmpegLoadPromise = (async () => {
      const [ffmpegMod, utilMod] = await Promise.all([
        import("@ffmpeg/ffmpeg"),
        import("@ffmpeg/util"),
      ]);
      const FFmpegCtor = ffmpegMod.FFmpeg;
      const toBlobURL = utilMod.toBlobURL;
      const ffmpeg = new FFmpegCtor();
      // SAME core URL as mp4Transcode.ts so the browser's HTTP cache
      // returns the same bytes (cache-hit) for both call sites. If
      // these ever drift, the second-load benefit is lost.
      const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd";
      await ffmpeg.load({
        coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
      });
      ffmpegInstance = ffmpeg;
      const handle = makeHandle(ffmpeg);
      ffmpegHandle = handle;
      return handle;
    })();
  }
  return ffmpegLoadPromise;
}

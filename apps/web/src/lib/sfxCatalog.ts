// apps/web/src/lib/sfxCatalog.ts
//
// v0.38-phase-5 (req #33, part 1) — Curated sound-effects catalog.
//
// Single source of truth for the bundled SFX library at runtime. The
// audio files themselves live in `apps/web/public/sfx/<filename>` and
// are served at the literal path `/sfx/<filename>` in both dev and
// production (Vite serves `public/` at the site root with NO content
// hashing — the literal filename is a stable contract, which is why
// the SFX assets live there rather than under `src/assets/`).
//
// IMPORTANT — no DOM / browser imports.
//   This module is imported by `collectAssetsForWorker.ts` (phase 6),
//   which runs in a Vite build / Node context to gather SFX blobs for
//   the worker export. Keep it pure data + pure helpers so that import
//   never drags a `window` / `document` / `Audio` reference into a
//   non-DOM context. The `new Audio()` playback primitive lives in the
//   scheduler / panel, never here.
//
// The on-disk `apps/web/public/sfx/catalog.json` mirrors SFX_CATALOG
// for any consumer that prefers to fetch the manifest at runtime; this
// TS module is the compile-time source of truth and the two are kept
// in lockstep by hand (the smoke test asserts the TS catalog's shape).

export interface SfxCatalogEntry {
  /** Stable catalog id. Persisted on SoundEffectEvent.sfxId. */
  id: string;
  /** Human label for the picker card. */
  label: string;
  /** File name under `apps/web/public/sfx/`. Served at `/sfx/<filename>`. */
  filename: string;
  /** Nominal effect duration in milliseconds (measured at bundle time). */
  durationMs: number;
}

/**
 * Ordered catalog of bundled effects. The order is the display order
 * in the SFX panel grid. Every entry's `filename` MUST exist in
 * `apps/web/public/sfx/` or playback / export will 404.
 *
 * All ten files are self-synthesized (ffmpeg lavfi tone/noise sources,
 * loudnorm to ≈−14 LUFS, mono 44.1 kHz, 64 kbps MP3) so they carry no
 * third-party licensing — effectively CC0. See the phase-5 report for
 * the exact synthesis parameters per file.
 */
export const SFX_CATALOG: readonly SfxCatalogEntry[] = [
  { id: "whoosh-1", label: "Whoosh", filename: "whoosh-1.mp3", durationMs: 550 },
  { id: "click-1", label: "Click", filename: "click-1.mp3", durationMs: 50 },
  { id: "chime-1", label: "Chime", filename: "chime-1.mp3", durationMs: 850 },
  { id: "impact-1", label: "Impact", filename: "impact-1.mp3", durationMs: 400 },
  { id: "pop-1", label: "Pop", filename: "pop-1.mp3", durationMs: 130 },
  { id: "swipe-1", label: "Swipe", filename: "swipe-1.mp3", durationMs: 300 },
  {
    id: "notification-1",
    label: "Notification",
    filename: "notification-1.mp3",
    durationMs: 560,
  },
  {
    id: "swoosh-1",
    label: "Transition swoosh",
    filename: "swoosh-1.mp3",
    durationMs: 650,
  },
  { id: "success-1", label: "Success", filename: "success-1.mp3", durationMs: 500 },
  { id: "error-1", label: "Error", filename: "error-1.mp3", durationMs: 540 },
] as const;

/** Returns the entry for a given sfxId, or undefined if not found. */
export function sfxCatalogEntry(sfxId: string): SfxCatalogEntry | undefined {
  return SFX_CATALOG.find((e) => e.id === sfxId);
}

/**
 * Full public URL for playback. Works in both dev and production
 * because Vite serves `public/` at the site root with no hashing.
 * Phase 6 collects blobs via `fetch(sfxPublicUrl(entry.filename))`.
 */
export function sfxPublicUrl(filename: string): string {
  const base = import.meta.env?.BASE_URL ?? "/";
  return `${base}sfx/${filename}`;
}

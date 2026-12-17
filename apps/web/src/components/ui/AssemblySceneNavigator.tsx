// v0.28.0q — Assembly scene navigator (jump-to-scene chips).
//
// User asked: "if i want to preview the 8 scene still i have watch all
// 7 starting scenec add a option to jumpt to any scene".
//
// A horizontal strip of scene chips that sits above the preview iframe
// in AssembleStep. Each chip shows the scene index and its start
// timecode. Clicking a chip:
//
//   1. Selects that scene (parent's `selectedSceneId` flips), which
//      drives the AssemblySceneEditor below the preview.
//   2. Seeks the preview's master video to the scene's start time so
//      the user can play from there without scrubbing through every
//      preceding scene first.
//
// The "now playing" highlight (bold border) is computed against the
// live `currentTimeSec` prop — the parent passes the AssembleStep
// `currentTimeStore` value through useSyncExternalStore, so the chip
// row re-renders only when playback time crosses a scene boundary.
// (It would re-render on every rAF tick if we read the store in here;
// confining the subscription to the parent and passing in only the
// already-throttled value keeps this component cheap.)
//
// The "selected" highlight (filled bg) is independent of "now playing"
// because the user might pause at scene 3 while editing scene 8 — both
// states should be visible at once.
//
// No coupling to the assembled-HTML schema or the player script. This
// is a pure presentational component over Scene[] + a couple of
// callbacks. Drop-in for tests / Storybook if we ever add either.

// v0.31.0e — `memo` import to wrap the named export below. The
// navigator was already designed to be re-render-cheap (no store
// reads inside, all props), but every AssembleStep render still
// caused it to re-render because plain function-component callees
// re-render with their parent. The memo bails on shallow-equal
// props, so unrelated AssembleStep updates (caption template
// changes, export progress ticks, etc.) no longer pay the chip-
// strip render cost.
import { memo } from "react";
import { computeFittedSceneTimeline, type Scene } from "@reelchain/shared";

export interface SceneNavigatorEntry {
  /** scene id (stable across re-renders) */
  id: string;
  /** 1-indexed display number */
  index: number;
  /** cumulative seconds at which this scene starts */
  startSec: number;
  /** scene duration in seconds (for the chip's secondary label) */
  durationSec: number;
  /** primary kind tag (compact label) */
  kind?: string;
  /** scene voice (truncated for the title= tooltip) */
  voice?: string;
}

/**
 * v0.28.0q — Compute scene navigator entries from a Scene[].
 * Cumulative-duration math is the only non-trivial bit; everything
 * else is straight passthrough. Exported so AssembleStep can reuse the
 * resulting array for its own seek logic without re-walking the scenes.
 *
 * v0.38-phase-1 (req #32) — `startSec`/`durationSec` are now computed on
 * the REAL master-footage timeline via `computeFittedSceneTimeline`, the
 * same fit the caption track uses. The master `<video>`'s `currentTime`
 * IS the footage timeline, so seeking to a raw PLANNED cumulative start
 * landed the preview on the wrong segment whenever the recorded master
 * length differed from the planned scene total (multiplicative error,
 * grows with scene index). Passing `masterDurationSec` (= fileMeta
 * .durationMs / 1000) anchors the seek targets to where each scene
 * actually begins in the recording. When no master is uploaded (or the
 * recorded length is within `fitScenesToDuration`'s 250ms tolerance of
 * the plan), the fit is a no-op and this is byte-identical to the
 * legacy raw cumulative.
 */
export function buildSceneNavigatorEntries(
  scenes: readonly Scene[],
  masterDurationSec?: number | null,
): SceneNavigatorEntry[] {
  const { startSecs, durationSecs } = computeFittedSceneTimeline(
    scenes,
    masterDurationSec ?? null,
  );
  const out: SceneNavigatorEntry[] = [];
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i];
    out.push({
      id: s.id,
      index: i + 1,
      startSec: startSecs[i] ?? 0,
      durationSec: durationSecs[i] ?? 0,
      kind: s.primary?.kind,
      voice: s.voice,
    });
  }
  return out;
}

/** Format seconds as `m:ss` for the chip's start-time label. */
function fmtTime(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export interface AssemblySceneNavigatorProps {
  entries: SceneNavigatorEntry[];
  /** Scene id currently selected for editing (filled chip). */
  selectedSceneId: string | null;
  /** Live playback time in seconds (drives the "now playing" highlight). */
  currentTimeSec: number;
  onSelect: (entry: SceneNavigatorEntry) => void;
}

export const AssemblySceneNavigator = memo(function AssemblySceneNavigator({
  entries,
  selectedSceneId,
  currentTimeSec,
  onSelect,
}: AssemblySceneNavigatorProps) {
  if (entries.length === 0) return null;

  // Determine which scene the master video is currently inside.
  // The match is "the latest entry whose startSec <= t" — equivalent
  // to the player script's own active-scene detection (bakePlayerScript
  // walks the scenes the same way). When playback hasn't started, t=0
  // → scene 1 highlights, which matches the iframe's initial frame.
  let nowPlayingId: string | null = null;
  for (const e of entries) {
    if (e.startSec <= currentTimeSec + 0.01) {
      nowPlayingId = e.id;
    } else {
      break;
    }
  }

  return (
    <div className="border-2 border-ink/20 bg-bone p-3">
      <div className="flex items-center gap-2 mb-2">
        <span className="font-mono text-[10px] uppercase tracking-widest text-ink/60">
          Jump to scene
        </span>
        <span className="font-editorial italic text-[11px] text-ink/50">
          click to seek the preview here
        </span>
      </div>
      <div
        className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1"
        // Horizontal scroll on overflow keeps long reels (15+ scenes)
        // usable without wrapping. Scrollbar styling intentionally
        // left at browser default — the system theme is loud enough
        // that a custom scrollbar would compete with the chips.
        style={{ scrollbarWidth: "thin" }}
      >
        {entries.map((e) => {
          const isSelected = e.id === selectedSceneId;
          const isNowPlaying = e.id === nowPlayingId;
          return (
            <button
              key={e.id}
              type="button"
              onClick={() => onSelect(e)}
              title={
                e.voice
                  ? `Scene ${e.index} · ${fmtTime(e.startSec)} · ${e.voice.slice(0, 80)}${e.voice.length > 80 ? "…" : ""}`
                  : `Scene ${e.index} · ${fmtTime(e.startSec)}`
              }
              className={[
                "shrink-0 px-2.5 py-1.5 transition-all duration-150 ease-slam font-mono",
                "border-2",
                isSelected
                  ? "bg-ink text-bone border-ink"
                  : "bg-bone text-ink hover:bg-gold-glow border-ink/30",
                // The "now playing" ring is drawn with an inset
                // box-shadow so it stacks correctly on top of the
                // selected/idle background without competing with
                // the border colour.
                isNowPlaying && !isSelected ? "border-gold-deep" : "",
                isNowPlaying ? "shadow-[inset_0_0_0_1px_var(--gold-deep,#c9a23b)]" : "",
              ].join(" ")}
            >
              <span className="block text-[11px] uppercase tracking-wider leading-tight">
                {String(e.index).padStart(2, "0")}
              </span>
              <span className="block text-[9px] opacity-70 leading-tight">
                {fmtTime(e.startSec)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
});

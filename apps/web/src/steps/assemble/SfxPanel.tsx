// apps/web/src/steps/assemble/SfxPanel.tsx
//
// v0.38-phase-5 (req #33, part 1) — Sound-effects panel for the
// assemble editor's "SFX" tab.
//
// Three regions:
//   1. Header — "Sound Effects" + "Clear all" (only when ≥1 attached).
//   2. Catalog grid — 2-col cards (label, waveform glyph, duration);
//      "▶" previews the sound one-shot, "+ Attach" anchors it at the
//      current preview playhead.
//   3. Attached-events row — chips per `piece.sfx`, label + timecode;
//      clicking a chip seeks the preview to startSec − 0.5s ("hear in
//      context"), "×" removes the event.
//
// The current playhead is read LAZILY from `currentTimeStore.get()` at
// click time — the panel never subscribes to it, so per-frame time
// advances don't re-render this component. Seeks route through the
// `onSeekTo` callback (which the parent wires to the preview handle).
//
// Visual language matches TransitionPicker / SizePicker: bone bg, ink
// borders, gold 3px shadow on active/primary affordances, font-mono
// uppercase eyebrow text.

import { memo } from "react";
import type { ContentPiece, SoundEffectEvent } from "@reelchain/shared";
import { generateId } from "@reelchain/shared";
import {
  SFX_CATALOG,
  sfxCatalogEntry,
  sfxPublicUrl,
  type SfxCatalogEntry,
} from "../../lib/sfxCatalog.ts";
import { currentTimeStore } from "./currentTimeStore.ts";

interface SfxPanelProps {
  piece: ContentPiece;
  onAddSfxEvent: (event: SoundEffectEvent) => void;
  onRemoveSfxEvent: (eventId: string) => void;
  /** Seek the preview playhead to `sec` (used for "hear in context"). */
  onSeekTo: (sec: number) => void;
}

/** Format a reel-time offset as `M:SS.ss` (e.g. 7.5 → "0:07.50"). */
function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = safe - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
}

/** Static decorative waveform glyph for catalog cards. */
function WaveformGlyph() {
  return (
    <svg
      viewBox="0 0 32 16"
      className="h-3.5 w-8 text-ink/50"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    >
      <line x1="2" y1="8" x2="2" y2="8" />
      <line x1="6" y1="5" x2="6" y2="11" />
      <line x1="10" y1="2" x2="10" y2="14" />
      <line x1="14" y1="6" x2="14" y2="10" />
      <line x1="18" y1="3" x2="18" y2="13" />
      <line x1="22" y1="6" x2="22" y2="10" />
      <line x1="26" y1="4" x2="26" y2="12" />
      <line x1="30" y1="7" x2="30" y2="9" />
    </svg>
  );
}

/** One-shot preview of a catalog entry. Independent of the scheduler. */
function previewPlay(entry: SfxCatalogEntry) {
  const audio = new Audio(sfxPublicUrl(entry.filename));
  void audio.play().catch(() => {
    /* autoplay blocked before a user gesture; ignore */
  });
}

export const SfxPanel = memo(function SfxPanel({
  piece,
  onAddSfxEvent,
  onRemoveSfxEvent,
  onSeekTo,
}: SfxPanelProps) {
  const events = piece.sfx ?? [];
  // Display attached events in chronological order without mutating
  // the stored order.
  const sortedEvents = [...events].sort((a, b) => a.startSec - b.startSec);

  function handleAttach(entry: SfxCatalogEntry) {
    // Anchor at the current playhead, snapped to the nearest 10ms.
    const startSec = Math.round(currentTimeStore.get() * 100) / 100;
    onAddSfxEvent({
      id: generateId("sfx"),
      sfxId: entry.id,
      startSec,
    });
  }

  function handleClearAll() {
    // Snapshot ids first — onRemoveSfxEvent filters the live list each
    // call, so iterating the snapshot removes every event safely.
    for (const e of events) onRemoveSfxEvent(e.id);
  }

  return (
    <div className="max-h-[600px] overflow-y-auto pr-1">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between">
        <div className="label-eyebrow text-[11px]">Sound Effects</div>
        {events.length > 0 ? (
          <button
            type="button"
            onClick={handleClearAll}
            className="font-mono text-[10px] uppercase tracking-wide border-2 border-ink/30 bg-bone px-2 py-1 text-ink/70 hover:border-ink hover:text-ink"
          >
            Clear all
          </button>
        ) : null}
      </div>

      {/* Catalog grid — 2 columns of compact cards */}
      <div className="grid grid-cols-2 gap-2">
        {SFX_CATALOG.map((entry) => (
          <div
            key={entry.id}
            className="flex flex-col justify-between border-2 border-ink/20 bg-bone p-2 min-h-[80px]"
          >
            <div className="flex items-start justify-between gap-1">
              <span className="font-mono text-xs text-ink leading-tight">
                {entry.label}
              </span>
              <WaveformGlyph />
            </div>
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono text-[10px] text-ink/50">
                {entry.durationMs}ms
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => previewPlay(entry)}
                  title={`Preview ${entry.label}`}
                  aria-label={`Preview ${entry.label}`}
                  className="font-mono text-[11px] border-2 border-ink/30 bg-bone px-2 py-0.5 text-ink/80 hover:border-ink hover:text-ink"
                >
                  ▶
                </button>
                <button
                  type="button"
                  onClick={() => handleAttach(entry)}
                  title={`Attach ${entry.label} at playhead`}
                  aria-label={`Attach ${entry.label} at playhead`}
                  className="font-mono text-[10px] uppercase tracking-wide border-2 border-ink bg-bone px-2 py-0.5 text-ink shadow-[2px_2px_0_var(--gold,#c9a961)] hover:shadow-[3px_3px_0_var(--gold,#c9a961)]"
                >
                  + Attach
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Attached events */}
      <div className="mt-4 border-t-2 border-ink/10 pt-3">
        <div className="label-eyebrow mb-2 text-[10px]">
          Attached ({events.length})
        </div>
        {sortedEvents.length === 0 ? (
          <p className="font-editorial italic text-xs text-ink/55 leading-snug">
            Scrub the preview to a moment, then hit “+ Attach” on an effect to
            anchor it there. Click an attached chip to jump back and hear it in
            context.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {sortedEvents.map((e) => {
              const label = sfxCatalogEntry(e.sfxId)?.label ?? e.sfxId;
              return (
                <div
                  key={e.id}
                  className="flex items-center gap-1 border-2 border-ink/30 bg-bone pl-2 pr-1 py-1"
                >
                  <button
                    type="button"
                    onClick={() => onSeekTo(Math.max(0, e.startSec - 0.5))}
                    title="Seek here to hear it in context"
                    className="flex items-center gap-1.5 font-mono text-[11px] text-ink hover:text-gold-deep"
                  >
                    <span>{label}</span>
                    <span className="text-ink/50">{formatTimecode(e.startSec)}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveSfxEvent(e.id)}
                    title={`Remove ${label}`}
                    aria-label={`Remove ${label}`}
                    className="font-mono text-xs text-ink/50 hover:text-ink px-1"
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});

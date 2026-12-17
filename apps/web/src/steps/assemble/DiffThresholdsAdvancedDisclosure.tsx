// apps/web/src/steps/assemble/DiffThresholdsAdvancedDisclosure.tsx
//
// v0.38-phaseD2 step 2.8c — file move from AssembleStep.tsx L3212–3386.
// Component body, props, imports, and behaviour preserved verbatim.
//
// v0.18 — Diff thresholds "Advanced" disclosure (Phase 5 §3)
//
// Lets a user override the per-piece diff thresholds when their
// recordings consistently mis-classify under the defaults. Three
// numeric inputs:
//
//   - Kept threshold (simKept):     0.50–1.0,  default 0.85
//   - Modified threshold (simMod):  0.20–simKept, default 0.50
//   - Moved gap (movedGap):         1–5,       default 2
//
// Starts collapsed. Most users never see it. The "Reset to defaults"
// button clears piece.diffThresholds back to undefined.
//
// Validation choice (documented in CHANGELOG, spec §9): clamp on
// commit rather than show inline errors. simMod is clamped to be
// ≤ simKept; simKept is clamped to be ≥ simMod. Range bounds are
// also clamped. The clamp happens in `commitField`, NOT on the raw
// input change — typing intermediate values like "0." should not
// snap the field.

import { useEffect, useState } from "react";
import {
  DEFAULT_DIFF_THRESHOLDS,
  type ContentPiece,
  type DiffThresholds,
} from "@reelchain/shared";
import { usePieceStore } from "../../store/piece.ts";

export function DiffThresholdsAdvancedDisclosure({
  piece,
}: {
  piece: ContentPiece;
}) {
  const setDiffThresholds = usePieceStore((s) => s.setDiffThresholds);

  const current: DiffThresholds = {
    simKept: piece.diffThresholds?.simKept ?? DEFAULT_DIFF_THRESHOLDS.simKept,
    simMod: piece.diffThresholds?.simMod ?? DEFAULT_DIFF_THRESHOLDS.simMod,
    movedGap:
      piece.diffThresholds?.movedGap ?? DEFAULT_DIFF_THRESHOLDS.movedGap,
  };
  const isOverridden = !!piece.diffThresholds;

  // Local draft state — keystroke-by-keystroke. Committed (clamped
  // and persisted) on blur or Enter. Lets the user freely edit
  // intermediate values like "0." without snapping.
  const [draft, setDraft] = useState({
    simKept: String(current.simKept),
    simMod: String(current.simMod),
    movedGap: String(current.movedGap),
  });

  // Re-sync draft when the underlying piece changes from elsewhere
  // (e.g. Reset). Keying on the trio of values keeps this tight.
  useEffect(() => {
    setDraft({
      simKept: String(current.simKept),
      simMod: String(current.simMod),
      movedGap: String(current.movedGap),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.simKept, current.simMod, current.movedGap]);

  function commitField(field: keyof DiffThresholds, raw: string) {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      // Restore to current — bad input.
      setDraft((d) => ({ ...d, [field]: String(current[field]) }));
      return;
    }
    let next: DiffThresholds = { ...current, [field]: parsed };
    // Clamp ranges.
    next.simKept = Math.max(0.5, Math.min(1.0, next.simKept));
    next.simMod = Math.max(0.2, Math.min(next.simKept, next.simMod));
    // simKept must be ≥ simMod.
    next.simKept = Math.max(next.simKept, next.simMod);
    next.movedGap = Math.max(1, Math.min(5, Math.round(next.movedGap)));
    setDiffThresholds(next);
  }

  function handleReset() {
    setDiffThresholds(undefined);
  }

  return (
    <details className="border-2 border-ink/10 bg-bone/30 mb-4">
      <summary className="cursor-pointer px-3 py-2 font-mono text-[10px] uppercase tracking-widest text-ink/60 hover:bg-gold-glow/20">
        ▸ Advanced — Diff sensitivity
        {isOverridden ? (
          <span className="ml-2 text-gold-deep">· customized</span>
        ) : null}
      </summary>
      <div className="p-3 space-y-3">
        <p className="font-editorial italic text-xs text-ink/65">
          When the system compares your old transcript to a re-recorded version,
          these thresholds decide what counts as "the same line" vs "rewritten."
          Most users never need to change these.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block">
            <div className="font-mono text-[11px] uppercase tracking-widest text-ink/70">
              Kept threshold
            </div>
            <input
              type="number"
              step="0.05"
              min={0.5}
              max={1.0}
              value={draft.simKept}
              onChange={(e) =>
                setDraft((d) => ({ ...d, simKept: e.target.value }))
              }
              onBlur={(e) => commitField("simKept", e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitField("simKept", draft.simKept);
              }}
              className="mt-1 w-full border-2 border-ink/30 bg-bone p-1.5 font-mono text-sm"
            />
            <div className="font-mono text-[10px] text-ink/55 mt-1">
              0.50 — 1.0 · default {DEFAULT_DIFF_THRESHOLDS.simKept}. Higher
              flags more changes as "rewritten."
            </div>
          </label>
          <label className="block">
            <div className="font-mono text-[11px] uppercase tracking-widest text-ink/70">
              Modified threshold
            </div>
            <input
              type="number"
              step="0.05"
              min={0.2}
              max={current.simKept}
              value={draft.simMod}
              onChange={(e) =>
                setDraft((d) => ({ ...d, simMod: e.target.value }))
              }
              onBlur={(e) => commitField("simMod", e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitField("simMod", draft.simMod);
              }}
              className="mt-1 w-full border-2 border-ink/30 bg-bone p-1.5 font-mono text-sm"
            />
            <div className="font-mono text-[10px] text-ink/55 mt-1">
              0.20 — {current.simKept} · default{" "}
              {DEFAULT_DIFF_THRESHOLDS.simMod}. Higher orphans more uploads.
            </div>
          </label>
          <label className="block">
            <div className="font-mono text-[11px] uppercase tracking-widest text-ink/70">
              Moved gap
            </div>
            <input
              type="number"
              step={1}
              min={1}
              max={5}
              value={draft.movedGap}
              onChange={(e) =>
                setDraft((d) => ({ ...d, movedGap: e.target.value }))
              }
              onBlur={(e) => commitField("movedGap", e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitField("movedGap", draft.movedGap);
              }}
              className="mt-1 w-full border-2 border-ink/30 bg-bone p-1.5 font-mono text-sm"
            />
            <div className="font-mono text-[10px] text-ink/55 mt-1">
              1 — 5 · default {DEFAULT_DIFF_THRESHOLDS.movedGap}. Higher means
              repositions less likely "moved."
            </div>
          </label>
        </div>
        <div>
          <button
            type="button"
            onClick={handleReset}
            disabled={!isOverridden}
            className="font-mono text-[11px] uppercase tracking-widest border-2 border-ink/40 bg-bone px-2 py-1 hover:bg-gold-glow disabled:opacity-50"
          >
            Reset to defaults
          </button>
        </div>
      </div>
    </details>
  );
}

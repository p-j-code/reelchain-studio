// apps/web/src/steps/assemble/AutoDerivePolicyControl.tsx
//
// v0.38-phaseD2 step 2.8b — file move from AssembleStep.tsx L3132–3210.
// Component body, props, and imports preserved verbatim.
//
// v0.17 — Auto-derive policy control
//
// Per-piece toggle that controls what happens when the user
// re-transcribes their master video. Three modes:
//
//   - Automatic (default): runFullDerivation runs silently to
//     completion on every transcribe. The user gets a "Reel ready"
//     toast and can keep working.
//   - Ask first: runFullDerivation produces the diff but defers
//     application to the user. The MasterChangeBanner takes over.
//   - Off: re-uploads never auto-trigger anything. The user runs
//     the pipeline manually in this very component.
//
// Stored per-piece on `piece.autoDerivePolicy`. Default "auto".

import { type ContentPiece } from "@reelchain/shared";
import { usePieceStore } from "../../store/piece.ts";

export function AutoDerivePolicyControl({ piece }: { piece: ContentPiece }) {
  const setAutoDerivePolicy = usePieceStore((s) => s.setAutoDerivePolicy);
  const policy = piece.autoDerivePolicy ?? "auto";

  return (
    <fieldset className="border-2 border-ink/20 bg-bone/40 p-3 mb-4">
      <legend className="px-2 font-mono text-[10px] uppercase tracking-widest text-ink/60">
        v0.17 · Auto-derive on master change
      </legend>
      <p className="font-editorial italic text-xs text-ink/65 mb-2">
        What should happen the next time you re-transcribe your master video on
        this piece?
      </p>
      <div className="flex flex-wrap gap-3 text-sm">
        {(
          [
            {
              id: "auto" as const,
              label: "Automatic",
              hint: "Run the full pipeline silently",
            },
            {
              id: "ask" as const,
              label: "Ask first",
              hint: "Show the diff banner; I'll click Apply",
            },
            {
              id: "off" as const,
              label: "Off",
              hint: "Never auto-run; I'll trigger it manually",
            },
          ] as const
        ).map((opt) => (
          <label
            key={opt.id}
            className={[
              "border-2 px-3 py-2 cursor-pointer transition-colors flex-1 min-w-[180px]",
              policy === opt.id
                ? "border-ink bg-gold-glow"
                : "border-ink/20 bg-bone hover:bg-gold-glow/30",
            ].join(" ")}
          >
            <input
              type="radio"
              name={`auto-derive-${piece.id}`}
              value={opt.id}
              checked={policy === opt.id}
              onChange={() => setAutoDerivePolicy(opt.id)}
              className="mr-2"
            />
            <span className="font-display uppercase tracking-tight text-base">
              {opt.label}
            </span>
            <div className="font-mono text-[11px] text-ink/60 mt-0.5">
              {opt.hint}
            </div>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

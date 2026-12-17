// apps/web/src/components/ui/AiAnimationPreview.tsx
//
// v0.32 Phase A7 — Full-size preview modal for one AI animation.
//
// Opened from the library page's [Preview] button (or by clicking
// the static thumbnail on AiAnimationCard). Shows the animation
// at a generous 360 × 640 stage (half of 1080 × 1920) with the
// animation actually running, and a Replay button to restart from
// frame 0.
//
// Replay strategy: bump a key on the inner stage component on
// every click. React unmounts and remounts the stage, which the
// browser treats as a fresh animation cycle — `animation-delay`
// and `animation-play-state` start over from their declared
// values. Trying to "rewind" by toggling animation-play-state
// would leave intermediate state visible (and not all browsers
// agree on what the playhead position should be after toggling).
// Remount is the cleanest reset.
//
// Out of scope for v0.32: the per-prop live editor mentioned as a
// "bonus" in the dev prompt. The prompt explicitly says "only if
// it's quick — defer otherwise"; the schema-driven editor in
// SceneCard's CssAnimPropsForm doesn't yet support arbitrary AI
// schemas (it covers a handful of cookbook-specific shapes). The
// "Save props as default" affordance lives in SceneCard
// (Subsystem 7) — that's where users actually have a per-scene
// prop record to promote. v0.32.1 can add a Library-side prop
// editor without changing this modal's contract.

import { useEffect, useState } from "react";
import type { AiCssAnimationV1 } from "@reelchain/shared";
import { getCssAnimation } from "@reelchain/shared";
import { Button } from "./Button.tsx";

export interface AiAnimationPreviewProps {
  animation: AiCssAnimationV1;
  onClose: () => void;
}

export function AiAnimationPreview({
  animation,
  onClose,
}: AiAnimationPreviewProps) {
  // Replay counter — bump on every Replay click. The stage uses
  // this as its React key so it unmounts and remounts.
  const [replayKey, setReplayKey] = useState(0);

  // Esc closes the modal — matches ReplaceMasterModal's keyboard
  // convention.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-anim-preview-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-bone border-2 border-ink shadow-hard max-w-2xl w-full p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="label-eyebrow">AI animation preview</div>
            <h2
              id="ai-anim-preview-title"
              className="text-2xl sm:text-3xl mt-1 leading-tight"
            >
              {animation.label}
            </h2>
            <p className="font-editorial italic text-sm text-ink/70 mt-2">
              {animation.description}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="shrink-0 text-2xl leading-none px-2 py-0.5 text-ink/60 hover:text-ink"
          >
            ×
          </button>
        </div>

        {/* Stage. Centred, with a thin ink border to mirror the
            export canvas frame so users can see safe areas at a
            glance. */}
        <div className="mt-5 flex justify-center">
          <div
            className="border-2 border-ink/40 overflow-hidden"
            style={{ width: 360, height: 640 }}
          >
            <PlayingStage
              key={replayKey}
              animation={animation}
            />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="font-mono text-[11px] uppercase tracking-wider text-ink/50">
            Rendered at default props · 360 × 640 (½ scale)
          </div>
          <div className="flex gap-2">
            <Button
              variant="bone"
              onClick={() => setReplayKey((k) => k + 1)}
            >
              ↻ Replay
            </Button>
            <Button variant="ink" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

// =================================================================
// PlayingStage — full-motion variant of StaticAnimationPreview
// =================================================================
//
// Mirrors AiAnimationCard's StaticAnimationPreview, minus the
// pause-at-600ms override. Lives in this file (not exported from
// the card) because the card and the modal want different sizes
// and different mount strategies (key-driven replay here vs. no
// replay on the card), and inlining keeps each consumer's intent
// obvious.

function PlayingStage({ animation }: { animation: AiCssAnimationV1 }) {
  const def = getCssAnimation(animation.id);

  let resolvedHtml = "";
  if (def) {
    try {
      resolvedHtml = def.render(animation.props.default);
    } catch {
      // Same defensive fallback as the static preview — corrupt
      // animations render as an empty frame rather than crashing
      // the modal.
      resolvedHtml = "";
    }
  }

  const scale = 360 / 1080; // 0.333… → master 1080 × 1920 fits
                            // exactly in 360 × 640.

  return (
    <div
      className="relative overflow-hidden"
      style={{ width: 360, height: 640 }}
    >
      <div
        data-anim-id={animation.id}
        // Inline the resolved HTML via dangerouslySetInnerHTML —
        // the modal lives in the same trust domain as the card
        // (the same store, the same sanitised content), so the
        // same XSS argument applies: zero exposure.
        dangerouslySetInnerHTML={{ __html: resolvedHtml }}
        style={{
          width: 1080,
          height: 1920,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
          background: "var(--bone, #f5f0e6)",
          color: "var(--ink, #1a1a1a)",
          position: "absolute",
          top: 0,
          left: 0,
        }}
      />
      <style
        key={animation.id}
        dangerouslySetInnerHTML={{ __html: animation.css }}
      />
    </div>
  );
}

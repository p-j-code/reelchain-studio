// apps/web/src/components/ui/AiAnimationSaveDefaultButton.tsx
//
// v0.32 Phase A7 — "Save props as new default" affordance.
//
// Renders inside SceneCard's per-pane editor area, above the
// CssAnimPropsForm. Visible only when:
//
//   1. The active css_animation id starts with `ai_` (i.e. it is
//      an AI-generated animation, not a built-in cookbook card —
//      built-ins have hard-coded defaults in code, not data).
//   2. The user's per-pane `cssAnimationProps` record differs
//      from the animation's stored `props.default`. If they're
//      equal, there is nothing to "save."
//
// Confirmation flow:
//
//   - Initial render: a small "Props edited — [Save as new default]"
//     banner.
//   - Click: switches in-place to a two-button "Save as new default?
//     [Confirm] [Cancel]" prompt (no full modal — this is a
//     low-stakes, easily-reversed action, and a modal would feel
//     heavyweight).
//   - Confirm: calls useAiAnimationsStore.updateDefault, swaps to
//     a 2.5-second toast ("Defaults updated. Future scenes will
//     use these.") then the component re-renders without the
//     banner (because props now equal the new default).
//   - Cancel: returns to the banner.
//
// Why a button, not auto-save: a user might be tweaking props for
// one specific scene (e.g. "title needs to say something different
// here") without wanting that one-off propagated as the new default
// for every future use. Explicit action prevents surprise mutation.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAiAnimationsStore } from "../../store/aiAnimations.ts";

interface Props {
  animId: string;
  currentProps: Record<string, unknown>;
}

type LocalState = "banner" | "confirming" | "saved";

export function AiAnimationSaveDefaultButton({
  animId,
  currentProps,
}: Props) {
  // Subscribe to the specific animation by id so the component
  // re-renders when the user clicks Confirm and the default
  // changes (otherwise the dirty check below would still see the
  // old default and the banner would stay visible).
  const animation = useAiAnimationsStore((s) =>
    animId.startsWith("ai_") ? s.animations[animId] : undefined,
  );
  const updateDefault = useAiAnimationsStore((s) => s.updateDefault);

  const [state, setState] = useState<LocalState>("banner");

  // Auto-clear the "saved" toast after 2.5s, dropping back to the
  // banner state — by which point currentProps === default so the
  // banner self-hides via the gate below.
  useEffect(() => {
    if (state !== "saved") return;
    const t = setTimeout(() => setState("banner"), 2500);
    return () => clearTimeout(t);
  }, [state]);

  // Compute "are these props different from the animation's stored
  // default?" by stable JSON serialisation. JSON.stringify is fine
  // here because:
  //
  //   - Both records are plain string/number/boolean/string-array
  //     leaves per the AiCssAnimationV1 contract — no functions,
  //     dates, or non-enumerable fields.
  //   - Key order can in theory differ across React render passes,
  //     but in practice both objects are produced by the same code
  //     paths (initial seed from def.defaultProps; user edits via
  //     spread) so the order is stable enough for this UX gate.
  //   - False positives (banner shows when props are semantically
  //     equal but key-ordered differently) only cause an extra
  //     click to confirm — the result is still correct.
  //
  // We could use deep-equal here for robustness; the JSON approach
  // is two lines, zero deps, and the failure mode is "show the
  // banner unnecessarily" which is harmless.
  const isDirty = useMemo(() => {
    if (!animation) return false;
    // Empty props means "renderer is still serving defaults" — the
    // v0.31.0b seed pattern (see CssAnimPropsForm comment). No diff
    // to save in this case.
    if (Object.keys(currentProps).length === 0) return false;
    try {
      return (
        JSON.stringify(currentProps) !== JSON.stringify(animation.props.default)
      );
    } catch {
      // Cyclic structure or other JSON failure → assume not dirty;
      // failing closed is safer than showing a save prompt that
      // would then crash on confirm.
      return false;
    }
  }, [animation, currentProps]);

  const onConfirm = useCallback(() => {
    if (!animation) return;
    updateDefault(animation.id, currentProps);
    setState("saved");
  }, [animation, currentProps, updateDefault]);

  // Visibility gates:
  //   - not an AI animation → render nothing
  //   - animation not in store (shouldn't happen, but defensive)
  //     → render nothing
  //   - props clean → render nothing (no work to save)
  //   - "saved" → show the toast for 2.5s even though props are
  //     now clean (state machine handles the transition)
  if (!animation) return null;
  if (state !== "saved" && !isDirty) return null;

  if (state === "saved") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="border-l-2 border-emerald-700 bg-emerald-50 px-2 py-1 mb-2 font-mono text-[11px] text-emerald-900"
      >
        ✓ Defaults updated. Future scenes will use these.
      </div>
    );
  }

  if (state === "confirming") {
    return (
      <div className="border-l-2 border-gold-deep bg-gold-glow/30 px-2 py-1.5 mb-2 flex items-center gap-2">
        <span className="font-mono text-[11px] text-ink/80 flex-1">
          Promote current props to default for "{animation.label}"?
        </span>
        <button
          type="button"
          onClick={onConfirm}
          className="border-2 border-ink bg-gold hover:bg-gold-glow px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink"
        >
          Confirm
        </button>
        <button
          type="button"
          onClick={() => setState("banner")}
          className="font-mono text-[10px] uppercase tracking-wider text-ink/60 hover:text-ink underline underline-offset-2"
        >
          Cancel
        </button>
      </div>
    );
  }

  // Default "banner" state — clickable affordance.
  return (
    <div className="border-l-2 border-ink/30 bg-bone/60 px-2 py-1 mb-2 flex items-center gap-2">
      <span className="font-mono text-[11px] text-ink/60 flex-1">
        Props edited — different from stored defaults.
      </span>
      <button
        type="button"
        onClick={() => setState("confirming")}
        className="border-2 border-ink/60 bg-bone hover:bg-gold-glow px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider"
      >
        Save as new default
      </button>
    </div>
  );
}

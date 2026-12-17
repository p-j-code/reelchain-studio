// apps/web/src/components/ui/DebouncedSlider.tsx
//
// v0.31.0e — Debounced commit pattern for range sliders.
//
// Why this exists
// ---------------
// `<input type="range">` fires `onChange` continuously while the user
// drags. With raw `onChange={(e) => onChange(Number(e.target.value))}`,
// a single drag of `maxWidthPct` from 60 → 95 produces ~35 store
// mutations, each replacing `piece` wholesale, each re-rendering
// AssembleStep and its (currently unmemoized) children top to bottom.
// On the Captions tab the visible symptom is that scene chips,
// export controls, and the iframe redraw at the drag pixel rate.
//
// DebouncedSlider holds the drag in local state and commits in two
// situations:
//
//   1. `onPointerUp` / `onKeyUp` / `onBlur` — the user finished
//      interacting. Flush immediately so the store + iframe see the
//      final value without waiting the trailing 250ms.
//   2. Trailing idle — the user paused mid-drag (continuous-drag
//      pointermove without releasing). After `delayMs` of no
//      change, commit so the iframe catches up without forcing
//      pointer release.
//
// (1) is the dominant path; (2) is a safety net for users who hold
// the thumb between values for a moment before adjusting again.
//
// What does NOT change
// --------------------
// • The visible slider tracks the user's input in real time. We do
//   not gate the visual on the debounce.
// • The numeric readout next to the label (managed by the caller)
//   reads `value` from the wrapper's local state via the `display`
//   prop pattern in `SceneCaptionTweakPanel`'s NumberSlider. See
//   the NumberSlider refactor for the wiring.
//
// Pitfalls
// --------
// • Do NOT add `onChange` back. The `Omit<…, "onChange">` is load-
//   bearing — it prevents a refactor from quietly bypassing the
//   debounce by passing the native handler.
// • For sliders that drive a derived value (e.g. LetterSpacingSlider
//   converts em-hundredths to a CSS string), do the conversion at
//   the caller's `onCommit` boundary, not inside this wrapper. Keep
//   the wrapper number-typed and let the caller adapt.

import type { ChangeEvent, InputHTMLAttributes } from "react";
import {
  useDebouncedCommit,
  DEFAULT_COMMIT_DELAY_MS,
} from "../../lib/useDebouncedCommit.ts";

export interface DebouncedSliderProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange" | "defaultValue" | "type"
  > {
  /** Source-of-truth numeric value from the store. */
  value: number;
  /** Called with the new value on drag-end (pointer up / key up /
   *  blur) and on trailing idle. Replaces `onChange`. */
  onCommit: (next: number) => void;
  /** Idle window before trailing commit. Defaults to 250ms. */
  delayMs?: number;
}

/**
 * Range input that holds drag values locally and commits on drag-end
 * or idle. See module header for the commit semantics.
 */
export function DebouncedSlider({
  value,
  onCommit,
  delayMs = DEFAULT_COMMIT_DELAY_MS,
  onPointerUp,
  onKeyUp,
  onBlur,
  ...rest
}: DebouncedSliderProps) {
  const { local, setLocal, flush } = useDebouncedCommit<number>(
    value,
    onCommit,
    delayMs,
  );
  return (
    <input
      {...rest}
      type="range"
      value={local}
      onChange={(e: ChangeEvent<HTMLInputElement>) => {
        const next = Number(e.target.value);
        // Guard against `Number("")` → 0 surprises; range inputs
        // don't produce empty values in practice but defensive
        // parsing keeps the type contract honest.
        if (Number.isFinite(next)) setLocal(next);
      }}
      onPointerUp={(e) => {
        // Pointer release is the dominant commit trigger for a
        // mouse / touch drag. Flush before the parent handler runs
        // so any consumer side effects fire against the committed
        // value.
        flush(local);
        onPointerUp?.(e);
      }}
      onKeyUp={(e) => {
        // Keyboard users navigate sliders with arrow keys; key-up
        // is the parallel "I'm done" signal. Flush each key release
        // so a single arrow press commits without waiting 250ms.
        flush(local);
        onKeyUp?.(e);
      }}
      onBlur={(e) => {
        // Tab away while a debounce timer is pending — flush so
        // the value lands before focus leaves the control.
        flush(local);
        onBlur?.(e);
      }}
    />
  );
}

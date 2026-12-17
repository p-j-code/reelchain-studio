// apps/web/src/components/ui/DebouncedColorInput.tsx
//
// v0.31.0e — Debounced commit pattern for color inputs.
//
// Why this exists
// ---------------
// `<input type="color">` fires `onChange` continuously while the OS
// native color picker UI is open and the user is dragging across the
// gradient. Each tick writes the hex to the store, re-renders all of
// AssembleStep and the iframe. The visible symptom on the Captions
// tab is that picking an emphasisColor or activeWord.textColor in
// the CaptionStudioPanel turns the editor into a strobe.
//
// This wrapper holds the in-flight color in local state and commits
// in the same situations as DebouncedSlider:
//
//   1. `onBlur` — the user dismissed the picker. Flush so the store
//      sees the chosen color immediately.
//   2. Trailing idle — the user is hovering on a color without
//      moving for `delayMs`. Mirrors slider behaviour.
//
// The native color picker's modal close is not consistently
// represented in DOM events across OSes / browsers (no portable
// `onClose`), but blur fires reliably when focus moves elsewhere
// (the user clicks "OK" / clicks outside / Tab away). The trailing
// idle commit is the safety net for picker UIs that keep focus on
// the input throughout.
//
// Special case: `undefined` value
// -------------------------------
// ColorPicker in captionStudioControls accepts `value: string | undefined`
// (undefined → fall through to template default; Reset clears back
// to undefined). DebouncedColorInput accepts a string only — its
// caller maps `undefined` to a swatch placeholder (#000000) BEFORE
// passing in, and handles the Reset → undefined commit separately
// from the native picker's onChange. The wrapper itself is purely
// for the picker's drag behaviour, not the reset action.

import type { ChangeEvent, InputHTMLAttributes } from "react";
import {
  useDebouncedCommit,
  DEFAULT_COMMIT_DELAY_MS,
} from "../../lib/useDebouncedCommit.ts";

export interface DebouncedColorInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange" | "defaultValue" | "type"
  > {
  /** Source-of-truth hex color from the store. Caller handles
   *  `undefined → placeholder swatch` upstream of this prop. */
  value: string;
  /** Called with the new hex value on blur or trailing idle.
   *  Replaces `onChange`. */
  onCommit: (next: string) => void;
  /** Idle window before trailing commit. Defaults to 250ms. */
  delayMs?: number;
}

/**
 * Color input that holds the in-flight hex locally and commits on
 * picker dismissal (blur) or idle. See module header.
 */
export function DebouncedColorInput({
  value,
  onCommit,
  delayMs = DEFAULT_COMMIT_DELAY_MS,
  onBlur,
  ...rest
}: DebouncedColorInputProps) {
  const { local, setLocal, flush } = useDebouncedCommit<string>(
    value,
    onCommit,
    delayMs,
  );
  return (
    <input
      {...rest}
      type="color"
      value={local}
      onChange={(e: ChangeEvent<HTMLInputElement>) => setLocal(e.target.value)}
      onBlur={(e) => {
        flush(local);
        onBlur?.(e);
      }}
    />
  );
}

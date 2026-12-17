// apps/web/src/components/ui/DebouncedNumberInput.tsx
//
// v0.31.0e — Debounced commit pattern for free-typed number inputs.
//
// Why this exists
// ---------------
// `<input type="number">` is typed character-by-character. Without a
// debounce, every keystroke fires `onChange` and writes the parsed
// number to the store, exactly the per-keystroke thrash v0.31.0c
// eliminated for text inputs. AnchoredField's `case "number"` and
// AssembleStep's diff-thresholds inputs (lines ~2890-2952) are the
// known instances.
//
// This wrapper mirrors DebouncedTextInput's API but on numeric
// values, with two pragmatic affordances:
//
//   1. The input stores its in-flight value as a STRING (the user
//      might be in the middle of typing "1." or "-0", which aren't
//      finished numbers yet). Commits parse on blur / Enter / idle
//      and skip non-finite results so the store never sees NaN.
//   2. External value changes (e.g. parent reset) re-sync the local
//      string via String(value), matching DebouncedTextInput's echo
//      filter. The compare is on the parsed numeric value to handle
//      the "user typed 5, then parent set it to 5" round-trip.
//
// Why not reuse DebouncedTextInput with type="number"?
// ----------------------------------------------------
// The contract is "commit a number to the store, not a string." If
// callers used DebouncedTextInput<string> and parsed at the boundary,
// every call site would need its own parse + clamp + NaN-guard. This
// wrapper centralises that: callers pass a number, get a number.
//
// What is NOT done here
// ---------------------
// • Clamping. Callers know their min/max and the desired round /
//   floor / ceil behaviour. The wrapper passes the parsed number
//   through; the caller's `onCommit` applies whatever clamping is
//   appropriate (see AssembleStep's `commitField` in the diff-
//   thresholds editor as an example).
// • Locale formatting. Browser native handling of decimal separators
//   already varies; adding our own would break it. `parseFloat` /
//   `Number(...)` follow the engine's input locale.

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, InputHTMLAttributes } from "react";
import { DEFAULT_COMMIT_DELAY_MS } from "../../lib/useDebouncedCommit.ts";

export interface DebouncedNumberInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange" | "defaultValue" | "type"
  > {
  /** Source-of-truth numeric value from the store. */
  value: number;
  /** Called with the new value after `delayMs` of idle, on blur, or
   *  on Enter. Replaces `onChange`. Non-finite parses skip commit. */
  onCommit: (next: number) => void;
  /** Idle window before trailing commit. Defaults to 250ms. */
  delayMs?: number;
}

/**
 * Number input that holds the in-flight string locally (so the user
 * can type intermediate values like "1." or "-" without snapping to
 * a parsed number) and commits the parsed value on blur, Enter, or
 * trailing idle. See module header.
 */
export function DebouncedNumberInput({
  value,
  onCommit,
  delayMs = DEFAULT_COMMIT_DELAY_MS,
  onBlur,
  onKeyDown,
  ...rest
}: DebouncedNumberInputProps) {
  // Local in-flight string. Hand-rolled (rather than reusing the
  // generic hook) because the in-flight type and the commit type
  // differ — string while editing, number on commit. That's a small
  // enough deviation from the generic hook's invariants to be worth
  // keeping inline.
  const [localStr, setLocalStr] = useState<string>(String(value));
  const lastCommittedRef = useRef<number>(value);
  const timerRef = useRef<number | null>(null);

  // External value sync — only when upstream differs from our last
  // commit. Same echo-filter logic as useDebouncedCommit, but the
  // compare is on the parsed numeric value (so a parent setting 5
  // after we committed 5 doesn't trample what the user is typing).
  useEffect(() => {
    if (value !== lastCommittedRef.current) {
      setLocalStr(String(value));
      lastCommittedRef.current = value;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }
  }, [value]);

  // Unmount cleanup — drop pending timer, do NOT flush. Same
  // rationale as DebouncedTextInput: structural unmounts (scene
  // swap, panel collapse) should not commit partial edits.
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  const commitFromString = (raw: string): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      // Bad input — restore display to the last committed value.
      // Don't fire onCommit (the store should never see NaN).
      setLocalStr(String(lastCommittedRef.current));
      return;
    }
    if (parsed !== lastCommittedRef.current) {
      lastCommittedRef.current = parsed;
      onCommit(parsed);
    }
  };

  return (
    <input
      {...rest}
      type="number"
      value={localStr}
      onChange={(e: ChangeEvent<HTMLInputElement>) => {
        const next = e.target.value;
        setLocalStr(next);
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          commitFromString(next);
        }, delayMs);
      }}
      onBlur={(e) => {
        commitFromString(localStr);
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        // Enter is the explicit "commit now" signal for number
        // inputs (matches the pre-existing AssembleStep diff-
        // thresholds pattern at lines ~2890-2952).
        if (e.key === "Enter") {
          commitFromString(localStr);
        }
        onKeyDown?.(e);
      }}
    />
  );
}

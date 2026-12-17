// apps/web/src/lib/useDebouncedCommit.ts
//
// v0.31.0e — Generic debounced-commit hook.
//
// History
// -------
// v0.31.0c introduced the local-state-then-commit pattern inside
// DebouncedTextInput.tsx. That phase carried the state machine inline
// as a `useDebouncedCommit(value, onCommit, delayMs)` helper typed
// against `string`. v0.31.0d extended the same wrappers to a second
// call-site path (AnchoredField). v0.31.0e generalises the helper to
// `<T>` so the same state machine can back DebouncedSlider (number),
// DebouncedNumberInput (number), and DebouncedColorInput (string-hex,
// but with the same identity-equality guard) without forking the
// timing or echo-suppression logic.
//
// Three properties must hold across all wrappers:
//
//   1. Local state owns what the user sees. Typing / dragging /
//      picking only re-renders the wrapper. The store / parent
//      tree only re-renders on commit.
//   2. External-value sync via `lastCommittedRef`. When upstream
//      `value` changes for any reason OTHER than our own commit
//      round-tripping (scene swap, undo, parallel write) we adopt
//      the new value AND clear the pending timer — the old in-flight
//      edit no longer represents user intent.
//   3. Identity-equality guard on commit. If the user lands back at
//      the same value (typed X then backspace, or dragged a slider
//      to a value and back), `onCommit` does NOT fire. No-op writes
//      never reach the store.
//
// What's deliberately uniform across types
// ----------------------------------------
// Equality is `===` (strict reference / value). That's fine for
// `string`, `number`, `boolean`. For object types, callers should
// extract the primitive at the wrapper boundary (a color picker
// commits a hex string, not a `{r,g,b}` object). If a future wrapper
// genuinely needs deep equality, pass a `compare?: (a, b) => boolean`
// option rather than special-casing T.
//
// What's deliberately NOT in this hook
// ------------------------------------
// • No "flush on unmount". Unmount is structural — the user navigated
//   away. Committing a partial edit into a context the user can no
//   longer see is a worse failure mode than dropping it. Blur is
//   the explicit "moving on" signal and the wrappers fire `flush`
//   on blur themselves.
// • No "commit on every change". That's what the wrappers exist to
//   avoid. Callers that want every change written to the store
//   should not use this hook — they should call their action handler
//   directly.
//
// Migration note: DebouncedTextInput.tsx previously declared the
// string-typed hook inline. It now imports from here. The string-
// specific signature is preserved by instantiating `useDebouncedCommit<string>`
// at the call site; no behavioural change.

import { useEffect, useRef, useState } from "react";

/**
 * Default commit delay window. Below ~200ms feels twitchy when the
 * user pauses momentarily; above ~350ms feels laggy when the user
 * stops and waits for the iframe to catch up. 250ms is the
 * convention across consumer apps and matches the input-debounce
 * sweet spot. Sliders may override (commit-on-drag-end is faster
 * than waiting 250ms).
 */
export const DEFAULT_COMMIT_DELAY_MS = 250;

export interface DebouncedCommitHandle<T> {
  /** What the wrapper renders. Tracks user input in real time. */
  local: T;
  /** Update local AND (re)schedule the trailing-edge commit. */
  setLocal: (next: T) => void;
  /**
   * Imperative flush — cancel the pending timer and commit `next`
   * immediately, unless `next` is reference-equal to the last
   * committed value (then no-op).
   */
  flush: (next: T) => void;
}

/**
 * Generic debounced-commit state machine. See the module header for
 * the three invariants this hook upholds across all callers.
 *
 * @param value     - Upstream source-of-truth value. Echoes from
 *                    our own commits are filtered via
 *                    lastCommittedRef; external changes adopt.
 * @param onCommit  - Called with the new value after `delayMs` of
 *                    idle, on flush, or never (if the user lands
 *                    back at the upstream value before commit).
 * @param delayMs   - Idle window before trailing-edge commit.
 *                    Defaults to DEFAULT_COMMIT_DELAY_MS.
 */
export function useDebouncedCommit<T>(
  value: T,
  onCommit: (next: T) => void,
  delayMs: number = DEFAULT_COMMIT_DELAY_MS,
): DebouncedCommitHandle<T> {
  const [local, setLocalState] = useState<T>(value);
  const lastCommittedRef = useRef<T>(value);
  const timerRef = useRef<number | null>(null);

  // External value-change sync. Only fires when upstream differs
  // from our last-committed value. Protects against the
  // store→component echo trampling in-progress typing/dragging:
  // commit() sets lastCommittedRef BEFORE onCommit fires, so when
  // the new value flows back through props on the next render the
  // equality check holds and we don't re-sync. External mutations
  // (scene swap, undo, parallel store write) DO trip the inequality
  // and win over any pending edit.
  useEffect(() => {
    if (value !== lastCommittedRef.current) {
      setLocalState(value);
      lastCommittedRef.current = value;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }
  }, [value]);

  // Unmount cleanup — drop any pending timer WITHOUT flushing. See
  // module header for the "no flush on unmount" rationale.
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  // Imperative flush: cancel the pending timer and commit `next`
  // immediately, unless `next` matches the last committed value.
  const flush = (next: T): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (next !== lastCommittedRef.current) {
      lastCommittedRef.current = next;
      onCommit(next);
    }
  };

  // Set local AND (re)schedule the trailing-edge commit. Each call
  // replaces any prior timer, so a typing/drag burst collapses to
  // exactly one commit `delayMs` after the LAST change.
  const setLocal = (next: T): void => {
    setLocalState(next);
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (next !== lastCommittedRef.current) {
        lastCommittedRef.current = next;
        onCommit(next);
      }
    }, delayMs);
  };

  return { local, setLocal, flush };
}

// apps/web/src/components/ui/DebouncedTextInput.tsx
//
// v0.31.0c — Debounced commit pattern for text inputs.
// v0.31.0e — `useDebouncedCommit` extracted to `lib/useDebouncedCommit.ts`
//            as a generic `<T>` hook so DebouncedSlider, DebouncedNumberInput,
//            and DebouncedColorInput can share the same state machine.
//            This module's exports are unchanged.
//
// Purpose
// -------
// v0.31.0b debounced the iframe HTML rebuild (the LAST hop in the
// "user types a char → ... → iframe srcDoc swap" chain) but left the
// store mutation firing per-keystroke. The store mutation is what
// re-renders all of AssembleStep (~2900 lines), which is why the
// user reported "the entire section reloads while I type" even
// though the iframe itself only updated once at the end. Suppressing
// the iframe rebuild without suppressing the upstream store churn
// fixed the visible flicker on the iframe but not the surrounding
// chrome (scene chips, caption panel, export controls) all silently
// re-rendering on every character.
//
// This module moves the debounce to the input itself. Each input
// holds its own local React state; typing only re-renders that one
// input component. After `delayMs` of idle (or on blur) the local
// value commits via `onCommit`, which is where the store mutation
// happens. The rest of the React tree sees ONE update at the end
// of a typing burst instead of N.
//
// Design notes (still apply to the generic hook in lib/useDebouncedCommit.ts)
// --------------------------------------------------------------------
// • Controlled-with-local-state, not uncontrolled. React still sees
//   every value transition (important for `maxLength`, controlled
//   composition, future a11y/IME work). Uncontrolled would force
//   imperative DOM refs and lose the natural render path.
//
// • External-value sync via `lastCommittedRef`. The store flows
//   `value` back to us through props. When `value !== lastCommittedRef.current`
//   the change came from outside (scene swap, undo, parallel
//   mutation) and we re-sync local; when it matches what we just
//   committed, we ignore the echo so in-progress typing isn't
//   trampled by our own commit round-tripping.
//
// • Blur flushes; unmount drops. Blur is intentional ("I'm moving
//   on"), so any pending commit should land before focus leaves.
//   Unmount is structural (scene swap, panel collapse) and committing
//   stale text there could silently overwrite a deliberate change in
//   the new mount. The cleanup clears the timer but does NOT flush.
//
// • Identity-equality guard on commit. If the user types "X" then
//   backspace before the timer fires, the eventual commit value
//   equals lastCommittedRef.current; `onCommit` is skipped entirely.
//   No-op writes never reach the store.
//
// API
// ---
// DebouncedTextInput: drop-in replacement for `<input type="text">`
// with `onCommit(next: string) => void` instead of
// `onChange(e: ChangeEvent) => void`. All other native input
// attributes (placeholder, maxLength, className, autoFocus, type,
// pattern, …) pass through verbatim via `...rest`.
//
// DebouncedTextArea: same shape for `<textarea>`.
//
// `onChange` and `defaultValue` are explicitly Omit'd from the prop
// type so a refactor can't silently bypass the debounce by passing
// `onChange={...}` and skipping `onCommit`.

import type {
  ChangeEvent,
  InputHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import {
  useDebouncedCommit,
  DEFAULT_COMMIT_DELAY_MS,
} from "../../lib/useDebouncedCommit.ts";

// Re-export so existing callers (e.g. v0.31.0d tests grepping the
// module body) and future wrappers can pull the timing constant from
// the same surface. The shared hook is the source of truth.
export { DEFAULT_COMMIT_DELAY_MS };

// ── DebouncedTextInput ────────────────────────────────────────────

export interface DebouncedTextInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange" | "defaultValue"
  > {
  /** Source-of-truth value from the store. Diverges from displayed
   *  value only during the active typing window; the external-value
   *  sync effect re-aligns local state on any external change. */
  value: string;
  /** Called with the new value after `delayMs` of idle or on blur.
   *  Replaces `onChange`. */
  onCommit: (next: string) => void;
  /** Idle window before commit. Defaults to 250ms — see
   *  DEFAULT_COMMIT_DELAY_MS rationale in lib/useDebouncedCommit.ts. */
  delayMs?: number;
}

export function DebouncedTextInput({
  value,
  onCommit,
  delayMs = DEFAULT_COMMIT_DELAY_MS,
  onBlur,
  ...rest
}: DebouncedTextInputProps) {
  const { local, setLocal, flush } = useDebouncedCommit<string>(
    value,
    onCommit,
    delayMs,
  );
  return (
    <input
      {...rest}
      value={local}
      onChange={(e: ChangeEvent<HTMLInputElement>) => setLocal(e.target.value)}
      onBlur={(e) => {
        flush(local);
        onBlur?.(e);
      }}
    />
  );
}

// ── DebouncedTextArea ─────────────────────────────────────────────

export interface DebouncedTextAreaProps
  extends Omit<
    TextareaHTMLAttributes<HTMLTextAreaElement>,
    "value" | "onChange" | "defaultValue"
  > {
  /** Source-of-truth value from the store. See DebouncedTextInputProps. */
  value: string;
  /** Called with the new value after `delayMs` of idle or on blur. */
  onCommit: (next: string) => void;
  /** Idle window before commit. Defaults to 250ms. */
  delayMs?: number;
}

export function DebouncedTextArea({
  value,
  onCommit,
  delayMs = DEFAULT_COMMIT_DELAY_MS,
  onBlur,
  ...rest
}: DebouncedTextAreaProps) {
  const { local, setLocal, flush } = useDebouncedCommit<string>(
    value,
    onCommit,
    delayMs,
  );
  return (
    <textarea
      {...rest}
      value={local}
      onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
        setLocal(e.target.value)
      }
      onBlur={(e) => {
        flush(local);
        onBlur?.(e);
      }}
    />
  );
}

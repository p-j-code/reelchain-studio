// apps/web/src/lib/aiAnimationExportImport.ts
//
// v0.32 Phase A7 — Pure export / import primitives for the AI
// animation library page.
//
// Export: serialise an AiCssAnimationV1 to JSON and trigger a
// browser download. No dialog — the user clicks [Export] on a card
// and a `.json` file lands in their Downloads folder.
//
// Import: the dialog (AiAnimationImportDialog.tsx) owns the UX —
// file picker, drag-and-drop, paste textarea. This module owns
// nothing about that: it exposes ONE function, `readFileAsText`,
// for the dialog's file-drop path. The actual ingest pipeline is
// the Phase A4 `ingestPastedJson` handler — the dialog feeds raw
// text in, gets a `GenerateOutcome` back. Reusing A4 is the whole
// security argument: every byte of imported JSON goes through the
// same parse → stamp → rewrite → sanitise pipeline as AI-generated
// output. The user's own previous export is treated identically
// to a stranger's pasted JSON. No "trusted source" carve-out.
//
// What this file deliberately does NOT do:
//   - Validate inside `exportAiAnimationToFile`. The animation in
//     the store is already sanitised (it got there via Phase A4's
//     pipeline); re-running validateAndSanitize on export would
//     burn cycles for no gain. If the on-disk shape ever drifts
//     from runtime (it shouldn't — same TS type), the import path
//     catches it.
//   - Implement bulk export / "export all". v0.32 ships one-at-a-
//     time. Bulk lives in Track B (vault / backup-restore), which
//     wraps every AI animation in the user's account into a single
//     `.reel` bundle alongside pieces, themes, settings.
//   - Touch zustand. Both functions are pure given their inputs;
//     the dialog wires them to the store.

import type { AiCssAnimationV1 } from "@reelchain/shared";

/**
 * Trigger a browser download of one AI animation as a `.json` file.
 *
 * Uses the standard "create a Blob → mint an Object URL → click a
 * hidden anchor" pattern. Cleans up the Object URL on the next tick
 * to avoid leaking memory (the URL is no longer needed once the
 * browser has read it into the download stream).
 *
 * Filename is the animation's id with a `.json` suffix. The id is
 * already URL-safe (`ai_` + 12 lowercase alphanums) so no escaping
 * is needed. Using the id rather than the label avoids the cross-
 * platform headaches of arbitrary user-typed labels — Windows
 * forbids `<>:"/\|?*`, macOS forbids `:`, Linux forbids `/` — and
 * keeps the round-trip identity check trivial: the user can rename
 * the file freely on disk; on re-import the id rewrite mints a
 * fresh id anyway.
 */
export function exportAiAnimationToFile(animation: AiCssAnimationV1): void {
  const json = JSON.stringify(animation, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${animation.id}.json`;
  // Some browsers require the anchor to be in the DOM for the
  // synthetic click to fire the download (Firefox historically;
  // Chromium-based browsers accept either). Append → click →
  // remove keeps the DOM clean and the dialog state untouched.
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Release the blob URL on the next microtask. Doing it synchronously
  // (immediately after click()) sometimes races the download in
  // Safari, leaving an empty file. setTimeout(..., 0) defers past
  // the click handler.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Read a File (from <input type="file"> or a drag-and-drop
 * DataTransferItem) into a string. Returns a Promise; rejects on
 * read error with a message safe to surface in the import dialog's
 * error panel.
 *
 * Why not use the FileReader.readAsText().then() shape? FileReader
 * is event-based, not Promise-based; wrapping it once here keeps
 * the dialog code free of `onload` / `onerror` plumbing.
 *
 * No size cap is enforced here. The sanitiser caps html and css to
 * 5k / 10k chars respectively, and the parse step will surface
 * "Unexpected end of input" / similar for truncated files. A
 * malicious user could in theory pass a multi-MB file that succeeds
 * at parse but fails at the sanitiser's length gates; the wasted
 * work is bounded by the sanitiser, which short-circuits on first
 * gate failure.
 */
export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === "string") {
        resolve(result);
      } else {
        reject(new Error("File contents were not text"));
      }
    };
    reader.onerror = () => {
      reject(
        new Error(
          reader.error ? reader.error.message : "Unknown file read error",
        ),
      );
    };
    reader.readAsText(file);
  });
}

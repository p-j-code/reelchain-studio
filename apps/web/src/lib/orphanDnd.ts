// v0.18 — Phase-5 drag-and-drop contract for orphaned assets.
//
// The orphans tray (in AssetsStep) makes each row draggable; pane
// upload zones (in PaneAssetUpload) accept the drop. Both sides
// import this module to agree on the MIME type and payload shape so
// drift between the two surfaces stays impossible.
//
// Why a custom MIME instead of just text/plain: the empty pane
// upload zone ALREADY accepts raw file drops (drag-drop your image
// from Finder). Tagging the orphan payload with a different MIME
// lets the drop handler decide which path to take without parsing
// strings to figure out what was dropped.

/**
 * The dataTransfer MIME used to mark an orphan-row drag.
 * Pane drop handlers check `getData(ORPHAN_DRAG_MIME)` first to
 * detect orphan drags; if the payload is missing, the drop falls
 * through to the existing file-upload path.
 */
export const ORPHAN_DRAG_MIME = "application/x-reelchain-orphan";

/**
 * Payload structure carried in the dataTransfer. JSON-serialized
 * because the DataTransfer API only accepts strings.
 */
export interface OrphanDragPayload {
  /** Sentinel — defends against malformed JSON parses. */
  __reelchainOrphan: true;
  /** IndexedDB key for the orphaned asset. Same field shape as
   *  OrphanedAsset.fileRef. */
  fileRef: string;
  /** Mime hint ("image/jpeg" / "video/mp4"). Used by the drop
   *  handler to validate compatibility against the target pane's
   *  kind (image-kind panes reject video orphans and vice versa). */
  fileMimeType?: string;
}

/**
 * Try to read an orphan payload from a DragEvent. Returns null when
 * the dataTransfer doesn't carry one (or it's malformed).
 */
export function readOrphanPayload(
  dataTransfer: DataTransfer | null,
): OrphanDragPayload | null {
  if (!dataTransfer) return null;
  let raw = dataTransfer.getData(ORPHAN_DRAG_MIME);
  if (!raw) {
    // text/plain fallback for browsers that strip custom MIME types.
    // Only treat the text-plain copy as authoritative when it parses
    // to the sentinel-bearing shape; otherwise the user might be
    // pasting unrelated text.
    raw = dataTransfer.getData("text/plain");
    if (!raw) return null;
  }
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.__reelchainOrphan === true &&
      typeof parsed.fileRef === "string"
    ) {
      return parsed as OrphanDragPayload;
    }
  } catch {
    /* not JSON */
  }
  return null;
}

// v0.28.0e — Polaroid image upload editor.
//
// Standalone image-upload control used inside CssAnimPropsForm's
// anchored_polaroid branch. Uploads land in IndexedDB blob-store
// under a stable key tied to (pieceId, sceneId); the key is
// persisted on the scene as `cssAnimationProps.image`.
//
// Why standalone (not extracted from PaneAssetUpload):
//
//   PaneAssetUpload (apps/web/src/components/ui/PaneAssetUpload.tsx)
//   is 666 lines spanning raw-file uploads, orphan drag-and-drop,
//   regenerate-via-AI prompt-running, prompt-copy panels, and quick-
//   links. Extracting just the file-upload-and-preview surface is a
//   non-trivial refactor with regression risk for the existing
//   ai_image / stock_image flow. v0.28.0e takes the simpler path:
//   ~80 lines of focused upload UI for the polaroid-only use case.
//   v0.29 polish can do the extraction once there's bandwidth.
//
// Dual-mode `image` prop (URL or blob key):
//
//   - When the AI plan emits a polaroid with `image: "https://..."`
//     (theoretical — current planner never emits image; placeholder
//     mode wins), the renderer treats it as a URL.
//   - When the user uploads via this editor, we set
//     `image: "${pieceId}/scene-${sceneId}-secondary-polaroid-image"`
//     (a blob-store key). The renderer emits this verbatim into
//     `style="background-image: url(...)"`. blobUrlForReel.ts walks
//     polaroid scenes and substitutes the blob URL at preview-build
//     time. At MP4 export, the same substitution is in place
//     because the bake reads from the same assembled HTML.
//
// Preserved on AI re-derive:
//
//   applyV27PlanEntryToScene (in store/piece.ts) preserves a
//   user-uploaded blob key when the AI's new plan emits an
//   undefined or non-blob `image`. User upload wins.

import { useEffect, useRef, useState } from "react";
import { copyToClipboard } from "@reelchain/shared";
import {
  deleteBlob,
  getBlobAsObjectURL,
  putBlob,
} from "../../lib/blobStore.ts";
import { usePieceStore } from "../../store/piece.ts";

const MAX_BYTES = 100 * 1024 * 1024;

interface Props {
  /** Scene id — used together with pieceId to build the blob key. */
  sceneId: string;
  /** Current cssAnimationProps.image value. URL string, blob key, or undefined. */
  currentValue: string | undefined;
  /** Called when the user uploads or clears. Caller persists into cssAnimationProps. */
  onChange: (newValue: string | undefined) => void;
  /** v0.28.0f — Midjourney/Imagen/DALL·E prompt for this polaroid.
   *  Read from cssAnimationProps.imagePrompt; populated by the
   *  asset-prompt planner (Stage 2 in AssembleStep). When set, the
   *  editor renders a copy-prompt panel; when undefined and the user
   *  has no upload yet, a "Run Stage 2" hint shows instead. */
  imagePrompt?: string;
  /** v0.28.0f — provenance tag for imagePrompt. "ai" earns the
   *  ✨ AI-tuned badge; anything else (heuristic / undefined) shows
   *  the plain "Default" tag. Mirrors PaneAssetUpload's pattern. */
  imagePromptSource?: "heuristic" | "ai";
}

/**
 * Build the canonical blob-store key for a scene's polaroid image.
 *
 * Format mirrors PaneAssetUpload's slot-key convention so the two
 * upload paths share the same blob namespace. The "secondary"
 * segment is hardcoded (polaroid lives on scene.secondary by
 * sceneTemplates' expandToScene).
 */
function buildBlobKey(pieceId: string, sceneId: string): string {
  return `${pieceId}/scene-${sceneId}-secondary-polaroid-image`;
}

/**
 * Heuristic: is this image string a blob-store key for the current
 * piece, vs. a URL or absent? Used to decide whether to render the
 * preview from the blob-store or treat as an external URL.
 *
 * Cheap to maintain: blob keys are always `${pieceId}/...` and AI-
 * supplied URLs are http(s)/data:/file:. No pieceId starts with a
 * URL scheme, so the prefix check is sufficient.
 */
function isBlobKey(
  value: string | undefined,
  pieceId: string,
): value is string {
  return typeof value === "string" && value.startsWith(`${pieceId}/`);
}

export function PolaroidImageEditor({
  sceneId,
  currentValue,
  onChange,
  imagePrompt,
  imagePromptSource,
}: Props) {
  const pieceId = usePieceStore((s) => s.piece.id);
  const blobKey = buildBlobKey(pieceId, sceneId);
  const isBlob = isBlobKey(currentValue, pieceId);

  // Async preview URL. blob-store reads return object URLs that the
  // <img> consumes; we revoke them on unmount / value change so the
  // browser doesn't accumulate stale handles.
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    if (isBlob && currentValue) {
      // Resolve the blob key to an object URL for the <img> preview.
      void getBlobAsObjectURL(currentValue).then((url) => {
        if (cancelled) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        if (url) {
          createdUrl = url;
          setPreviewUrl(url);
        }
      });
    } else if (typeof currentValue === "string" && currentValue.length > 0) {
      // Non-blob string — assume it's a URL and use directly.
      setPreviewUrl(currentValue);
    } else {
      setPreviewUrl(null);
    }

    return () => {
      cancelled = true;
      if (createdUrl) {
        try {
          URL.revokeObjectURL(createdUrl);
        } catch {
          // revoke after document close throws on some browsers; ignore.
        }
      }
    };
  }, [currentValue, isBlob]);

  async function handleFile(file: File) {
    if (!file.type.startsWith("image/")) {
      setError("File must be an image (PNG, JPG, WebP).");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError(`File too large (${Math.round(file.size / 1024 / 1024)}MB; max 100MB).`);
      return;
    }
    setError(null);
    setUploading(true);
    try {
      await putBlob(blobKey, file);
      onChange(blobKey);
    } catch (e) {
      setError(`Upload failed: ${(e as Error).message ?? String(e)}`);
    } finally {
      setUploading(false);
    }
  }

  function handleClear() {
    if (isBlob) {
      // Free the blob from IndexedDB. Errors (e.g., already removed)
      // are non-fatal — proceed to clear the prop either way.
      void deleteBlob(blobKey).catch(() => {});
    }
    onChange(undefined);
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        disabled={uploading}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
        }}
        className="block w-full text-xs font-mono text-ink/70 file:mr-2 file:py-1 file:px-2 file:border-2 file:border-ink file:bg-bone file:text-ink file:font-mono file:text-[11px] file:uppercase file:tracking-wider file:cursor-pointer hover:file:bg-gold-glow"
      />

      {previewUrl ? (
        <div className="border-2 border-ink/20 p-2 bg-bone/40">
          <img
            src={previewUrl}
            alt="Polaroid photo preview"
            className="w-full max-h-32 object-contain"
          />
          <div className="mt-1.5 flex items-center justify-between font-mono text-[11px]">
            <span className="text-ink/60">
              {isBlob ? "Uploaded" : "URL"}
            </span>
            <button
              type="button"
              onClick={handleClear}
              className="text-ink/70 hover:text-alert underline underline-offset-2"
            >
              Clear
            </button>
          </div>
        </div>
      ) : (
        <div className="border-2 border-dashed border-ink/20 p-3 text-center font-mono text-[11px] text-ink/50 italic">
          No photo. Card renders the placeholder gradient.
        </div>
      )}

      {uploading ? (
        <div className="font-mono text-[11px] text-ink/60 italic">Uploading…</div>
      ) : null}
      {error ? (
        <div className="font-mono text-[11px] text-alert">{error}</div>
      ) : null}

      {/*
        v0.28.0f — Prompt panel.
        Visible whenever a prompt exists (imagePrompt set), regardless
        of whether an image is uploaded — the user can copy a fresh
        prompt to refine an existing photo, or use it to generate the
        first one. When the polaroid is empty AND no prompt has been
        generated yet, show the "Run Stage 2" hint instead. When the
        user uploaded directly without going through Stage 2, show
        nothing (Stage 2 isn't responsible for nagging).
      */}
      {imagePrompt ? (
        <div className="mt-3 border-2 border-ink/10 bg-ink/[0.02] p-3 space-y-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="label-eyebrow">Generate this photo</span>
              {imagePromptSource === "ai" ? (
                <span className="font-mono text-[10px] uppercase tracking-widest border-2 border-ink bg-gold text-ink px-1.5 py-0.5">
                  ✨ AI-tuned
                </span>
              ) : (
                <span className="font-mono text-[10px] uppercase tracking-widest border-2 border-ink/40 bg-bone text-ink/60 px-1.5 py-0.5">
                  Default
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                void copyToClipboard(imagePrompt);
              }}
              className="font-mono text-[11px] uppercase tracking-widest border-2 border-ink px-2 py-0.5 hover:bg-gold-glow"
            >
              copy prompt
            </button>
          </div>
          <p className="font-editorial italic text-[12px] text-ink/80 leading-snug">
            {imagePrompt}
          </p>
          <div className="flex gap-2 flex-wrap">
            <a
              href="https://midjourney.com/imagine"
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-[10px] uppercase tracking-widest border-2 border-ink/40 bg-bone px-1.5 py-0.5 hover:bg-gold-glow"
            >
              Midjourney →
            </a>
            <a
              href="https://chatgpt.com"
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-[10px] uppercase tracking-widest border-2 border-ink/40 bg-bone px-1.5 py-0.5 hover:bg-gold-glow"
            >
              DALL·E →
            </a>
            <a
              href="https://gemini.google.com/app"
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-[10px] uppercase tracking-widest border-2 border-ink/40 bg-bone px-1.5 py-0.5 hover:bg-gold-glow"
            >
              Imagen →
            </a>
          </div>
        </div>
      ) : !currentValue ? (
        <div className="mt-3 px-3 py-2 bg-bone/40 border-2 border-ink/20 font-mono text-[11px] text-ink/60 italic">
          Run Stage 2 in AssembleStep to generate a Midjourney prompt for
          this polaroid.
        </div>
      ) : null}
    </div>
  );
}

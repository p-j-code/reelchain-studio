// v0.28.0s — Inline pane asset slot.
//
// User asked: "also can we have the upload option there as will as
// the assets it they are not uploaded."
//
// What this renders, for one pane on one scene:
//
//   - kind ∈ {ai_image, stock_image, ai_video, stock_video}
//     → the existing <PaneAssetUpload> component (full uploader UX
//       — drag-drop + file picker + AI prompt + thumbnail preview).
//       Same behaviour AssetsStep gives, embedded inline so the user
//       doesn't have to bounce there for a single image.
//
//   - kind === "master_video", piece HAS master footage
//     → a tiny "Uses master footage" note. No upload UX (the master
//       is shared across all master_video panes; uploading per-pane
//       would be wrong).
//
//   - kind === "master_video", piece is MISSING master footage
//     → an inline file picker that calls setMasterFootage. The
//       framing-rect cropper stays in AssetsStep — picking a frame
//       region is a deliberate step, not something to bury inside an
//       editor. The inline path uses default crop (centered), which
//       is what a fresh master gets in AssetsStep too until the user
//       opens the cropper.
//
//   - kind === "css_animation"
//     → nothing here. The polaroid card's image upload is handled by
//       <AnchoredField type="image"> inside the per-card prop editor,
//       so adding another upload affordance here would duplicate it.
//
//   - kind === "none"
//     → nothing.
//
// The component is purely UI plumbing — no business logic. State
// reads/writes go through the piece store (setMasterFootage) and
// the blob store (putBlob, via the master-upload helper).

import { Link } from "react-router-dom";
import { useRef, useState } from "react";
import type { VisualSource } from "@reelchain/shared";
import { usePieceStore } from "../../store/piece.ts";
import { formatBytes, putBlob } from "../../lib/blobStore.ts";
import { PaneAssetUpload } from "./PaneAssetUpload.tsx";

const MAX_MASTER_BYTES = 500 * 1024 * 1024; // matches AssetsStep

export interface InlinePaneAssetSlotProps {
  pieceId: string;
  sceneId: string;
  pane: "primary" | "secondary" | "tertiary";
  vs: VisualSource;
  onPatch: (patch: Partial<VisualSource>) => void;
  /** Whether the piece has master footage uploaded. Drives the
   *  master_video branch — when false, render the inline upload
   *  picker; when true, render the "uses master" note. */
  hasMaster: boolean;
}

export function InlinePaneAssetSlot({
  pieceId,
  sceneId,
  pane,
  vs,
  onPatch,
  hasMaster,
}: InlinePaneAssetSlotProps) {
  if (
    vs.kind === "ai_image" ||
    vs.kind === "stock_image" ||
    vs.kind === "ai_video" ||
    vs.kind === "stock_video"
  ) {
    return (
      <div className="mt-2">
        <PaneAssetUpload
          pieceId={pieceId}
          sceneId={sceneId}
          pane={pane}
          vs={vs}
          onPatch={onPatch}
        />
      </div>
    );
  }

  if (vs.kind === "master_video") {
    if (hasMaster) {
      // The master video is shared across every master_video pane on
      // every scene. There's nothing per-pane to upload — show a quiet
      // confirmation note instead of an empty space.
      return (
        <div className="mt-2 border-2 border-ink/15 bg-ink/[0.025] p-2 font-mono text-[10px] text-ink/60 italic">
          ↳ Uses your master footage. Open{" "}
          <Link
            to={`/piece/${pieceId}/assets`}
            className="underline hover:text-ink"
          >
            Step 07
          </Link>{" "}
          to swap or re-frame it.
        </div>
      );
    }
    // No master uploaded yet — surface the inline picker.
    return <InlineMasterUpload pieceId={pieceId} />;
  }

  // css_animation, none — nothing to show here.
  return null;
}

// ─────────────────────────────────────────────────────────────────────
// InlineMasterUpload — a stripped-down master-footage picker.
//
// AssetsStep's MasterFootageSection ships the full UX: cropper,
// framing rect, replace-master modal, drag-drop with preview, etc.
// That belongs at AssetsStep. The inline picker here is the minimum
// viable: pick a video file, write the blob, set masterFootage. No
// framing — the renderer uses a default centered crop until the user
// opens AssetsStep and tunes the framing rect.
//
// The reason for picking this scope: a user iterating in Assembly
// shouldn't have to bounce to AssetsStep to even GET a master
// uploaded. Once it's in, they can refine framing later. Treating the
// inline picker as a strict MVP keeps the SceneCard editor compact
// and avoids reimplementing 350 lines of cropper UX in two places.

function InlineMasterUpload({ pieceId }: { pieceId: string }) {
  const setMasterFootage = usePieceStore((s) => s.setMasterFootage);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setUploadError(null);
    if (!file.type.startsWith("video/")) {
      setUploadError("Master footage must be a video file (mp4, webm, mov).");
      return;
    }
    if (file.size > MAX_MASTER_BYTES) {
      setUploadError(
        `File is ${formatBytes(file.size)}. Max master footage is ${formatBytes(MAX_MASTER_BYTES)}.`,
      );
      return;
    }
    setUploading(true);
    try {
      const meta = await readVideoMeta(file);
      const key = `${pieceId}/master`;
      await putBlob(key, file);
      // Same payload shape AssetsStep writes. resetDerivedState is
      // omitted (defaults to false) since there's nothing derived yet
      // on a fresh piece — the auto-rebuild effect in AssembleStep
      // picks up the new master and renders accordingly.
      setMasterFootage({
        fileRef: key,
        fileMeta: {
          name: file.name,
          type: file.type,
          sizeBytes: file.size,
          width: meta.width ?? 0,
          height: meta.height ?? 0,
          durationMs: meta.durationMs ?? 0,
        },
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="mt-2 border-2 border-alert/40 bg-alert/[0.06] p-3 space-y-2">
      <div className="flex items-center gap-2">
        <span className="font-mono text-[10px] uppercase tracking-widest text-alert">
          ⚠ No master video
        </span>
        <span className="font-editorial italic text-[11px] text-ink/70">
          this pane uses master footage — upload one to render
        </span>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <input
          ref={inputRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
            // Reset input so picking the same file again re-fires.
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="font-mono text-[11px] uppercase tracking-widest border-2 border-ink px-3 py-1.5 bg-bone hover:bg-gold-glow disabled:opacity-50 disabled:cursor-wait"
        >
          {uploading ? "Uploading…" : "⤓ Upload master video"}
        </button>
        <Link
          to={`/piece/${pieceId}/assets`}
          className="font-mono text-[10px] uppercase tracking-widest underline text-ink/60 hover:text-ink"
        >
          or open Step 07 for cropper ↗
        </Link>
      </div>
      {uploadError ? (
        <div className="font-mono text-[11px] text-alert">{uploadError}</div>
      ) : null}
      <div className="font-editorial italic text-[10px] text-ink/55">
        Uploaded here uses default centered crop. Open Step 07 to set
        a custom 9:16 framing region.
      </div>
    </div>
  );
}

async function readVideoMeta(
  file: File,
): Promise<{ width?: number; height?: number; durationMs?: number }> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve) => {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.muted = true;
      v.onloadedmetadata = () =>
        resolve({
          width: v.videoWidth,
          height: v.videoHeight,
          durationMs: Math.round((v.duration ?? 0) * 1000),
        });
      v.onerror = () => resolve({});
      v.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

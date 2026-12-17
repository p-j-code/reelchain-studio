// AssetSlot — the per-slot dual-mode UI.
//
// Mirrors PromptRunner's "AUTO or MANUAL" pattern, but for files:
//   PATH A (upload): drop a file → stored in IndexedDB
//   PATH B (external): copy the AI prompt → run in MJ/Sora/Pexels →
//                      come back, drop the result
//
// Either path lands in the same `fileRef` field on the slot. The
// AssembleStep + reelAssemblerPrompt then treat both paths identically
// — the HTML output references ./assets/scene-N-{role}.{ext} regardless
// of how the file got there.
//
// Empty state shows the dropzone + prompt code block + quick links to
// the relevant AI tools by slot kind. Filled state shows a thumbnail
// preview + replace/remove actions. "Skip" is a third path: the user
// explicitly says "no asset for this slot" — useful when a treatment
// has an optional/secondary slot they don't want to fill.

import { useEffect, useRef, useState } from "react";
import {
  buildPromptForSlot,
  copyToClipboard,
  type AssetSlot as AssetSlotType,
  type Scene,
} from "@reelchain/shared";
import { useProfileStore } from "../../store/profile.ts";
import {
  formatBytes,
  getBlobAsObjectURL,
  putBlob,
  deleteBlob,
} from "../../lib/blobStore.ts";

const MAX_BYTES = 100 * 1024 * 1024; // 100MB hard cap per slot

const QUICK_LINKS_BY_KIND: Record<
  AssetSlotType["kind"],
  { label: string; url: string; tone: string }[]
> = {
  ai_image: [
    { label: "Midjourney", url: "https://www.midjourney.com/imagine", tone: "best quality" },
    { label: "Imagen", url: "https://gemini.google.com/app", tone: "free tier" },
    { label: "DALL·E", url: "https://chatgpt.com", tone: "free tier" },
  ],
  ai_video: [
    { label: "Sora", url: "https://sora.com", tone: "ChatGPT Plus" },
    { label: "Veo", url: "https://gemini.google.com/app", tone: "Gemini Pro" },
    { label: "Runway", url: "https://app.runwayml.com", tone: "free tier" },
  ],
  stock: [
    { label: "Pexels", url: "https://pexels.com/search/", tone: "free, vertical filter" },
    { label: "Pixabay", url: "https://pixabay.com/videos/", tone: "free" },
  ],
};

interface Props {
  scene: Scene;
  slot: AssetSlotType;
  pieceId: string;
  onPatch: (slotId: string, patch: Partial<AssetSlotType>) => void;
}

export function AssetSlot({ scene, slot, pieceId, onPatch }: Props) {
  const profile = useProfileStore((s) => s.profile);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Prompt is either pre-built (set when slot was created) or a freshly
  // computed default. We don't auto-overwrite the saved prompt on every
  // render — the user might have edited it.
  const promptText =
    slot.prompt && slot.prompt.length > 0
      ? slot.prompt
      : buildPromptForSlot(slot, scene, profile);

  // Fetch + revoke object URL for preview when fileRef changes.
  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    setPreviewError(null);
    if (slot.fileRef) {
      getBlobAsObjectURL(slot.fileRef)
        .then((u) => {
          if (cancelled) {
            if (u) URL.revokeObjectURL(u);
            return;
          }
          if (!u) {
            setPreviewError("Could not load preview from local storage.");
            setPreviewUrl(null);
          } else {
            url = u;
            setPreviewUrl(u);
          }
        })
        .catch(() => {
          if (!cancelled) setPreviewError("Could not load preview.");
        });
    } else {
      setPreviewUrl(null);
    }
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [slot.fileRef]);

  // Validate + store an uploaded file. Reads metadata (dimensions /
  // duration) before persisting so the assembler step can use them.
  async function handleFile(file: File) {
    setUploadError(null);

    // 1. MIME guard — accept image/* and video/* only.
    if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
      setUploadError(`File type "${file.type || "unknown"}" not supported. Use an image or video.`);
      return;
    }

    // 2. Size cap — IndexedDB will accept much larger but the user's
    // disk + RAM during preview will suffer. 100MB is plenty for 9:16.
    if (file.size > MAX_BYTES) {
      setUploadError(
        `File is ${formatBytes(file.size)}. Max is ${formatBytes(MAX_BYTES)}. Compress before uploading.`,
      );
      return;
    }

    setUploading(true);
    try {
      const meta = await readMediaMeta(file);
      const key = `${pieceId}/${slot.id}`;
      await putBlob(key, file);
      onPatch(slot.id, {
        fileRef: key,
        fileMeta: {
          name: file.name,
          type: file.type,
          sizeBytes: file.size,
          ...meta,
        },
        skipped: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed.";
      setUploadError(msg);
    } finally {
      setUploading(false);
    }
  }

  async function handleRemove() {
    if (slot.fileRef) {
      // Fire-and-forget — orphan blobs are recoverable.
      deleteBlob(slot.fileRef).catch(() => {});
    }
    onPatch(slot.id, { fileRef: undefined, fileMeta: undefined });
  }

  function handleSkipToggle() {
    if (slot.skipped) {
      onPatch(slot.id, { skipped: false });
    } else {
      // Skipping clears the file too — keeps state coherent.
      if (slot.fileRef) deleteBlob(slot.fileRef).catch(() => {});
      onPatch(slot.id, { skipped: true, fileRef: undefined, fileMeta: undefined });
    }
  }

  async function handleCopyPrompt() {
    const ok = await copyToClipboard(promptText);
    if (ok) {
      setCopied(true);
      // Persist the prompt so next render doesn't recompute it from scene.
      if (!slot.prompt) onPatch(slot.id, { prompt: promptText });
      setTimeout(() => setCopied(false), 1800);
    }
  }

  // ── Filled state ───────────────────────────────────────────────
  if (slot.fileRef && slot.fileMeta && !slot.skipped) {
    const isVideo = slot.fileMeta.type.startsWith("video/");
    const dim =
      slot.fileMeta.width && slot.fileMeta.height
        ? `${slot.fileMeta.width}×${slot.fileMeta.height}`
        : "";
    const dur = slot.fileMeta.durationMs
      ? `${(slot.fileMeta.durationMs / 1000).toFixed(1)}s`
      : "";

    return (
      <div className="relative border-2 border-ink bg-bone p-3 shadow-hard-sm">
        <div className="flex gap-3">
          <div className="w-28 h-44 flex-shrink-0 border-2 border-ink bg-ink/5 overflow-hidden">
            {previewUrl ? (
              isVideo ? (
                <video
                  src={previewUrl}
                  className="w-full h-full object-cover"
                  muted
                  playsInline
                  preload="metadata"
                />
              ) : (
                <img src={previewUrl} alt={slot.fileMeta.name} className="w-full h-full object-cover" />
              )
            ) : previewError ? (
              <div className="w-full h-full flex items-center justify-center font-mono text-[10px] text-alert text-center px-1">
                {previewError}
              </div>
            ) : (
              <div className="w-full h-full flex items-center justify-center font-mono text-[10px] text-ink/50">
                loading…
              </div>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2 mb-2">
              <SlotRolePill slot={slot} />
              <span className="bg-ink text-bone px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-ink whitespace-nowrap">
                ✓ ready
              </span>
            </div>
            <div className="font-mono text-xs text-ink truncate">
              {slot.fileMeta.name}
            </div>
            <div className="font-mono text-[10px] text-ink/60 mt-1">
              {formatBytes(slot.fileMeta.sizeBytes)}
              {dim ? ` · ${dim}` : ""}
              {dur ? ` · ${dur}` : ""}
            </div>
            <div className="flex gap-3 mt-3">
              <button
                onClick={() => inputRef.current?.click()}
                className="font-mono text-[11px] uppercase tracking-widest text-gold-deep hover:underline underline-offset-2"
              >
                Replace
              </button>
              <button
                onClick={handleRemove}
                className="font-mono text-[11px] uppercase tracking-widest text-alert hover:underline underline-offset-2"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
            e.target.value = "";
          }}
        />
      </div>
    );
  }

  // ── Skipped state ──────────────────────────────────────────────
  if (slot.skipped) {
    return (
      <div className="border-2 border-ink/30 bg-bone/40 p-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <SlotRolePill slot={slot} muted />
          <span className="font-editorial italic text-sm text-ink/60">
            Skipped — no asset for this slot
          </span>
        </div>
        <button
          onClick={handleSkipToggle}
          className="font-mono text-[11px] uppercase tracking-widest text-gold-deep hover:underline underline-offset-2"
        >
          Undo
        </button>
      </div>
    );
  }

  // ── Empty state ────────────────────────────────────────────────
  return (
    <div className="border-2 border-ink bg-bone shadow-hard-sm">
      {/* Header: role pill + prompt toggle */}
      <div className="flex items-center justify-between border-b-2 border-ink/10 px-3 py-2">
        <SlotRolePill slot={slot} />
        <button
          onClick={() => setShowPrompt((v) => !v)}
          className="font-mono text-[11px] uppercase tracking-widest text-ink/60 hover:text-ink"
        >
          {showPrompt ? "Hide prompt" : "Generate externally →"}
        </button>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void handleFile(f);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
        }}
        className={[
          "px-4 py-8 border-4 border-dashed cursor-pointer transition-colors text-center",
          dragging
            ? "border-gold-deep bg-gold-glow/40"
            : "border-ink/30 bg-bone hover:bg-gold-glow/20",
        ].join(" ")}
      >
        {uploading ? (
          <div className="font-editorial italic text-ink/70">Uploading…</div>
        ) : (
          <>
            <div className="font-display uppercase tracking-tight text-lg">
              Drop file here
            </div>
            <div className="font-editorial italic text-xs text-ink/60 mt-1">
              or click to browse · image or video, max {formatBytes(MAX_BYTES)}
            </div>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
            e.target.value = "";
          }}
          onClick={(e) => e.stopPropagation()}
        />
      </div>

      {uploadError ? (
        <div className="border-t-2 border-alert/40 px-3 py-2 bg-alert/10 font-mono text-xs text-alert">
          {uploadError}
        </div>
      ) : null}

      {/* External-prompt panel */}
      {showPrompt ? (
        <div className="border-t-2 border-ink/10 px-3 py-3 bg-bone/60 space-y-2">
          <div className="label-eyebrow text-[11px]">
            Suggested prompt — paste into your AI tool
          </div>
          <pre className="bg-ink/5 border-2 border-ink p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words">
            {promptText}
          </pre>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleCopyPrompt}
              className="bg-gold text-ink border-2 border-ink font-display uppercase tracking-wide text-xs px-3 py-1.5 shadow-hard-sm hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-hard transition-all duration-200 ease-slam"
            >
              {copied ? "✓ copied" : "Copy prompt"}
            </button>
            {QUICK_LINKS_BY_KIND[slot.kind].map((q) => (
              <a
                key={q.label}
                href={q.url}
                target="_blank"
                rel="noreferrer"
                className="bg-bone text-ink border-2 border-ink font-mono text-[10px] uppercase tracking-widest px-2 py-1.5 hover:bg-gold-glow transition-colors"
              >
                {q.label} <span className="opacity-60">· {q.tone}</span>
              </a>
            ))}
          </div>
          <div className="font-editorial italic text-xs text-ink/60">
            Generate it, download, drop the file in the box above.
          </div>
        </div>
      ) : null}

      {/* Skip option — quietly tucked at the bottom */}
      <div className="border-t-2 border-ink/10 px-3 py-2 text-right">
        <button
          onClick={handleSkipToggle}
          className="font-mono text-[10px] uppercase tracking-widest text-ink/40 hover:text-ink"
        >
          Skip — I won't use an asset here
        </button>
      </div>
    </div>
  );
}

// ── Helpers ─────────────────────────────────────────────────────────

/**
 * Pull dimensions (width, height) and durationMs from an image/video
 * file. Used to populate AssetSlot.fileMeta on upload — the assembler
 * doesn't strictly need them but they're nice for the preview UI.
 */
async function readMediaMeta(
  file: File,
): Promise<{ width?: number; height?: number; durationMs?: number }> {
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith("image/")) {
      return await new Promise((resolve) => {
        const img = new Image();
        img.onload = () =>
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => resolve({});
        img.src = url;
      });
    }
    if (file.type.startsWith("video/")) {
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
    }
    return {};
  } finally {
    URL.revokeObjectURL(url);
  }
}

function SlotRolePill({
  slot,
  muted = false,
}: {
  slot: AssetSlotType;
  muted?: boolean;
}) {
  const label = `${slot.role} · ${slot.kind.replace("ai_", "")}`;
  return (
    <span
      className={[
        "px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-ink whitespace-nowrap",
        muted ? "bg-bone text-ink/50" : "bg-bone text-ink",
      ].join(" ")}
    >
      {label}
    </span>
  );
}

// v0.15 — Per-pane asset upload UI.
//
// One of these renders for every VisualSource on a scene that needs
// an upload (kind ∈ {ai_image, stock_image, ai_video, stock_video}
// AND fileRef is absent). Mirrors the v0.14 AssetSlot dual-mode
// pattern (drop a file OR copy the prompt and generate externally),
// but reads/writes a VisualSource directly instead of an AssetSlot.
//
// v0.16 — adds the "✨ AI-tuned" badge (when imagePromptSource /
// videoPromptSource / stockSearchQuerySource === "ai") and a small
// "Regenerate via AI" affordance that runs JUST the asset-prompt
// planner for this single pane. Wraps PromptRunner inline so the
// existing manual-fallback path keeps working.
//
// v0.29.0p — Empty-state hardening. Adds a visible "⚠ Missing asset"
// header at the top of the empty state (was: just a low-key dashed
// drop zone, which users reported as "doesn't look like it needs
// anything"), and computes a runtime fallback heuristic prompt via
// buildPromptForSlot when no prompt is persisted on the VisualSource.
// The "Or generate externally" block was previously gated on the
// persisted promptText alone; gating on effectivePromptText (=
// promptText || fallback) means legacy pieces and edge-case kind
// flips always show a copy-pasteable prompt + external links. Pairs
// with the v0.29.0p store-side fix in patchScenePane that seeds a
// heuristic on every kind-picker flip going forward.

import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  buildAssetPromptPlannerPrompt,
  // v0.29.0p — heuristic prompt builder, used as a runtime fallback
  // when the VisualSource has no persisted *Prompt yet (legacy pieces
  // from before v0.29.0p, or kind changes that bypassed the store
  // seeding for any reason). Same dispatch the v0.28.0g addAssetSlot
  // and v0.29.0p patchScenePane both use server-side, mirrored here so
  // the empty-state UI is never blank.
  buildPromptForSlot,
  copyToClipboard,
  parseAssetPrompts,
  type VisualSource,
  type VisualSourceKind,
} from "@reelchain/shared";
import {
  formatBytes,
  getBlobAsObjectURL,
  putBlob,
  deleteBlob,
} from "../../lib/blobStore.ts";
import { usePieceStore } from "../../store/piece.ts";
import { useProfileStore } from "../../store/profile.ts";
import { runPrompt, listConfiguredProviders } from "../../lib/ai.ts";
import { ORPHAN_DRAG_MIME, readOrphanPayload } from "../../lib/orphanDnd.ts";
import {
  defaultImageGenClient,
  ImageGenRateLimitError,
  ImageGenContentBlockError,
  ImageGenUnsupportedError,
  ImageGenNetworkError,
} from "../../lib/imageGenClient.ts";
import { resolveSlotKeyToImageRef } from "../../lib/imageLineage.ts";

const MAX_BYTES = 100 * 1024 * 1024;

const QUICK_LINKS: Record<
  string,
  { label: string; url: string; tone: string }[]
> = {
  ai_image: [
    { label: "Midjourney", url: "https://www.midjourney.com/imagine", tone: "best quality" },
    { label: "Imagen", url: "https://gemini.google.com/app", tone: "free tier" },
    { label: "DALL·E", url: "https://chatgpt.com", tone: "free tier" },
  ],
  stock_image: [
    { label: "Pexels", url: "https://pexels.com/search/", tone: "free, vertical filter" },
    { label: "Unsplash", url: "https://unsplash.com/", tone: "free" },
  ],
  ai_video: [
    { label: "Sora", url: "https://sora.com", tone: "ChatGPT Plus" },
    { label: "Veo", url: "https://gemini.google.com/app", tone: "Gemini Pro" },
    { label: "Runway", url: "https://app.runwayml.com", tone: "free tier" },
  ],
  stock_video: [
    { label: "Pexels", url: "https://pexels.com/videos/", tone: "free, vertical filter" },
    { label: "Pixabay", url: "https://pixabay.com/videos/", tone: "free" },
  ],
};

interface Props {
  pieceId: string;
  sceneId: string;
  pane: "primary" | "secondary" | "tertiary";
  vs: VisualSource;
  onPatch: (patch: Partial<VisualSource>) => void;
}

const VIDEO_KINDS: VisualSourceKind[] = ["ai_video", "stock_video"];

function mimeTypeToExt(mimeType: string): string {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  return "jpg"; // default: jpeg and unknown mime types
}

export function PaneAssetUpload({ pieceId, sceneId, pane, vs, onPatch }: Props) {
  const isVideoKind = VIDEO_KINDS.includes(vs.kind);
  const slotKey = `${pieceId}/scene-${sceneId}-${pane}`;

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dragging, setDragging] = useState(false);
  // v0.18 — Phase-5 orphan drag-and-drop. `orphanDragOver` highlights
  // the zone differently when an orphan (vs a raw file) is being
  // dragged. `dropFlashError` surfaces the brief mismatch toast when
  // an image orphan is dropped on a video pane (and vice versa).
  const [orphanDragOver, setOrphanDragOver] = useState(false);
  const [dropFlashError, setDropFlashError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // v0.18 — `removeOrphanedAsset` is wired here directly (rather than
  // bubbled up to AssetsStep) because the DnD path is a peer of the
  // existing dropdown. AssetsStep's onAttach + onRemove pair already
  // calls patchScenePane + removeOrphanedAsset; we mirror that here
  // by using patchScenePane via onPatch + removeOrphanedAsset directly.
  const removeOrphanedAsset = usePieceStore((s) => s.removeOrphanedAsset);

  const ref = vs.imageRef ?? vs.videoRef;
  const promptText =
    vs.imagePrompt ?? vs.videoPrompt ?? vs.stockSearchQuery ?? "";

  // v0.16 — provenance for the badge. Each kind reads from its own
  // *Source field; ai_image → imagePromptSource, ai_video →
  // videoPromptSource, stock_* → stockSearchQuerySource. Unset = "heuristic".
  // v0.17 — adds "stale": pane was on a scene whose transcript text
  // shifted enough that the prompt is no longer trustworthy. Drives
  // the amber "⚠ Re-record changed this scene" badge.
  const promptSource: "heuristic" | "ai" | "stale" | undefined =
    vs.kind === "ai_image"
      ? vs.imagePromptSource
      : vs.kind === "ai_video"
        ? vs.videoPromptSource
        : vs.stockSearchQuerySource;
  const isAITuned = promptSource === "ai";
  const isStale = promptSource === "stale";

  // v0.16 — per-pane "Regenerate via AI" via the asset-prompt planner
  // with a single-pane filter. Decision (documented in CHANGELOG):
  // run the FULL planner internally and apply only the matching
  // entry. Slightly wasteful on tokens but avoids duplicating the
  // editorial-rule preamble of the prompt builder.
  const piece = usePieceStore((s) => s.piece);
  const profile = useProfileStore((s) => s.profile);
  const applyAssetPrompts = usePieceStore((s) => s.applyAssetPrompts);
  const [regenerating, setRegenerating] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);
  const [regenManualOpen, setRegenManualOpen] = useState(false);
  const [regenManualText, setRegenManualText] = useState("");
  const hasAiKey = listConfiguredProviders().length > 0;

  // Phase 8 — in-app image-to-image. The button only shows on an EMPTY
  // ai_image pane that is a lineage child (parentAssetId set) AND a
  // Gemini key is configured — no point offering a button that would
  // immediately error on "no key". On click it calls the Gemini adapter
  // with the parent's blob as the seed and stores the result at this
  // pane's own slot key (so deleteAllForPiece sweeps it up). onPatch is
  // called ONLY on success — a failure leaves the chain intact
  // (parentAssetId + imagePrompt preserved, imageRef still undefined).
  const [genStatus, setGenStatus] = useState<"idle" | "running" | "error">(
    "idle",
  );
  const [genError, setGenError] = useState<string | null>(null);
  const canGenerateWithGemini =
    vs.kind === "ai_image" &&
    !!vs.parentAssetId &&
    !vs.imageRef &&
    !isVideoKind &&
    listConfiguredProviders().includes("gemini");

  // v0.29.0p — Runtime fallback for the prompt block.
  //
  // `promptText` reads the persisted prompt off the VisualSource. As of
  // v0.29.0p, patchScenePane seeds a heuristic on every kind-picker
  // flip — but this component still has to handle two legacy paths
  // gracefully:
  //   1. Existing pieces in localStorage created before v0.29.0p (the
  //      kind was set, but the prompt was never seeded).
  //   2. Edge cases where a pane's kind was mutated by some path we
  //      haven't (yet) wrapped with seeding.
  //
  // Computing the heuristic at render time costs ~nothing (the
  // builders are pure synchronous string concat over the scene's
  // visualBrief / voice / treatment) and means the empty state is
  // never blank. The store-side seeding is still the source of
  // truth — the runtime value here defers to whatever's persisted.
  const sceneForPrompt = piece?.storyboard?.scenes.find(
    (sc) => sc.id === sceneId,
  );
  const fallbackHeuristicPrompt = (() => {
    if (promptText) return "";
    if (!sceneForPrompt) return "";
    if (
      vs.kind !== "ai_image"
      && vs.kind !== "ai_video"
      && vs.kind !== "stock_image"
      && vs.kind !== "stock_video"
    ) {
      return "";
    }
    const seedKind: "ai_image" | "ai_video" | "stock" =
      vs.kind === "stock_image" || vs.kind === "stock_video"
        ? "stock"
        : vs.kind;
    try {
      return buildPromptForSlot(
        { kind: seedKind } as { kind: "ai_image" | "ai_video" | "stock" },
        {
          visualBrief: sceneForPrompt.visualBrief,
          voice: sceneForPrompt.voice,
          treatment: sceneForPrompt.treatment,
        },
        profile ?? undefined,
      );
    } catch {
      // Defensive: if the builder throws for any reason, fall back to
      // the empty string so the prompt block degrades gracefully
      // instead of crashing the whole pane render.
      return "";
    }
  })();
  const effectivePromptText = promptText || fallbackHeuristicPrompt;
  const isFallback = !promptText && !!fallbackHeuristicPrompt;

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    setPreviewError(null);
    if (ref) {
      getBlobAsObjectURL(ref)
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
          if (cancelled) return;
          setPreviewError("Failed to read blob.");
          setPreviewUrl(null);
        });
    } else {
      setPreviewUrl(null);
    }
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [ref]);

  async function handleFile(file: File) {
    setUploadError(null);
    if (file.size > MAX_BYTES) {
      setUploadError(`File too large (${formatBytes(file.size)} > ${formatBytes(MAX_BYTES)}).`);
      return;
    }
    setUploading(true);
    try {
      await putBlob(slotKey, file);
      const fileMeta = {
        name: file.name,
        type: file.type,
        sizeBytes: file.size,
      };
      const patch: Partial<VisualSource> = isVideoKind
        ? { videoRef: slotKey, fileMeta, skipped: false }
        : { imageRef: slotKey, fileMeta, skipped: false };
      onPatch(patch);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  function handleRemove() {
    if (ref) {
      // Fire-and-forget; renderer handles the missing case.
      deleteBlob(ref).catch(() => {});
    }
    onPatch({
      imageRef: undefined,
      videoRef: undefined,
      fileMeta: undefined,
    });
  }

  function handleSkipToggle() {
    if (vs.skipped) {
      onPatch({ skipped: false });
      return;
    }
    if (ref) deleteBlob(ref).catch(() => {});
    onPatch({
      skipped: true,
      imageRef: undefined,
      videoRef: undefined,
      fileMeta: undefined,
    });
  }

  async function handleCopyPrompt() {
    // v0.29.0p — Use effectivePromptText so the heuristic fallback is
    // copyable too. Pre-v0.29.0p this read promptText only and the
    // copy button stayed inert when the persisted prompt was empty
    // (see the broader fallback rationale above).
    if (!effectivePromptText) return;
    await copyToClipboard(effectivePromptText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  // v0.18 — Phase-5 orphan drop helpers ─────────────────────────────
  //
  // The empty-state drop zone below is also a drop target for
  // orphan-row drags from the AssetsStep tray. We tell raw-file
  // drops apart from orphan drops by inspecting dataTransfer.types
  // for our custom MIME on dragOver. On drop:
  //
  //   1. Read + validate payload via readOrphanPayload.
  //   2. Validate mime compatibility against the pane's kind.
  //      Image-kind panes (ai_image / stock_image) accept image
  //      orphans; video-kind panes (ai_video / stock_video) accept
  //      video orphans. css_animation / master_video / none never
  //      reach this branch (the empty-state zone only renders for
  //      kinds that need an upload).
  //   3. Apply the patch + remove the orphan from the tray.
  //
  // On mismatch: cancel the drop, flash a 2.5s error message,
  // leave the orphan in the tray. The pane's existing fileRef is
  // never touched on the mismatch path.
  function isOrphanDrag(e: DragEvent): boolean {
    return Array.from(e.dataTransfer?.types ?? []).includes(ORPHAN_DRAG_MIME);
  }

  function flashDropError(msg: string) {
    setDropFlashError(msg);
    setTimeout(() => setDropFlashError(null), 2500);
  }

  function applyOrphanDrop(e: DragEvent) {
    const payload = readOrphanPayload(e.dataTransfer);
    if (!payload) {
      // No usable payload; let the existing file-upload branch take
      // over (this function returns false).
      return false;
    }
    // Validate mime compatibility. We trust fileMimeType when present;
    // when absent, fall back to the orphan's storage prefix (image vs
    // video panes are split, so a missing hint is treated as the
    // pane-compatible kind to avoid spurious rejections).
    const orphanIsVideo = payload.fileMimeType?.startsWith("video/") ?? false;
    const orphanIsImage = payload.fileMimeType?.startsWith("image/") ?? false;
    const expectVideo = isVideoKind;
    if (
      payload.fileMimeType &&
      ((expectVideo && !orphanIsVideo) || (!expectVideo && !orphanIsImage))
    ) {
      flashDropError(
        expectVideo
          ? "Can't attach an image orphan to a video pane."
          : "Can't attach a video orphan to an image pane.",
      );
      return true; // we handled this drag; don't fall through to file upload
    }
    // Compatible — patch the pane to point at the orphan's blob and
    // drop the orphan tray entry.
    onPatch(
      expectVideo
        ? { videoRef: payload.fileRef, skipped: false }
        : { imageRef: payload.fileRef, skipped: false },
    );
    removeOrphanedAsset(payload.fileRef);
    return true;
  }

  // ───────────────────────────────────────────────────────────────────

  // v0.16 — single-pane prompt regeneration via the asset-prompt
  // planner. Runs the full planner with `onlyPanes` filter so the
  // AI sees only this pane's row in the input table, then dispatches
  // applyAssetPrompts which mutates only the matching VisualSource
  // prompt field.
  function applyRegenResult(rawText: string) {
    const { entries, warnings } = parseAssetPrompts(rawText);
    if (warnings.length > 0) {
      // eslint-disable-next-line no-console
      console.warn("[PaneAssetUpload] regen warnings:", warnings);
    }
    // The planner is filtered to a single pane, but defend against
    // the AI returning extras: only apply the entry matching this
    // (sceneId, paneSlot).
    const match = entries.find(
      (e) => e.sceneId === sceneId && e.paneSlot === pane,
    );
    if (!match) {
      setRegenError(
        "AI didn't return a prompt for this pane. Try the manual fallback or check the response shape.",
      );
      return;
    }
    applyAssetPrompts([match]);
    setRegenError(null);
    setRegenManualOpen(false);
    setRegenManualText("");
  }

  async function handleRegenAuto() {
    if (regenerating) return;
    setRegenerating(true);
    setRegenError(null);
    try {
      const planPrompt = buildAssetPromptPlannerPrompt(piece, profile, {
        onlyPanes: [{ sceneId, paneSlot: pane }],
      });
      const { text } = await runPrompt(planPrompt);
      applyRegenResult(text);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setRegenError(msg);
      setRegenManualOpen(true);
    } finally {
      setRegenerating(false);
    }
  }

  async function handleRegenCopyPrompt() {
    const planPrompt = buildAssetPromptPlannerPrompt(piece, profile, {
      onlyPanes: [{ sceneId, paneSlot: pane }],
    });
    await copyToClipboard(planPrompt);
  }

  function handleRegenApplyManual() {
    if (!regenManualText.trim()) {
      setRegenError("Paste the AI's response first.");
      return;
    }
    applyRegenResult(regenManualText);
  }

  // Phase 8 — map the adapter's typed errors to user-facing copy.
  function friendlyMessage(err: unknown): string {
    if (err instanceof ImageGenRateLimitError) {
      return "Gemini is rate-limited right now. Wait a moment and try again.";
    }
    if (err instanceof ImageGenContentBlockError) {
      return "Gemini blocked this prompt on content policy. Try rewording it.";
    }
    if (err instanceof ImageGenUnsupportedError) {
      // Already user-facing (no key configured / seed missing / no image
      // returned) — surface verbatim.
      return err.message;
    }
    if (err instanceof ImageGenNetworkError) {
      return "Network error reaching Gemini. Check your connection and try again.";
    }
    return "Generation failed. Check your Gemini key and try again.";
  }

  async function handleGenerateWithGemini() {
    if (genStatus === "running") return;
    // Re-check the guard at call time (parentAssetId is required as the
    // seed); the button is only rendered when this holds, but TS needs
    // the narrowing and a defensive bail can't hurt.
    if (!vs.parentAssetId) return;
    setGenStatus("running");
    setGenError(null);
    try {
      // parentAssetId is a slot identity, not a blob key. Resolve it to
      // the parent pane's actual imageRef so orphan-attached parents (where
      // imageRef ≠ slotKey) seed correctly.
      const scenes = piece?.storyboard?.scenes ?? [];
      const seedImageRef = resolveSlotKeyToImageRef(pieceId, vs.parentAssetId, scenes);
      if (!seedImageRef) {
        throw new ImageGenUnsupportedError(
          "Parent image not available — it may have been removed.",
        );
      }
      const result = await defaultImageGenClient.generateFromSeed({
        seedImageRef,
        prompt: effectivePromptText,
        targetImageRef: slotKey,
      });
      // Success — fill the pane. imageRef is a rendered key, so this
      // patch triggers a rebuild via affectsRender in AssetsStep.
      onPatch({
        imageRef: result.imageRef,
        fileMeta: {
          name: `generated.${mimeTypeToExt(result.mimeType)}`,
          type: result.mimeType,
          sizeBytes: result.sizeBytes,
        },
      });
      setGenStatus("idle");
    } catch (err) {
      // Failure — DO NOT call onPatch. The pane stays empty, the chain
      // (parentAssetId + imagePrompt) is untouched, and the error shows
      // inline until the next click clears it.
      setGenStatus("error");
      setGenError(friendlyMessage(err));
    }
  }

  // ── Filled state (asset uploaded) ────────────────────────────────
  if (ref && vs.fileMeta && !vs.skipped) {
    return (
      <div className="border-2 border-ink/20 bg-bone p-3">
        <div className="flex items-center gap-3">
          <div className="w-20 h-32 bg-ink flex-shrink-0 overflow-hidden">
            {previewUrl && !isVideoKind ? (
              <img
                src={previewUrl}
                alt=""
                className="w-full h-full object-cover"
              />
            ) : previewUrl && isVideoKind ? (
              <video
                src={previewUrl}
                muted
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-bone font-mono text-[10px]">
                {previewError ? "err" : "…"}
              </div>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-mono text-xs text-ink truncate flex items-center gap-2">
              <span className="truncate">{vs.fileMeta.name}</span>
              {isAITuned ? (
                <span
                  title="The prompt that produced this asset was AI-tuned by the Phase-3 planner."
                  className="font-mono text-[9px] uppercase tracking-widest border-2 border-ink bg-gold text-ink px-1 leading-tight flex-shrink-0"
                >
                  ✨
                </span>
              ) : null}
              {isStale ? (
                <span
                  title="Re-record changed this scene — the existing prompt may not match the new spoken content. Re-run Stage 2 in AssembleStep."
                  className="font-mono text-[9px] uppercase tracking-widest border-2 border-amber-600 bg-amber-100 text-amber-900 px-1 leading-tight flex-shrink-0"
                >
                  ⚠
                </span>
              ) : null}
            </div>
            <div className="font-mono text-[11px] text-ink/60 mt-0.5">
              {formatBytes(vs.fileMeta.sizeBytes)} · {vs.fileMeta.type || "unknown"}
            </div>
            <div className="flex gap-3 mt-2">
              <button
                onClick={() => inputRef.current?.click()}
                className="font-mono text-[11px] uppercase tracking-widest text-gold-deep hover:underline"
              >
                Replace
              </button>
              <button
                onClick={handleRemove}
                className="font-mono text-[11px] uppercase tracking-widest text-alert hover:underline"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={isVideoKind ? "video/*" : "image/*"}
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

  // ── Skipped state ────────────────────────────────────────────────
  if (vs.skipped) {
    return (
      <div className="border-2 border-ink/20 bg-bone/40 p-3 flex items-center justify-between">
        <span className="font-mono text-xs text-ink/60 italic">
          ⊘ Skipped (no asset for this pane)
        </span>
        <button
          onClick={handleSkipToggle}
          className="font-mono text-[11px] uppercase tracking-widest underline text-gold-deep"
        >
          Undo skip
        </button>
      </div>
    );
  }

  // ── Empty state ──────────────────────────────────────────────────
  const links = QUICK_LINKS[vs.kind] ?? [];
  return (
    <div className="border-2 border-ink/20 bg-bone p-3 space-y-3">
      {/* v0.29.0p — Missing-asset warning header. Pre-v0.29.0p the
          empty state had only a low-key dashed drop zone — users
          reported the pane "doesn't look like it needs anything",
          and the prompt block silently disappeared when no prompt
          was persisted (see the fallback computation above for
          the second half of that fix). The amber pill matches the
          existing "stale" badge palette in this file (amber-600
          border, amber-100 fill, amber-900 text) for visual
          consistency with other pane-level warnings. */}
      <div className="flex items-center gap-2 flex-wrap">
        <span
          title="This pane needs an asset. Upload one below, or copy the prompt and generate it externally."
          className="font-mono text-[10px] uppercase tracking-widest border-2 border-amber-600 bg-amber-100 text-amber-900 px-1.5 py-0.5"
        >
          ⚠ Missing asset
        </span>
        <span className="font-editorial italic text-[11px] text-ink/60">
          no {isVideoKind ? "video" : "image"} uploaded for this {pane} pane
        </span>
      </div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          // v0.18 — distinguish orphan drags from raw file drags so
          // we can show the right highlight color and skip the file
          // input on drop.
          if (isOrphanDrag(e)) {
            setOrphanDragOver(true);
            setDragging(false);
            e.dataTransfer.dropEffect = "move";
          } else {
            setDragging(true);
            setOrphanDragOver(false);
            e.dataTransfer.dropEffect = "copy";
          }
        }}
        onDragLeave={() => {
          setDragging(false);
          setOrphanDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          setOrphanDragOver(false);
          // v0.18 — try the orphan path first. If it returns true the
          // drop was handled (success OR mismatch flash); skip the
          // file-upload branch.
          if (applyOrphanDrop(e)) return;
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
          "px-3 py-6 border-4 border-dashed cursor-pointer transition-colors text-center",
          orphanDragOver
            ? "border-amber-600 bg-amber-100/60"
            : dragging
              ? "border-gold-deep bg-gold-glow/40"
              : "border-ink/30 bg-bone hover:bg-gold-glow/20",
        ].join(" ")}
      >
        {uploading ? (
          <div className="font-editorial italic text-ink/70 text-sm">
            Uploading…
          </div>
        ) : orphanDragOver ? (
          <div className="font-editorial italic text-amber-900 text-sm">
            Drop here to attach the orphaned asset
          </div>
        ) : (
          <>
            <div className="font-display uppercase tracking-tight text-base">
              Drop {isVideoKind ? "video" : "image"} for {pane}
            </div>
            <div className="font-editorial italic text-xs text-ink/60 mt-1">
              or click to browse · max {formatBytes(MAX_BYTES)}
            </div>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={isVideoKind ? "video/*" : "image/*"}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
            e.target.value = "";
          }}
          onClick={(e) => e.stopPropagation()}
        />
      </div>

      {dropFlashError ? (
        <div className="px-3 py-2 bg-amber-100 border-2 border-amber-600 font-mono text-xs text-amber-900">
          {dropFlashError}
        </div>
      ) : null}

      {uploadError ? (
        <div className="px-3 py-2 bg-alert/10 border-2 border-alert/40 font-mono text-xs text-alert">
          {uploadError}
        </div>
      ) : null}

      {/* Phase 8 — in-app "Generate with Gemini" for lineage children.
          Shown only on empty ai_image panes that have a parentAssetId
          (i.e. were scaffolded by "Generate next from this") AND a
          Gemini key is configured. Seeds from the parent's blob; stores
          the result at this pane's slot key. Placed above the external
          "Or generate externally" block — in-app generation is the
          primary path here; the copy-paste links remain as a fallback. */}
      {canGenerateWithGemini ? (
        <div className="border-2 border-gold-deep/40 bg-gold-glow/20 p-3 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="label-eyebrow">Continue the chain</span>
            <span className="font-editorial italic text-[11px] text-ink/60">
              generate this image from its parent, in-app
            </span>
          </div>
          <button
            onClick={() => void handleGenerateWithGemini()}
            disabled={genStatus === "running"}
            className="font-mono text-[11px] uppercase tracking-widest border-2 border-ink bg-gold text-ink px-3 py-1 hover:bg-gold-glow disabled:opacity-50"
          >
            {genStatus === "running" ? "Generating…" : "✨ Generate with Gemini"}
          </button>
          {genStatus === "error" && genError ? (
            <p className="text-red-500 text-xs">{genError}</p>
          ) : null}
        </div>
      ) : null}

      {/* Prompt copy block.
          v0.29.0p — Gated on effectivePromptText (which falls back to
          a runtime heuristic when no prompt is persisted on the
          VisualSource), so legacy pieces and edge-case kind flips
          still get a copy-pasteable prompt + external links. The
          provenance badge picks the same "Default" pill for both
          a persisted heuristic prompt and a runtime fallback —
          they're functionally the same prompt, the only difference
          is whether the seed action ran. */}
      {effectivePromptText ? (
        <div className="border-2 border-ink/10 bg-ink/[0.02] p-3 space-y-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="label-eyebrow">Or generate externally</span>
              {/* v0.16 — provenance badge.
                  v0.17 — adds "stale" amber state.
                  v0.29.0p — isFallback collapses into the existing
                  "Default" branch (heuristic and fallback look the
                  same to the user — both are the local heuristic
                  builder's output). */}
              {isAITuned ? (
                <span
                  title="This prompt was sharpened by the Phase-3 asset-prompt planner using transcript context."
                  className="font-mono text-[10px] uppercase tracking-widest border-2 border-ink bg-gold text-ink px-1.5 py-0.5"
                >
                  ✨ AI-tuned
                </span>
              ) : isStale ? (
                <span
                  title="Re-record changed this scene — the existing prompt may not match the new spoken content. Re-run Stage 2 in AssembleStep to refresh."
                  className="font-mono text-[10px] uppercase tracking-widest border-2 border-amber-600 bg-amber-100 text-amber-900 px-1.5 py-0.5"
                >
                  ⚠ Re-record changed this scene
                </span>
              ) : (
                <span
                  title={
                    isFallback
                      ? "Default prompt computed from this scene's transcript at render time. Click 'Regenerate via AI' to sharpen, or copy as-is."
                      : "Default prompt from the local heuristic. Run Stage 2 in AssembleStep, or click 'Regenerate via AI' below, to sharpen."
                  }
                  className="font-mono text-[10px] uppercase tracking-widest border-2 border-ink/40 bg-bone text-ink/60 px-1.5 py-0.5"
                >
                  Default
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleCopyPrompt}
                className="font-mono text-[11px] uppercase tracking-widest border-2 border-ink px-2 py-0.5 hover:bg-gold-glow"
              >
                {copied ? "✓ copied" : "copy prompt"}
              </button>
              <details className="relative">
                <summary
                  className="cursor-pointer font-mono text-[11px] uppercase tracking-widest border-2 border-ink/60 bg-bone px-2 py-0.5 hover:bg-gold-glow list-none"
                >
                  ✨ Regenerate via AI ▾
                </summary>
                <div className="absolute right-0 mt-1 z-10 w-72 border-2 border-ink bg-bone shadow-hard-sm p-3 space-y-2">
                  <p className="font-editorial italic text-[11px] text-ink/70 leading-snug">
                    Re-runs the asset-prompt planner just for this pane, using
                    transcript context. Doesn't touch your uploaded files.
                  </p>
                  {hasAiKey ? (
                    <button
                      onClick={handleRegenAuto}
                      disabled={regenerating}
                      className="w-full font-mono text-[11px] uppercase tracking-widest border-2 border-ink bg-gold text-ink px-2 py-1 hover:bg-gold-glow disabled:opacity-50"
                    >
                      {regenerating ? "Running…" : "★ One-click run"}
                    </button>
                  ) : (
                    <p className="font-mono text-[11px] text-ink/60">
                      No AI key — use the manual fallback below.
                    </p>
                  )}
                  <div className="border-t-2 border-ink/10 pt-2 space-y-1">
                    <button
                      onClick={() => {
                        void handleRegenCopyPrompt();
                        setRegenManualOpen(true);
                      }}
                      className="w-full font-mono text-[10px] uppercase tracking-widest border-2 border-ink/60 bg-bone text-ink px-2 py-1 hover:bg-gold-glow"
                    >
                      ⎘ Copy planner prompt
                    </button>
                    {regenManualOpen ? (
                      <>
                        <textarea
                          value={regenManualText}
                          onChange={(e) => setRegenManualText(e.target.value)}
                          rows={4}
                          placeholder="Paste the AI's JSON response here…"
                          className="w-full font-mono text-[10px] p-1.5 border-2 border-ink/40 bg-bone"
                        />
                        <button
                          onClick={handleRegenApplyManual}
                          className="w-full font-mono text-[10px] uppercase tracking-widest border-2 border-ink bg-gold text-ink px-2 py-1 hover:bg-gold-glow"
                        >
                          ✓ Apply pasted answer
                        </button>
                      </>
                    ) : null}
                  </div>
                  {regenError ? (
                    <p className="font-mono text-[10px] text-alert">
                      {regenError}
                    </p>
                  ) : null}
                </div>
              </details>
            </div>
          </div>
          <pre className="font-mono text-[11px] text-ink/80 whitespace-pre-wrap leading-snug max-h-32 overflow-y-auto">
            {effectivePromptText}
          </pre>
          {links.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {links.map((l) => (
                <a
                  key={l.url}
                  href={l.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-[11px] uppercase tracking-wider underline text-gold-deep hover:text-ink"
                  title={l.tone}
                >
                  ↗ {l.label}
                </a>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <button
        onClick={handleSkipToggle}
        className="font-mono text-[11px] uppercase tracking-widest underline text-ink/50 hover:text-ink"
      >
        ⊘ Skip this pane
      </button>
    </div>
  );
}

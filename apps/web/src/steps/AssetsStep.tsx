// Step 07 — Assets.
//
// Two sections:
//   A. Master footage — one continuous talking-head recording. Stored
//      in IndexedDB at `${pieceId}/master`. Reused as the base layer
//      for every scene that uses a master_video VisualSource.
//   B. Per-scene VisualSource uploads — one card per scene, with one
//      <PaneAssetUpload> per pane that needs an asset.
//
// v0.15: slots are DERIVED from each scene's VisualSources
// (primary / secondary / tertiary) instead of TREATMENT_SLOT_MAP. The
// lazy migration from v0.14 happens in the persist `migrate` hook
// at hydration time, not here.

import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  formatFraming,
  formatMs,
  isSceneAssetReady,
  type FramingRect,
  type MasterFootage,
  type OrphanedAsset,
  type Scene,
  type VisualSource,
} from "@reelchain/shared";
import { usePieceStore } from "../store/piece.ts";
import { Button } from "../components/ui/Button.tsx";
import { Card } from "../components/ui/Card.tsx";
import { PaneAssetUpload } from "../components/ui/PaneAssetUpload.tsx";
import { PolaroidImageEditor } from "../components/ui/PolaroidImageEditor.tsx";
import { MasterOnlySceneSuggestion } from "../components/ui/MasterOnlySceneSuggestion.tsx";
import { MasterChangeBanner } from "../components/ui/MasterChangeBanner.tsx";
import { MasterFootageCropper } from "../components/ui/MasterFootageCropper.tsx";
import { ReplaceMasterModal } from "../components/ui/ReplaceMasterModal.tsx";
import { TranscribeMasterPanel } from "../components/ui/TranscribeMasterPanel.tsx";
import {
  deleteBlob,
  formatBytes,
  getBlobAsObjectURL,
  putBlob,
} from "../lib/blobStore.ts";
import { ORPHAN_DRAG_MIME } from "../lib/orphanDnd.ts";
import { buildImageLineageChains } from "../lib/imageLineage.ts";
import { ImageLineagePanel } from "../components/ui/ImageLineagePanel.tsx";
// v0.19 — Phase-7 §3: hoisted rebuild hook. Pane patches that affect
// the rendered HTML (uploads, kind changes, fitFocus, kenBurns,
// objectFit, skipped, orphan attaches) trigger a microtask rebuild so
// `piece.assembledReel` is current by the time the user navigates to
// AssembleStep — closing the user-reported "Preview Card vanishes
// after asset uploads" loop.
import { useRebuildAssembledReel } from "../lib/useRebuildAssembledReel.ts";

const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

/**
 * v0.19 — Phase-7 §3.A: decide whether a VisualSource patch affects
 * the rendered HTML (and therefore needs an iframe rebuild) or only
 * mutates metadata fields that the deterministic renderer ignores.
 *
 * Render-affecting (anything not in this set): kind, imageRef,
 * videoRef, fileMeta, cssAnimationId, cssAnimationProps, kenBurns,
 * objectFit, fitFocus, skipped — i.e. everything that
 * compositionRenderer.ts actually reads to lay out a pane.
 *
 * Non-render-affecting (this set): the prompt strings and their
 * provenance tags. The renderer never reads these — they're metadata
 * for the user's own copy-paste workflow. Typing into a prompt
 * textarea fires patchScenePane on every keystroke; rebuilding the
 * iframe per keystroke would be a bug, hence the gate.
 *
 * Default: any unknown key returns true. Over-rebuilding is cheap;
 * missing a rebuild is the bug we're fixing.
 *
 * Note: v0.18 of the spec listed `imageMeta` / `videoMeta` here, but
 * the actual VisualSource type uses a single `fileMeta` field which
 * is render-affecting (the renderer uses it to pick the asset's file
 * extension). So fileMeta stays out of this set on purpose.
 */
const NON_RENDERED_KEYS: ReadonlySet<keyof VisualSource> = new Set<
  keyof VisualSource
>([
  "imagePrompt",
  "videoPrompt",
  "stockSearchQuery",
  "imagePromptSource",
  "videoPromptSource",
  "stockSearchQuerySource",
  "parentAssetId",   // lineage metadata — renderer never reads this
]);

function affectsRender(patch: Partial<VisualSource>): boolean {
  const keys = Object.keys(patch) as Array<keyof VisualSource>;
  if (keys.length === 0) return false;
  return keys.some((k) => !NON_RENDERED_KEYS.has(k));
}

export function AssetsStep() {
  const navigate = useNavigate();
  const piece = usePieceStore((s) => s.piece);
  const setMasterFootage = usePieceStore((s) => s.setMasterFootage);
  const setMasterFootageFraming = usePieceStore(
    (s) => s.setMasterFootageFraming,
  );
  const patchScenePane = usePieceStore((s) => s.patchScenePane);
  const setSceneCaption = usePieceStore((s) => s.setSceneCaption);
  // v0.28.0g — addAssetSlot powers the MasterOnlySceneSuggestion
  // affordance on master-only scenes.
  const addAssetSlot = usePieceStore((s) => s.addAssetSlot);
  // v0.17 — Phase-4 orphaned-assets tray actions.
  const removeOrphanedAsset = usePieceStore((s) => s.removeOrphanedAsset);
  // v0.38-phase-7 — "Generate next from this" chaining action.
  const scaffoldLinkedImageScene = usePieceStore(
    (s) => s.scaffoldLinkedImageScene,
  );
  // v0.19 — Phase-7 §3: hoisted rebuild hook. The master-footage
  // upload path (setMasterFootage → runFullDerivation) already runs
  // the renderer internally, so we only call this from per-pane
  // patches and orphan attaches — both of which previously left
  // assembledReel undefined with no consumer-side rebuild.
  const rebuildAssembledReel = useRebuildAssembledReel();

  /**
   * v0.19 — Wrapper around patchScenePane that fires a microtask
   * rebuild after render-affecting patches. queueMicrotask defers
   * just past the synchronous Zustand `set` so all subscribers have
   * settled before the hook reads `getState()` again — practical
   * effect: zero observable delay, but no race with downstream
   * consumers.
   */
  const handlePatchPane = (
    sceneId: string,
    pane: "primary" | "secondary" | "tertiary",
    patch: Partial<VisualSource>,
  ) => {
    patchScenePane(sceneId, pane, patch);
    if (affectsRender(patch)) {
      queueMicrotask(rebuildAssembledReel);
    }
  };

  // v0.28.0d — Replace-master-video confirmation modal.
  //
  // When a master video already exists on the piece and the user
  // uploads a new one, MasterFootageSection's onSet fires with the
  // newly-built MasterFootage. We DON'T commit it directly — we
  // stage it in `pendingReplacement` and surface a modal asking the
  // user whether to reset derived state (assemblerState + scene
  // anchors) or keep it. The modal commits via setMasterFootage with
  // the chosen options.resetDerivedState flag.
  //
  // First-upload (no existing video) → modal is skipped; we commit
  // directly with resetDerivedState: false (no derived state exists
  // to clear).
  //
  // Clearing the master video (`undefined`) bypasses the modal as
  // well — that's a deliberate "I know what I'm doing" action, not
  // a swap.
  //
  // The modal's [Esc] / cancel paths discard the staged footage —
  // the new upload is dropped and the user can re-upload if it was
  // an accident. We do NOT call setMasterFootage in that path.
  const [pendingReplacement, setPendingReplacement] = useState<
    MasterFootage | undefined
  >(undefined);

  const handleSetMasterFootage = (footage: MasterFootage | undefined) => {
    // First-upload or clearing → commit directly.
    if (!piece.masterFootage || !footage) {
      setMasterFootage(footage, { resetDerivedState: false });
      return;
    }
    // Re-upload over an existing video → stage and surface modal.
    setPendingReplacement(footage);
  };

  const commitReplacement = (resetDerivedState: boolean) => {
    if (!pendingReplacement) return;
    setMasterFootage(pendingReplacement, { resetDerivedState });
    setPendingReplacement(undefined);
  };

  const cancelReplacement = () => {
    // Discard the staged footage. The original master stays.
    setPendingReplacement(undefined);
  };

  const readyCount = useMemo(
    () => piece.storyboard.scenes.filter((s) => isSceneAssetReady(s)).length,
    [piece.storyboard.scenes],
  );
  const { chains: lineageChains, orphans: lineageOrphans } = useMemo(
    () => buildImageLineageChains(piece.id, piece.storyboard.scenes),
    [piece.id, piece.storyboard.scenes],
  );
  const totalCount = piece.storyboard.scenes.length;
  const allReady = totalCount > 0 && readyCount === totalCount;
  const noScenes = totalCount === 0;

  return (
    <div className="animate-fade-in-up space-y-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <div className="label-eyebrow">Step 07 · Production</div>
          <h1 className="text-5xl mt-1">Gather your assets.</h1>
          <p className="font-editorial italic text-ink/70 mt-2 max-w-2xl">
            Upload your master talking-head recording. For every scene
            pane that needs an image or video, drop one in or copy the
            AI prompt and generate it externally.
          </p>
        </div>
        {!noScenes ? (
          <div
            className={[
              "border-2 border-ink px-3 py-2 font-mono text-[11px] uppercase tracking-widest whitespace-nowrap",
              allReady
                ? "bg-ink text-bone shadow-hard-sm"
                : "bg-bone text-ink",
            ].join(" ")}
          >
            {readyCount}/{totalCount} ready
          </div>
        ) : null}
      </header>

      {/* ── v0.17: Phase-4 master-change banner ──────────────────── */}
      <MasterChangeBanner piece={piece} />

      {/* ── v0.17: Phase-4 orphaned-assets tray ──────────────────── */}
      <OrphanedAssetsTray
        piece={piece}
        scenes={piece.storyboard.scenes}
        onAttach={(orphan, targetSceneId, targetPaneSlot) => {
          // Reattach to the chosen scene/pane. The fileMimeType hint
          // tells us which kind of ref to write.
          const isVideo = orphan.fileMimeType?.startsWith("video/");
          patchScenePane(targetSceneId, targetPaneSlot, {
            ...(isVideo
              ? { videoRef: orphan.fileRef }
              : { imageRef: orphan.fileRef }),
          });
          removeOrphanedAsset(orphan.fileRef);
          // v0.19 — Phase-7 §3.B: orphan-attach is a pane patch with
          // an asset ref — definitionally render-affecting. Fire the
          // same microtask rebuild as the typed-in path so navigating
          // back to AssembleStep finds a fresh cache.
          queueMicrotask(rebuildAssembledReel);
        }}
        onDelete={(orphan) => {
          // Delete the underlying IndexedDB blob then drop the entry.
          // Errors (e.g. blob already absent) are non-fatal.
          void deleteBlob(orphan.fileRef).catch(() => {});
          removeOrphanedAsset(orphan.fileRef);
        }}
        onDismiss={(orphan) => {
          // Keep blob in IndexedDB; just drop the tray entry.
          removeOrphanedAsset(orphan.fileRef);
        }}
      />

      {/* ── A. Master footage ─────────────────────────────────── */}
      <MasterFootageSection
        pieceId={piece.id}
        masterFootage={piece.masterFootage}
        onSet={handleSetMasterFootage}
        onSetFraming={setMasterFootageFraming}
      />

      {/* v0.28.0d — Replace-master-video confirmation modal. Only
          renders when a re-upload is staged via handleSetMasterFootage. */}
      {pendingReplacement ? (
        <ReplaceMasterModal
          onConfirmReset={() => commitReplacement(true)}
          onKeepDerived={() => commitReplacement(false)}
          onCancel={cancelReplacement}
        />
      ) : null}

      {/* ── A.5. Master video transcript ───────────────────────── */}
      <TranscribeMasterPanel piece={piece} />

      {/* ── A.6. Image lineage chains ─────────────────────────── */}
      {(lineageChains.length > 0 || lineageOrphans.length > 0) && (
        <ImageLineagePanel chains={lineageChains} orphans={lineageOrphans} piece={piece} />
      )}

      {/* ── B. Per-scene assets ───────────────────────────────── */}
      {noScenes ? (
        <Card eyebrow="No scenes yet">
          <p className="font-editorial italic text-ink/70">
            You haven't built a storyboard yet. Head back to{" "}
            <button
              onClick={() => navigate(`/piece/${piece.id}/storyboard`)}
              className="text-gold-deep underline underline-offset-2 hover:no-underline"
            >
              Step 06 · Storyboard
            </button>{" "}
            to segment your script into scenes first.
          </p>
        </Card>
      ) : (
        <div className="space-y-6">
          {piece.storyboard.scenes.map((scene) => (
            <SceneAssetsCard
              key={scene.id}
              scene={scene}
              pieceId={piece.id}
              onPatchPane={(pane, patch) =>
                handlePatchPane(scene.id, pane, patch)
              }
              onCaption={(text) => setSceneCaption(scene.id, text)}
              onAddSlot={addAssetSlot}
              onScaffoldLinked={scaffoldLinkedImageScene}
            />
          ))}
        </div>
      )}

      <div className="flex justify-end pt-4 border-t-2 border-ink/10">
        <Button
          variant="gold"
          disabled={noScenes}
          onClick={() => navigate(`/piece/${piece.id}/assemble`)}
        >
          {allReady ? "Continue to Assemble →" : "Skip ahead to Assemble →"}
        </Button>
      </div>
    </div>
  );
}

// ── Per-scene card (v0.15) ────────────────────────────────────────

function SceneAssetsCard({
  scene,
  pieceId,
  onPatchPane,
  onCaption,
  onAddSlot,
  onScaffoldLinked,
}: {
  scene: Scene;
  pieceId: string;
  onPatchPane: (
    pane: "primary" | "secondary" | "tertiary",
    patch: Partial<VisualSource>,
  ) => void;
  onCaption: (text: string) => void;
  // v0.28.0g — handler for the master-only-scene affordance. Wired
  // to the addAssetSlot store action by the parent step.
  onAddSlot?: (
    sceneId: string,
    paneSlot: "primary" | "secondary" | "tertiary",
    kind: "ai_image" | "stock_image" | "ai_video" | "stock_video",
  ) => void;
  // v0.38-phase-7 — "Generate next from this" chaining. Appends a new
  // scene pre-filled with the parent's slot key + prompt.
  onScaffoldLinked?: (parentSlotKey: string, imagePrompt: string) => void;
}) {
  const composition = scene.composition ?? "solo";
  const ready = isSceneAssetReady(scene);
  const captionDefault = (scene.voice ?? "").slice(0, 40);
  const captionValue = scene.captionText ?? captionDefault;

  // Build the list of panes (with their roles) so we can render one
  // <PaneAssetUpload> per pane that needs an upload, plus indicators
  // for panes that DON'T (master_video, css_animation, none).
  const panes: Array<{
    role: "primary" | "secondary" | "tertiary";
    vs: VisualSource;
  }> = [];
  if (scene.primary) panes.push({ role: "primary", vs: scene.primary });
  if (scene.secondary) panes.push({ role: "secondary", vs: scene.secondary });
  if (scene.tertiary) panes.push({ role: "tertiary", vs: scene.tertiary });

  return (
    <div className="border-2 border-ink bg-bone shadow-hard-sm p-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 mb-4 pb-3 border-b-2 border-ink/10">
        <div className="flex items-baseline gap-3 min-w-0">
          <span className="font-mono text-xs text-ink/40 whitespace-nowrap">
            #{String(scene.index).padStart(2, "0")}
          </span>
          <span className="bg-bone text-ink border-2 border-ink px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest whitespace-nowrap">
            {composition}
          </span>
          <span className="font-editorial italic text-sm text-ink/70 truncate">
            {scene.voice}
          </span>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          <span className="font-mono text-[11px] text-ink/60 whitespace-nowrap">
            {scene.durationSec}s
          </span>
          {ready ? (
            <span className="bg-ink text-bone px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-ink whitespace-nowrap">
              ✓ ready
            </span>
          ) : (
            <span className="bg-gold-glow text-ink px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest border-2 border-ink whitespace-nowrap">
              ⌛ pending
            </span>
          )}
        </div>
      </div>

      {/* Caption text editor */}
      <label className="block mb-4">
        <span className="label-eyebrow">Caption text (overlay)</span>
        <input
          type="text"
          value={captionValue}
          onChange={(e) => onCaption(e.target.value)}
          maxLength={120}
          placeholder={captionDefault}
          className="block w-full mt-2 font-mono text-sm p-2 border-2 border-ink bg-bone focus:outline-none focus:bg-gold-glow/30"
        />
        <span className="font-editorial italic text-[11px] text-ink/50 mt-1 block">
          Default: first 40 characters of your voiceover. Renders in the
          React caption overlay (Phase 1).
        </span>
      </label>

      {/* Per-pane controls */}
      {panes.length === 0 ? (
        <p className="font-editorial italic text-xs text-ink/50">
          No panes configured. Use Storyboard step to set composition.
        </p>
      ) : (
        <div className="space-y-3">
          {panes.map(({ role, vs }) => (
            <div key={role}>
              <div className="label-eyebrow mb-1">
                {role} · {vs.kind}
              </div>
              <PaneRenderer
                pieceId={pieceId}
                sceneId={scene.id}
                pane={role}
                vs={vs}
                onPatch={(patch) => onPatchPane(role, patch)}
              />
              {/* v0.38-phase-7 — "Generate next from this" appears on
                  ai_image panes that have an uploaded image. Creates a
                  new scene pre-filled with parentAssetId + imagePrompt. */}
              {vs.kind === "ai_image" && vs.imageRef && onScaffoldLinked && (
                <button
                  className="mt-2 font-mono text-[11px] border border-ink/30 px-2 py-1 text-ink/60 hover:border-ink hover:text-ink transition-colors whitespace-nowrap"
                  onClick={() =>
                    onScaffoldLinked(
                      `${pieceId}/scene-${scene.id}-${role}`,
                      vs.imagePrompt ?? "",
                    )
                  }
                >
                  Generate next from this →
                </button>
              )}
            </div>
          ))}
          {/* v0.28.0g — Master-only affordance. Shows when the scene's
              ONLY visible content is the master video, i.e. composition
              expects master to fill the frame (solo / lower_third) AND
              primary is master_video AND there's no secondary asset.
              Click → addAssetSlot() flips composition + seeds a
              heuristic prompt; the user lands back here with the
              standard asset upload UI for the new pane. */}
          {(() => {
            const compIsMasterOnly =
              composition === "solo" || composition === "lower_third";
            const primaryIsMaster = scene.primary?.kind === "master_video";
            const noSecondary =
              !scene.secondary || scene.secondary.kind === "none";
            if (
              onAddSlot &&
              compIsMasterOnly &&
              primaryIsMaster &&
              noSecondary
            ) {
              return (
                <MasterOnlySceneSuggestion
                  scene={scene}
                  onAdd={(sceneId, kind) =>
                    onAddSlot(sceneId, "secondary", kind)
                  }
                />
              );
            }
            return null;
          })()}
        </div>
      )}
    </div>
  );
}

/**
 * Switch on VisualSourceKind: only image/video kinds get the upload
 * UI; master_video, css_animation, and none get a small indicator.
 */
function PaneRenderer({
  pieceId,
  sceneId,
  pane,
  vs,
  onPatch,
}: {
  pieceId: string;
  sceneId: string;
  pane: "primary" | "secondary" | "tertiary";
  vs: VisualSource;
  onPatch: (patch: Partial<VisualSource>) => void;
}) {
  if (
    vs.kind === "ai_image" ||
    vs.kind === "stock_image" ||
    vs.kind === "ai_video" ||
    vs.kind === "stock_video"
  ) {
    return (
      <PaneAssetUpload
        pieceId={pieceId}
        sceneId={sceneId}
        pane={pane}
        vs={vs}
        onPatch={onPatch}
      />
    );
  }
  if (vs.kind === "master_video") {
    return (
      <div className="border-2 border-ink/20 bg-ink/[0.03] p-3 font-mono text-xs text-ink/70 italic">
        Uses your master footage (uploaded in Section A above). No
        per-scene upload needed.
      </div>
    );
  }
  if (vs.kind === "css_animation") {
    const id = vs.cssAnimationId ?? "(unset)";
    // v0.28.0g — for anchored_polaroid, render the inline image
    // editor right here in AssetsStep instead of forcing the user
    // to navigate back to StoryboardStep just to drop in the
    // generated photo. Same component, same blob namespace, same
    // imagePrompt plumbing as StoryboardStep's polaroid field.
    if (id === "anchored_polaroid") {
      const props = (vs.cssAnimationProps ?? {}) as Record<string, unknown>;
      const currentImage =
        typeof props.image === "string" ? props.image : undefined;
      const imagePrompt =
        typeof props.imagePrompt === "string" ? props.imagePrompt : undefined;
      const imagePromptSource =
        props.imagePromptSource === "ai"
          ? "ai"
          : props.imagePromptSource === "heuristic"
            ? "heuristic"
            : undefined;
      return (
        <div className="space-y-2">
          <div className="font-mono text-[11px] text-ink/60">
            Polaroid image — generate, then drop in:
          </div>
          <PolaroidImageEditor
            sceneId={sceneId}
            currentValue={currentImage}
            imagePrompt={imagePrompt}
            imagePromptSource={imagePromptSource}
            onChange={(newValue) => {
              // Merge into cssAnimationProps; preserve siblings.
              const next = { ...props };
              if (newValue === undefined) {
                delete next.image;
              } else {
                next.image = newValue;
              }
              onPatch({ cssAnimationProps: next });
            }}
          />
        </div>
      );
    }
    return (
      <div className="border-2 border-ink/20 bg-ink/[0.03] p-3 font-mono text-xs text-ink/70">
        CSS animation: <span className="text-gold-deep">{id}</span>. Edit
        props in <em>Storyboard</em>.
      </div>
    );
  }
  // none
  return (
    <div className="border-2 border-ink/20 bg-ink/[0.03] p-3 font-mono text-xs text-ink/50 italic">
      Empty pane (kind = none).
    </div>
  );
}

// ── Master footage section (preserved verbatim from v0.14) ─────────
//
// v0.34 — exported (was internal-only) so QuickStartPage can reuse
// the same uploader UI. Shape is unchanged; the only effect of this
// export is that the symbol is now importable from outside this file.

export function MasterFootageSection({
  pieceId,
  masterFootage,
  onSet,
  onSetFraming,
}: {
  pieceId: string;
  masterFootage: ReturnType<typeof usePieceStore.getState>["piece"]["masterFootage"];
  // v0.28.0d — section calls onSet with a single arg; the parent
  // (AssetsStep) wraps it to surface the replace-master modal when
  // an existing video is being swapped. Section doesn't see / care
  // about the resetDerivedState options arg.
  onSet: (footage: MasterFootage | undefined) => void;
  onSetFraming: (framing: FramingRect | undefined) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [cropperUrl, setCropperUrl] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    if (masterFootage?.fileRef) {
      getBlobAsObjectURL(masterFootage.fileRef).then((u) => {
        if (cancelled) {
          if (u) URL.revokeObjectURL(u);
          return;
        }
        if (u) {
          url = u;
          setPreviewUrl(u);
        }
      });
    } else {
      setPreviewUrl(null);
    }
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [masterFootage?.fileRef]);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    if (masterFootage?.fileRef) {
      getBlobAsObjectURL(masterFootage.fileRef).then((u) => {
        if (cancelled) {
          if (u) URL.revokeObjectURL(u);
          return;
        }
        if (u) {
          url = u;
          setCropperUrl(u);
        }
      });
    } else {
      setCropperUrl(null);
    }
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [masterFootage?.fileRef]);

  async function handleFile(file: File) {
    setUploadError(null);
    if (!file.type.startsWith("video/")) {
      setUploadError("Master footage must be a video file (mp4, webm, mov).");
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setUploadError(
        `File is ${formatBytes(file.size)}. Max master footage is ${formatBytes(MAX_VIDEO_BYTES)}.`,
      );
      return;
    }
    setUploading(true);
    try {
      const meta = await readVideoMeta(file);
      const key = `${pieceId}/master`;
      await putBlob(key, file);
      onSet({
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

  async function handleRemove() {
    if (masterFootage?.fileRef) {
      deleteBlob(masterFootage.fileRef).catch(() => {});
    }
    onSet(undefined);
  }

  if (masterFootage) {
    // v0.36-phase-B10.8 — defensive guard. MasterFootage's type
    // declares fileMeta as required, but in practice it can land
    // undefined at runtime: vault-restored pieces from before the
    // current shape, IDB rows mutated by older versions, or any
    // `as MasterFootage` cast that bypassed type safety. Pre-B10.8
    // this hit `m.name` at line 697 and white-screened the route.
    // Now we render a recovery prompt that lets the user either
    // remove the bad reference (preferred — re-upload from scratch)
    // or replace it (if they still have the source file). Either
    // outcome restores a valid fileMeta via the existing onSet/
    // handleFile path.
    if (!masterFootage.fileMeta) {
      return (
        <Card eyebrow="A · Master footage">
          <div className="border-2 border-alert/40 bg-alert/5 p-4">
            <div className="font-mono text-sm text-alert mb-2">
              Master footage metadata is missing.
            </div>
            <p className="font-editorial italic text-xs text-ink/70 mb-3 leading-snug">
              This piece has a master video reference
              {masterFootage.fileRef ? (
                <>
                  {" "}
                  ({" "}
                  <span className="font-mono text-[11px]">
                    {masterFootage.fileRef}
                  </span>{" "}
                  )
                </>
              ) : null}{" "}
              but the metadata that the UI needs (name, dimensions,
              duration) wasn't saved with it. Most often this is from
              an older piece that pre-dates the current schema, or a
              vault sync that didn't carry the metadata across.
              Re-upload the master to fix it — the file content is
              still in IndexedDB, but the editor needs the metadata
              re-attached.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => inputRef.current?.click()}
                className="font-mono text-[11px] uppercase tracking-widest text-gold-deep hover:underline underline-offset-2"
              >
                Re-upload
              </button>
              <button
                onClick={handleRemove}
                className="font-mono text-[11px] uppercase tracking-widest text-ink/60 hover:text-ink hover:underline underline-offset-2"
              >
                Remove broken reference
              </button>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
                e.target.value = "";
              }}
            />
            {uploadError ? (
              <p className="mt-3 font-mono text-xs text-alert">{uploadError}</p>
            ) : null}
          </div>
        </Card>
      );
    }
    const m = masterFootage.fileMeta;
    return (
      <Card eyebrow="A · Master footage">
        <div className="flex flex-col sm:flex-row gap-4">
          <div className="w-full sm:w-72 flex-shrink-0">
            <div className="aspect-[9/16] border-2 border-ink shadow-hard-sm bg-ink overflow-hidden">
              {previewUrl ? (
                <video
                  src={previewUrl}
                  controls
                  className="w-full h-full object-cover"
                  playsInline
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-bone font-mono text-xs">
                  loading…
                </div>
              )}
            </div>
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-mono text-sm text-ink truncate">{m.name}</div>
            <dl className="mt-3 grid grid-cols-2 gap-y-1 font-mono text-[11px] uppercase tracking-widest text-ink/70 max-w-xs">
              <dt>Size</dt>
              <dd className="text-ink">{formatBytes(m.sizeBytes)}</dd>
              <dt>Duration</dt>
              <dd className="text-ink">{formatMs(m.durationMs)}</dd>
              <dt>Resolution</dt>
              <dd className="text-ink">
                {m.width}×{m.height}
              </dd>
            </dl>
            {(m.width / m.height).toFixed(2) !== (9 / 16).toFixed(2) ? (
              <p className="mt-3 font-editorial italic text-xs text-alert">
                ⚠ This isn't 9:16 vertical. The reel will still play with a
                default cover-fit crop, but you'll want to adjust the
                framing below to pick the region you want.
              </p>
            ) : null}
            <div className="flex gap-3 mt-4">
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

        {cropperUrl && m.width > 0 && m.height > 0 ? (
          <details className="mt-4 group">
            <summary className="cursor-pointer text-xs font-mono uppercase tracking-widest text-ink/60 hover:text-ink select-none flex items-center gap-2">
              <span className="inline-block group-open:rotate-90 transition-transform">
                ▸
              </span>
              <span>Adjust framing</span>
              {masterFootage.framing ? (
                <span className="text-gold-deep">· custom</span>
              ) : (
                <span className="text-ink/40">· default (cover-fit)</span>
              )}
            </summary>
            <div className="mt-3 p-3 border-2 border-ink/10 bg-bone/40">
              <p className="text-xs font-editorial italic text-ink/70 mb-3 leading-snug">
                Drag the corners to resize the 9:16 crop. Drag inside the
                rectangle to reposition. The rule-of-thirds gridlines help
                you place your subject's head — the typical talking-head
                framing puts the eyeline at the upper-third intersection.
              </p>
              <MasterFootageCropper
                videoUrl={cropperUrl}
                sourceWidth={m.width}
                sourceHeight={m.height}
                framing={masterFootage.framing}
                onChange={(framing) => onSetFraming(framing)}
              />
              <div className="mt-3 flex flex-wrap gap-3 items-center text-xs">
                <button
                  type="button"
                  className="underline text-ink/60 hover:text-ink font-mono uppercase tracking-widest text-[11px]"
                  onClick={() => onSetFraming(undefined)}
                >
                  Reset to default
                </button>
                <span className="text-ink/40 font-mono">
                  {formatFraming(masterFootage.framing)}
                </span>
              </div>
            </div>
          </details>
        ) : null}
        <input
          ref={inputRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
            e.target.value = "";
          }}
        />
      </Card>
    );
  }

  return (
    <Card eyebrow="A · Master footage">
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
          "px-6 py-12 border-4 border-dashed cursor-pointer transition-colors text-center",
          dragging
            ? "border-gold-deep bg-gold-glow/40"
            : "border-ink/30 bg-bone hover:bg-gold-glow/20",
        ].join(" ")}
      >
        {uploading ? (
          <div className="font-editorial italic text-ink/70">
            Uploading… large videos may take a few seconds.
          </div>
        ) : (
          <>
            <div className="font-display text-4xl uppercase tracking-tight">
              Drop your master video
            </div>
            <div className="font-editorial italic text-sm text-ink/70 mt-2">
              One continuous talking-head recording · 9:16 vertical preferred ·
              up to {formatBytes(MAX_VIDEO_BYTES)}
            </div>
            <div className="font-mono text-xs text-ink/50 mt-3">
              or click to browse
            </div>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="video/*"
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
        <div className="mt-3 px-3 py-2 bg-alert/10 border-2 border-alert/40 font-mono text-xs text-alert">
          {uploadError}
        </div>
      ) : null}
      <p className="font-editorial italic text-xs text-ink/60 mt-3">
        Don't have footage yet? You can come back to this step anytime —
        Reelchain saves your asset choices.
      </p>
    </Card>
  );
}

// ── Helpers ─────────────────────────────────────────────────────────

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

// ─────────────────────────────────────────────────────────────────
// v0.17 — Orphaned Assets Tray (Phase 4 §I)
// ─────────────────────────────────────────────────────────────────
//
// When a master-change diff classifies an old scene as "removed",
// the merge moves any uploaded asset (imageRef/videoRef) on that
// scene into piece.orphanedAssets so the user doesn't lose work.
// This tray surfaces the entries with three actions per orphan:
//
//   - Attach to scene: dropdown of (scene, pane) targets; on pick,
//     calls patchScenePane and removes from the tray.
//   - Delete file:    deletes the IndexedDB blob, then drops the
//                     tray entry. Confirmation required.
//   - Dismiss:        removes the tray entry but keeps the file in
//                     IndexedDB.
//
// Drag-and-drop is explicitly out of scope for v0.17 (spec §O); the
// dropdown is the simpler path. Hidden when the tray is empty.

interface OrphanedAssetsTrayProps {
  piece: { id: string; orphanedAssets?: OrphanedAsset[] };
  scenes: Scene[];
  onAttach: (
    orphan: OrphanedAsset,
    targetSceneId: string,
    targetPaneSlot: "primary" | "secondary" | "tertiary",
  ) => void;
  onDelete: (orphan: OrphanedAsset) => void;
  onDismiss: (orphan: OrphanedAsset) => void;
}

function OrphanedAssetsTray({
  piece,
  scenes,
  onAttach,
  onDelete,
  onDismiss,
}: OrphanedAssetsTrayProps) {
  const orphans = piece.orphanedAssets ?? [];
  if (orphans.length === 0) return null;

  return (
    <Card eyebrow={`v0.17 · Orphaned assets (${orphans.length})`}>
      <p className="font-editorial italic text-sm text-ink/70 mb-4">
        These were uploaded for scenes that got removed in your last
        re-record. <strong className="not-italic">Drag</strong> a row
        onto a scene's upload zone to attach it, or use the "Attach to"
        dropdown if drag-and-drop isn't an option (touch device,
        accessibility tools).
      </p>
      <ol className="space-y-3">
        {orphans.map((orphan) => (
          <OrphanedAssetRow
            key={orphan.fileRef}
            orphan={orphan}
            scenes={scenes}
            onAttach={onAttach}
            onDelete={onDelete}
            onDismiss={onDismiss}
          />
        ))}
      </ol>
    </Card>
  );
}

function OrphanedAssetRow({
  orphan,
  scenes,
  onAttach,
  onDelete,
  onDismiss,
}: {
  orphan: OrphanedAsset;
  scenes: Scene[];
  onAttach: OrphanedAssetsTrayProps["onAttach"];
  onDelete: OrphanedAssetsTrayProps["onDelete"];
  onDismiss: OrphanedAssetsTrayProps["onDismiss"];
}) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [target, setTarget] = useState<string>("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Thumbnail load — best effort. Object URL revoked on unmount.
  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    void (async () => {
      try {
        const u = await getBlobAsObjectURL(orphan.fileRef);
        if (cancelled) {
          if (u) URL.revokeObjectURL(u);
          return;
        }
        url = u;
        setThumbUrl(u);
      } catch {
        // ignore — orphan may have lost its blob already
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [orphan.fileRef]);

  const isVideo = orphan.fileMimeType?.startsWith("video/");

  // Build the attach-to options: every (scene, paneSlot) pair where
  // the slot exists on the scene. We ALWAYS expose primary; secondary
  // and tertiary depend on the composition.
  const attachOptions: Array<{
    sceneId: string;
    paneSlot: "primary" | "secondary" | "tertiary";
    label: string;
  }> = [];
  for (const sc of scenes) {
    attachOptions.push({
      sceneId: sc.id,
      paneSlot: "primary",
      label: `Scene ${sc.index} · primary`,
    });
    if (sc.secondary) {
      attachOptions.push({
        sceneId: sc.id,
        paneSlot: "secondary",
        label: `Scene ${sc.index} · secondary`,
      });
    }
    if (sc.tertiary) {
      attachOptions.push({
        sceneId: sc.id,
        paneSlot: "tertiary",
        label: `Scene ${sc.index} · tertiary`,
      });
    }
  }

  function handleAttach() {
    if (!target) return;
    const parts = target.split("::");
    if (parts.length !== 2) return;
    const [sceneId, paneSlot] = parts;
    onAttach(
      orphan,
      sceneId,
      paneSlot as "primary" | "secondary" | "tertiary",
    );
  }

  return (
    <li
      // v0.18 — make the row draggable. Empty drag image / default
      // styling per spec §9 ambiguity (custom drag-ghost is a
      // future-phase nice-to-have). The dataTransfer payload uses
      // a custom MIME so it doesn't collide with file-system drags
      // happening over the same zones (drop zones already accept
      // raw files for upload).
      draggable
      onDragStart={(e) => {
        const payload = JSON.stringify({
          __reelchainOrphan: true,
          fileRef: orphan.fileRef,
          fileMimeType: orphan.fileMimeType,
        });
        e.dataTransfer.setData(ORPHAN_DRAG_MIME, payload);
        // Some browsers ignore custom MIME types unless we also set
        // text/plain — duplicate the payload there as a fallback.
        e.dataTransfer.setData("text/plain", payload);
        e.dataTransfer.effectAllowed = "move";
      }}
      className="border-2 border-ink/20 bg-bone p-3 flex items-start gap-3 cursor-grab active:cursor-grabbing"
      title="Drag onto a scene's upload zone to attach"
    >
      <div className="w-16 h-16 bg-ink shrink-0 overflow-hidden flex items-center justify-center">
        {thumbUrl ? (
          isVideo ? (
            <video
              src={thumbUrl}
              muted
              playsInline
              className="w-full h-full object-cover"
            />
          ) : (
            <img
              src={thumbUrl}
              alt=""
              className="w-full h-full object-cover"
            />
          )
        ) : (
          <span className="font-mono text-[10px] text-bone/60">…</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-display text-base uppercase tracking-tight truncate">
          {orphan.originalPrompt
            ? orphan.originalPrompt.slice(0, 60)
            : "(no prompt)"}
        </div>
        <div className="font-mono text-[11px] text-ink/60 mt-0.5">
          was on scene {orphan.fromSceneIndex ?? "?"} · {orphan.fromPaneSlot}
          {orphan.fileMimeType ? ` · ${orphan.fileMimeType}` : ""}
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-2">
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="border-2 border-ink bg-bone p-1 font-mono text-[11px] uppercase tracking-widest"
          >
            <option value="">Attach to…</option>
            {attachOptions.map((opt) => (
              <option
                key={`${opt.sceneId}::${opt.paneSlot}`}
                value={`${opt.sceneId}::${opt.paneSlot}`}
              >
                {opt.label}
              </option>
            ))}
          </select>
          <Button
            variant="gold"
            onClick={handleAttach}
            disabled={!target}
          >
            Attach
          </Button>
          {confirmingDelete ? (
            <>
              <Button
                variant="bone"
                onClick={() => {
                  onDelete(orphan);
                  setConfirmingDelete(false);
                }}
              >
                Confirm delete
              </Button>
              <Button
                variant="bone"
                onClick={() => setConfirmingDelete(false)}
              >
                Cancel
              </Button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="font-mono text-[11px] uppercase tracking-widest text-red-700 hover:underline"
            >
              Delete file
            </button>
          )}
          <button
            type="button"
            onClick={() => onDismiss(orphan)}
            className="font-mono text-[11px] uppercase tracking-widest text-ink/60 hover:underline"
          >
            Dismiss
          </button>
        </div>
      </div>
    </li>
  );
}

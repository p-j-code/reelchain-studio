// apps/web/src/steps/assemble/PreviewSection.tsx
//
// v0.38-phaseD2 step 2.23 — extracted from AssembleStep.tsx.
//
// Lifts (line numbers refer to the pre-D2 monolith):
//   - selectedSceneId state            L428
//   - editPaneTab state                L439
//   - pendingResumeSecRef              L440
//   - navTickSec state                 L447
//   - iframeRef                        L407
//   - navigatorEntries memo            L488–491
//   - default-select effect            L499–510
//   - 250ms nav ticker effect          L517–523
//   - handleSceneNavSelect             L534–542
//   - handlePatchSelectedComposition   L557–568
//   - handlePatchSelectedPane          L569–579
//   - handlePatchSelectedTweak         L585–592
//   - handlePatchSelectedCaption       L597–606
//   - handleSelectPreset               L621–626
//   - handlePatchCaptionOverrides      L627–632
//   - handleResetCaptionToPreset       L633–635
//   - selectedScene memo               L637–642
//   - showFallback state               L734
//   - resolvedCaptionTemplate memo     L758–761
//   - captionTrack memo                L769–771
//   - showFallback 1.5s effect         L918–925
//   - JSX block                        L2126–2291 (iframe row + chips
//                                      + EditPaneTabs)
//
// Renders inside the parent's "Preview & export" Card wrapper.
//
// previewHandleRef ownership: the parent owns the ref (so its
// useCurrentTimeRaf can read it); this component mutates it in
// ReelPreview's onReady callback. iframeRef is local to this
// component (only LiveCaptionOverlay reads it, and it's mounted as
// a child here).

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import {
  resolveCaptionTemplate,
  resolveSceneCaption,
  type CaptionTemplate,
  type CaptionTrack,
  type Scene,
  type SceneCaptionOverrides,
  type VisualSource,
} from "@reelchain/shared";
import {
  AssemblySceneNavigator,
  buildSceneNavigatorEntries,
  type SceneNavigatorEntry,
} from "../../components/ui/AssemblySceneNavigator.tsx";
import { buildLocalCaptionTrack } from "../../lib/renderPiece.ts";
import {
  ReelPreview,
  type ReelPreviewHandle,
} from "../../components/ui/ReelPreview.tsx";
import { useRebuildAssembledReel } from "../../lib/useRebuildAssembledReel.ts";
import { usePieceStore } from "../../store/piece.ts";
import { currentTimeStore } from "./currentTimeStore.ts";
import { EditPaneTabs, type EditPaneTab } from "./EditPaneTabs.tsx";
import { LiveCaptionOverlay } from "./LiveCaptionOverlay.tsx";
import { useResolvedVisualIdentity } from "./hooks/useResolvedVisualIdentity.ts";
import { useSfxScheduler } from "./hooks/useSfxScheduler.ts";

interface PreviewSectionProps {
  previewHandleRef: MutableRefObject<ReelPreviewHandle | null>;
}

export function PreviewSection({ previewHandleRef }: PreviewSectionProps) {
  const piece = usePieceStore((s) => s.piece);
  const patchSceneComposition = usePieceStore((s) => s.patchSceneComposition);
  const patchScenePane = usePieceStore((s) => s.patchScenePane);
  const patchScene = usePieceStore((s) => s.patchScene);
  const patchSceneCaptionOverrides = usePieceStore(
    (s) => s.patchSceneCaptionOverrides,
  );
  const setPieceCaptionTemplateId = usePieceStore(
    (s) => s.setPieceCaptionTemplateId,
  );
  const patchPieceCaptionTemplateOverrides = usePieceStore(
    (s) => s.patchPieceCaptionTemplateOverrides,
  );
  const resetPieceCaptionOverrides = usePieceStore(
    (s) => s.resetPieceCaptionOverrides,
  );
  // v0.38-phase-5 — piece-level SFX mutations.
  const addSfxEvent = usePieceStore((s) => s.addSfxEvent);
  const removeSfxEvent = usePieceStore((s) => s.removeSfxEvent);
  const rebuildAssembledReel = useRebuildAssembledReel();

  const { style: resolvedStyle, theme: resolvedTheme } =
    useResolvedVisualIdentity();

  const scenes = piece.storyboard.scenes;

  // v0.25.16 — Stable ref to the preview iframe element for the
  // CaptionOverlay's treatment-aware geometry path. Populated from
  // the ReelPreview's `onReady` handle each time the iframe loads
  // (a fresh srcDoc swap fires onReady again). The CaptionOverlay
  // reads `iframeRef.current` from inside an effect and silently
  // skips the pane-rect computation if the ref is null or the
  // contentDocument is unreachable, so the order of mount events
  // doesn't matter.
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  // v0.28.0q — Compact-editor + jump-to-scene plumbing.
  //
  // `selectedSceneId` drives the SceneCard editor below the
  // preview (which scene the user is editing in place) and the
  // AssemblySceneNavigator's "filled chip" highlight. Defaults to
  // the first scene on mount via the seed effect further down.
  //
  // `pendingResumeSecRef` is the post-rebuild seek target. Two
  // paths write to it:
  //   1. The user clicks a scene chip → we want to seek there even
  //      if the iframe happens to swap srcDoc on the next tick.
  //   2. The user edits a scene's composition / kind → store action
  //      invalidates assembledReel → useRebuildAssembledReel
  //      rebuilds → iframe srcDoc changes → master video resets to
  //      t=0. Without this ref the user would lose their scrub
  //      position on every compact edit, which would defeat the
  //      "iterate fast" point of the in-place editor. We snapshot
  //      currentTimeStore.get() right before the patch fires; the
  //      next onReady applies it.
  // Both paths consume + clear the ref atomically inside the
  // ReelPreview onReady handler below.
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  // v0.30 Phase 4d — Right-column tab state. v0.38-phase-5 widened the
  // union to include the "sfx" tab.
  const [editPaneTab, setEditPaneTab] = useState<EditPaneTab>("scene");
  const pendingResumeSecRef = useRef<number | null>(null);
  // v0.28.0q — Tick the navigator's "now playing" highlight on a
  // ~250ms cadence. Reading currentTimeStore directly inside the
  // navigator would re-render it on every rAF (≥30Hz); the chip row
  // doesn't need anywhere near that resolution — scene boundaries
  // are seconds apart. A coarse interval keeps the navigator off
  // the hot path entirely. Cleared on unmount.
  const [navTickSec, setNavTickSec] = useState<number>(0);

  // v0.19 — Phase-7 §4.B: fallback timer for State B.
  //
  // If no `assembledReel` is cached, the §2 mount-effect should
  // produce one within ~100ms. If 1.5s elapses without a cache,
  // the Preview Card's State-B placeholder expands to expose a
  // manual "Render now" button — graceful degradation if the
  // auto-rebuild ever silently fails.
  const [showFallback, setShowFallback] = useState(false);

  // v0.28.0q — Cumulative scene-start times for the jump bar. The
  // navigator entries also carry `kind` and `voice` for the chip
  // tooltips. Memoised on `scenes` so the array is stable across
  // unrelated re-renders.
  //
  // v0.38-phase-1 (req #32) — anchor the jump-to-scene seek targets to
  // the real master-footage timeline (fileMeta.durationMs / 1000), the
  // same fit the caption track uses, so clicking a chip seeks the master
  // <video> to where that scene actually begins in the recording rather
  // than its planned position. No master / within-tolerance ⇒ no-op.
  const masterDurationSec =
    typeof piece.masterFootage?.fileMeta?.durationMs === "number"
      ? piece.masterFootage.fileMeta.durationMs / 1000
      : null;
  const navigatorEntries = useMemo<SceneNavigatorEntry[]>(
    () => buildSceneNavigatorEntries(scenes, masterDurationSec),
    [scenes, masterDurationSec],
  );

  // v0.28.0q — Default-select the first scene so the compact editor
  // below the preview has something to render on initial mount.
  useEffect(() => {
    if (scenes.length === 0) {
      if (selectedSceneId !== null) setSelectedSceneId(null);
      return;
    }
    if (
      selectedSceneId == null ||
      !scenes.some((s) => s.id === selectedSceneId)
    ) {
      setSelectedSceneId(scenes[0].id);
    }
  }, [scenes, selectedSceneId]);

  // v0.28.0q — Coarse ticker for the navigator's "now playing" chip
  // border. 250ms is fine for chip-level resolution.
  useEffect(() => {
    if (scenes.length === 0) return;
    const id = window.setInterval(() => {
      setNavTickSec(currentTimeStore.get());
    }, 250);
    return () => window.clearInterval(id);
  }, [scenes.length]);

  // v0.28.0q — Click handler for a scene chip.
  const handleSceneNavSelect = useCallback(
    (entry: SceneNavigatorEntry) => {
      setSelectedSceneId(entry.id);
      pendingResumeSecRef.current = entry.startSec;
      try {
        previewHandleRef.current?.seekTo(entry.startSec);
      } catch {
        /* iframe still initialising; onReady will pick up the ref */
      }
    },
    [previewHandleRef],
  );

  // v0.28.0q — Wrappers around patchSceneComposition / patchScenePane
  // that snapshot the current preview time before mutating.
  const handlePatchSelectedComposition = useCallback(
    (
      patch: Partial<
        Pick<Scene, "composition" | "primary" | "secondary" | "tertiary">
      >,
    ) => {
      if (!selectedSceneId) return;
      pendingResumeSecRef.current = currentTimeStore.get();
      patchSceneComposition(selectedSceneId, patch);
    },
    [selectedSceneId, patchSceneComposition],
  );
  const handlePatchSelectedPane = useCallback(
    (
      pane: "primary" | "secondary" | "tertiary",
      patch: Partial<VisualSource>,
    ) => {
      if (!selectedSceneId) return;
      pendingResumeSecRef.current = currentTimeStore.get();
      patchScenePane(selectedSceneId, pane, patch);
    },
    [selectedSceneId, patchScenePane],
  );
  // v0.28.0r — Mood / captionPosition / per-scene look tweaks.
  const handlePatchSelectedTweak = useCallback(
    (patch: Partial<Scene>) => {
      if (!selectedSceneId) return;
      pendingResumeSecRef.current = currentTimeStore.get();
      patchScene(selectedSceneId, patch);
    },
    [selectedSceneId, patchScene],
  );
  // v0.28.0r — Per-scene caption-template overrides.
  const handlePatchSelectedCaption = useCallback(
    (patch: Partial<SceneCaptionOverrides> | null) => {
      if (!selectedSceneId) return;
      pendingResumeSecRef.current = currentTimeStore.get();
      patchSceneCaptionOverrides(selectedSceneId, patch);
    },
    [selectedSceneId, patchSceneCaptionOverrides],
  );

  // v0.31.0e — Stable handlers for the EditPaneTabs caption-template
  // controls. With useCallback wrappers the handler identities stay
  // stable for the lifetime of the component so EditPaneTabs's memo
  // can hold across unrelated parent ticks.
  const handleSelectPreset = useCallback(
    (id: string) => {
      setPieceCaptionTemplateId(id);
    },
    [setPieceCaptionTemplateId],
  );
  const handlePatchCaptionOverrides = useCallback(
    (patch: Record<string, unknown>) => {
      patchPieceCaptionTemplateOverrides(patch);
    },
    [patchPieceCaptionTemplateOverrides],
  );
  const handleResetCaptionToPreset = useCallback(() => {
    resetPieceCaptionOverrides();
  }, [resetPieceCaptionOverrides]);

  // v0.38-phase-5 — "hear in context" seek from an attached SFX chip.
  // SFX mutations don't invalidate assembledReel, so no rebuild is in
  // flight — a direct seek is enough. Guarded for the brief window
  // before the iframe handle exists.
  const handleSfxSeekTo = useCallback(
    (sec: number) => {
      try {
        previewHandleRef.current?.seekTo(sec);
      } catch {
        /* iframe still initialising */
      }
    },
    [previewHandleRef],
  );

  // v0.28.0q — The Scene the editor renders for. Falls back to null
  // when the seed effect hasn't run yet or when scenes is empty.
  const selectedScene = useMemo(() => {
    if (!selectedSceneId) return null;
    return scenes.find((s) => s.id === selectedSceneId) ?? null;
  }, [scenes, selectedSceneId]);

  // v0.14 — Resolved CaptionTemplate (preset + piece overrides).
  // Memoised on the piece so slider drags rebuild this in O(1) and
  // the overlay sees the new values within the same React commit.
  const resolvedCaptionTemplate = useMemo(
    () => resolveCaptionTemplate(piece) as unknown as CaptionTemplate,
    [piece],
  );

  // v0.14 — Caption track. ALWAYS local-derived: transcript first
  // (real spoken timings) with script-line fallback (draft preview
  // before the user has recorded). The live overlay needs the live
  // value so this memo stays in PreviewSection.
  const captionTrack = useMemo<CaptionTrack | null>(() => {
    return buildLocalCaptionTrack(piece);
  }, [piece]);

  // v0.38-phase-5 — SFX events for the preview audio engine. Memoised
  // on `piece.sfx` (not `piece`) so the reference is stable across
  // unrelated store mutations — the scheduler only re-mounts when the
  // SFX list actually changes (attach / remove), not on every caption
  // tweak or rebuild. `piece.sfx` is undefined on legacy pieces; the
  // `?? []` collapses to a single stable empty array.
  const sfxEvents = useMemo(() => piece.sfx ?? [], [piece.sfx]);
  useSfxScheduler(sfxEvents);

  // v0.19 — Phase-7 §4.B: fallback timer for State B (1.5s grace).
  useEffect(() => {
    if (piece.assembledReel) {
      setShowFallback(false);
      return;
    }
    const t = window.setTimeout(() => setShowFallback(true), 1500);
    return () => window.clearTimeout(t);
  }, [piece.assembledReel]);

  return (
    <>
      {/* v0.28.0q — Jump-to-scene chips. Click a chip to seek the
          preview here and select the scene for inline editing
          below. The "now playing" border tracks the master video's
          current scene at ~250ms resolution. */}
      {scenes.length > 1 ? (
        <div className="mb-4">
          <AssemblySceneNavigator
            entries={navigatorEntries}
            selectedSceneId={selectedSceneId}
            currentTimeSec={navTickSec}
            onSelect={handleSceneNavSelect}
          />
        </div>
      ) : null}

      {/* v0.29.0o — Edit-in-preview redesign. */}
      <div className="grid grid-cols-1 xl:grid-cols-[auto_1fr] gap-6 items-start">
        {/* Iframe preview + v0.14 caption overlay (single source of truth) */}
        <div className="md:w-[360px] mx-auto md:mx-0 w-full">
          {/* v0.31.0f-b — Iframe area: show ReelPreview when the
              assembledReel cache exists; show the rebuilding-
              placeholder when it's briefly missing. EditPaneTabs
              stays mounted regardless. */}
          {piece.assembledReel ? (
            <ReelPreview
              piece={piece}
              onReady={(h) => {
                previewHandleRef.current = h;
                // v0.25.16 — Mirror the iframe element into a stable
                // ref the CaptionOverlay can read. ReelPreview re-
                // fires onReady every srcDoc swap so this stays
                // current.
                iframeRef.current = h.iframe;
                // v0.28.0q — If a compact-edit or scene-chip click
                // queued a resume target before the iframe rebuilt,
                // apply it now.
                const resumeAt = pendingResumeSecRef.current;
                if (resumeAt != null) {
                  pendingResumeSecRef.current = null;
                  try {
                    h.seekTo(resumeAt);
                  } catch {
                    /* iframe shape changed under us */
                  }
                }
              }}
              captionOverlay={
                captionTrack ? (
                  <LiveCaptionOverlay
                    captionTrack={captionTrack}
                    captionTemplate={resolvedCaptionTemplate}
                    resolveSceneTemplate={(block) => {
                      const scene = piece.storyboard.scenes.find(
                        (s) => s.id === block.sceneId,
                      );
                      return resolveSceneCaption(
                        piece,
                        scene,
                      ) as CaptionTemplate;
                    }}
                    themeAccent={resolvedTheme.accent}
                    themeCaptionBg={resolvedTheme.captionBg}
                    themeCaptionText={resolvedTheme.captionText}
                    iframeRef={iframeRef}
                  />
                ) : null
              }
            />
          ) : (
            // Placeholder shown during the ~100ms gap between a
            // user edit (which sets assembledReel = undefined) and
            // the auto-rebuild effect's setTimeout firing. Same
            // visual + same "Render now" 1.5s fallback as the
            // pre-0fb State B branch.
            <div className="aspect-[9/16] border-2 border-ink/20 bg-ink/[0.03] flex flex-col items-center justify-center gap-2">
              <div className="font-mono text-xs text-ink/60">
                Rendering preview…
              </div>
              {showFallback ? (
                <button
                  onClick={rebuildAssembledReel}
                  className="font-mono text-[11px] uppercase tracking-widest border-2 border-ink px-3 py-1.5 bg-bone hover:bg-gold-glow"
                >
                  ↻ Render now
                </button>
              ) : null}
            </div>
          )}
        </div>

        {/* v0.29.0o → v0.30 Phase 4d — Right pane: tabbed editor. */}
        <div className="min-w-0">
          <EditPaneTabs
            activeTab={editPaneTab}
            onTabChange={setEditPaneTab}
            selectedScene={selectedScene}
            scenes={scenes}
            piece={piece}
            resolvedStyle={resolvedStyle}
            resolvedCaptionTemplate={resolvedCaptionTemplate}
            captionTrack={captionTrack}
            onPatchComposition={handlePatchSelectedComposition}
            onPatchPane={handlePatchSelectedPane}
            onTweakPatch={handlePatchSelectedTweak}
            onCaptionOverridePatch={handlePatchSelectedCaption}
            onSelectPreset={handleSelectPreset}
            onPatchCaptionOverrides={handlePatchCaptionOverrides}
            onResetCaptionToPreset={handleResetCaptionToPreset}
            onAddSfxEvent={addSfxEvent}
            onRemoveSfxEvent={removeSfxEvent}
            onSfxSeekTo={handleSfxSeekTo}
          />
        </div>
      </div>
    </>
  );
}

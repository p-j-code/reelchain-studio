// apps/web/src/steps/AssembleStep.tsx
//
// v0.38-phaseD2 — slim parent after the 23-step decomposition.
//
// This file used to be 3,386 lines hosting ~58 hook invocations and
// every concern of the assemble page. Phase D2 split it into focused
// subcomponents under apps/web/src/steps/assemble/. The breakdown is
// documented in detail in docs/assemble-step-decomposition.md.
//
// Parent responsibilities (in order, matching the pre-D2 effect
// declaration order — see inventory §"Effect ordering preservation"):
//
//   1. `useCaptionTrackPersist()`   — persists the transcript-/script-
//      derived caption track to the piece. Stable identity; runs once
//      per transcript/script stamp change.
//   2. `useExportProgress()`        — owns the 8-state export cluster
//      + refs + cancel callback. The handle is threaded to
//      `ExportControls` (which renders the buttons + progress bar)
//      and to `useCurrentTimeRaf` (which reads the
//      `exportFrameTimeRef` override during in-flight exports).
//   3. `useCurrentTimeRaf(...)`     — single rAF loop driving the
//      module-level currentTimeStore. There can only be one of these,
//      and it has to live here because it reads
//      `previewHandleRef.current` (owned by the parent, mutated in
//      PreviewSection's onReady) and `exportFrameTimeRef.current`
//      (from useExportProgress).
//   4. `useBakedReelHtml()`         — auto-rebuilds the cached HTML
//      when stale (missing player script marker, missing renderer
//      marker, or a scene edited after generation). Wraps
//      `useRebuildAssembledReel` (which lives in apps/web/src/lib/
//      because AssetsStep also consumes it — resolved Open Question
//      #1 in the inventory).
//
// The two refs declared here cross subcomponent boundaries:
//
//   - `promptCardRef` — passed to `GenerateReelPanel` (it owns the
//     <Card> that wraps PipelineRunner) and to `OutputPanel` (the
//     "↻ Re-generate HTML" button scrolls to it).
//   - `previewHandleRef` — passed to `PreviewSection` (which mutates
//     it via ReelPreview's onReady callback) and to `ExportControls`
//     (which reads it inside useInAppExport for the
//     iframe/masterVideo refs).
//
// Both refs are deliberately parent-owned so cross-section behaviour
// stays observable in one place. Subcomponents never reach for each
// other; everything flows through the parent or through the shared
// Zustand store.

import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { ReelPreviewHandle } from "../components/ui/ReelPreview.tsx";
import { Card } from "../components/ui/Card.tsx";
import { usePieceStore } from "../store/piece.ts";

import { useCaptionTrackPersist } from "./assemble/hooks/useCaptionTrackPersist.ts";
import { useCurrentTimeRaf } from "./assemble/hooks/useCurrentTimeRaf.ts";
import { useBakedReelHtml } from "./assemble/hooks/useBakedReelHtml.ts";
import { useExportProgress } from "./assemble/hooks/useExportProgress.ts";

import { TopBanners } from "./assemble/TopBanners.tsx";
import { ScriptQualityCheck } from "./assemble/ScriptQualityCheck.tsx";
import { AssetCoverageCheck } from "./assemble/AssetCoverageCheck.tsx";
import { ReadinessPanel } from "./assemble/ReadinessPanel.tsx";
import { ColorsAndFontsPanel } from "./assemble/ColorsAndFontsPanel.tsx";
import { GenerateReelPanel } from "./assemble/GenerateReelPanel.tsx";
import { OutputPanel } from "./assemble/OutputPanel.tsx";
import { PreviewSection } from "./assemble/PreviewSection.tsx";
import { ExportControls } from "./assemble/ExportControls.tsx";
import { CaptionGenerationSection } from "./assemble/CaptionGenerationSection.tsx";
import { ScenePreviewJsonDetails } from "./assemble/ScenePreviewJsonDetails.tsx";

export function AssembleStep() {
  const navigate = useNavigate();
  // Single narrow piece subscription left at the parent: the
  // no-scenes-or-not flag + the piece id for the early-return CTA.
  // PreviewSection, OutputPanel, etc. subscribe to their own slices
  // independently — the parent does NOT re-render when a scene is
  // edited or a caption tweaked.
  const pieceId = usePieceStore((s) => s.piece.id);
  const noScenes = usePieceStore((s) => s.piece.storyboard.scenes.length === 0);

  // The two parent-owned refs that cross subcomponent boundaries.
  // See file-level comment for ownership rationale.
  const promptCardRef = useRef<HTMLDivElement>(null);
  const previewHandleRef = useRef<ReelPreviewHandle | null>(null);

  // Parent-level effects. The order matches the pre-D2 declaration
  // order at L777, L450, L804, L875 of the old monolith — preserved
  // so any subtle StrictMode double-mount ordering, ref-population
  // race, or store-subscribe race that worked pre-D2 still works
  // post-D2.
  useCaptionTrackPersist();
  const exportProgress = useExportProgress();
  useCurrentTimeRaf({
    previewHandleRef,
    exportFrameTimeRef: exportProgress.exportFrameTimeRef,
  });
  useBakedReelHtml();

  // "#preview" in the address opens the page at the reel itself, below the
  // planning panels. The short wait lets those panels take their final height.
  const { hash } = useLocation();
  const previewCardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hash !== "#preview") return;
    const timer = setTimeout(
      () => previewCardRef.current?.scrollIntoView({ block: "start" }),
      400,
    );
    return () => clearTimeout(timer);
  }, [hash, pieceId]);

  // v0.19 — Preserve the no-scenes early return verbatim from L1576–1597.
  // The CTA goes to Step 06 (Storyboard) so the user can plan scenes.
  if (noScenes) {
    return (
      <div className="animate-fade-in-up space-y-6">
        <header>
          <div className="label-eyebrow">Step 08 · Production</div>
          <h1 className="text-5xl mt-1">Assemble.</h1>
        </header>
        <Card eyebrow="No scenes yet">
          <p className="font-editorial italic text-ink/70">
            You'll need a storyboard before you can assemble. Head to{" "}
            <button
              onClick={() => navigate(`/piece/${pieceId}/storyboard`)}
              className="text-gold-deep underline underline-offset-2"
            >
              Step 06
            </button>{" "}
            to plan your scenes.
          </p>
        </Card>
      </div>
    );
  }

  // Layout JSX mirrors the pre-D2 visible structure:
  //
  //   header
  //   ── TopBanners (status ribbon → pipeline → master-change → master-sync)
  //   ── ScriptQualityCheck     (returns null when clean)
  //   ── AssetCoverageCheck     (returns null when all-ready/none-needed)
  //   ── ReadinessPanel
  //   ── ColorsAndFontsPanel
  //   ── GenerateReelPanel      (owns the PipelineRunner Card, gets promptCardRef)
  //   ── OutputPanel            (returns null when no assembledReel; gets promptCardRef)
  //   ── Card "Preview & export":
  //        ── PreviewSection       (iframe + scene chips + EditPaneTabs)
  //        ── ExportControls       (MP4/WebM/Worker buttons + progress)
  //        ── CaptionGenerationSection
  //   ── ScenePreviewJsonDetails  (collapsed debug)
  //
  // The Preview & Export Card wrapper around the bottom three
  // subcomponents preserves the pre-D2 visual grouping (one Card
  // contained the iframe row + export controls + caption generator
  // + FAQ — see L2126–2449 of the old monolith).
  return (
    <div className="animate-fade-in-up space-y-8">
      <header>
        <div className="label-eyebrow">Step 08 · Production</div>
        <h1 className="text-5xl mt-1">Assemble the reel.</h1>
        <p className="font-editorial italic text-ink/70 mt-2 max-w-2xl">
          Generate a single self-contained HTML file that plays your reel in any
          browser. Drop it in a folder with your footage and assets,
          double-click, screen-record. Your reel — playable in 5 minutes.
        </p>
      </header>

      <TopBanners />
      <ScriptQualityCheck />
      <AssetCoverageCheck />
      <ReadinessPanel />
      <ColorsAndFontsPanel />
      <GenerateReelPanel promptCardRef={promptCardRef} />
      <OutputPanel promptCardRef={promptCardRef} />

      <div ref={previewCardRef} className="scroll-mt-24">
      <Card eyebrow="Preview & export">
        <p className="font-editorial italic text-sm text-ink/70 mb-4">
          Watch the assembled reel play right here, then export it as a video
          file you can post directly. Captions render in a React overlay on top
          of the iframe; the export pipeline composites the same overlay into
          recorded frames.
        </p>
        <PreviewSection previewHandleRef={previewHandleRef} />
        <ExportControls
          exportProgress={exportProgress}
          previewHandleRef={previewHandleRef}
        />
        <CaptionGenerationSection />
      </Card>
      </div>

      <ScenePreviewJsonDetails />
    </div>
  );
}

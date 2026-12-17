// /quick-start — v0.34.0 single-page bypass for users with a master
// video already in hand.
//
// Flow:
//   1. Upload master video       (reused MasterFootageSection)
//   2. Transcribe                (reused TranscribeMasterPanel)
//   3. Continue → AssembleStep   (scenes pre-populated from transcript)
//
// Bypasses Brief → Research → Ideation → Hook → Script → Storyboard.
// Stage 1's brief uses defaults; users who need to tune audience /
// tone can edit the brief inside AssembleStep.
//
// The piece shape produced here is BYTE-IDENTICAL to one produced by
// the full pipeline — downstream consumers (AssembleStep, export,
// vault backup) cannot tell which entry point built it.
//
// Architectural note: TranscribeMasterPanel auto-fires
// runFullDerivation on a successful transcribe (v0.17), which runs
// MERGE (build scenes from transcript) + AI STAGES (composition,
// asset, caption). Quick Start passes suppressDerivation=true to
// skip the whole call, then does the MERGE step itself on Continue
// click — keeping scenes populated but leaving AI stages for the
// user to run explicitly in AssembleStep.

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  buildScenesFromFirstUploadTranscript,
  type MasterFootage,
} from "@reelchain/shared";
import { usePieceStore } from "../store/piece.ts";
import { MasterFootageSection } from "../steps/AssetsStep.tsx";
import { TranscribeMasterPanel } from "../components/ui/TranscribeMasterPanel.tsx";

export function QuickStartRoute() {
  const navigate = useNavigate();
  const piece = usePieceStore((s) => s.piece);
  const currentPieceId = usePieceStore((s) => s.currentPieceId);
  const createPiece = usePieceStore((s) => s.createPiece);
  const setMasterFootage = usePieceStore((s) => s.setMasterFootage);
  const setMasterFootageFraming = usePieceStore(
    (s) => s.setMasterFootageFraming,
  );
  const setStoryboardScenes = usePieceStore((s) => s.setStoryboardScenes);

  // v0.34 — mount-time piece selection. Per spec Test 1: "creates a
  // new piece, OR uses the currently-selected one if it's empty".
  // "Empty" = no master, no scenes, no script lines. Anything more
  // means the user has invested effort we shouldn't overwrite.
  useEffect(() => {
    const isEmpty =
      !!currentPieceId &&
      !piece.masterFootage &&
      piece.storyboard.scenes.length === 0 &&
      piece.script.lines.length === 0;
    if (!currentPieceId || !isEmpty) {
      createPiece();
    }
    // Run exactly once on mount; subsequent re-renders mustn't keep
    // creating pieces.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const transcript = piece.masterFootage?.transcript;
  const canContinue = (transcript?.segments?.length ?? 0) >= 1;

  function handleContinue() {
    if (!transcript || !piece.masterFootage) return;
    // MERGE — same function the orchestrator uses for the first-upload
    // path. Reusing it (not re-implementing) keeps the produced scene
    // shape identical to the existing pipeline.
    const built = buildScenesFromFirstUploadTranscript(
      piece.storyboard.scenes,
      transcript,
    );
    setStoryboardScenes(built.scenes);
    navigate(`/piece/${piece.id}/assemble`);
  }

  // Direct-write onSet — Quick Start always starts with an empty
  // piece (mount-time selection above), so there's no derived state
  // to ask the user about. The ReplaceMasterModal path in AssetsStep
  // exists for the re-upload case, which can't happen here.
  function handleSetMasterFootage(footage: MasterFootage | undefined) {
    setMasterFootage(footage, { resetDerivedState: false });
  }

  return (
    <div className="animate-fade-in-up max-w-3xl mx-auto px-6 py-12 space-y-10">
      <header>
        <div className="label-eyebrow">v0.34 · Quick start</div>
        <h1 className="text-5xl mt-1">Skip the planning.</h1>
        <p className="font-editorial italic text-ink/70 mt-3 max-w-xl">
          Already have a video? Upload it, transcribe it, jump straight
          to Assemble. The full pipeline (Brief → Storyboard) is still
          there in the main menu when you want it.
        </p>
      </header>

      <section className="space-y-3">
        <div className="label-eyebrow text-gold-deep">
          Step 1 — Upload your master video
        </div>
        <MasterFootageSection
          pieceId={piece.id}
          masterFootage={piece.masterFootage}
          onSet={handleSetMasterFootage}
          onSetFraming={setMasterFootageFraming}
        />
      </section>

      {piece.masterFootage ? (
        <section className="space-y-3">
          <div className="label-eyebrow text-gold-deep">
            Step 2 — Transcribe
          </div>
          <TranscribeMasterPanel piece={piece} suppressDerivation={true} />
        </section>
      ) : null}

      <section className="flex flex-col sm:flex-row gap-3 items-start sm:items-center pt-4 border-t-2 border-ink/10">
        <button
          onClick={handleContinue}
          disabled={!canContinue}
          className={[
            "btn-slam whitespace-nowrap",
            canContinue
              ? "bg-ink text-bone"
              : "bg-ink/20 text-ink/40 cursor-not-allowed",
          ].join(" ")}
        >
          Continue to Assemble ▸
        </button>
        {!canContinue ? (
          <p className="font-editorial italic text-sm text-ink/60">
            {piece.masterFootage
              ? "Transcribe your video to continue."
              : "Upload a video to begin."}
          </p>
        ) : null}
      </section>
    </div>
  );
}

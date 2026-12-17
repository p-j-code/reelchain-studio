// apps/web/src/steps/assemble/TopBanners.tsx
//
// v0.38-phaseD2 step 2.11 — extracted from AssembleStep.tsx JSX L1611–1628.
//
// Wraps the four always-on banners at the top of the assemble step.
// Renders only after the no-scenes early return — matches the original
// (the early-return suppresses everything, banners included). See
// inventory's Open Question 2: preserving this behaviour verbatim.

import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { AssembleStatusRibbon } from "../../components/ui/AssembleStatusRibbon.tsx";
import { PipelineProgressBanner } from "../../components/ui/PipelineProgressBanner.tsx";
import { MasterChangeBanner } from "../../components/ui/MasterChangeBanner.tsx";
import { usePieceStore } from "../../store/piece.ts";
import { MasterSyncBanner } from "./MasterSyncBanner.tsx";

export function TopBanners() {
  const navigate = useNavigate();
  const piece = usePieceStore((s) => s.piece);

  const plannedTotalSec = useMemo(
    () => piece.storyboard.scenes.reduce((acc, s) => acc + s.durationSec, 0),
    [piece.storyboard.scenes],
  );

  return (
    <>
      {/* ── v0.19: Phase-7 top-of-page status ribbon ─────────────────
          Always-on summary line. Defers (returns null) when the
          PipelineProgressBanner below has an active stage to display
          — they never both render. */}
      <AssembleStatusRibbon piece={piece} />

      {/* ── v0.18: Phase-5 live progress ribbon ──────────────────── */}
      <PipelineProgressBanner piece={piece} />

      {/* ── v0.17: Phase-4 master-change banner ──────────────────── */}
      <MasterChangeBanner piece={piece} />

      {/* ── v0.13: master video sync banner ─────────────────────── */}
      <MasterSyncBanner
        piece={piece}
        plannedTotalSec={plannedTotalSec}
        onNavigateAssets={() => navigate(`/piece/${piece.id}/assets`)}
      />
    </>
  );
}

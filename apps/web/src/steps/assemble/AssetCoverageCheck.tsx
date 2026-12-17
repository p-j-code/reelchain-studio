// apps/web/src/steps/assemble/AssetCoverageCheck.tsx
//
// v0.38-phaseD2 step 2.6 — extracted from AssembleStep.tsx:
//   - JSX L1679–1794 (the coverage warning Card)
//   - assetCoverage memo (L944–966)
//   - dominantTreatment memo (L968–999)
//   - coverageState derivation (L1001–1013)
//
// v0.6.2 — asset-coverage analysis. Renders one of three modes:
//   - zero coverage + monoculture risk → red, dual-offer
//     (upload OR re-pick treatments for talking-head variety)
//   - zero coverage, no monoculture → yellow, "upload assets"
//   - partial coverage → yellow, "N of M scenes still need…"
//   - all-ready / none-needed → null (no card)

import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  canonicalTreatment,
  isSceneAssetReady,
  type VisualSource,
} from "@reelchain/shared";
import { Card } from "../../components/ui/Card.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { usePieceStore } from "../../store/piece.ts";

export function AssetCoverageCheck() {
  const navigate = useNavigate();
  const pieceId = usePieceStore((s) => s.piece.id);
  const scenes = usePieceStore((s) => s.piece.storyboard.scenes);

  // v0.6.2 — asset-coverage analysis. Counts:
  //   assetRequiredCount: scenes whose treatment maps to ≥1 required slot
  //   assetReadyCount:    of those, scenes that are isSceneAssetReady()
  //   coverage = ready / required (1 = full, 0 = none, partial in between)
  //
  // Also detects treatment monoculture (same canonical treatment used by
  // 70%+ of scenes) so the "no assets uploaded — your reel will be flat"
  // warning can offer the talking-head-variety option as an alternative
  // to "go upload assets in Step 07."
  const assetCoverage = useMemo(() => {
    let required = 0;
    let ready = 0;
    scenes.forEach((scene) => {
      // v0.15 — a scene "requires" assets if any pane needs an upload.
      const panes: VisualSource[] = [];
      if (scene.primary) panes.push(scene.primary);
      if (scene.secondary) panes.push(scene.secondary);
      if (scene.tertiary) panes.push(scene.tertiary);
      const needsUpload = panes.some(
        (vs) =>
          !vs.skipped &&
          (vs.kind === "ai_image" ||
            vs.kind === "stock_image" ||
            vs.kind === "ai_video" ||
            vs.kind === "stock_video"),
      );
      if (!needsUpload) return;
      required++;
      if (isSceneAssetReady(scene)) ready++;
    });
    return { required, ready };
  }, [scenes]);

  const dominantTreatment = useMemo(() => {
    const total = scenes.length;
    if (total < 4) return null;
    const counts: Record<string, number> = {};
    scenes.forEach((s) => {
      // v0.15 — composition is the new "treatment" for monoculture
      // detection. Falls back to canonicalTreatment which now also
      // understands Scenes.
      const t = canonicalTreatment(s);
      counts[t] = (counts[t] || 0) + 1;
    });
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (sorted.length === 0) return null;
    const [name, count] = sorted[0];
    if (count / total >= 0.7) {
      return { name, count, total, kind: "single" as const };
    }
    // v0.6.2 — talking-head family check (catches the actual user case
    // where 4× talking_head_caption + 3× talking_head_full = 87.5%).
    const familyCount =
      (counts["talking_head_caption"] ?? 0) +
      (counts["talking_head_full"] ?? 0);
    if (familyCount / total >= 0.7) {
      return {
        name: "talking-head family",
        count: familyCount,
        total,
        kind: "family" as const,
      };
    }
    return null;
  }, [scenes]);

  // Coverage state buckets:
  //   - "none-needed": no scene needs an asset (e.g. all talking_head_*)
  //   - "all-ready":   every required scene has its asset
  //   - "partial":     some required scenes are filled, some aren't
  //   - "zero":        required > 0 and ready === 0
  const coverageState: "none-needed" | "all-ready" | "partial" | "zero" =
    assetCoverage.required === 0
      ? "none-needed"
      : assetCoverage.ready === assetCoverage.required
        ? "all-ready"
        : assetCoverage.ready === 0
          ? "zero"
          : "partial";

  if (coverageState === "zero") {
    return (
      <Card
        eyebrow={
          dominantTreatment ? "⚠ No assets uploaded" : "📸 Assets needed"
        }
      >
        <p className="font-editorial italic text-ink/80">
          {dominantTreatment ? (
            <>
              <strong className="not-italic font-display uppercase">
                Your reel will show talking-head and text only.
              </strong>{" "}
              {assetCoverage.required} of your scenes are set to treatments
              that need an uploaded image or video — but nothing has been
              uploaded yet, and {dominantTreatment.count} of{" "}
              {dominantTreatment.total} scenes use the same treatment. The
              assembled reel will feel flat unless you fix one of these.
            </>
          ) : (
            <>
              <strong className="not-italic font-display uppercase">
                {assetCoverage.required} scenes need uploaded assets.
              </strong>{" "}
              The assembler will render visible "Upload: ./assets/…"
              placeholders for those slots — useful as a TODO list, but not
              the reel you want to ship.
            </>
          )}
        </p>

        <div className="mt-4 flex flex-wrap gap-3">
          <Button
            variant="gold"
            onClick={() => navigate(`/piece/${pieceId}/assets`)}
          >
            📸 Upload assets in Step 07 →
          </Button>
          {dominantTreatment ? (
            <Button
              variant="bone"
              onClick={() => navigate(`/piece/${pieceId}/storyboard`)}
              title="Re-pick treatments using a talking-head + text-only cycle that needs zero uploaded assets"
            >
              ↻ Re-pick treatments for talking-head variety
            </Button>
          ) : null}
        </div>

        <details className="mt-5 border-2 border-ink/10 bg-ink/[0.02] p-3">
          <summary className="cursor-pointer font-mono text-xs uppercase tracking-widest text-ink/70 hover:text-ink">
            Where do I get assets?
          </summary>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 font-editorial italic text-sm text-ink/80">
            <div className="border-l-2 border-gold pl-3">
              <div className="font-display uppercase not-italic text-xs tracking-widest text-ink mb-1">
                AI images
              </div>
              Step 07 generates a copy-pasteable prompt per slot. Free tools:
              Bing Image Creator, Google Gemini Imagen, ChatGPT free tier
              (limited).
            </div>
            <div className="border-l-2 border-gold pl-3">
              <div className="font-display uppercase not-italic text-xs tracking-widest text-ink mb-1">
                AI videos
              </div>
              Free tiers: Sora (waitlist), Runway, Pika. The slot's video
              prompt is built for you in Step 07.
            </div>
            <div className="border-l-2 border-gold pl-3">
              <div className="font-display uppercase not-italic text-xs tracking-widest text-ink mb-1">
                Stock footage
              </div>
              Free: Pexels, Pixabay, Unsplash. Reelchain pre-builds the search
              query in Step 07.
            </div>
            <div className="border-l-2 border-gold pl-3">
              <div className="font-display uppercase not-italic text-xs tracking-widest text-ink mb-1">
                Your own footage
              </div>
              Just drop the file (JPG / PNG / MP4 / WebM) into the matching
              slot in Step 07.
            </div>
          </div>
        </details>
      </Card>
    );
  }

  if (coverageState === "partial") {
    return (
      <Card eyebrow="📸 Asset coverage">
        <p className="font-editorial italic text-ink/80">
          <strong className="not-italic font-display uppercase">
            {assetCoverage.required - assetCoverage.ready} of{" "}
            {assetCoverage.required} asset-needing scenes still need a file.
          </strong>{" "}
          The other {assetCoverage.ready} are ready to render. The assembler
          will use real assets where you have them and show "Upload:
          ./assets/…" placeholders where you don't.
        </p>
        <div className="mt-4">
          <Button
            variant="gold"
            onClick={() => navigate(`/piece/${pieceId}/assets`)}
          >
            Open Step 07 →
          </Button>
        </div>
      </Card>
    );
  }

  return null;
}

import { NavLink, useParams } from "react-router-dom";
import { useMemo } from "react";
import {
  getRequiredSlotsForScene,
  isSceneAssetReady,
} from "@reelchain/shared";
import { usePieceStore } from "../../store/piece.ts";

// Three sections, three buckets:
//   Pre-production — the 6 planning steps from Wave 1
//   Production     — v0.6's footage + asset gathering, then HTML assembly
//   Deliverable    — the printable shot list (Wave 1's magic moment)
const PREPROD_STEPS = [
  { slug: "research", num: "01", label: "Research" },
  { slug: "ideation", num: "02", label: "Ideation" },
  { slug: "brief", num: "03", label: "Brief" },
  { slug: "hook", num: "04", label: "Hook" },
  { slug: "script", num: "05", label: "Script" },
  { slug: "storyboard", num: "06", label: "Storyboard" },
] as const;

const PRODUCTION_STEPS = [
  { slug: "assets", num: "07", label: "Assets" },
  { slug: "assemble", num: "08", label: "Assemble" },
] as const;

// v0.29.0m — Flat list used by compact mode. Combines the three
// section buckets into a single navigable column of small numbered
// squares. The `sec` field still drives the per-section divider
// styling (a subtle gap above Production / Deliverable squares),
// while `num` becomes the visible glyph and `label` becomes the
// hover tooltip.
const COMPACT_STEPS = [
  ...PREPROD_STEPS.map((s) => ({ ...s, sec: "preprod" as const })),
  ...PRODUCTION_STEPS.map((s) => ({ ...s, sec: "production" as const })),
  { slug: "shotlist", num: "★", label: "Shot List", sec: "deliverable" as const },
] as const;

interface StepperProps {
  /** v0.29.0m — When true, render the compact (icon-only) layout
   *  used by the collapsed AppShell sidebar. Default false keeps
   *  the v0.29.0l full-width rendering byte-identical for every
   *  existing call site. */
  compact?: boolean;
}

export function Stepper({ compact = false }: StepperProps) {
  const params = useParams();
  const pieceId = params.pieceId ?? "current";
  const piece = usePieceStore((s) => s.piece);

  // v0.15 — compute asset-coverage signal for the Step 07 / Step 08
  // badges. Counts scenes whose VisualSources need uploads vs. how
  // many are isSceneAssetReady. getRequiredSlotsForScene now also
  // understands the new VisualSource shape, so passing the scene
  // object directly works.
  const assetSignal = useMemo(() => {
    const scenes = piece.storyboard.scenes;
    let required = 0;
    let ready = 0;
    scenes.forEach((scene) => {
      const slots = getRequiredSlotsForScene(scene);
      if (slots.length === 0) return;
      required++;
      if (isSceneAssetReady(scene)) ready++;
    });
    const missing = required - ready;
    const hasAnyUpload =
      !!piece.masterFootage?.fileRef ||
      scenes.some((s) => {
        for (const vs of [s.primary, s.secondary, s.tertiary]) {
          if (vs && !vs.skipped && (vs.imageRef || vs.videoRef)) return true;
        }
        // Legacy fallback for pre-migration pieces.
        return (s.assetSlots ?? []).some(
          (slot) => !slot.skipped && !!slot.fileRef,
        );
      });
    return {
      required,
      missing,
      assembleRedDot: required > 0 && !hasAnyUpload,
    };
  }, [piece.storyboard.scenes, piece.masterFootage]);

  const preprodClass = ({ isActive }: { isActive: boolean }) =>
    [
      "block border-2 border-ink px-4 py-3 transition-all duration-200 ease-slam",
      isActive
        ? "bg-ink text-bone shadow-hard-sm"
        : "bg-bone text-ink hover:bg-gold-glow hover:translate-x-1",
    ].join(" ");

  // v0.29.0m — Compact (icon-only) branch.
  //
  // Renders a single flat column of 9 small numbered squares (01..08
  // + ★ for shotlist), one per step, with a subtle gap above the
  // Production and Deliverable groups so the section structure is
  // still legible without text labels.
  //
  // Each square keeps the same NavLink target as full mode and
  // carries `title={step.label}` so the user gets a native browser
  // tooltip on hover. The Step 07 yellow pill and Step 08 red dot
  // from full mode are NOT reproduced here — they'd overflow a
  // 40px square and the user can already see asset coverage on
  // the Assets/Assemble screens themselves. Compact mode is for
  // navigation, not status; the status badges return when the
  // sidebar is expanded again.
  //
  // The `aspect-square w-10` sizing fits comfortably in the 56px
  // sidebar slot (56px - p-2-ish breathing room on each side).
  if (compact) {
    return (
      <nav
        aria-label="Workflow steps (compact)"
        className="flex flex-col gap-1.5"
      >
        {COMPACT_STEPS.map((step, i) => {
          const isAssemble = step.slug === "assemble";
          const isAssets = step.slug === "assets";
          const isShotlist = step.slug === "shotlist";
          const showAssetsPill = isAssets && assetSignal.missing > 0;
          const showAssembleDot = isAssemble && assetSignal.assembleRedDot;
          // Section dividers — push a little extra top margin in
          // front of the first step of each new section so the
          // groupings are still visually clear without labels.
          const sectionStart =
            (i > 0 && step.sec !== COMPACT_STEPS[i - 1].sec) ? "mt-3" : "";

          return (
            <NavLink
              key={step.slug}
              to={`/piece/${pieceId}/${step.slug}`}
              title={step.label}
              className={({ isActive }) =>
                [
                  "relative aspect-square w-10 border-2 border-ink flex items-center justify-center font-mono text-sm tabular-nums transition-colors",
                  sectionStart,
                  isActive
                    ? isShotlist
                      ? "bg-gold text-ink shadow-hard-sm"
                      : "bg-ink text-bone shadow-hard-sm"
                    : isShotlist
                      ? "bg-bone text-ink hover:bg-gold"
                      : "bg-bone text-ink hover:bg-gold-glow",
                ].join(" ")
              }
            >
              <span aria-hidden>{step.num}</span>
              {/* Status indicators — small enough to fit in the
                  square's corner without colliding with the number. */}
              {showAssetsPill ? (
                <span
                  className="absolute -top-1 -right-1 inline-block w-3 h-3 rounded-full bg-gold-glow border border-ink"
                  title={`${assetSignal.missing} scene${assetSignal.missing === 1 ? "" : "s"} still need an uploaded asset`}
                  aria-hidden
                />
              ) : null}
              {showAssembleDot ? (
                <span
                  className="absolute -top-1 -right-1 inline-block w-3 h-3 rounded-full bg-alert border border-ink"
                  title="No assets uploaded yet — your reel will only show talking-head treatments."
                  aria-hidden
                />
              ) : null}
            </NavLink>
          );
        })}
      </nav>
    );
  }

  return (
    <nav aria-label="Workflow steps" className="space-y-2">
      <div className="label-eyebrow mb-4">Pre-production</div>
      {PREPROD_STEPS.map((s) => (
        <NavLink
          key={s.slug}
          to={`/piece/${pieceId}/${s.slug}`}
          className={preprodClass}
        >
          <div className="flex items-baseline gap-3">
            <span className="font-mono text-xs opacity-60">{s.num}</span>
            <span className="font-display uppercase tracking-wider text-base">
              {s.label}
            </span>
          </div>
        </NavLink>
      ))}

      <div className="label-eyebrow mt-8 mb-4">Production</div>
      {PRODUCTION_STEPS.map((s) => {
        const isAssets = s.slug === "assets";
        const isAssemble = s.slug === "assemble";
        // v0.6.2 — Step 07 yellow pill (count of scenes still needing
        // an asset). Hidden when missing === 0.
        const showAssetsPill = isAssets && assetSignal.missing > 0;
        // v0.6.2 — Step 08 red dot (treatments need uploads, none yet).
        const showAssembleDot = isAssemble && assetSignal.assembleRedDot;
        return (
          <NavLink
            key={s.slug}
            to={`/piece/${pieceId}/${s.slug}`}
            className={preprodClass}
          >
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-xs opacity-60">{s.num}</span>
              <span className="font-display uppercase tracking-wider text-base">
                {s.label}
              </span>
              {showAssetsPill ? (
                <span
                  className="ml-auto font-mono text-[10px] uppercase tracking-widest border-2 border-ink bg-gold-glow text-ink px-1.5 py-0.5 leading-none whitespace-nowrap"
                  title={`${assetSignal.missing} scene${assetSignal.missing === 1 ? "" : "s"} still need an uploaded asset`}
                >
                  {assetSignal.missing} needed
                </span>
              ) : null}
              {showAssembleDot ? (
                <span
                  className="ml-auto inline-block w-2.5 h-2.5 rounded-full bg-alert border border-ink"
                  title="No assets uploaded yet — your reel will only show talking-head treatments. Upload in Step 07 first, or re-pick treatments in Step 06."
                />
              ) : null}
            </div>
          </NavLink>
        );
      })}

      <div className="label-eyebrow mt-8 mb-4">Deliverable</div>
      <NavLink
        to={`/piece/${pieceId}/shotlist`}
        className={({ isActive }) =>
          [
            "block border-2 border-ink px-4 py-3 transition-all",
            isActive
              ? "bg-gold text-ink shadow-hard-sm"
              : "bg-bone text-ink hover:bg-gold hover:-translate-x-1 hover:-translate-y-1 hover:shadow-hard-sm",
          ].join(" ")
        }
      >
        <div className="flex items-baseline gap-3">
          <span className="font-mono text-xs opacity-60">★</span>
          <span className="font-display uppercase tracking-wider text-base">
            Shot List
          </span>
        </div>
      </NavLink>
    </nav>
  );
}

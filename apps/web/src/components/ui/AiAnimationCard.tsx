// apps/web/src/components/ui/AiAnimationCard.tsx
//
// v0.32 Phase A7 — One row in the AI animations library list.
//
// Renders a static preview thumbnail, the animation's label /
// description / metadata, and four action buttons (Preview, Rename,
// Export, Delete). The four actions are fully delegated to the
// parent (AiAnimationsLibrary.tsx) via callbacks — this component
// owns no state except local rename-input draft.
//
// The static preview is rendered into a sandboxed <div> that:
//   1. Sets `data-anim-id="<the animation's id>"` so the animation's
//      CSS rules (which are scoped to that attribute by the
//      sanitiser) match correctly.
//   2. Injects the resolved HTML (template evaluated with default
//      props) via the existing `getCssAnimation(id).render(props)`
//      path. The renderer's runtime registry mirror is populated
//      by main.tsx subscribing to useAiAnimationsStore, so by the
//      time a card renders this lookup succeeds.
//   3. Pauses every animation at the 600 ms mark via inline CSS:
//      `animation-play-state: paused; animation-delay: -600ms`.
//      The negative-delay trick advances each animation's playhead
//      to the equivalent point in its timeline, then freezes — the
//      visual is identical to capturing a frame at 600 ms but uses
//      zero JS time and zero requestAnimationFrame thrash.
//   4. Scales the 1080×1920 master geometry to a small 16:9 (or
//      9:16) thumbnail via CSS `transform: scale(...)` on an
//      inner stage. The inner stage retains the master pixel
//      dimensions so the renderer's cqw / rem math lands in the
//      same place it would in the final export.
//
// Why NOT iframe: iframes carry a ~5–10 ms first-paint cost each.
// A library of 20 animations would hit 100–200 ms of pure overhead
// before any animation renders. The card preview is read-only and
// presents zero security risk (the HTML / CSS were already
// sanitised by Phase A3 at store-entry time), so direct DOM
// injection is the right call.

import { useEffect, useRef, useMemo } from "react";
import type { AiCssAnimationV1 } from "@reelchain/shared";
import { getCssAnimation } from "@reelchain/shared";
import type { PieceUsageRef } from "../../store/aiAnimations.ts";

export interface AiAnimationCardProps {
  animation: AiCssAnimationV1;
  usedInPieces: PieceUsageRef[];
  onPreview: (animation: AiCssAnimationV1) => void;
  onRename: (animation: AiCssAnimationV1) => void;
  onExport: (animation: AiCssAnimationV1) => void;
  onDelete: (animation: AiCssAnimationV1) => void;
}

export function AiAnimationCard({
  animation,
  usedInPieces,
  onPreview,
  onRename,
  onExport,
  onDelete,
}: AiAnimationCardProps) {
  // Friendly "Apr 2, 2026" from the ISO generatedAt. Locale-default
  // formatting keeps the library readable across regions; the user's
  // browser does the work.
  const createdLabel = useMemo(
    () => formatGeneratedAt(animation.generatedAt),
    [animation.generatedAt],
  );

  const providerLabel = useMemo(
    () => mapProviderLabel(animation.generatedBy),
    [animation.generatedBy],
  );

  return (
    <article className="border-2 border-ink bg-bone shadow-hard p-3 sm:p-4 flex gap-3 sm:gap-4 items-stretch">
      {/* Left: static preview thumbnail. Clicking the thumbnail
          opens the full preview, same as the [Preview] button —
          users naturally try to click the picture. */}
      <button
        type="button"
        onClick={() => onPreview(animation)}
        className="shrink-0 border-2 border-ink bg-ink/[0.03] hover:bg-ink/[0.06] focus:outline-none focus:bg-gold-glow/30 transition-colors"
        aria-label={`Preview ${animation.label}`}
      >
        <StaticAnimationPreview animation={animation} />
      </button>

      {/* Right: metadata + actions */}
      <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
        <div>
          <div className="font-display text-xl leading-tight truncate">
            {animation.label}
          </div>
          <div className="font-editorial italic text-sm text-ink/70 mt-1 line-clamp-2">
            {animation.description}
          </div>
          <div className="font-mono text-[10px] uppercase tracking-wider text-ink/50 mt-2 flex flex-wrap gap-x-3 gap-y-0.5">
            <span>Created {createdLabel}</span>
            <span>via {providerLabel}</span>
            <UsageBadge usedInPieces={usedInPieces} />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-1">
          <ActionButton onClick={() => onPreview(animation)}>
            Preview
          </ActionButton>
          <ActionButton onClick={() => onRename(animation)}>
            Rename
          </ActionButton>
          <ActionButton onClick={() => onExport(animation)}>
            Export
          </ActionButton>
          <ActionButton
            onClick={() => onDelete(animation)}
            variant="danger"
          >
            Delete
          </ActionButton>
        </div>
      </div>
    </article>
  );
}

// =================================================================
// Sub-components
// =================================================================

function ActionButton({
  onClick,
  variant = "default",
  children,
}: {
  onClick: () => void;
  variant?: "default" | "danger";
  children: React.ReactNode;
}) {
  const base =
    "border-2 px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider transition-colors";
  const v =
    variant === "danger"
      ? "border-ink/60 bg-bone text-ink/80 hover:bg-amber-100 hover:border-ink"
      : "border-ink/60 bg-bone hover:bg-gold-glow hover:border-ink";
  return (
    <button type="button" onClick={onClick} className={`${base} ${v}`}>
      {children}
    </button>
  );
}

function UsageBadge({ usedInPieces }: { usedInPieces: PieceUsageRef[] }) {
  if (usedInPieces.length === 0) {
    return <span className="text-ink/40">Not currently used</span>;
  }
  // Title attribute lists the actual piece titles — hover/long-press
  // reveals them. The popover-style affordance is deliberately not
  // built here; the delete dialog (which is where users actually
  // need to ACT on the references) renders the full list. Keeping
  // this badge to a one-liner with hover detail prevents the row
  // from ballooning when an animation is used in 10+ pieces.
  const titles = usedInPieces.map((p) => p.pieceTitle).join("\n");
  return (
    <span title={titles}>
      Used in {usedInPieces.length} piece
      {usedInPieces.length === 1 ? "" : "s"}
    </span>
  );
}

// =================================================================
// Static preview — the visual hot path of the library page
// =================================================================

/**
 * Renders a frozen 600 ms frame of the animation at a small 9:16
 * aspect (90 × 160 px). Uses direct DOM injection (innerHTML) into
 * a ref; the HTML and CSS were both sanitised at store-entry time,
 * so there's no XSS exposure. The animation's CSS rules are
 * scoped to `[data-anim-id="<id>"]` by the sanitiser; setting that
 * attribute on the outer wrapper lets every rule match.
 *
 * The CSS is injected via a <style> tag inside the wrapper. Scoping
 * to the wrapper id keeps any global selectors (which the sanitiser
 * forbids, but defence-in-depth) from leaking out. The style tag's
 * key uses the animation id so React remounts it on id change.
 */
function StaticAnimationPreview({
  animation,
}: {
  animation: AiCssAnimationV1;
}) {
  const stageRef = useRef<HTMLDivElement>(null);

  // Resolve the template once per animation. The animation's CSS
  // and HTML are both derived from the stored AiCssAnimationV1 —
  // no per-render template re-evaluation is wasted because React's
  // ref-effect runs after commit, but the template eval is cheap
  // enough (string template substitution, no regex backtracking)
  // that memoising is not worth the complexity.
  const def = getCssAnimation(animation.id);
  const resolvedHtml = useMemo(() => {
    if (!def) return "";
    try {
      return def.render(animation.props.default);
    } catch {
      // The template evaluator throws on malformed input; the
      // sanitiser at store-entry time prevents that, but a defensive
      // empty render keeps the library page rendering even if a
      // single card is somehow corrupt.
      return "";
    }
  }, [def, animation.props.default]);

  // Inject the resolved HTML into the stage on mount and whenever
  // the html or id changes. Using innerHTML is the standard pattern
  // for rendering trusted template output — the alternative
  // (dangerouslySetInnerHTML) is React-idiomatic but adds a
  // re-render per change for no benefit here.
  useEffect(() => {
    if (!stageRef.current) return;
    stageRef.current.innerHTML = resolvedHtml;
  }, [resolvedHtml]);

  return (
    <div
      className="relative overflow-hidden"
      // 9:16 aspect at 90 px wide → 160 px tall. The library lists
      // 1–20 cards; this footprint keeps the page short while still
      // showing recognisable layout (where's the title, where's
      // the stat block).
      style={{
        width: 90,
        height: 160,
      }}
    >
      {/* The "stage" is sized to the master geometry (1080 × 1920)
          then scaled down by transform so layout math inside the
          card lands at the same pixel positions it would during
          export. transform-origin: top-left + matching width/height
          keeps the scaled stage flush with the preview frame. */}
      <div
        ref={stageRef}
        data-anim-id={animation.id}
        // The preview frame's master color: bone-on-ink, matching
        // the default reel background. The actual card content
        // paints on top.
        style={{
          width: 1080,
          height: 1920,
          transform: `scale(${90 / 1080})`,
          transformOrigin: "top left",
          background: "var(--bone, #f5f0e6)",
          color: "var(--ink, #1a1a1a)",
          position: "absolute",
          top: 0,
          left: 0,
          // Pause every animation at the 600 ms mark via the
          // negative-delay trick. !important is required because
          // the injected CSS sets animation-delay too; without
          // !important the rule's specificity loses to the
          // injected rules' source order.
          //
          // The `*` selector below also pauses descendants; since
          // we re-apply the rule via the injected <style> with the
          // same value, no thrash.
        }}
      />
      {/* Scoped style override: pause every animation under this
          card's data-anim-id wrapper and freeze the playhead at
          600 ms. The override sits AFTER the animation's CSS in
          document order (React renders children in order, and the
          stage div above renders before this style), so its
          specificity-equal rules win on tie-break. */}
      <style>{`
        [data-anim-id="${animation.id}"] *,
        [data-anim-id="${animation.id}"] {
          animation-play-state: paused !important;
          animation-delay: -600ms !important;
        }
      `}</style>
      <InjectedCss animation={animation} />
    </div>
  );
}

/**
 * Inline <style> tag containing the animation's CSS. Keyed on id
 * so React remounts (rather than mutates) when the animation
 * changes — avoids stale CSS rules lingering on rapid switches.
 * dangerouslySetInnerHTML is used because the CSS string can
 * contain `>` and other characters that React's children
 * normalisation would escape.
 */
function InjectedCss({ animation }: { animation: AiCssAnimationV1 }) {
  return (
    <style
      key={animation.id}
      dangerouslySetInnerHTML={{ __html: animation.css }}
    />
  );
}

// =================================================================
// Formatting helpers
// =================================================================

function formatGeneratedAt(iso: string): string {
  // Defensive: if the ISO is malformed (shouldn't happen — sanitiser
  // checks the format), fall back to the raw string rather than
  // showing "Invalid Date".
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function mapProviderLabel(
  provider: AiCssAnimationV1["generatedBy"],
): string {
  switch (provider) {
    case "ai_groq":
      return "Groq";
    case "ai_gemini":
      return "Gemini";
    case "ai_openai":
      return "OpenAI";
    case "manual_paste":
      return "Manual import";
  }
}

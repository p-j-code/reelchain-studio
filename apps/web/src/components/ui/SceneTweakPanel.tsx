// v0.9.1 — Per-scene fine controls. Lives at the bottom of each
// scene card in StoryboardStep, collapsed by default so the storyboard
// stays scannable. The disclosure summary surfaces the override count
// in gold so the user can see at a glance which scenes are non-default
// without expanding everything.
//
// Why <details>: free open/close + keyboard accessibility + smooth
// behaviour across browsers without animation plumbing. The chevron
// rotates via the parent's `group-open` Tailwind selector.
//
// v0.29.0i — StatusMoodPicker + SizePicker fold into this panel.
// They shipped in v0.29.0g/h as separate bordered boxes hanging off
// the bottom of SceneCard's right column, below SceneTweakPanel AND
// SceneCaptionTweakPanel. Real users (Prem during 0h verification)
// missed them — the discoverability hole was that "Tweak this scene"
// looked like the place to tweak this scene, but didn't contain the
// new tonal/size controls. Folding them in here matches the user's
// mental model. Both pickers self-gate (formatVersion === "v29" + an
// allow-list of cards), so non-eligible scenes render only the
// original 3-column tweak grid — no behavior change for them.
//
// findCssAnimationId moves here too (was in SceneCard pre-0i). The
// v0.29.0h smoke imports it; the smoke's import path updates in 0i to
// match. Re-exported because future picker/editor logic may need the
// scan-order helper.

import type {
  Scene,
  CaptionPosition,
  FontSizeScale,
  AnimationOverride,
  VisualSource,
} from "@reelchain/shared";
import { TransitionPicker } from "./TransitionPicker.tsx";
import {
  CAPTION_POSITIONS,
  FONT_SIZE_SCALES,
  ANIMATION_OVERRIDES,
  countSceneOverrides,
} from "@reelchain/shared";
import { usePieceStore } from "../../store/piece.ts";
// v0.31.0e — memo wraps SceneTweakPanel + StatusMoodPicker + SizePicker
// so unrelated AssembleStep ticks (caption template edits, export
// progress ticks) don't pay the cost of re-rendering them. Each
// component still reads `s.patchScene` from the store itself; that
// selector is action-reference-only, so the subscription only fires
// when the store object replaces itself — never on every mutation.
import { memo } from "react";

// Resolved style preset has a deeper shape than we need here — the
// panel only reads `caption.defaultPosition` for the placeholder hint
// text. Treat as structural duck type to avoid coupling to the .js
// source's inferred return shape.
type ResolvedStyle = {
  caption?: { defaultPosition?: string };
  animation?: { entrance?: string };
};

interface Props {
  scene: Scene;
  /** Resolved piece-level style — used only for placeholder hint copy. */
  style: ResolvedStyle;
  /** Piece's renderer format version. Drives picker visibility — both
   *  pickers gate on "v29" and return null on v26 / v27 / v28. */
  formatVersion: "v26" | "v27" | "v28" | "v29";
  onPatch: (
    patch: Partial<
      Pick<Scene, "captionPosition" | "fontSizeScale" | "animationOverride">
    >,
  ) => void;
}

export const SceneTweakPanel = memo(function SceneTweakPanel({
  scene,
  style,
  formatVersion,
  onPatch,
}: Props) {
  const overrideCount = countSceneOverrides(scene);
  const hasOverrides = overrideCount > 0;
  // v0.11.1 — Placeholder hint reflects the treatment-aware default
  // from resolveSceneCaptionPosition. Style preset's defaultPosition
  // is no longer the authoritative source for most treatments —
  // treatment intent is. Mirror that decision tree here so the user
  // sees the actual default they'll get when they leave the override
  // unset, not a stale style-level value.
  const positionDefault = (() => {
    const t = scene.treatment;
    // Mirrors MIDDLE_TREATMENTS in sceneOverrides.js — these
    // treatments hide the master video and centre the text as the
    // hero of the scene.
    if (t === "caption_card" || t === "text_letterbox") return "middle";
    // Everything else (talking-head, splits, asset full/with-caption,
    // pip, comparison, list, broll/document overlay, talking_head_full
    // fallback) routes to lower-third so captions don't block the
    // subject or compete with the visual asset.
    return "lower";
  })();
  // Map the preset's entrance keyframe id onto our 5-name override
  // vocabulary so the placeholder hint reads as "Default (slam)" etc.
  // — same map as the shared resolver, duplicated here for the UI hint.
  const animationDefault = (() => {
    const e = style?.animation?.entrance;
    if (e === "slam" || e === "ticker-right") return "slam";
    if (e === "fade-rise" || e === "slide-up") return "fade";
    if (e === "scramble") return "scramble";
    return "slam";
  })();

  return (
    <details className="mt-3 group">
      <summary className="cursor-pointer text-xs font-mono uppercase tracking-wide text-ink/60 hover:text-ink select-none flex items-center gap-2">
        <span className="inline-block group-open:rotate-90 transition-transform">
          ▸
        </span>
        Tweak this scene
        {hasOverrides ? (
          <span className="text-gold-deep">
            · {overrideCount} override{overrideCount === 1 ? "" : "s"}
          </span>
        ) : null}
      </summary>
      <div className="mt-3 p-3 border-2 border-ink/10 bg-bone/40 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <TweakDropdown
            label="Position"
            value={scene.captionPosition ?? ""}
            placeholder={`Default (${positionDefault})`}
            options={CAPTION_POSITIONS.map((p) => ({
              value: p.id,
              label: p.name,
              hint: p.hint,
            }))}
            onChange={(v) =>
              onPatch({
                captionPosition: (v || undefined) as
                  | CaptionPosition
                  | undefined,
              })
            }
          />
          <TweakDropdown
            label="Font size"
            value={
              scene.fontSizeScale != null ? String(scene.fontSizeScale) : ""
            }
            placeholder="Default (1×)"
            options={FONT_SIZE_SCALES.map((f) => ({
              value: String(f.id),
              label: f.name,
              hint: f.hint,
            }))}
            onChange={(v) =>
              onPatch({
                fontSizeScale: v ? (Number(v) as FontSizeScale) : undefined,
              })
            }
          />
          <TweakDropdown
            label="Animation"
            value={scene.animationOverride ?? ""}
            placeholder={`Default (${animationDefault})`}
            options={ANIMATION_OVERRIDES.map((a) => ({
              value: a.id,
              label: a.name,
              hint: a.hint,
            }))}
            onChange={(v) =>
              onPatch({
                animationOverride: (v || undefined) as
                  | AnimationOverride
                  | undefined,
              })
            }
          />
          {hasOverrides ? (
            <button
              type="button"
              className="col-span-full text-xs underline text-ink/60 hover:text-ink justify-self-start mt-1 font-mono"
              onClick={() =>
                onPatch({
                  captionPosition: undefined,
                  fontSizeScale: undefined,
                  animationOverride: undefined,
                })
              }
            >
              Reset to defaults
            </button>
          ) : null}
        </div>
        {/* v0.29.0i — StatusMood + Size pickers folded in below the
            3-column tweak grid. Both self-gate on v29 + allow-list,
            so non-eligible scenes (older format versions, or v29
            scenes whose css_animation isn't in the allow-list)
            render nothing here and the panel reads as the original
            3-control grid. */}
        <StatusMoodPicker scene={scene} formatVersion={formatVersion} />
        <SizePicker scene={scene} formatVersion={formatVersion} />
        {/* v0.38-phase-3 — Out-transition picker. Shown for all format
            versions and all scene positions except the last (which
            self-gates in the component). Always shows — transitions
            apply to v27+ pieces; v26 pieces store the field but the
            renderer ignores it (no data-transition-type on v26 scenes). */}
        <TransitionPicker scene={scene} />
      </div>
    </details>
  );
});

interface DropdownProps {
  label: string;
  value: string;
  placeholder: string;
  options: { value: string; label: string; hint: string }[];
  onChange: (v: string) => void;
}

/**
 * Lightweight dropdown matched to ProfileDropdown / StyleDropdown shape.
 * Inline here rather than imported from a sibling because the per-scene
 * panel renders dozens of these and pulling in a 200-line shared
 * component would inflate the bundle for marginal DRY benefit.
 */
function TweakDropdown({
  label,
  value,
  placeholder,
  options,
  onChange,
}: DropdownProps) {
  const current = options.find((o) => o.value === value);
  return (
    <label className="block">
      <div className="label-eyebrow mb-1.5 text-[10px]">{label}</div>
      <select
        className="w-full border-2 border-ink bg-bone px-2 py-1.5 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-gold"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {current ? (
        <div className="mt-1 text-[10px] text-ink/60 font-editorial italic leading-tight">
          {current.hint}
        </div>
      ) : null}
    </label>
  );
}

// ── v0.29.0h — findCssAnimationId helper (moved from SceneCard in 0i) ─

/**
 * v0.29.0h — Find the css_animation id on a scene by scanning all
 * panes (primary → secondary → tertiary). Returns the first match
 * or undefined.
 *
 * Why this exists: scene compositions place the css_animation in
 * different slots:
 *   - "solo" (bigstat / stamp / etc.) → primary
 *   - "anchored_overlay" (8 anchored cards) → secondary
 *   - "split_horizontal" (P02 bottom-panel cards) → secondary
 *   - hypothetical 3-pane compositions → could land in tertiary
 *
 * The v0.29.0g pickers (StatusMoodPicker, SizePicker) checked only
 * primary, so they never rendered for anchored or P02 cards. The
 * StatusMoodPicker's bug was masked because its allow-list was
 * exclusively solo-composition cards (bigstat, stamp); the
 * SizePicker's bug surfaced immediately because its allow-list was
 * 100% non-solo cards. Both pickers now call this helper to be
 * composition-agnostic.
 *
 * Exported so the smoke can exercise the lookup directly with
 * fixture scenes (saves having to mount React) and so future
 * picker/editor logic can reuse it without re-implementing the
 * scan order.
 *
 * v0.29.0i — moved here from SceneCard.tsx alongside the pickers.
 * SceneCard re-exports this same name so external callers (none in
 * the app today, but future code) keep a stable import path.
 */
export function findCssAnimationId(scene: Scene): string | undefined {
  const panes: Array<VisualSource | undefined> = [
    scene.primary,
    scene.secondary,
    scene.tertiary,
  ];
  for (const pane of panes) {
    if (pane && pane.kind === "css_animation" && pane.cssAnimationId) {
      return pane.cssAnimationId;
    }
  }
  return undefined;
}

// ── v0.29.0d / 0i — Status-mood picker ─────────────────────────────
//
// Per-scene override for the v29 status palette (gold / alert /
// success). Drives card border / glow color on bigstat-takeover and
// stamp-verdict via the renderer's data-status-mood attribute.
//
// Visibility is gated on TWO conditions, both required:
//   1. piece.rendererFormatVersion === "v29" (passed via formatVersion
//      prop). v26/v27/v28 pieces never carry statusMood; showing the
//      picker would suggest the field works on those pieces, but the
//      renderer's gate would silently drop any value emitted.
//   2. The scene's css_animation is one of the cards that consume
//      status-mood styling. STATUS_MOOD_AWARE_CARDS is the explicit
//      allow-list; new cookbook cards added in future phases (P02 /
//      P05 / P10) extend it as they ship.
//
// Three options: Gold (default) / Alert (red) / Success (green).
// The "Gold" button clears the field; the other two set it. The
// active button highlights via the same gold-deep treatment the
// composition picker uses, for visual consistency.

const STATUS_MOOD_AWARE_CARDS = new Set<string>([
  "bigstat-takeover",
  "stamp-verdict",
  // v0.31.0h — P12 cookbook cards (solution-price, solution-date).
  // Solo composition, so the scene-wide picker maps 1:1 to the
  // visible card — no per-pane mismatch like P04 (which is split_
  // vertical and intentionally NOT in this set; per-pane mood is
  // the cookbook pattern there). Consistent with P01 / P11.
  "solution-price",
  "solution-date",
  // v0.31.0i — P10 cookbook cards (chart-line, chart-bar). Solo
  // composition; scene-wide picker maps 1:1 to the visible card.
  // Status mood drives SVG stroke / fill colour on the line path,
  // leader dot, leader bar, value labels, and badge — wired in
  // both variants' CSS via [data-status-mood][data-anim-id]
  // ancestor selectors.
  "chart-line",
  "chart-bar",
  // v0.31.0j — P08 cookbook cards (quote-self, quote-authority). Solo
  // composition; scene-wide picker maps 1:1 to the visible card.
  // Status mood drives the quotation-mark colour, attribution-name
  // colour, and the portrait/seal border colour — wired in both
  // variants' CSS via [data-status-mood] ancestor selectors
  // (.qte-quote::before / ::after / .qte-attr-name in the shared
  // block; .qte-portrait-slot.X border-color in each variant's
  // per-variant block).
  "quote-self",
  "quote-authority",
  // v0.31.0k — P07 cookbook cards (bill-drop, doc-drop). Solo
  // composition; scene-wide picker maps 1:1 to the visible card.
  // Status mood drives the bill's verdict stamp border + text
  // color (.bdrop-stamp) and the doc's inline mark highlight
  // gradient background (.bdrop-doc-para mark) — wired in each
  // variant's CSS via [data-status-mood][data-anim-id] ancestor
  // selectors. Same dual-membership pattern as P08 / P10 / P12 —
  // both ALSO in SIZE_AWARE_CARDS (below).
  "bill-drop",
  "doc-drop",
  // v0.31.0l — P05 cookbook cards (zstack-picks, zstack-calendar).
  // Solo composition; scene-wide picker maps 1:1 to the visible
  // card. Status mood drives the leader (front) card's border
  // colour, post-entry pulse keyframe variant (zstk-leader-pulse-
  // alert / -success), filled-star colour on the picks variant,
  // and bump-badge background on the calendar variant — all wired
  // via [data-status-mood][data-anim-id] ancestor selectors pinned
  // to .pos-front. Sub-cards stay neutral regardless of mood —
  // only the leader signals the beat. Same dual-membership pattern
  // as P07 / P08 / P10 / P12 — both ALSO in SIZE_AWARE_CARDS
  // (below).
  "zstack-picks",
  "zstack-calendar",
  // v0.31.0n — P09 cookbook cards (timeline-years, timeline-process).
  // Solo composition; scene-wide picker maps 1:1 to the visible
  // card. Status mood drives the horizontal line stroke, dot fill
  // (years) or ring stroke (process), top label fill, and
  // (process only) arrow polygon fill — all wired via
  // [data-status-mood][data-anim-id] ancestor selectors in each
  // variant's per-card CSS block. Bottom labels (small captions /
  // descriptions) stay neutral bone regardless of mood — they're
  // supporting text, not accent. Same dual-membership pattern as
  // P05 / P07 / P08 / P10 / P12 — both ALSO in SIZE_AWARE_CARDS
  // (below).
  "timeline-years",
  "timeline-process",
  // v0.31.0o — P06 cookbook cards (phone-app, phone-chat). Solo
  // composition; scene-wide picker maps 1:1 to the visible card.
  // Status mood drives the per-variant accent INSIDE the phone
  // screen — app variant's CTA background (.phone-app-cta) and
  // chat variant's "me" bubble background (.phone-chat-msg.me) —
  // wired via [data-status-mood][data-anim-id] ancestor selectors
  // in each variant's per-card CSS block. The phone FRAME itself
  // stays ink regardless of mood — the phone is the phone; only
  // the accent inside the screen signals the beat (a red or green
  // phone would read as "novelty", not "mood"). Same dual-
  // membership pattern as P05 / P07 / P08 / P09 / P10 / P12 —
  // both ALSO in SIZE_AWARE_CARDS (below). 🎯 CATALOGUE COMPLETE
  // — last two cookbook cards added to the allowlist; all 12
  // patterns covered.
  "phone-app",
  "phone-chat",
]);

const STATUS_MOOD_OPTIONS: { value: "gold" | "alert" | "success"; label: string }[] = [
  { value: "gold", label: "Gold" },
  { value: "alert", label: "Alert (red)" },
  { value: "success", label: "Success (green)" },
];

function StatusMoodPicker({
  scene,
  formatVersion,
}: {
  scene: Scene;
  formatVersion: "v26" | "v27" | "v28" | "v29";
}) {
  const patchScene = usePieceStore((s) => s.patchScene);

  // Visibility gate. Both conditions required.
  // v0.29.0h — animId lookup scans all panes (primary/secondary/tertiary)
  // because a status-mood-aware card can live in any pane depending on
  // composition. See findCssAnimationId() above. Pre-v0.29.0h this
  // checked only primary; that worked for bigstat / stamp (both
  // solo-composition) but masked an architectural bug that surfaced
  // immediately when v0.29.0g's SizePicker copied the same gate for
  // a non-solo allow-list.
  if (formatVersion !== "v29") return null;
  const animId = findCssAnimationId(scene);
  if (!animId || !STATUS_MOOD_AWARE_CARDS.has(animId)) return null;

  const current = scene.statusMood ?? "gold";

  return (
    <div className="border-t-2 border-ink/10 pt-3">
      <div className="label-eyebrow mb-2 text-[10px]">Status</div>
      <div className="flex gap-1">
        {STATUS_MOOD_OPTIONS.map((opt) => {
          const isActive = current === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() =>
                patchScene(scene.id, {
                  // "gold" clears the field. The renderer treats
                  // undefined and "gold" identically (v0.29.0c
                  // gate); storing undefined keeps state minimal.
                  statusMood: opt.value === "gold" ? undefined : opt.value,
                })
              }
              className={
                "flex-1 border-2 px-2 py-1.5 font-mono text-xs uppercase tracking-wide " +
                (isActive
                  ? "border-ink bg-gold-glow text-ink"
                  : "border-ink/30 bg-bone text-ink/70 hover:border-ink/60")
              }
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      <div className="mt-1 text-[10px] text-ink/60 font-editorial italic leading-tight">
        Drives card color on bigstat / stamp cards. Default is gold.
      </div>
    </div>
  );
}

// ── v0.29.0g / 0i / v0.30 Phase 4b — Size picker ───────────────────
//
// Per-scene size adjustment for v29 cards that subscribe to the
// --v29-size-mult multiplier declared in baseStyles.ts. Gated on:
//
//   1. piece.rendererFormatVersion === "v29" (passed via formatVersion
//      prop). v26/v27/v28 pieces never carry sizeBucket; the renderer
//      only emits data-size on v29 scenes, so showing the picker on
//      other format versions would be a UI lie.
//   2. The scene's css_animation is one of the cards whose CSS
//      references var(--v29-size-mult). SIZE_AWARE_CARDS is the
//      explicit allow-list — 8 anchored cards (now widened to
//      ["v28", "v29"]) plus the 2 P02 cookbook cards. bigstat-takeover
//      and stamp-verdict are intentionally absent — they use
//      v0.29.0d's data-text-length attribute for content-aware sizing
//      and shouldn't double-scale.
//
// Four options: Small (0.85x) / Medium (1.0x) / Big (1.30x, the v29
// default) / Large (1.55x, v0.30 Phase 4b). The "Big" button clears
// the field; the other three set it. The renderer treats undefined
// and explicit "big" identically (the data-size attribute defaults to
// "big" when sizeBucket is undefined).
//
// v0.30 Phase 4b also closed the export parity gap — pre-Phase-4b the
// picker affected ONLY the live preview iframe; the canvas-fallback
// export path ignored sizeBucket and painted at 1.0x regardless. The
// dispatcher in deterministicExport.ts now forwards _sizeMult into
// renderer props and the 6 size-aware anchored canvas renderers
// honour it via cqwClampSized(). So picking Big / Large now actually
// affects the MP4 too.

const SIZE_AWARE_CARDS = new Set<string>([
  "anchored_statbadge",
  "anchored_sticker",
  "anchored_stamp",
  "anchored_infocard",
  "anchored_polaroid",
  "anchored_miniphone",
  "anchored_coinstack",
  "anchored_scroll",
  "bottom-panel-math",
  "bottom-panel-bullets",
  // v0.31.0g — P04 cookbook cards. The CSS already references
  // var(--v29-size-mult, 1) from v0.31.0a; the picker just needs to
  // surface for these scenes so users can dial Small / Medium / Big
  // / Large. findCssAnimationId() (above) scans every pane via
  // v0.29.0h's fix, so P04's split_vertical composition — which
  // places the card in BOTH panes — matches whichever pane the
  // user picked. patchScene writes scene.sizeBucket; the renderer
  // emits data-size on the v29 scene root; the [data-size]
  // selectors in baseStyles.ts drive --v29-size-mult through to
  // calc(). STATUS_MOOD_AWARE_CARDS is intentionally NOT widened
  // for P04 — per-pane mood is the cookbook pattern, and a
  // scene-wide status mood picker would paint both panes the same
  // colour (v0.31.0a §"Per-side mood pattern").
  "sidebyside-numbers",
  "sidebyside-proscons",
  // v0.31.0h — P12 cookbook cards (solution-price, solution-date).
  // Solo composition; size picker affects the full-frame card via
  // the same --v29-size-mult cascade. UNLIKE P04, P12 IS also in
  // STATUS_MOOD_AWARE_CARDS (above) — scene-wide mood works
  // correctly here because there's only one pane to paint.
  "solution-price",
  "solution-date",
  // v0.31.0i — P10 cookbook cards (chart-line, chart-bar). Solo
  // composition; the --v29-size-mult cascade flows through to
  // .crt-tag / .crt-title / .crt-sub font-sizes (those declare
  // calc(Xcqw * var(--v29-size-mult, 1))). The SVG host element
  // (.crt-svg) takes its height in cqw, so the SVG content scales
  // proportionally too. Same dual-membership pattern as P12 —
  // both ALSO in STATUS_MOOD_AWARE_CARDS (above).
  "chart-line",
  "chart-bar",
  // v0.31.0j — P08 cookbook cards (quote-self, quote-authority). Solo
  // composition; --v29-size-mult flows through to .qte-quote /
  // .qte-attr-name / .qte-attr-role font-sizes (each declares
  // calc(Xcqw * var(--v29-size-mult, 1))). Portrait/seal slot
  // sizing stays at fixed cqw — the image content scales with
  // the slot regardless. Same dual-membership pattern as P10 / P12
  // — both ALSO in STATUS_MOOD_AWARE_CARDS (above).
  "quote-self",
  "quote-authority",
  // v0.31.0k — P07 cookbook cards (bill-drop, doc-drop). Solo
  // composition; --v29-size-mult flows through to .bdrop-title /
  // .bdrop-row font-sizes / .bdrop-total-value (bill) and
  // .bdrop-doc-headline / .bdrop-doc-para / .bdrop-doc-foot
  // (doc) — each declares calc(Xcqw * var(--v29-size-mult, 1)).
  // The paperDrop card itself (.bdrop-card) takes a fixed cqw
  // width — the size picker only scales typography within the
  // card, not the card frame, which keeps the paper-card chrome
  // visually consistent across size buckets. Same dual-membership
  // pattern as P08 / P10 / P12.
  "bill-drop",
  "doc-drop",
  // v0.31.0l — P05 cookbook cards (zstack-picks, zstack-calendar).
  // Solo composition; --v29-size-mult flows through to the typography
  // inside each sub-card: .zstk-pick-brand / .zstk-pick-product /
  // .zstk-pick-value / .zstk-pick-stars (picks), .zstk-cal-date /
  // .zstk-cal-name / .zstk-cal-bump (calendar), and the shared
  // .zstk-eyebrow chrome — each declares
  // calc(Xcqw * var(--v29-size-mult, 1)). The Z-stack offset
  // machinery (position / scale / rotate per .pos-back/mid/front)
  // is independent of --v29-size-mult — the depth offset stays the
  // same across size buckets; only typography within each sub-card
  // scales. Same dual-membership pattern as P07 / P08 / P10 / P12 —
  // both ALSO in STATUS_MOOD_AWARE_CARDS (above).
  "zstack-picks",
  "zstack-calendar",
  // v0.31.0n — P09 cookbook cards (timeline-years, timeline-process).
  // Solo composition; --v29-size-mult flows through to the outer
  // text elements only — .tline-tag / .tline-title / .tline-sub
  // each declare calc(Xcqw * var(--v29-size-mult, 1)). The SVG
  // host element (.tline-svg) takes its height in cqw (30cqw), so
  // the SVG content (line, dots, labels, arrows) scales
  // proportionally with the SVG's own rendered size — SVG-internal
  // font-sizes are in viewBox units (not cqw), which keeps them
  // fixed-proportion within the SVG regardless of size mult.
  // Same dual-membership pattern as P05 / P07 / P08 / P10 / P12.
  "timeline-years",
  "timeline-process",
  // v0.31.0o — P06 cookbook cards (phone-app, phone-chat). Solo
  // composition; --v29-size-mult flows through to the phone
  // screen's title via the content-aware title bucket rules
  // (.phone[data-text-length="short"|"long"] .phone-title declare
  // calc(Xcqw * var(--v29-size-mult, 1))). The phone FRAME width
  // is fixed at 52cqw — the size picker only scales typography
  // inside the screen, not the phone-frame chrome, which keeps
  // the phone silhouette visually consistent across size buckets.
  // Per-row typography (app rows; chat bubbles) renders at fixed
  // cqw — the size picker dials only the title/contact-name
  // hero text within the screen. Same dual-membership pattern
  // as P05 / P07 / P08 / P09 / P10 / P12 — both ALSO in
  // STATUS_MOOD_AWARE_CARDS (above). 🎯 CATALOGUE COMPLETE.
  "phone-app",
  "phone-chat",
]);

const SIZE_BUCKET_OPTIONS: {
  value: "small" | "medium" | "big" | "large";
  label: string;
}[] = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "big", label: "Big" },
  { value: "large", label: "Large" },
];

function SizePicker({
  scene,
  formatVersion,
}: {
  scene: Scene;
  formatVersion: "v26" | "v27" | "v28" | "v29";
}) {
  const patchScene = usePieceStore((s) => s.patchScene);

  // Visibility gate. Both conditions required.
  // v0.29.0h — animId lookup scans all panes (primary/secondary/tertiary).
  // The 10 size-aware cards (8 anchored, 2 P02 bottom-panel) all carry
  // their css_animation in secondary because of their compositions
  // (anchored_overlay / split_horizontal). The v0.29.0g picker checked
  // primary only — it never matched any of the 10 cards it was
  // supposed to support. See findCssAnimationId() above for the scan
  // order and the bug analysis.
  if (formatVersion !== "v29") return null;
  const animId = findCssAnimationId(scene);
  if (!animId || !SIZE_AWARE_CARDS.has(animId)) return null;

  // Default reads "big" (matches the renderer's default for v29).
  const current = scene.sizeBucket ?? "big";

  return (
    <div className="border-t-2 border-ink/10 pt-3">
      <div className="label-eyebrow mb-2 text-[10px]">Size</div>
      <div className="flex gap-1">
        {SIZE_BUCKET_OPTIONS.map((opt) => {
          const isActive = current === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() =>
                patchScene(scene.id, {
                  // "big" clears the field (matches the renderer's
                  // default; storing undefined keeps state minimal).
                  // "small" / "medium" / "large" store the explicit
                  // override.
                  sizeBucket: opt.value === "big" ? undefined : opt.value,
                })
              }
              className={
                "flex-1 border-2 px-2 py-1.5 font-mono text-xs uppercase tracking-wide " +
                (isActive
                  ? "border-ink bg-gold-glow text-ink"
                  : "border-ink/30 bg-bone text-ink/70 hover:border-ink/60")
              }
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      <div className="mt-1 text-[10px] text-ink/60 font-editorial italic leading-tight">
        Default is Big. Large is the new top step. Long content
        auto-shrinks via density rules.
      </div>
    </div>
  );
}

// v0.25.15 — Composition Lab fixtures.
//
// Builds fabricated `ContentPiece` values with a single scene that
// exercises one (Composition × VisualSourceKind) cell. Everything
// downstream of `renderPieceHtml` + `bakePlayerScript` treats these
// as real pieces — same code path as a user's reel — so what the Lab
// renders is precisely what production would render for the same
// inputs.
//
// Fixture media (Approach (a) from the Phase 1 brief): three tiny
// pre-rendered files committed under `apps/web/public/lab/`:
//   - talking-head.mp4 (3s portrait, ~6KB) — stands in for a master
//     video. Drives anything keyed off `master_video` and is the
//     `masterFootage` blob for every fixture piece.
//   - stock-landscape.mp4 (3s portrait, ~8KB) — stands in for an
//     ai_video / stock_video pane.
//   - portrait.jpg (~10KB) — stands in for an ai_image / stock_image
//     pane.
//
// Why this approach over runtime canvas/MediaRecorder: the deterministic
// renderer expects asset URLs (relative or blob) it can drop into
// `<img src=…>` and `<video src=…>` tags. Producing those at iframe-
// mount time would either require MediaRecorder (won't run in time
// before the iframe spins up) or data: URLs of generated frames
// (works for images, awful for videos). Three tiny files in /public
// is simpler and behaves identically to user-uploaded blobs at the
// renderer's level of abstraction.

import type {
  ContentPiece,
  Composition,
  Scene,
  VisualSource,
  VisualSourceKind,
} from "@reelchain/shared";
// v0.27.6d — v27 template fixtures use the canonical expander.
// `expandTemplate(name, inputs)` returns the same partial Scene
// shape the planner / auto-derive emit; the fixture mechanically
// carries any future change to a template's definition.
import {
  expandTemplate,
  type SceneTemplateName,
  type TemplateInputs,
} from "@reelchain/shared";

// Public paths — Vite serves /public/* at the document root.
export const LAB_TALKING_HEAD_URL = "/lab/talking-head.mp4";
export const LAB_STOCK_VIDEO_URL = "/lab/stock-landscape.mp4";
export const LAB_PORTRAIT_IMAGE_URL = "/lab/portrait.jpg";

// Stable fileRef keys. The fixture pieces map these into
// `RenderContext.assetUrls` directly; no IndexedDB roundtrip.
const REF_MASTER = "lab/master";
const REF_PORTRAIT = "lab/portrait";
const REF_STOCK_VIDEO = "lab/stock-video";

/** Resolved asset-URL map fed to the deterministic renderer.
 *  Same shape AssembleStep builds from real blob URLs. */
export const LAB_ASSET_URLS: Record<string, string> = {
  [REF_MASTER]: LAB_TALKING_HEAD_URL,
  [REF_PORTRAIT]: LAB_PORTRAIT_IMAGE_URL,
  [REF_STOCK_VIDEO]: LAB_STOCK_VIDEO_URL,
};

/** Definition of a single Lab cell — the fabricated scene plus the
 *  human-readable checklist the Lab page surfaces below the iframe. */
export interface LabCellSpec {
  /** Stable id used as the React key. */
  id: string;
  /** Display label rendered above the cell. */
  label: string;
  /** Composition for the synthesized scene. */
  composition: Composition;
  /** Primary VisualSource. Required. */
  primary: VisualSource;
  /** Secondary VisualSource. Used by split_*, pip_*, overlay, sequence. */
  secondary?: VisualSource;
  /** Tertiary VisualSource. Used only by split_thirds. */
  tertiary?: VisualSource;
  /** Scene duration in seconds. Defaults to 5s. Sequence cells use this
   *  to verify midpoint timing — pass 3 / 5 / 10 to spot-check. */
  durationSec?: number;
  /** What the user should look for to confirm the cell renders right.
   *  One bullet per item — keep them short. */
  checklist: string[];
  // v0.28.0a — anchor coords for `composition: "anchored_overlay"`
  // cells. Both 0–100. The lab piece's renderer reads these and
  // emits `--hand-x` / `--hand-y` on the scene root. Non-anchored
  // cells leave them undefined.
  handX?: number;
  handY?: number;
  // v0.28.0a — explicit format version for the lab piece. Defaults
  // to whatever buildLabPiece picks (currently v26 for back-compat
  // with all existing v0.15→v0.27 cells). v28 cells set "v28" so
  // the iframe loads the v28 token block + anchored_overlay CSS.
  // v27 cells can pin "v27" if they need v27-specific cards
  // (data-reveal etc).
  // v0.29.0d — union widened with "v29" so lab fixtures can pin
  // v29 once cookbook-card cells exist (none yet — no cells set
  // "v29" today).
  rendererFormatVersion?: "v26" | "v27" | "v28" | "v29";
  /**
   * v0.31.0p-parity — Optional grouping tag for the Lab UI. Existing
   * cells leave this undefined and continue to render in the default
   * "all cells" grid. The cookbook-parity probe page filters
   * `LAB_CELLS` to cells whose category === "cookbook-parity" so the
   * 23 parity fixtures (one per cookbook card variant) appear in a
   * dedicated cell list with the "Probe export" affordance. Additive
   * and backwards-compatible — no existing cell needs to change.
   */
  category?: string;
}

// ── VisualSource builders ────────────────────────────────────────────
//
// Helper functions for the cell catalog below — they keep `LAB_CELLS`
// readable by hiding the VisualSource shape under an intent-named API.

const masterVideo = (): VisualSource => ({ kind: "master_video" });

const aiImage = (kenBurns = false): VisualSource => ({
  kind: "ai_image",
  imageRef: REF_PORTRAIT,
  fileMeta: {
    name: "portrait.jpg",
    type: "image/jpeg",
    sizeBytes: 10000,
  },
  kenBurns,
});

const stockImage = (): VisualSource => ({
  kind: "stock_image",
  imageRef: REF_PORTRAIT,
  fileMeta: {
    name: "portrait.jpg",
    type: "image/jpeg",
    sizeBytes: 10000,
  },
});

const aiVideo = (): VisualSource => ({
  kind: "ai_video",
  videoRef: REF_STOCK_VIDEO,
  fileMeta: {
    name: "stock-landscape.mp4",
    type: "video/mp4",
    sizeBytes: 8000,
  },
});

const stockVideo = (): VisualSource => ({
  kind: "stock_video",
  videoRef: REF_STOCK_VIDEO,
  fileMeta: {
    name: "stock-landscape.mp4",
    type: "video/mp4",
    sizeBytes: 8000,
  },
});

const cssAnim = (
  id: string,
  props?: Record<string, unknown>,
  look?: string,
): VisualSource => ({
  kind: "css_animation",
  cssAnimationId: id,
  ...(props !== undefined ? { cssAnimationProps: props } : {}),
  ...(look !== undefined ? { cssAnimationLook: look } : {}),
});

const noneSource = (): VisualSource => ({ kind: "none" });

// v0.31.0p-parity — Build an `ai_image` VisualSource pre-seeded with
// a `pipContext` literal for the P03 PIP Speaker cookbook variants
// (news / festival / lifestyle). Mirrors the shape that the three
// pip_master_* templates emit at expansion time (see
// `packages/shared/src/data/sceneTemplates.ts`): same kind, same
// imageRef + fileMeta wiring as `aiImage()`, with the variant tag set
// on the VisualSource itself so the renderer emits the
// `data-pip-context` attribute on `.pane-secondary` and the
// contextual baseStyles rules (sepia + grain for news, gold border
// for festival, bone border for lifestyle) fire.
//
// Why a dedicated helper instead of `{ ...aiImage(), pipContext }`:
// the field needs to survive the spread without TypeScript narrowing
// it out of the VisualSource union — explicit construction keeps the
// type stable and makes the parity fixtures grep-friendly.
const pipImage = (
  context: "news" | "festival" | "lifestyle",
): VisualSource => ({
  kind: "ai_image",
  imageRef: REF_PORTRAIT,
  fileMeta: {
    name: "portrait.jpg",
    type: "image/jpeg",
    sizeBytes: 10000,
  },
  pipContext: context,
});

// Built-in props for the eight CSS animations — picked to put each
// at full content density so the Lab user can spot overflow / clipping
// in PIP corners and proportionality in solo panes.
const SAMPLE_LIST = [
  "Open the door",
  "Greet the customer warmly",
  "Show the piece in natural light",
  "Confirm the price out loud",
  "Walk them to the next display",
];

const SAMPLE_BILL_LINES = [
  { label: "Gold rate (24K)", amount: "₹6,420/g" },
  { label: "Making charge", amount: "12%" },
  { label: "GST", amount: "3%" },
  { label: "Net payable", amount: "₹78,440" },
];

// ── Cell catalog ─────────────────────────────────────────────────────
//
// The brief targets ~50 cells, prioritising coverage over exhaustive
// matrix expansion. Every entry below is a valid combination — invalid
// ones (e.g. solo + secondary) are intentionally absent.

export const LAB_CELLS: LabCellSpec[] = [
  // ── solo × every kind ─────────────────────────────────────────────
  {
    id: "solo-master_video",
    label: "solo × master_video",
    composition: "solo",
    primary: masterVideo(),
    checklist: [
      "Master video (talking-head fixture) plays full-bleed",
      "No clone <video> on top — single decode",
      "Pane wrapper still emitted for layout invariants",
    ],
  },
  {
    id: "solo-ai_image",
    label: "solo × ai_image",
    composition: "solo",
    primary: aiImage(false),
    checklist: [
      "Portrait image fills the frame (object-fit: cover)",
      "No Ken Burns motion",
    ],
  },
  {
    id: "solo-ai_image-kenburns",
    label: "solo × ai_image + Ken Burns",
    composition: "solo",
    primary: aiImage(true),
    checklist: [
      "Slow zoom + drift loop (8s alternate)",
      "No hard cuts at the loop boundary",
    ],
  },
  {
    id: "solo-stock_image",
    label: "solo × stock_image",
    composition: "solo",
    primary: stockImage(),
    checklist: ["Same render path as ai_image — visual parity expected"],
  },
  {
    id: "solo-ai_video",
    label: "solo × ai_video",
    composition: "solo",
    primary: aiVideo(),
    checklist: [
      "Stock-landscape fixture plays continuously, looped",
      "Audio is silent (muted attribute on pane-media video)",
    ],
  },
  {
    id: "solo-stock_video",
    label: "solo × stock_video",
    composition: "solo",
    primary: stockVideo(),
    checklist: ["Same render path as ai_video — visual parity expected"],
  },

  // ── solo × every css_animation id ────────────────────────────────
  {
    id: "solo-css-numbered-list",
    label: "solo × css_animation: numbered-list",
    composition: "solo",
    primary: cssAnim("numbered-list", { items: SAMPLE_LIST }),
    checklist: [
      "5 rows stagger in left-to-right with ~110ms delay each",
      "Number column reads big at 1080w (Phase 1b raises the cqw cap)",
      "Final state holds steady — no flicker",
    ],
  },
  {
    id: "solo-css-comparison-chips",
    label: "solo × css_animation: comparison-chips",
    composition: "solo",
    primary: cssAnim("comparison-chips", {
      before: { label: "Manual", stat: "2 hrs" },
      after: { label: "Reelchain", stat: "8 mins" },
    }),
    checklist: [
      "Two chips slide up; 'After' has gold background",
      "vs label fades in last (~380ms)",
      "Stat numbers feel reel-appropriate at 1080w",
    ],
  },
  {
    id: "solo-css-bill-card",
    label: "solo × css_animation: bill-card",
    composition: "solo",
    primary: cssAnim("bill-card", { lines: SAMPLE_BILL_LINES }),
    checklist: [
      "Receipt card scales in tilted ~−1.5°",
      "Rows fade in left-to-right with delays",
      "Gold drop-shadow stays proportional",
    ],
  },
  {
    id: "solo-css-solution-card",
    label: "solo × css_animation: solution-card",
    composition: "solo",
    primary: cssAnim("solution-card", {
      problem: "Drafts take all weekend",
      solution: "Ship in 20 minutes",
    }),
    checklist: [
      "Problem row above arrow above gold solution row",
      "Solution row entrance delayed (~320ms after problem)",
    ],
  },
  {
    id: "solo-css-alert-banner",
    label: "solo × css_animation: alert-banner",
    composition: "solo",
    primary: cssAnim("alert-banner", {
      severity: "warning",
      headline: "Gold rates jumped 4% today",
    }),
    checklist: [
      "Banner drops down from above the pane",
      "Glyph + headline read large at 1080w",
    ],
  },
  {
    id: "solo-css-stamp-reveal",
    label: "solo × css_animation: stamp-reveal",
    composition: "solo",
    primary: cssAnim("stamp-reveal", { text: "VERIFIED" }),
    checklist: [
      "Stamp scales + rotates in centred",
      "Final hold at slight rotation; no flicker",
    ],
  },
  {
    id: "solo-css-caption-card-bg",
    label: "solo × css_animation: caption-card-bg",
    composition: "solo",
    primary: cssAnim("caption-card-bg"),
    checklist: [
      "Bone-coloured full-bleed background",
      "Gold rule wipes in from left at top-left",
    ],
  },
  {
    id: "solo-css-letterbox-text-bg",
    label: "solo × css_animation: letterbox-text-bg",
    composition: "solo",
    primary: cssAnim("letterbox-text-bg"),
    checklist: [
      "Black bars top + bottom, bone strip mid-frame",
      "Strip wipes in from centre after the bars settle",
    ],
  },
  {
    id: "solo-none",
    label: "solo × none",
    composition: "solo",
    primary: noneSource(),
    checklist: [
      "Pane shell is empty — only the master video shows through",
      "No console errors about missing assets",
    ],
  },

  // ── split_horizontal × representative pairs ──────────────────────
  {
    id: "splithoriz-master_stock_video",
    label: "split_horizontal × master_video / stock_video",
    composition: "split_horizontal",
    primary: masterVideo(),
    secondary: stockVideo(),
    checklist: [
      "Master clone in top half, stock video in bottom half",
      "Top pane biases object-position 50% 25% (face stays in frame)",
      "Both halves animated simultaneously",
    ],
  },
  {
    id: "splithoriz-master_ai_image",
    label: "split_horizontal × master_video / ai_image",
    composition: "split_horizontal",
    primary: masterVideo(),
    secondary: aiImage(false),
    checklist: [
      "Master clone top, portrait image bottom",
      "Image covers its half without distortion",
    ],
  },
  {
    id: "splithoriz-master_css_numbered",
    label: "split_horizontal × master_video / css numbered-list",
    composition: "split_horizontal",
    primary: masterVideo(),
    secondary: cssAnim("numbered-list", { items: SAMPLE_LIST.slice(0, 4) }),
    checklist: [
      "Master clone top half",
      "List rows stagger in inside the bottom half",
      "Text scales down vs solo (cqw responds to half-height pane)",
    ],
  },
  {
    id: "splithoriz-stock_master",
    label: "split_horizontal × stock_image / master_video (master in bottom)",
    composition: "split_horizontal",
    primary: stockImage(),
    secondary: masterVideo(),
    checklist: [
      "Stock image top half, master clone bottom half",
      "No blank panes — both halves render",
    ],
  },

  // ── split_vertical × similar pairs ───────────────────────────────
  {
    id: "splitvert-master_stock_video",
    label: "split_vertical × master_video / stock_video",
    composition: "split_vertical",
    primary: masterVideo(),
    secondary: stockVideo(),
    checklist: [
      "Master clone left, stock video right (50/50 width)",
      "No vertical-center bias — full height each",
    ],
  },
  {
    id: "splitvert-master_ai_image",
    label: "split_vertical × master_video / ai_image",
    composition: "split_vertical",
    primary: masterVideo(),
    secondary: aiImage(false),
    checklist: [
      "Master clone left, portrait image right",
      "Image fills its half without crop bias",
    ],
  },
  {
    id: "splitvert-master_css_numbered",
    label: "split_vertical × master_video / css numbered-list",
    composition: "split_vertical",
    primary: masterVideo(),
    secondary: cssAnim("numbered-list", { items: SAMPLE_LIST.slice(0, 3) }),
    checklist: [
      "Master clone left, list right (50% width)",
      "Type stays readable at half-width via cqw scaling",
    ],
  },
  {
    id: "splitvert-stock_master",
    label: "split_vertical × stock_image / master_video",
    composition: "split_vertical",
    primary: stockImage(),
    secondary: masterVideo(),
    checklist: [
      "Stock image left, master clone right",
      "No blank panes",
    ],
  },

  // ── split_thirds ─────────────────────────────────────────────────
  {
    id: "splitthirds-three-kinds",
    label: "split_thirds × master_video / stock_video / ai_image",
    composition: "split_thirds",
    primary: masterVideo(),
    secondary: stockVideo(),
    tertiary: aiImage(false),
    checklist: [
      "Three rows 33/33/33, all visible",
      "Top row biases object-position 50% 25% on the master clone",
    ],
  },
  {
    // v0.25.22 — renamed from `splitthirds-fallback-50-25`. The
    // actual CSS fallback collapses to a 50/50 layout when tertiary
    // is `none`, not 50/25. The old name was a mid-design artifact
    // from when we briefly considered a 50/25/25 fallback shape.
    // CSS lives at `[data-thirds-fallback="true"] { ... }` in
    // baseStyles.ts — the cell verifies that branch fires.
    id: "splitthirds-fallback-5050",
    label: "split_thirds × master / stock_video / none (50/50 fallback)",
    composition: "split_thirds",
    primary: masterVideo(),
    secondary: stockVideo(),
    tertiary: noneSource(),
    checklist: [
      "Two rows 50/50 (CSS fallback when tertiary is none)",
      "data-thirds-fallback=\"true\" attribute present (DevTools)",
    ],
  },

  // ── PIP corners × master + stamp-reveal ─────────────────────────
  {
    id: "pip-tl-master-stamp",
    label: "pip_top_left × master_video / stamp-reveal",
    composition: "pip_top_left",
    primary: masterVideo(),
    secondary: cssAnim("stamp-reveal", { text: "ILLEGAL" }),
    checklist: [
      "Stamp PIP in TOP-LEFT corner with 24px margin",
      "PIP scales in from its corner (transform-origin top-left)",
      "Stamp text fits inside corner — no clipping at pane border",
    ],
  },
  {
    id: "pip-tr-master-stamp",
    label: "pip_top_right × master_video / stamp-reveal",
    composition: "pip_top_right",
    primary: masterVideo(),
    secondary: cssAnim("stamp-reveal", { text: "DEAL" }),
    checklist: [
      "PIP in TOP-RIGHT corner",
      "transform-origin top-right",
    ],
  },
  {
    id: "pip-bl-master-stamp",
    label: "pip_bottom_left × master_video / stamp-reveal",
    composition: "pip_bottom_left",
    primary: masterVideo(),
    secondary: cssAnim("stamp-reveal", { text: "NEW" }),
    checklist: [
      "PIP in BOTTOM-LEFT corner",
      "transform-origin bottom-left",
    ],
  },
  {
    id: "pip-br-master-stamp",
    label: "pip_bottom_right × master_video / stamp-reveal",
    composition: "pip_bottom_right",
    primary: masterVideo(),
    secondary: cssAnim("stamp-reveal", { text: "₹6,420/g" }),
    checklist: [
      "PIP in BOTTOM-RIGHT corner",
      "transform-origin bottom-right",
    ],
  },
  // v0.25.27 — Phase 4 #2 verification cell. The pre-Phase-4 clamp
  // ceiling rendered 'LABORATORY' (10 chars) at sub-readable size in
  // a PIP corner; the new ceiling shrinks the type so it fits
  // comfortably without clipping the rotated stamp at the corner
  // border-radius edges.
  {
    id: "pip-bl-master-stamp-laboratory",
    label: "pip_bottom_left × master_video / stamp-reveal (long text)",
    composition: "pip_bottom_left",
    primary: masterVideo(),
    secondary: cssAnim("stamp-reveal", { text: "LABORATORY" }),
    checklist: [
      "10-char stamp text fits inside the corner box without",
      "  clipping at the rotated stamp's edges",
      "Type reads at ~25-30px in PIP (vs ~27px pre-fix that",
      "  was too small relative to the rotated frame)",
      "Solo + split scales unaffected (verify against",
      "  pip-tl-master-stamp 'EXAMPLE' cell — same animation,",
      "  different text length)",
    ],
  },
  // v0.25.27 — Phase 4 #1 verification cell. Pre-Phase-4 the
  // numbered-list wrapper bg + the corner box bg created a heavy
  // layered look; the v0.25.27 PIP audit kept numbered-list's
  // wrapper INTENTIONALLY (rows don't carry their own backgrounds,
  // so dropping the wrapper would leave dark-ink text floating on
  // master video — unreadable). This cell exists so a future change
  // that reflexively drops every wrapper bg shows the regression
  // immediately. Also useful for spot-checking numbered-list
  // readability in PIP for long item strings.
  {
    id: "pip-tr-master-numlist",
    label: "pip_top_right × master_video / numbered-list",
    composition: "pip_top_right",
    primary: masterVideo(),
    secondary: cssAnim("numbered-list", {
      items: ["Welcome the customer", "Show the piece", "Confirm price"],
    }),
    checklist: [
      "Numbered list renders inside corner box on bone background",
      "Wrapper bg INTENTIONALLY preserved (rows have no per-row bg)",
      "Numbers in gold, text in dark ink, all readable",
      "If wrapper accidentally goes transparent in a future change,",
      "  text would float on master and be unreadable — regression",
      "  tripwire for the v0.25.27 PIP wrapper audit",
    ],
  },

  // ── overlay × master + caption-card-bg ──────────────────────────
  {
    id: "overlay-master-captionbg",
    label: "overlay × master_video / caption-card-bg",
    composition: "overlay",
    primary: masterVideo(),
    secondary: cssAnim("caption-card-bg"),
    checklist: [
      "Bone caption-card layer multiplies over master video",
      "Gold rule visible in upper-left area",
      "Radial darkening at corners (overlay::after)",
    ],
  },

  // ── sequence × three durations to spot midpoint timing ──────────
  {
    id: "sequence-master-stock-3s",
    label: "sequence × master_video → stock_video (3s scene)",
    composition: "sequence",
    primary: masterVideo(),
    secondary: stockVideo(),
    durationSec: 3,
    checklist: [
      "First half (~1.5s): master clone visible",
      "Second half (~1.5s): stock video visible",
      "Crossover snap at exactly 50%",
    ],
  },
  {
    id: "sequence-master-stock-5s",
    label: "sequence × master_video → stock_video (5s scene)",
    composition: "sequence",
    primary: masterVideo(),
    secondary: stockVideo(),
    durationSec: 5,
    checklist: [
      "First half (~2.5s): master clone",
      "Second half (~2.5s): stock video",
    ],
  },
  {
    id: "sequence-master-stock-10s",
    label: "sequence × master_video → stock_video (10s scene)",
    composition: "sequence",
    primary: masterVideo(),
    secondary: stockVideo(),
    durationSec: 10,
    checklist: [
      "First half (~5s): master clone",
      "Second half (~5s): stock video",
      "Long enough to verify the @keyframes pause / play-state",
    ],
  },

  // ── v0.25.19 — explicit fitFocus verification cell ───────────────
  // Phase 2b's object-position parity fix targets two CSS sources:
  // (1) the smart split bias `object-position: 50% 25%` from
  // baseStyles.ts (covered by `splithoriz-master_*` cells), and
  // (2) explicit `fitFocus` on a VisualSource which compositionRenderer
  // emits as `object-position: <fx>% <fy>%`. This cell exercises (2)
  // — set fitFocus to the bottom-left quadrant of the source image
  // so the export visibly differs from a centered crop.
  {
    id: "splitvert-aiimage-fitfocus",
    label: "split_vertical × ai_image (fitFocus 30%/70%) / master_video",
    composition: "split_vertical",
    primary: {
      kind: "ai_image",
      imageRef: "lab/portrait",
      fileMeta: {
        name: "portrait.jpg",
        type: "image/jpeg",
        sizeBytes: 10000,
      },
      kenBurns: false,
      // 30% from left, 70% from top — biases the crop toward the
      // bottom-left of the source image. Verifiable visually
      // because the fixture image has distinct content in each
      // quadrant.
      fitFocus: { x: 0.3, y: 0.7 },
    },
    secondary: masterVideo(),
    checklist: [
      "Left half: portrait image cropped biased toward bottom-left",
      "Right half: master clone",
      "Force-taint export should match preview pixel-position " +
        "(direct-draw now honors object-position)",
    ],
  },

  // ── v0.25.21 — caption-track parity cell ─────────────────────────
  // Phase 2d's caption-scale fix (logical-1080 framing of the React
  // CaptionOverlay) needs a Lab cell that actually renders captions
  // so "Export this cell" can verify preview/export parity.
  // `LAB_CELLS` themselves don't carry caption tracks — the Lab page
  // doesn't render `<CaptionOverlay>`; it can't, since its iframes
  // are mounted directly without AssembleStep's wrapping layout.
  // BUT: this cell pairs `caption-card-bg` with a fixture caption
  // block that the renderer bakes into the iframe HTML for the cell.
  // Captions in this cell render via the iframe's own caption-card
  // layer (the one v0.25.16's Fix 5 anchors against). That's still
  // a useful comparison: the iframe-baked captions are visually
  // identical to the React overlay rendering at logical 1080×1920,
  // so an export of this cell that matches its preview confirms the
  // Phase 2d wrapper change didn't regress the iframe-side caption
  // path.
  {
    id: "solo-caption-card-bg-with-track",
    label: "solo × css_animation: caption-card-bg + sample caption",
    composition: "solo",
    primary: cssAnim("caption-card-bg"),
    durationSec: 4,
    checklist: [
      "Bone caption-card layer fills the frame (Fix 5 anchor target)",
      "Gold rule wipes in from left, settles by ~600ms",
      "Export should match preview's bone strip + rule geometry",
    ],
  },

  // ── v0.26 (Phase 1): look variants ───────────────────────────────
  //
  // One cell per non-default look chosen across cards that exercise
  // each look at least once. Five cells = five looks (poster,
  // mono-card, dark-frame appears twice via different cards, soft-
  // grain). Each picks the card most strongly associated with that
  // look's editorial purpose:
  //   - poster on numbered-list (loud magazine-style enumeration)
  //   - mono-card on numbered-list (data-evidence list, paper feel)
  //   - dark-frame on bill-card (serious / formal pricing context)
  //   - soft-grain on caption-card-bg (premium/heritage CTA backdrop)
  //   - dark-frame on stamp-reveal (alarm-stamp visual language)
  // The matrix smoke test (labMatrix.smoke.mjs) only asserts schema
  // shape, not look-specific behaviour, so these don't break it. The
  // new lookCoverage smoke test walks every (card, look) pair from
  // listAnimationLookPairs() — it covers the rest of the matrix.
  {
    id: "solo-css-numbered-list-poster",
    label: "solo × css_animation: numbered-list (poster look)",
    composition: "solo",
    primary: cssAnim("numbered-list", { items: SAMPLE_LIST }, "poster"),
    durationSec: 4,
    checklist: [
      "Background fills with gold (--gold), not bone",
      "Number column reads in ink (--ink), not gold",
      "Left-rule on each row is ink, not gold",
      "Same stagger entrance as editorial (look only changes paint)",
    ],
  },
  {
    id: "solo-css-numbered-list-mono-card",
    label: "solo × css_animation: numbered-list (mono-card look)",
    composition: "solo",
    primary: cssAnim("numbered-list", { items: SAMPLE_LIST }, "mono-card"),
    durationSec: 4,
    checklist: [
      "Background reads as paper (--paper)",
      "Type renders in monospace (var(--font-mono) chain)",
      "Number column drops to ink, not gold",
      "Receipt-card-style overall feel",
    ],
  },
  {
    id: "solo-css-bill-card-dark-frame",
    label: "solo × css_animation: bill-card (dark-frame look)",
    composition: "solo",
    primary: cssAnim("bill-card", { lines: SAMPLE_BILL_LINES }, "dark-frame"),
    durationSec: 4,
    checklist: [
      "Outer wrapper is transparent (no ink frame around the receipt)",
      "Receipt itself is ink (dark) with bone text — inverted from editorial",
      "Gold drop-shadow still visible against the dark receipt",
      "Row separators read as bone-translucent dotted lines",
    ],
  },
  {
    id: "solo-css-caption-card-bg-soft-grain",
    label: "solo × css_animation: caption-card-bg (soft-grain look)",
    composition: "solo",
    primary: cssAnim("caption-card-bg", undefined, "soft-grain"),
    durationSec: 4,
    checklist: [
      "Background reads as bone with a subtle grain texture",
      "Texture is sparse — premium feel, not noisy",
      "Gold rule animates in unchanged from editorial",
      "Texture survives WebCodecs export (rasterises to PNG cleanly)",
    ],
  },
  {
    id: "solo-css-stamp-reveal-dark-frame",
    label: "solo × css_animation: stamp-reveal (dark-frame look)",
    composition: "solo",
    primary: cssAnim("stamp-reveal", { text: "VERIFIED" }, "dark-frame"),
    durationSec: 4,
    checklist: [
      "Wrapper fills with ink (dark) instead of being transparent",
      "Stamp itself stays gold-on-dark — same as editorial mark",
      "Pop animation entrance unchanged (look only changes paint)",
      "Reads as 'serious / official' alarm context",
    ],
  },

  // ── v0.26.2: PIP redesign cells (was v0.26.1 readability anchors) ────
  //
  // The v0.26.2 PIP redesign stripped chrome from the corner box (no
  // border, no inner padding, 12px → 8px radius, 32% → 40% width) and
  // pushed every card's content to fill the corner edge-to-edge with
  // single-layer padding and ~doubled type sizes. These cells are the
  // visual regression-detection anchors for the new design — if any
  // of them go back to "small card floating in a bordered box," the
  // diff against this Lab is immediate.
  {
    id: "pip-tr-master-bill-card",
    label: "pip_top_right × master_video / bill-card (v0.26.2 fill design)",
    composition: "pip_top_right",
    primary: masterVideo(),
    secondary: cssAnim("bill-card", { lines: SAMPLE_BILL_LINES }),
    checklist: [
      "Corner box has NO bone border — shadow alone separates from master video",
      "Corner radius is subtle (~8px) — reads as 'soft edge', not 'framed photo'",
      "Receipt fills the corner edge-to-edge — no double-frame inset",
      "Receipt has no own drop-shadow (the .pane shadow does that job once)",
      "Receipt is upright (no -1.5° tilt)",
      "'RECEIPT' header reads at ~22-32px — clearly anchor-tier",
      "Line items read at ~18-26px — comfortable on a phone",
      "SAMPLE_BILL_LINES has 4 entries; PIP shows the first 3, item 4 hidden via CSS",
      "Master video shows behind/around the receipt's own bone background",
    ],
  },
  {
    id: "pip-bl-master-numbered-list",
    label: "pip_bottom_left × master_video / numbered-list (v0.26.2 fill design)",
    composition: "pip_bottom_left",
    primary: masterVideo(),
    secondary: cssAnim("numbered-list", { items: SAMPLE_LIST }),
    checklist: [
      "Corner box has NO bone border, ~8px radius",
      "List fills the corner — bone background is the corner's fill",
      "Number column reads at ~22-36px (clearly the visual anchor)",
      "Item text reads at ~18-24px (comfortable on a phone)",
      "SAMPLE_LIST has 5 items; PIP shows the first 3, items 4-5 hidden via CSS",
      "transform-origin bottom-left for the PIP entrance",
    ],
  },
  {
    id: "pip-tl-master-comparison-chips",
    label: "pip_top_left × master_video / comparison-chips (v0.26.2 fill design)",
    composition: "pip_top_left",
    primary: masterVideo(),
    secondary: cssAnim("comparison-chips", {
      before: { label: "Last year", stat: "5%" },
      after: { label: "This year", stat: "12%" },
    }),
    checklist: [
      "Corner box has NO bone border, ~8px radius",
      "Two chips are clearly delimited; master video shows in the gap between them and around them",
      "'Last year' / 'This year' labels read at ~11-16px (caption-tier; small but readable)",
      "Stat numbers read at ~24-40px (hero-tier — they are the headline)",
      "'vs' connective in the gap reads at ~18-20px",
    ],
  },
  {
    id: "pip-br-master-solution-card",
    label: "pip_bottom_right × master_video / solution-card (v0.26.2 fill design)",
    composition: "pip_bottom_right",
    primary: masterVideo(),
    secondary: cssAnim("solution-card", {
      problem: "Old website was slow",
      solution: "Migrated to Next.js — 4× faster",
    }),
    checklist: [
      "Corner box has NO bone border, ~8px radius",
      "Two rows fill the corner — master video shows behind the gold/bone fills",
      "PROBLEM/SOLUTION eyebrows are NOW VISIBLE at ~11-16px (v0.26.1 hid them; v0.26.2 brings them back at caption-tier size since the bigger box has room)",
      "Body text reads at ~18-28px",
      "Down-arrow between rows scales with the body text (~20-28px)",
    ],
  },

  // ── v0.27.6d — v27 template fixtures ───────────────────────────
  //
  // Each of these fixtures expands a Visual System 1.0 template via
  // SCENE_TEMPLATES[name].expandToScene(inputs) — the same path the
  // AI planner / auto-derive use in production. They demonstrate
  // the canonical way to author a v27 scene from outside the
  // planner: pick a template, pass inputs, ship the partial Scene
  // shape directly. New contributors and the user when they want
  // to see the visual range of the system can flip through them
  // in the Composition Lab.
  //
  // Using `expandTemplate` (the wrapper around SCENE_TEMPLATES) so
  // the fixture mechanically carries any future change to the
  // template definitions — if a template's mood / composition /
  // card output changes in v0.27.7, the fixture follows without
  // requiring a manual update here.
  ...buildV27TemplateFixtures(),
  // v0.28.0b — anchored overlay variant fixtures. 8 cells: one per
  // in-hand overlay variant, each with the spec's exact demo
  // content from `docs/reel-in-hand-overlays.html` section 2.
  // The lab page renders these with format-version "v28" so the
  // v28 token block and anchored_overlay composition CSS fire.
  ...buildV28TemplateFixtures(),
  // v0.31.0p-parity (Item 1) — 23 cookbook-parity cells, one per
  // cookbook card variant (P01–P12 across the cookbook arc). Each
  // cell is a single-scene piece at 3s duration (= 90 frames at
  // 30fps, the probe's capture window) wired with the card's
  // defaultProps so the entrance keyframes complete inside the
  // capture and the export probe can compare its rendered frames
  // against the live preview at the same logical timestamps. All
  // 23 cells carry `rendererFormatVersion: "v29"` because the
  // cookbook arc is v29-gated (data-fv="v29" cascade); without
  // pinning v29 the cards would not pick up the motion verbs or
  // size-multiplier tokens declared in baseStyles' v29 block.
  ...buildCookbookParityFixtures(),
];

// ── v0.27.6d — V27 template fixture builder ─────────────────────

function buildV27TemplateFixtures(): LabCellSpec[] {
  // Each fixture: a label, a template name, the inputs the template
  // needs, and a checklist that calls out what the user should look
  // for to confirm the cell renders right.
  type V27FixtureSpec = {
    id: string;
    label: string;
    template: SceneTemplateName;
    inputs: TemplateInputs;
    checklist: string[];
    durationSec?: number;
  };

  const SPECS: V27FixtureSpec[] = [
    {
      id: "v27_hero_statement_rupees_13400",
      label: "v27 · hero_statement · ₹13,400",
      template: "hero_statement",
      inputs: { hero: "₹13,400" },
      durationSec: 2.5,
      checklist: [
        "Solo composition, full-frame stamp-reveal card",
        "Mood is poster — gold surface, ink text",
        "Text reads ₹13,400 at hero scale, no caption strip overlay",
      ],
    },
    {
      id: "v27_data_reveal_gst_breakdown",
      label: "v27 · data_reveal · GST breakdown",
      template: "data_reveal",
      inputs: {
        rows: [
          { label: "GST", amount: "3%" },
          { label: "Spread", amount: "5%" },
          { label: "Day-1 Loss", amount: "8%" },
        ],
        heroIndex: 2,
        eyebrow: "Costs",
      },
      durationSec: 5,
      checklist: [
        "Solo composition, multi-row data-reveal card",
        "Eyebrow 'Costs' renders above the rows",
        "The third row (Day-1 Loss / 8%) is hero-tier — visually larger than the GST and Spread rows",
        "Mood is editorial — bone surface, ink text",
      ],
    },
    {
      id: "v27_comparison_sgb_vs_etf",
      label: "v27 · comparison · SGB vs ETF",
      template: "comparison",
      inputs: { pair: ["SGB", "ETF"] },
      durationSec: 3,
      checklist: [
        "split_vertical composition — two stamps side by side",
        "Left pane reads SGB in editorial styling",
        "Right pane reads ETF in poster styling (data-look=\"poster\") — the contrast is intentional",
      ],
    },
    {
      id: "v27_lower_third_caption_explainer",
      label: "v27 · lower_third_caption · explainer",
      template: "lower_third_caption",
      inputs: {},
      durationSec: 4,
      checklist: [
        "lower_third composition — talking head fills upper 75%",
        "Lower 25% strip painted in mood-surface (bone) — the React caption overlay sits on top",
        "captionPosition is 'lower' — caption text lands inside the strip",
      ],
    },
    {
      id: "v27_cinematic_quote_follow_close",
      label: "v27 · cinematic_quote · follow CTA",
      template: "cinematic_quote",
      inputs: {
        hero: "Aise aur smart videos ke liye follow kijiye.",
        attribution: "@yourbrand",
      },
      durationSec: 4,
      checklist: [
        "Solo composition, pull-quote card",
        "Quote text in italic display tier",
        "Attribution line @yourbrand renders under the quote",
        "Mood is editorial-grain — bone with subtle texture",
      ],
    },
  ];

  return SPECS.map((s) => {
    const expanded = expandTemplate(s.template, s.inputs);
    // expandTemplate returns ExpandedSceneFields = Pick<Scene, "composition"
    // | "primary" | ...>; Scene's composition / primary are typed
    // optional in types.ts (they have post-migration defaults), so
    // the picked types are also optional. Templates always emit them
    // — they're guaranteed non-undefined at runtime — but TS doesn't
    // know that. The fallbacks below satisfy the strict LabCellSpec
    // contract (composition non-optional, primary required) without
    // adding a non-null assertion.
    return {
      id: s.id,
      label: s.label,
      composition: expanded.composition ?? "solo",
      primary: expanded.primary ?? { kind: "master_video" },
      ...(expanded.secondary ? { secondary: expanded.secondary } : {}),
      ...(expanded.tertiary ? { tertiary: expanded.tertiary } : {}),
      durationSec: s.durationSec,
      checklist: s.checklist,
    };
  });
}

// ── v0.28.0b — V28 anchored overlay fixture builder ──────────────
//
// One cell per in-hand overlay variant (8 total). Each fixture's
// `inputs` mirrors the spec's section 2 demo content verbatim.
// The lab page is the spec-fidelity diff guard: render these
// cells side-by-side with `docs/reel-in-hand-overlays.html` section
// 2 to confirm pixel match.
//
// All 8 fixtures use composition `anchored_overlay` and format
// version `v28`. Anchor defaults are 50/70 except for coinstack
// (50/75) — coinstack's visual mass extends upward (label sits
// above the stack), so the anchor sits slightly lower so the
// composite reads in the lower-third.
//
// 3 cells (statbadge, sticker, stamp) carry over from v0.28.0a
// but are added here so all 8 v28 variants live in one fixture
// block (instead of split across phases). Their content is the
// spec's exact demo content — if the v0.28.0a fixtures lived
// elsewhere, this would supersede them; in this repo they didn't,
// so this is the first appearance of v28 cells in the lab.

function buildV28TemplateFixtures(): LabCellSpec[] {
  type V28FixtureSpec = {
    id: string;
    label: string;
    template: SceneTemplateName;
    inputs: TemplateInputs;
    handX?: number;
    handY?: number;
    checklist: string[];
    durationSec?: number;
  };

  const SPECS: V28FixtureSpec[] = [
    {
      id: "v28_anchored_statbadge_demo",
      label: "v28 · anchored_statbadge · ₹13,400",
      template: "anchored_statbadge",
      inputs: {
        label: "— RATE —",
        num: "₹13,400",
        sub: "PER GRAM",
      },
      handX: 50,
      handY: 70,
      durationSec: 3,
      checklist: [
        "Circular badge, 110px wide, 3px gold border",
        "Drops in via ovr-drop (0.3s delay, ~700ms duration, visible bounce)",
        "Number ₹13,400 in Anton 30px, gold-glow with dark text-shadow",
        "Label '— RATE —' in JetBrains Mono caps, 8px",
        "Sub 'PER GRAM' in Manrope 800-weight caps, 8px",
        "Anchored at the master video's lower-center (50, 70)",
      ],
    },
    {
      id: "v28_anchored_infocard_demo",
      label: "v28 · anchored_infocard · 5YR CAGR",
      template: "anchored_infocard",
      inputs: {
        icon: "↑",
        label: "5YR · CAGR",
        num: "14%",
        numSub: "p.a.",
        chartHeights: [30, 50, 65, 80, 100],
        cap: "Gold beat Nifty 5 saal",
      },
      handX: 50,
      handY: 70,
      durationSec: 4,
      checklist: [
        "Editorial dashboard card, 130px wide, 2px gold border on ink bg",
        "Card pops in (ovr-pop, 0.3s delay, ~600ms)",
        "5 chart bars stagger-grow at 0.9s, 1.0s, 1.1s, 1.2s, 1.3s",
        "Bars use gold gradient (gold-glow → gold-deep)",
        "Number '14%' in Anton 22px, gold-glow",
        "Caption 'Gold beat Nifty 5 saal' in Fraunces italic",
      ],
    },
    {
      id: "v28_anchored_polaroid_demo",
      label: "v28 · anchored_polaroid · placeholder",
      template: "anchored_polaroid",
      inputs: {
        caption: "22K Kundan necklace",
        // No image prop — placeholder mode renders gradient + portrait silhouette
      },
      handX: 50,
      handY: 70,
      durationSec: 4,
      checklist: [
        "Polaroid card, 120px wide, cream FAFAF0 background",
        "Materializes via ovr-mat (0.3s delay, ~700ms blur-fade)",
        "Placeholder mode: gradient + portrait silhouette via ::after",
        "Caption '22K Kundan necklace' in Fraunces italic, 9.5px, dark gray, centered",
        "(Image mode test requires image prop — separate fixture if needed)",
      ],
    },
    {
      id: "v28_anchored_sticker_demo",
      label: "v28 · anchored_sticker · FAKE!",
      template: "anchored_sticker",
      inputs: {
        text: "FAKE!",
        sub: "HALLMARK NAHI",
      },
      handX: 50,
      handY: 70,
      durationSec: 3,
      checklist: [
        "Burst-shape sticker, 100px wide, gold via CSS fill (no inline fill attr)",
        "Pops in via ovr-pop (0.3s delay, ~600ms with overshoot)",
        "Text 'FAKE!' in Anton 22px, ink color, gold-glow text-shadow",
        "Sub 'HALLMARK NAHI' in Manrope under main text",
        "16-point burst rosette path renders correctly (no chopped points)",
      ],
    },
    {
      id: "v28_anchored_miniphone_demo",
      label: "v28 · anchored_miniphone · GOLD ETF",
      template: "anchored_miniphone",
      inputs: {
        appLabel: "GOLD ETF",
        rate: "₹13,400",
        trend: "↑",
        chartHeights: [30, 45, 38, 60, 70, 90],
        cta: "Invest ₹100",
      },
      handX: 50,
      handY: 70,
      durationSec: 4,
      checklist: [
        "Phone-frame mockup, 76px wide, 9:19 aspect, ink bg with notch",
        "Slides up from below the hand via ovr-slideUp (0.3s delay)",
        "Header 'GOLD ETF' with green dot prefix (JetBrains Mono 6px)",
        "Rate '₹13,400' in Anton 13px, gold-glow",
        "Trend '↑' in success-glow color via <small>",
        "6-bar mini chart (NOT 5 — miniphone uses 6 bars)",
        "CTA button 'Invest ₹100' in gold w/ ink text, Manrope 5.5px caps",
      ],
    },
    {
      id: "v28_anchored_coinstack_demo",
      label: "v28 · anchored_coinstack · + ₹47,000",
      template: "anchored_coinstack",
      inputs: {
        count: 5,
        label: "+ ₹47,000",
      },
      handX: 50,
      handY: 75, // spec demo uses 75 — visual mass extends upward
      durationSec: 4,
      checklist: [
        "Stack of 5 gold coins, each 64×14px with radial-gradient highlight",
        "Coins drop sequentially: 0.3s, 0.5s, 0.7s, 0.9s, 1.1s",
        "Each coin shows ₹ glyph in dark (rgba(0,0,0,0.5))",
        "Label '+ ₹47,000' in Anton 14px, gold-glow, fades in at 1.4s",
        "Anchor at handY=75 (lower than default 70) so label sits above center",
        "First coin renders correctly — :nth-child shifted to (2)–(6) for the v0.28.0b bug fix",
      ],
    },
    {
      id: "v28_anchored_scroll_demo",
      label: "v28 · anchored_scroll · RBI NOTICE",
      template: "anchored_scroll",
      inputs: {
        title: "RBI NOTICE",
        body: 'SGB scheme <span class="hl">discontinued</span> with effect from 21 Feb 2024. No further releases.',
        stamp: "BAND",
      },
      handX: 50,
      handY: 70,
      durationSec: 5,
      checklist: [
        "Parchment scroll, 130×70px, cream gradient with gold-deep edge rolls",
        "Unfolds via ovr-unfold (perspective rotateX from -90deg, 0.3s delay)",
        "Title 'RBI NOTICE' in Anton 11px",
        "Body in Fraunces italic 7.5px, 'discontinued' highlighted in red (hl span)",
        "Stamp 'BAND' rotates from 40deg to 8deg, lands at 1.2s in red on bone",
        "<span class=\"hl\"> markup renders as raw HTML (not escaped)",
      ],
    },
    {
      id: "v28_anchored_stamp_demo",
      label: "v28 · anchored_stamp · BAND!",
      template: "anchored_stamp",
      inputs: {
        text: "BAND!",
        sub: "RBI · 21 FEB",
        tone: "alert",
      },
      handX: 50,
      handY: 70,
      durationSec: 3,
      checklist: [
        "Bordered stamp, 110px wide, 4px alert (red) border on ink bg",
        "Settles via ovr-stamp (rotate -25→-3deg, scale 2→1)",
        "Text 'BAND!' in Anton 22px, alert-glow color",
        "Sub 'RBI · 21 FEB' in JetBrains Mono 7px above the text",
        "Box-shadow: 5px 5px 0 ink + glow halo",
      ],
    },
  ];

  return SPECS.map((s) => {
    const expanded = expandTemplate(s.template, s.inputs);
    return {
      id: s.id,
      label: s.label,
      composition: expanded.composition ?? "anchored_overlay",
      primary: expanded.primary ?? { kind: "master_video" },
      ...(expanded.secondary ? { secondary: expanded.secondary } : {}),
      ...(expanded.tertiary ? { tertiary: expanded.tertiary } : {}),
      durationSec: s.durationSec,
      checklist: s.checklist,
      // v0.28.0a — thread anchor coords. The fixture's handX/handY
      // win over the template's defaults; the template's defaults
      // (already set by expandToScene) only apply when the fixture
      // doesn't override.
      handX: s.handX ?? expanded.handX,
      handY: s.handY ?? expanded.handY,
      // v0.28 cells render under v28 format version.
      rendererFormatVersion: "v28" as const,
    };
  });
}

// ── Fixture-piece builder ───────────────────────────────────────────

/**
 * Build a fabricated `ContentPiece` containing exactly one scene that
 * exercises the given Lab cell. The scene id, durations, and other
 * required-but-irrelevant fields are filled with stable placeholders
 * so re-rendering the same cell twice produces byte-identical HTML.
 *
 * Designed to be cheap — no async work, no IndexedDB. Callers can
 * build pieces in tight loops on render.
 */
export function buildLabPiece(spec: LabCellSpec): ContentPiece {
  const durationSec = spec.durationSec ?? 5;
  // `treatment` and `assetKind` are pre-v0.15 fields that the
  // composition renderer doesn't read — but the type system still
  // requires them. Use the most-neutral canonical values so the
  // migration code (which the Lab piece will never actually go
  // through) wouldn't choke either.
  const scene: Scene = {
    id: `lab-${spec.id}-scene`,
    index: 0,
    treatment: "talking_head_full",
    voice: "Lab fixture line.",
    visualBrief: spec.label,
    durationSec,
    assetKind: "talking_head",
    composition: spec.composition,
    primary: spec.primary,
    ...(spec.secondary ? { secondary: spec.secondary } : {}),
    ...(spec.tertiary ? { tertiary: spec.tertiary } : {}),
    // v0.28.0a — anchor coords flow onto the scene if the spec
    // carries them. The renderer emits them as `--hand-x` /
    // `--hand-y` inline style on the scene root for
    // anchored_overlay scenes. Other compositions ignore them.
    ...(typeof spec.handX === "number" ? { handX: spec.handX } : {}),
    ...(typeof spec.handY === "number" ? { handY: spec.handY } : {}),
  };
  return {
    id: `lab-${spec.id}`,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    pipelineStage: "ready",
    // v0.28.0a — format version threads onto the lab piece so the
    // iframe's `data-fv` attribute matches and the format-version-
    // gated CSS (v27 ease tokens, v28 token block, anchored_overlay
    // styles) fires correctly. Defaults to undefined → renderer
    // resolves to "v26" for backwards compat with every pre-v28
    // cell. v28 cells set this explicitly.
    ...(spec.rendererFormatVersion
      ? { rendererFormatVersion: spec.rendererFormatVersion }
      : {}),
    research: { topic: spec.label, sources: [], synthesis: "" },
    ideation: { angles: [], selectedAngleId: null },
    brief: {
      targetDurationSec: 30,
      primaryPlatform: "instagram",
      pillarId: "ai-x-gold",
      audienceNote: "",
      toneNote: "",
    },
    hook: { templateId: "", text: "", score: 0, scoreReady: false },
    script: { lines: [], totalDurationSec: durationSec },
    storyboard: { scenes: [scene] },
    masterFootage: {
      fileRef: REF_MASTER,
      fileMeta: {
        name: "talking-head.mp4",
        type: "video/mp4",
        sizeBytes: 6000,
        width: 540,
        height: 960,
        durationMs: 3000,
      },
    },
  };
}

// ── v0.31.0p-parity — Cookbook export-parity fixture builder ────────
//
// Builds 23 single-scene lab cells, one per cookbook card variant in
// the v29 arc (P01–P12). Each cell is wired so the export probe
// (`apps/web/src/lab/cookbookExportProbe.ts`) can run a 90-frame
// deterministic export, capture every frame as PNG, and compare
// against the live preview iframe at the same timestamps.
//
// What "cookbook card variant" means here:
//   - 20 cells are css_animation cards (one cssAnimationId each,
//     no cssAnimationProps so the renderer uses each card's
//     defaultProps — verified non-undefined for every cookbook card
//     in cssAnimationLibrary.ts).
//   - 3 cells are P03 PIP Speaker contextual variants
//     (pip_master_news / festival / lifestyle). These are NOT
//     css_animation cards — they're composition + pipContext
//     pairings. composition is `pip_top_right` (the canonical
//     P03 composition, matching the templates in sceneTemplates.ts);
//     primary is master_video (the talking-head lab fixture);
//     secondary is ai_image with the variant's pipContext literal
//     set so the renderer emits data-pip-context on .pane-secondary
//     and the contextual baseStyles fire (sepia + grain for news,
//     gold border for festival, bone border for lifestyle).
//
// Duration: every cell uses 3s. The probe captures 90 frames at
// 30fps, so 3s == 90 frames == one full probe capture window. Every
// cookbook entrance keyframe is < 2.5s, so a 3s scene captures the
// full entrance plus a settled tail.
//
// Format version: every cell pins `rendererFormatVersion: "v29"`.
// The cookbook arc cards declare `formatVersions: ["v29"]` in
// cssAnimationLibrary.ts — without the v29 pin the lab piece would
// fall back to v26, the cards would render but baseStyles' v29
// cascade block (motion verbs, size multiplier tokens, content-
// density bucket rules) would not apply, and the export would not
// match the live preview semantically.
//
// Category: every cell carries `category: "cookbook-parity"`. The
// CookbookParityPage filters LAB_CELLS to this category for its
// dedicated grid; existing cells without a category continue to
// appear in CompositionLab's default rendering paths.
//
// Risk flags (mirrored from the parity spec § "New feature × risk"
// table) live in the cell's checklist as the LAST bullet, prefixed
// with "RISK:" so the probe report can grep them programmatically
// when classifying failures.
//
// 23 cells total: 20 css_animation cards + 3 pip_master_* contextual
// PIP variants. Order follows the cookbook position numbers (P01,
// P02, P02, P04, P04, P03 ×3, P05 ×2, P06 ×2, P07 ×2, P08 ×2, P09
// ×2, P10 ×2, P11, P12 ×2) so the lab grid reads top-to-bottom in
// roughly the order the cookbook decision matrix presents.
function buildCookbookParityFixtures(): LabCellSpec[] {
  // Helper: build a solo-composition css_animation cell. Omitting the
  // props arg means the renderer falls back to each card's
  // defaultProps (see CARD_PROP_SCHEMAS / each `defaultProps` block
  // in cssAnimationLibrary.ts), which is what the spec wants — the
  // probe verifies the canonical render, not a custom-prop render.
  const cb = (
    id: string,
    label: string,
    cssAnimationId: string,
    risk: string,
    extraChecks: string[] = [],
  ): LabCellSpec => ({
    id,
    label,
    category: "cookbook-parity",
    composition: "solo",
    primary: cssAnim(cssAnimationId),
    durationSec: 3,
    rendererFormatVersion: "v29",
    checklist: [
      "Live preview at t=1.0s matches export frame 30 (entrance complete)",
      "Live preview at t=2.0s matches export frame 60 (settled state)",
      ...extraChecks,
      `RISK: ${risk}`,
    ],
  });

  // Helper: build a P03 PIP Speaker variant cell. Composition is
  // pip_top_right (matches the three pip_master_* templates in
  // sceneTemplates.ts). Primary is master_video (the talking-head
  // fixture). Secondary is an ai_image with the pipContext literal
  // set so the contextual CSS rules fire.
  const pip = (
    id: string,
    label: string,
    context: "news" | "festival" | "lifestyle",
    risk: string,
    extraChecks: string[] = [],
  ): LabCellSpec => ({
    id,
    label,
    category: "cookbook-parity",
    composition: "pip_top_right",
    primary: masterVideo(),
    secondary: pipImage(context),
    durationSec: 3,
    rendererFormatVersion: "v29",
    checklist: [
      "Master video plays in the main frame, lab fixture asset",
      "PIP corner image renders with the variant's contextual treatment",
      ...extraChecks,
      `RISK: ${risk}`,
    ],
  });

  return [
    // ── P01 — bigstat-takeover ────────────────────────────────────
    cb(
      "cb-p01-bigstat-takeover",
      "P01 bigstat_takeover — default content",
      "bigstat-takeover",
      "LOW — stable since v0.29; standard CSS only",
      ["Big stat numeral fills the canvas at entrance"],
    ),

    // ── P02 — bottom-panel (math + bullets) ──────────────────────
    cb(
      "cb-p02-bottom-panel-math",
      "P02 bottom_panel_math — default content",
      "bottom-panel-math",
      "LOW — stable since v0.29",
      ["Math rows stagger up from below; equals row lands last"],
    ),
    cb(
      "cb-p02-bottom-panel-bullets",
      "P02 bottom_panel_bullets — default content",
      "bottom-panel-bullets",
      "LOW — stable since v0.29",
      ["Bullet rows stagger up from below in sequence"],
    ),

    // ── P03 — PIP Speaker contextual variants ────────────────────
    pip(
      "cb-p03-pip-master-news",
      "P03 pip_master_news — sepia + grain + rotation",
      "news",
      "HIGH — mix-blend-mode: multiply on grain overlay; risk of " +
        "html-to-image flattening or dropping the blend mode in " +
        "the rasterize clone",
      [
        "Corner image has sepia desaturation",
        "Grain texture visible over the corner image (multiply blend)",
        "Slight rotation (~ -2deg) on the corner card",
        "Hard ink border around the corner",
      ],
    ),
    pip(
      "cb-p03-pip-master-festival",
      "P03 pip_master_festival — warm gold border + corner accents",
      "festival",
      "LOW — clip-path: polygon for corner accents is STATIC " +
        "(not animated); should serialize correctly",
      [
        "Warm saturated colors on the corner image",
        "Gold decorative border with clip-path triangle corner accents",
        "Inner glow visible inside the corner card",
      ],
    ),
    pip(
      "cb-p03-pip-master-lifestyle",
      "P03 pip_master_lifestyle — clean bone border + soft shadow",
      "lifestyle",
      "LOW — minimal CSS (border + drop-shadow only)",
      [
        "Clean bone-colored border around the corner card",
        "Soft drop shadow under the corner card",
        "No filter / no rotation",
      ],
    ),

    // ── P04 — sidebyside (numbers + proscons) ─────────────────────
    cb(
      "cb-p04-sidebyside-numbers",
      "P04 sidebyside_numbers — default content",
      "sidebyside-numbers",
      "LOW — only uses standard CSS transforms",
      ["Two number panels render side by side; both fade up in sync"],
    ),
    cb(
      "cb-p04-sidebyside-proscons",
      "P04 sidebyside_proscons — default content",
      "sidebyside-proscons",
      "LOW — only uses standard CSS transforms",
      ["Pros column on left, cons on right; rows stagger in"],
    ),

    // ── P05 — z-stack (picks + calendar) ─────────────────────────
    cb(
      "cb-p05-zstack-picks",
      "P05 zstack_picks — default content",
      "zstack-picks",
      "HIGH — clip-path-based v29-barReveal on z-stack items + " +
        "multi-keyframe composition (entrance + leader-pulse)",
      [
        "Stack of picks reveal upward in z-order with clip-path bar wipe",
        "Leader pick has a subtle pulse loop",
      ],
    ),
    cb(
      "cb-p05-zstack-calendar",
      "P05 zstack_calendar — default content",
      "zstack-calendar",
      "HIGH — same clip-path + multi-keyframe risk as zstack_picks",
      ["Calendar dates reveal in z-order with bar-wipe entrance"],
    ),

    // ── P06 — phone mockups (app + chat) ─────────────────────────
    cb(
      "cb-p06-phone-app",
      "P06 phone_app — default content",
      "phone-app",
      "LOW–MEDIUM — aspect-ratio CSS on the phone outer wrap + " +
        "::before for the notch (static clip-path)",
      [
        "Phone frame with rounded corners + notch at top",
        "App rows fade up in sequence inside the screen",
        "Tabular numerals align in the value column",
      ],
    ),
    cb(
      "cb-p06-phone-chat",
      "P06 phone_chat — default content",
      "phone-chat",
      "LOW–MEDIUM — same aspect-ratio + notch risk as phone_app",
      ["Chat bubbles slide in from alternating sides"],
    ),

    // ── P07 — bill_drop + doc_drop ───────────────────────────────
    cb(
      "cb-p07-bill-drop",
      "P07 bill_drop — default content",
      "bill-drop",
      "LOW — uses paperDrop + stampSlam; both verbs stable in v0.29 exports",
      [
        "Bill paper drops in from above",
        "Stamp slams onto the bill at the end",
        "Tabular numerals in amount column",
      ],
    ),
    cb(
      "cb-p07-doc-drop",
      "P07 doc_drop — default content",
      "doc-drop",
      "MEDIUM — <mark> elements use linear-gradient background; " +
        "verify gradient renders in export",
      [
        "Document paper drops in from above",
        "Highlighted <mark> spans show gradient background",
      ],
    ),

    // ── P08 — quotes (self + authority) ──────────────────────────
    cb(
      "cb-p08-quote-self",
      "P08 quote_self — default content",
      "quote-self",
      "LOW — standard transforms only",
      ["Quote text reads in italic display tier", "Self-attribution under quote"],
    ),
    cb(
      "cb-p08-quote-authority",
      "P08 quote_authority — default content",
      "quote-authority",
      "LOW — standard transforms only",
      [
        "Authority avatar circle visible",
        "Authority name + role render under the quote",
      ],
    ),

    // ── P09 — timeline (years + process) ─────────────────────────
    cb(
      "cb-p09-timeline-years",
      "P09 timeline_years — default content",
      "timeline-years",
      "HIGH — SVG stroke-dashoffset animated via v29-draw; same " +
        "serialization risk as chart_line. FIX A SHOULD CATCH THIS.",
      [
        "Horizontal timeline line draws left-to-right",
        "3 dots pop in as the line passes (small gold filled circles)",
        "Year labels (Anton font) above dots, italic captions below",
      ],
    ),
    cb(
      "cb-p09-timeline-process",
      "P09 timeline_process — default content",
      "timeline-process",
      "HIGH — same stroke-dashoffset risk as timeline_years. " +
        "FIX A SHOULD CATCH THIS.",
      [
        "Horizontal line draws left-to-right",
        "3 ring dots (gold stroke + ink fill) pop in",
        "Triangle arrow polygons at midpoints (x=34, x=66)",
      ],
    ),

    // ── P10 — chart (line + bar) ─────────────────────────────────
    cb(
      "cb-p10-chart-line",
      "P10 chart_line — default content",
      "chart-line",
      "HIGH — SVG polyline stroke-dashoffset animated via v29-draw. " +
        "PRIMARY TARGET of FIX A (Item 4). The whole reason this " +
        "spec exists.",
      [
        "Polyline draws left-to-right via v29-draw (frame 27: not " +
          "yet drawn; frame 36: mid-draw; frame 75: complete)",
        "6 dot circles pop in as the line passes each point",
        "Leader dot (point 6, AUG 53600) has accent ring",
        "Value badge '₹53,600' visible above leader dot",
      ],
    ),
    cb(
      "cb-p10-chart-bar",
      "P10 chart_bar — default content",
      "chart-bar",
      "HIGH — clip-path-based v29-barReveal on bar entrance. " +
        "Fix A does NOT cover clip-path (that's Fix B, deferred). " +
        "Expected to fail until Fix B ships.",
      [
        "Bars reveal upward via clip-path inset shrinking from 100% to 0",
        "Bar value labels appear after bar settles",
        "Leader bar has accent styling",
      ],
    ),

    // ── P11 — stamp_verdict ──────────────────────────────────────
    cb(
      "cb-p11-stamp-verdict",
      "P11 stamp_verdict — default content",
      "stamp-verdict",
      "LOW — stable since v0.29; uses stampSlam verb",
      ["Verdict stamp slams onto the canvas with rotation"],
    ),

    // ── P12 — solutions (price + date) ───────────────────────────
    cb(
      "cb-p12-solution-price",
      "P12 solution_price — default content",
      "solution-price",
      "MEDIUM — uses ::after with v29-shimmer infinite loop; the " +
        "infinite animation cannot be 'frozen' the same way " +
        "entrance keyframes are. The shimmer may render at the " +
        "wrong cycle position per frame.",
      [
        "Price hero number fills the card",
        "Shimmer highlight loops across the number (verify it renders " +
          "SOMEWHERE in export — exact phase may differ between live " +
          "and export)",
      ],
    ),
    cb(
      "cb-p12-solution-date",
      "P12 solution_date — default content",
      "solution-date",
      "LOW — only uses fadeUp + stampSlam, both stable",
      ["Date renders large center-frame", "Stamp slams alongside"],
    ),
  ];
}

/**
 * Convenience kind list — used by the Lab page's group-by-composition
 * UI to colour-code cells by their primary kind.
 */
export const VISUAL_SOURCE_KIND_LABELS: Record<VisualSourceKind, string> = {
  master_video: "master_video",
  ai_image: "ai_image",
  stock_image: "stock_image",
  ai_video: "ai_video",
  stock_video: "stock_video",
  css_animation: "css_animation",
  none: "none",
};

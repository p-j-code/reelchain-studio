// Domain types for Reelchain Wave 1.
//
// These describe the shape of a "content piece" as it flows through the
// 6-step planning workflow. They're shared between web (Zustand store,
// route props) and api (Mongo schemas, request/response payloads) so a
// rename in one place ripples to the other.

export type PipelineStage =
  | "idea"
  | "draft"
  | "shooting"
  | "editing"
  | "ready"
  | "posted"
  | "analyzing"
  | "done";

export type Platform = "instagram" | "youtube" | "linkedin" | "tiktok";

export type DurationBucket = 15 | 30 | 60 | 90;

/**
 * v0.31.0p — Cookbook reel-template recommendation. Planner-emitted
 * hint indicating which of the 5 cookbook reel templates fits a
 * piece's content. The 5 names are stable contracts — each maps to
 * a blueprint (an ordered sequence of cookbook SceneTemplate names)
 * defined in @reelchain/shared/data/reelTemplateBlueprints.ts.
 *
 * The literal-union form lets the parser's normalizeReelTemplateName
 * helper validate planner output at the type boundary: unknown values
 * become undefined, and the typed system never sees a hallucinated
 * name. ContentPiece.recommendedReelTemplate? is the persisted form.
 *
 * Wire-format casing (kebab vs snake vs whitespace) is normalised in
 * normalizeReelTemplateName; "myth-bust" / "Myth Bust" / "myth_bust"
 * all collapse to the canonical "myth_bust".
 */
export type ReelTemplateName =
  | "gyan"
  | "comparison"
  | "festival"
  | "news"
  | "myth_bust";

// ── Creator Profile ──────────────────────────────────────────────
// One-time setup, persists across all pieces. Drives the research
// prompt construction and seeds defaults for downstream steps.
export interface CreatorProfile {
  nicheId: string;        // FK → CREATOR_NICHES
  subNicheId: string;     // FK → niche.subNiches[]
  audienceNote: string;   // free-form override of niche.audienceDefault
  voiceId: string;        // FK → VOICE_OPTIONS
  voiceNote: string;      // free-form override
  goalId: string;         // FK → GOAL_OPTIONS
  languageId: string;     // FK → LANGUAGE_OPTIONS
  platformId: Platform;   // primary platform
  setupCompletedAt: string | null; // ISO; null = not set up yet
  // v0.9 — visual identity defaults inherited by new pieces. ALL
  // OPTIONAL so existing persisted profiles keep working without
  // migration. Resolvers in @reelchain/shared/data/* fall through to
  // sensible defaults (brutalist, gold-on-ink, Anton, Manrope).
  /** Default style preset id for new pieces. FK → STYLE_PRESETS. */
  defaultStyleId?: string;
  /** Default color theme id for new pieces. FK → COLOR_THEMES. */
  defaultThemeId?: string;
  /** Default display font override. If unset, style preset's font wins. */
  defaultDisplayFont?: string;
  /** Default body font override. If unset, style preset's font wins. */
  defaultBodyFont?: string;
  // v0.13 — brand-handle pill rendered top-right of every reel scene.
  // Format: "yourbrand" (no leading @ — added by the renderer).
  // Empty string or undefined → no pill. Drives BRAND_HANDLE_OVERLAY in
  // enrichedRendererGuides.js.
  brandHandle?: string;
}

// ── Step 1: Research ──────────────────────────────────────────────
export interface ResearchSource {
  url: string;
  title: string;
  excerpt: string;
  fetchedAt: string; // ISO
}

export interface ResearchState {
  topic: string;
  sources: ResearchSource[];
  synthesis: string; // AI-distilled summary
}

// ── Step 2: Ideation ──────────────────────────────────────────────
export interface IdeaAngle {
  id: string;
  title: string;
  angle: string; // 1-2 sentence pitch
  pillarId: string; // FK → consumerPillars
  hookHint?: string;
}

export interface IdeationState {
  angles: IdeaAngle[];
  selectedAngleId: string | null;
}

// ── Step 3: Brief ─────────────────────────────────────────────────
export interface BriefState {
  targetDurationSec: DurationBucket;
  primaryPlatform: Platform;
  pillarId: string;
  audienceNote: string;
  toneNote: string;
  /**
   * v0.28.0c — true when the master video shows the speaker's hand
   * (or another anchorable on-camera element). The v28 planner
   * prompt reads this; when false, the AI is instructed to avoid
   * `anchored_*` templates entirely and fall back to v27 templates.
   * Anchored overlays floating without a visible hand look broken.
   *
   * Defaults to `true` for backwards compat with existing v28
   * pieces (which were created before the flag existed). v26 / v27
   * pieces ignore this — neither prompt branch reads it.
   */
  masterVideoHasSpeakerHand?: boolean;
}

// ── Step 4: Hook ──────────────────────────────────────────────────
export interface HookState {
  templateId: string; // FK → hookTemplates
  text: string;
  score: number; // 0-100, computed by hookScore.js
  scoreReady: boolean; // score >= 70
}

// ── Step 5: Script ────────────────────────────────────────────────
export interface ScriptLine {
  id: string;
  voice: string; // what the creator says
  visual: string; // what's on screen
  durationSec: number;
}

export interface ScriptState {
  lines: ScriptLine[];
  totalDurationSec: number;
  /**
   * v0.27.6 — Stamped by `setScriptLines` on every user-driven script
   * edit (apply AI draft, manual line add/remove/edit). Used by
   * StoryboardStep to detect "script changed since storyboard was
   * built" and surface a regenerate prompt. Compared against
   * `StoryboardState.seededFromScriptAt`. Undefined on pieces created
   * before v0.27.6 — the staleness check requires both timestamps to
   * be set, so legacy pieces never show the banner spuriously.
   */
  lastEditedAt?: string;
}

// ── Step 6: Storyboard ────────────────────────────────────────────
//
// v0.6 introduced 13 canonical treatments aligned with the assembler
// HTML renderer (see packages/shared/src/data/reelAssemblerPrompt.js).
// The original v0.2 vocabulary (hook/list/document/split/pip/fullbg/
// solution/cta/plain) is kept in the union for backward-compat with
// pieces planned in v0.5 — sceneTreatments.js maps each legacy id to
// its canonical equivalent for slot lookups + assembly.
//
// @deprecated v0.15 — replaced by the orthogonal
// `(Composition × VisualSource)` model below. The migration in
// `apps/web/src/store/migrate.ts → migrateSceneToV15` populates
// `composition + primary + secondary? + tertiary?` from this string
// and the legacy `assetSlots`. Reading `treatment` from a v0.15+ scene
// is forbidden; the renderer asserts non-null `composition`. The field
// is preserved on the type for one release cycle so v0.14 hydrations
// can run the migration; v0.16 will drop it.
export type SceneTreatment =
  // v0.6 canonical (used by reelAssemblerPrompt.js) ─────
  | "talking_head_full"
  | "talking_head_caption"
  | "caption_card"
  | "asset_full"
  | "asset_with_caption"
  | "split_top_bottom"
  | "split_left_right"
  | "pip_corner"
  | "comparison"
  | "numbered_list"
  | "document_overlay"
  | "broll_overlay"
  | "text_letterbox"
  // v0.13 NEW treatments (extendedTreatments.js + enrichedRendererGuides.js)
  | "caption_only"
  | "animated_overlay"
  | "sequence_grid"
  | "split_video_video"
  | "pip_corner_inverse"
  | "split_thirds"
  | "alert_banner_hook"
  | "kinetic_split_card"
  | "solution_card"
  // v0.2 legacy (still appears in pre-v0.6 storyboards) ─
  | "hook"
  | "list"
  | "document"
  | "split"
  | "pip"
  | "fullbg"
  | "solution"
  | "cta"
  | "plain";

/**
 * @deprecated v0.15 — replaced by `VisualSourceKind` per pane.
 * Existing scenes preserve this until v0.16; new code must read
 * `scene.primary.kind` / `scene.secondary?.kind` instead.
 */
export type AssetKind = "talking_head" | "ai_image" | "ai_video" | "stock";

// ── v0.9.1 — per-scene visual fine controls ──────────────────────
//
// Three OPTIONAL overrides scoped to a single scene. If any field is
// undefined, the resolver chain falls through to the piece-level style
// preset's default, which itself falls through to brutalist defaults.
// Existing pieces created in v0.9.0 keep working unchanged.

/** Caption-card vertical position. */
export type CaptionPosition = "top" | "middle" | "lower";

/**
 * Multiplier applied to the resolved caption font-size for one scene.
 * Range is intentionally narrow + discrete — a slider would invite
 * fiddling but bigger jumps actually shift the visual rhythm.
 */
export type FontSizeScale = 0.6 | 0.8 | 1 | 1.25 | 1.5;

/**
 * Per-scene animation override. "none" disables word-by-word reveal
 * entirely (caption appears whole as soon as the scene activates) and
 * is distinct from undefined (which inherits the style preset default).
 */
export type AnimationOverride =
  | "slam"
  | "fade"
  | "typewriter"
  | "scramble"
  | "none";

// ── v0.6: per-scene assets ────────────────────────────────────────
//
// Each scene's treatment maps to a fixed set of slot specs (see
// TREATMENT_SLOT_MAP in sceneTreatments.js). When the user lands on
// the Assets step, scene.assetSlots is populated from the spec.
//
// File blobs themselves live in IndexedDB keyed by `${pieceId}/${slotId}`
// (or `${pieceId}/master` for master footage). The `fileRef` field
// stores that key, NOT the blob itself — keeps localStorage small and
// makes per-piece cleanup (deletePiece) a single key-prefix scan.
export type SlotRole = "asset" | "asset-2" | "document" | "broll";

export interface AssetFileMeta {
  name: string;
  type: string; // MIME
  sizeBytes: number;
  width?: number;
  height?: number;
  durationMs?: number;
}

/**
 * @deprecated v0.15 — superseded by VisualSource on the Scene
 * (`primary` / `secondary` / `tertiary`). Migration walks every
 * scene's `assetSlots` and folds them into the new VisualSources;
 * post-migration the renderer ignores `assetSlots`. Kept on the type
 * for one release cycle so v0.14 hydration still finds the field.
 */
export interface AssetSlot {
  id: string;
  role: SlotRole;
  kind: "ai_image" | "ai_video" | "stock";
  /** Copy-pasteable prompt for MJ / Sora / Pexels — pre-built when slot is created. */
  prompt: string;
  /** IndexedDB key, e.g. "{pieceId}/{slotId}". Absent until a file is dropped. */
  fileRef?: string;
  fileMeta?: AssetFileMeta;
  /** User explicitly opted out of providing a file for this slot. */
  skipped?: boolean;
}

// ── v0.15 — Composition × VisualSource (replaces SceneTreatment) ──
//
// The 22-string SceneTreatment union conflated three orthogonal axes
// (layout, asset kind per slot, caption position). v0.15 splits them
// into a (Composition × VisualSource) model rendered by the
// deterministic compositionRenderer (no AI involvement) — splits and
// pip can no longer drop assets because TS isn't a model.

/**
 * v0.15 — Composition: layout shape per scene.
 *
 * 8 modes (10 picker entries — the 4 PIP corners are 4 separate
 * Composition values). Replaces the 22-string SceneTreatment union.
 * Composition is one of three orthogonal axes (composition × primary
 * visual × secondary visual); a Scene picks one value from each axis
 * instead of one of 22 pre-bundled treatments.
 */
export type Composition =
  | "solo"              // one VisualSource fills the frame
  | "split_horizontal"  // two stacked panes (top/bottom)
  | "split_vertical"    // two side-by-side panes (left/right)
  | "split_thirds"      // 3 panes — vertical 33/33/33 OR 50/25/25 stacked
  | "pip_top_left"
  | "pip_top_right"
  | "pip_bottom_left"
  | "pip_bottom_right"
  // v0.27.1 — small-text badge over master video. Distinct from the
  // image-PIP corners above: pip_badge_* is a ~22%-wide caption-strip-
  // adjacent treatment for price tickers, certifications, hallmark
  // callouts. Not a card-in-a-corner-box; a tighter geometry that
  // suits short text where a 40% PIP would be too dominant.
  | "pip_badge_top_left"
  | "pip_badge_top_right"
  | "pip_badge_bottom_left"
  | "pip_badge_bottom_right"
  // v0.27.1 — primary fills the upper 75% of the frame; lower 25% is
  // a caption strip painted with mood tokens (--mood-surface bg,
  // --mood-text fg). The strip is a composition zone, not a card —
  // the React caption overlay places its text inside the strip's
  // bounds. Replaces the responsibility that caption-card-bg /
  // letterbox-text-bg used to fill (those cards stay registered for
  // v26 backwards compat; v27 pieces use this composition instead).
  | "lower_third"
  | "overlay"           // secondary at 30-50% opacity over primary
  | "sequence"          // primary plays for first half, secondary for second
  // v0.28.0a — anchored overlay. Master video fills the frame; a
  // small overlay card (statbadge / sticker / stamp / etc.) is
  // positioned by user-set 2D anchor coordinates (`--hand-x` /
  // `--hand-y` CSS vars on the scene root). The card reads those
  // vars and self-positions over the speaker's hand. Distinct from
  // `pip_badge_*` (4 fixed corners): this composition carries
  // continuous percentage coords. Format-version-gated to v28; the
  // renderer's CSS for `anchored_overlay` doesn't apply to v27 or
  // v26 pieces. See architecture-decisions.md Decision 4.
  | "anchored_overlay";

/**
 * v0.15 — VisualSourceKind: what kind of visual fills a pane.
 *
 * 7 kinds. Each pane in a Composition holds a VisualSource of one of
 * these kinds. CSS-animation panes are parametric — they don't need an
 * uploaded asset (e.g. numbered list, comparison chips, alert banner).
 */
export type VisualSourceKind =
  | "master_video"  // the user's recorded talking-head
  | "ai_image"      // user uploads OR generates externally via prompt
  | "stock_image"   // user uploads from Pexels / Unsplash etc.
  | "ai_video"      // user uploads OR generates externally via prompt
  | "stock_video"   // user uploads from Pexels / Pixabay etc.
  | "css_animation" // parametric CSS card from CSS_ANIMATION_LIBRARY
  | "none";         // explicitly empty pane (e.g. negative space)

/**
 * v0.15 — VisualSource: one pane of a composition.
 *
 * A Scene with composition="solo" has only `primary`. split_*, pip_*,
 * and overlay add `secondary`. split_thirds adds `tertiary`. sequence
 * uses `primary` then `secondary`. Anything else is unused for that
 * composition.
 *
 * Asset references: only one of imageRef/videoRef/cssAnimationId
 * applies, based on `kind`. The IndexedDB key shape is unchanged from
 * v0.14 (`${pieceId}/${slotKey}`).
 */
export interface VisualSource {
  kind: VisualSourceKind;
  /** IndexedDB key for ai_image / stock_image. */
  imageRef?: string;
  /** IndexedDB key for ai_video / stock_video. */
  videoRef?: string;
  /** Optional metadata about the uploaded blob — used by the renderer
   *  to pick a sensible file extension for the relative-path scheme
   *  (`./assets/scene-N-{slot}.{ext}`). Mirrors v0.14's AssetFileMeta. */
  fileMeta?: AssetFileMeta;
  /** FK → CSS_ANIMATION_LIBRARY entry id. */
  cssAnimationId?: string;
  /** Optional parametric props passed to the CSS animation emitter.
   *  Content-only — visual treatment lives on `cssAnimationLook` so
   *  the renderer can switch palettes without touching content. */
  cssAnimationProps?: Record<string, unknown>;
  /**
   * v0.26 (Phase 1) — visual look variant for the chosen CSS
   * animation. One of "editorial" | "poster" | "mono-card" |
   * "dark-frame" | "soft-grain". Each card declares which looks it
   * supports via its `supportedLooks` field in CSS_ANIMATION_LIBRARY;
   * the renderer falls back to the first supported look (always
   * "editorial") when the requested look isn't supported. Undefined =
   * default editorial look — backward compatible with v0.25.x stored
   * pieces.
   */
  cssAnimationLook?: string;
  /** Copy-pasteable prompt for MJ / Sora — pre-built when scene is created. */
  imagePrompt?: string;
  /** Copy-pasteable prompt for Sora / Runway / Kling. */
  videoPrompt?: string;
  /** Stock-search query (used by stock_image / stock_video). */
  stockSearchQuery?: string;
  /**
   * v0.16 — provenance for `imagePrompt`. "ai" = produced by the
   * Phase-3 asset-prompt planner (transcript-aware); "heuristic" =
   * produced by the local builder in assetPromptBuilders.js (the
   * pre-master fallback). Drives the small "✨ AI-tuned" badge in
   * PaneAssetUpload. Unset means heuristic.
   *
   * v0.17 — adds "stale" sentinel: the scene was classified as
   * `modified` by a master-change diff (transcript text shifted
   * enough that the existing prompt no longer matches the new spoken
   * content). The uploaded asset (imageRef/videoRef) is preserved;
   * only the prompt text needs re-derivation. Stage 2 of the
   * assembler pipeline picks up "stale" panes as the natural next
   * thing to re-derive. Drives the amber "⚠ Re-record changed this
   * scene" badge in PaneAssetUpload.
   */
  imagePromptSource?: "heuristic" | "ai" | "stale";
  /** v0.16 — same provenance for `videoPrompt`. v0.17 — adds "stale". */
  videoPromptSource?: "heuristic" | "ai" | "stale";
  /** v0.16 — same provenance for `stockSearchQuery`. v0.17 — adds "stale". */
  stockSearchQuerySource?: "heuristic" | "ai" | "stale";
  /** Optional Ken Burns slow zoom for image kinds. Default false. */
  kenBurns?: boolean;
  /** Object-fit for image/video panes. Default "cover". */
  objectFit?: "cover" | "contain";
  /** Object-position for image/video panes, 0..1 each axis. Default 0.5/0.5. */
  fitFocus?: { x: number; y: number };
  /** v0.6 backcompat — true means user opted out of providing an asset for this slot. */
  skipped?: boolean;
  /**
   * v0.31.0m — Cookbook P03 contextual treatment for the corner
   * thumbnail in a PIP composition. Only honoured when the parent
   * scene's composition is `pip_*`; ignored otherwise.
   *
   * - "news"      — desaturated sepia, grain overlay, hard ink border,
   *                 slight rotation (paper-clipping feel)
   * - "festival"  — warm saturation, gold decorative border, inner glow
   * - "lifestyle" — clean bone border, soft drop shadow, no rotation
   *
   * Undefined = neutral default treatment (the v0.29.0q–v0.31.0l
   * default — used by `pip_master_assetimage`). The renderer emits a
   * `data-pip-context` attribute on the `.pane-secondary` wrapper only
   * when this field is one of the three valid literal values AND the
   * parent composition starts with `pip_`. Backward compatible with
   * pre-0m pip pieces (no attribute, no contextual CSS rules fire).
   *
   * Surface: template-locked. The three v0.31.0m templates
   * (pip_master_news / pip_master_festival / pip_master_lifestyle)
   * each seed this value; the existing pip_master_assetimage stays
   * neutral. There is no inline-editor surface for this field —
   * variant choice == template choice (one source of truth).
   */
  pipContext?: "news" | "festival" | "lifestyle";
  /** Key of the VisualSource this asset was generated from (image lineage chain). */
  parentAssetId?: string;
}

export interface MasterFootage {
  fileRef: string; // IndexedDB key, e.g. "{pieceId}/master"
  fileMeta: {
    name: string;
    type: string;
    sizeBytes: number;
    width: number;
    height: number;
    durationMs: number;
  };
  /**
   * v0.37.0a — Upload-time master normalization.
   *
   * IndexedDB key of the H.264 / MP4 / ≤1080×1920 normalized blob
   * produced by the client-side ffmpeg.wasm normalize runner
   * (apps/web/src/lib/normalizeMasterClient.ts). Always keyed
   * `${pieceId}/master-normalized`. When the original is already
   * h264+mp4+within cap, the runner short-circuits and sets this
   * EQUAL TO `fileRef` (no separate blob is written) to save
   * IndexedDB space — readers MUST treat the case `exportMasterRef
   * === fileRef` as "no transcode happened, original is fine."
   *
   * Read by:
   *  - blobUrlForReel.ts to pick which blob to swap into the preview
   *    iframe (H.264 plays in Chromium; raw HEVC does not).
   *  - AssembleStep.tsx export flow to set `masterPreNormalized:
   *    true` on the export job so the worker skips its in-job
   *    B10.6 normalize pass.
   *
   * Undefined ⇒ legacy piece predating v0.37.0a OR normalize hasn't
   * run yet. Consumers fall back to `fileRef` (the original) — same
   * behaviour as pre-v0.37.0a.
   */
  exportMasterRef?: string;

  /**
   * v0.37.0a — Lifecycle state for the client-side normalize runner.
   *
   * State machine:
   *   undefined  ─► (legacy piece OR before runner is scheduled)
   *      │
   *      ▼  setMasterFootage() schedules runMasterNormalize() via
   *         a microtask. The runner immediately writes "pending".
   *   "pending"
   *      │     ┌─ on success ─► "ready"  (exportMasterRef set,
   *      ▼     │                 exportMasterError cleared)
   *      └─────┤
   *            └─ on failure ─► "failed" (exportMasterError carries
   *                              the truncated message; consumers
   *                              fall back to fileRef)
   *
   * Surface contract:
   *  - "pending"  ⇒ blobUrlForReel returns previewState: "pending";
   *                 ReelPreview shows "Preparing preview…" overlay.
   *                 AssembleStep export does NOT set
   *                 masterPreNormalized (worker runs B10.6 inline).
   *  - "ready"    ⇒ preview uses exportMasterRef; export sets
   *                 masterPreNormalized: true.
   *  - "failed"   ⇒ preview falls back to fileRef with a warning
   *                 banner; export does NOT set masterPreNormalized.
   *  - undefined  ⇒ same as "failed" for fallback purposes, but no
   *                 warning shown (legacy / pre-runner state).
   */
  exportMasterStatus?: "pending" | "ready" | "failed";

  /**
   * v0.37.0a — Truncated (≤500 char) failure message when
   * exportMasterStatus === "failed". Surfaced in the editor's
   * preview warning banner so the user knows why their preview
   * fell back to the original (potentially undecodable) source.
   * Cleared on successful re-run.
   */
  exportMasterError?: string;

  /**
   * v0.37.0b — 720p preview proxy.
   *
   * IndexedDB key of the 720×1280 H.264 preview-only blob produced
   * by the client-side preview proxy runner (apps/web/src/lib/
   * previewProxyClient.ts). Always keyed `${pieceId}/master-preview-720p`.
   * NEVER equals `fileRef` or `exportMasterRef` — if no proxy is
   * needed (e.g. the source was already ≤720p on the long edge),
   * the runner still writes a copy at this key to keep the
   * resolution rules in blobUrlForReel.ts uniform (always read
   * `previewProxyRef` when status is ready, no special-case branch
   * for "proxy equals exportMaster").
   *
   * Read by:
   *  - blobUrlForReel.ts to prefer the smaller blob over
   *    exportMasterRef in the editor preview iframe.
   *
   * NOT read by the export flow: exports always use exportMasterRef.
   *
   * Undefined ⇒ legacy piece predating v0.37.0b OR the proxy run
   * hasn't completed yet (see previewProxyStatus). Readers fall
   * back to exportMasterRef (Phase 1 rule) then fileRef.
   */
  previewProxyRef?: string;

  /**
   * v0.37.0b — Proxy run state machine. Independent of
   * exportMasterStatus: the proxy runs strictly AFTER normalize
   * succeeds, so "pending" here means "normalize done, proxy is
   * being generated."
   *
   * State machine:
   *   undefined  ─► (legacy piece OR normalize not yet ready)
   *      │
   *      ▼  normalize callback's markReady schedules
   *         runMasterPreviewProxy() via queueMicrotask.
   *   "pending"
   *      │     ┌─ on success ─► "ready"  (previewProxyRef set)
   *      ▼     │
   *      └─────┤
   *            └─ on failure ─► "failed" (previewProxyError set;
   *                              preview falls back to
   *                              exportMasterRef silently)
   *
   * Surface contract:
   *  - "ready"   ⇒ blobUrlForReel prefers previewProxyRef over
   *                exportMasterRef for the editor iframe.
   *  - "pending" ⇒ preview still uses exportMasterRef (NO new UI
   *                state — the proxy is a silent optimization).
   *  - "failed"  ⇒ preview uses exportMasterRef silently. No
   *                warning banner. previewProxyError is for
   *                support diagnostics only.
   *  - undefined ⇒ same as "failed" for resolution purposes.
   */
  previewProxyStatus?: "pending" | "ready" | "failed";

  /**
   * v0.37.0b — Truncated (≤500 char) failure message when
   * previewProxyStatus === "failed". Diagnostic only; NOT
   * surfaced in UI (unlike exportMasterError which IS shown).
   * Cleared on successful re-run.
   */
  previewProxyError?: string;

  // ──────────────────────────────────────────────────────────────────
  // v0.37.0c — Phase 3 progress/cancel UI state. All optional.
  //
  // These fields decorate the existing "pending" status (which the
  // resolveExportMasterStatus / resolvePreviewProxyStatus helpers in
  // utils/masterFootageStatus.ts subdivide into the UI-visible
  // "probing" / "transcoding" / "rendering" / "cancelled" states).
  //
  // The persisted statuses ("pending" | "ready" | "failed") are
  // INTENTIONALLY NOT widened — every piece touched since v0.37.0a
  // has "pending" literally serialized; widening the union would
  // break re-hydration. Cancellation is represented as
  // status === "failed" + *Cancelled === true; consumers that need
  // to distinguish error-failed from user-cancelled call the
  // resolver.
  //
  // Cleared (alongside the other v0.37.0a/b fields) on every fresh
  // setMasterFootage — see store/piece.ts.
  // ──────────────────────────────────────────────────────────────────

  /**
   * v0.37.0c — Real-time normalize progress, 0..1. Only meaningful
   * when exportMasterStatus === "pending". Updated from the
   * ffmpeg.wasm progress event during transcode. Undefined while
   * still probing (the resolver maps that to UI status "probing"
   * and the bar renders indeterminate).
   */
  exportMasterProgress?: number;

  /**
   * v0.37.0c — Human-readable phase label surfaced under the
   * progress bar. Examples: "Detecting format" (probe),
   * "Tonemap HDR→SDR" (HDR transcode), "Converting to web format"
   * (non-HDR transcode). Undefined ⇒ no label.
   */
  exportMasterPhaseLabel?: string;

  /**
   * v0.37.0c — Date.now() when the runner started its probe phase.
   * Basis for ETA derivation in the UI (pure function of
   * startedAt + progress + Date.now()). Cleared on completion.
   */
  exportMasterStartedAt?: number;

  /**
   * v0.37.0c — True ⇔ exportMasterStatus === "failed" was caused
   * by user cancellation (cancelMasterInflight action), NOT by a
   * pipeline error. Lets the UI render a neutral "cancelled —
   * pick a file to retry" banner instead of an error-styled
   * "Master prep failed" banner.
   */
  exportMasterCancelled?: boolean;

  /** v0.37.0c — See exportMasterProgress; mirror for preview proxy. */
  previewProxyProgress?: number;

  /** v0.37.0c — See exportMasterPhaseLabel; mirror for preview proxy.
   *  Single value in current design: "Generating preview". */
  previewProxyPhaseLabel?: string;

  /** v0.37.0c — See exportMasterStartedAt; mirror for preview proxy. */
  previewProxyStartedAt?: number;

  /** v0.37.0c — See exportMasterCancelled; mirror for preview proxy. */
  previewProxyCancelled?: boolean;

  /**
   * v0.10 — User-defined crop rectangle in normalized source-video
   * coordinates [0..1]. If undefined, the master video is cover-fit
   * to the .stage's 9:16 viewport (current pre-v0.10 behavior). When
   * set, both the HTML preview and canvas export draw only the
   * rectangle's region of the source.
   *
   * Stored on the piece — each piece is framed independently (NOT in
   * the profile, NOT per-scene). This is intentional: framing is a
   * physical-camera thing tied to one specific recording, not a
   * stylistic preference that should travel.
   *
   * The rectangle's denormalized aspect ratio MUST match 9:16 within
   * 1% tolerance. The cropper UI enforces this; if persisted state
   * doesn't satisfy it (manual edit, future migration), renderers
   * fall back to identity (no crop) via `resolveFraming()`.
   */
  framing?: FramingRect;
  /**
   * v0.13 — Spoken-word timing extracted from the master video.
   * Used to re-time scenes so captions match real audio (not the
   * planned-script timing). Set via Step 7's Transcribe panel.
   */
  transcript?: MasterTranscript;
}

/** v0.13 — One segment of transcribed audio (ms-aligned). */
export interface TranscriptSegment {
  /** Start time in ms from t=0 of the master video. */
  startMs: number;
  /** End time in ms (exclusive). endMs > startMs. */
  endMs: number;
  /** Spoken text in this segment, normalized whitespace. */
  text: string;
}

/** v0.13 — A complete transcript bound to a specific master file. */
export interface MasterTranscript {
  /** ISO datetime when this transcript was produced. */
  createdAt: string;
  /** How the transcript was obtained. */
  source: "manual_paste" | "groq_whisper";
  /** Optional language code (ISO-639-1). Whisper or user-declared. */
  language?: string;
  /** The MasterFootage.fileRef this transcript was generated from. */
  sourceFileRef: string;
  /** Ordered, gap-free, non-overlapping segments. */
  segments: TranscriptSegment[];
}

/** v0.13 — Mode for alignScenesToTranscript(). */
export type TranscriptAlignmentMode =
  | "auto"
  | "respect_segment_count"
  | "respect_scene_count"
  | "transcript_drives";

/**
 * v0.10 — Crop rectangle in normalized source-video coordinates
 * [0..1]. `{ x:0, y:0, width:1, height:1 }` means no crop (the
 * entire source). When width × sourceWidth and height × sourceHeight
 * are denormalized, the resulting pixel rectangle MUST be 9:16
 * within 1% tolerance.
 */
export interface FramingRect {
  /** Left edge as fraction of source width [0..1]. */
  x: number;
  /** Top edge as fraction of source height [0..1]. */
  y: number;
  /** Width as fraction of source width [0..1]. */
  width: number;
  /** Height as fraction of source height [0..1]. */
  height: number;
}

export interface AssembledReel {
  html: string; // generated HTML content (the full <!DOCTYPE html> doc)
  generatedAt: string; // ISO
  sceneCount: number;
  totalDurationSec: number;
}

// ── v0.12 — Caption Track (data layer for captions) ──────────────
//
// Goal: separate caption CONTENT + TIMING from the baked HTML so a
// future editing UI can mutate captions without re-running the AI.
// The AI assembler now emits BOTH the HTML (for the iframe / export
// pipeline, unchanged) AND a structured CaptionTrack JSON (this).
//
// The HTML stays the source of truth for export. The CaptionTrack
// is the source of truth for what's *currently displayed*; clicking
// "Apply changes" bakes the track back into the HTML so the next
// export reflects the edits.
//
// Coordinate system: timing is in SECONDS from reel t=0 (NOT scene-
// relative). Keeps timeline UIs simple — no scene-offset math at
// the editor level.

/**
 * v0.12 — Per-word caption data. The CaptionTrack is the live source
 * of truth for what's displayed in the React overlay; the iframe's
 * baked HTML is a derived artifact updated on "Apply changes."
 */
export interface CaptionWord {
  /** Stable id within the scene. Used for per-word timeline editing in v0.14. */
  id: string;
  /** The visible text. Whitespace stripped. */
  text: string;
  /** When this word's reveal STARTS (seconds, from reel t=0). */
  startSec: number;
  /** When this word's reveal COMPLETES (seconds, from reel t=0). Reveal
   *  duration = endSec - startSec. Default ~80ms after startSec. */
  endSec: number;
  /** True if this word should render with the style's emphasis treatment
   *  (gold pulse, color swap, accent bar, etc.). Roughly one per caption. */
  emphasis?: boolean;
}

/**
 * v0.12 — Per-scene caption block. Tied to a Scene by sceneId.
 * Position + scale + animation can be overridden per-scene in addition
 * to the existing scene-level fields (captionPosition, fontSizeScale,
 * animationOverride) — those scene fields remain the user's edit
 * surface; this CaptionBlock holds the resolved render state.
 */
export interface CaptionBlock {
  /** Matches Scene.id. */
  sceneId: string;
  /** 1-based scene index (for stable rendering keys). */
  sceneIndex: number;
  /** The scene's words in order. */
  words: CaptionWord[];
  /** Treatment this scene used at generation time. Renderer uses this
   *  to decide whether to render captions at all (caption_card / text_letterbox
   *  treatments are full-bleed text, OTHER treatments overlay captions). */
  treatment: string;
}

/**
 * v0.12 — The full caption track for a piece. Lives on the piece.
 *
 * v0.14 — Source-of-truth shift: the track is now DERIVED from the
 * master video transcript (or — when no transcript exists yet — from
 * script lines as a draft preview). The AI no longer emits captions,
 * and there is no longer an "Apply changes" bake-back step. The
 * `hasPendingEdits` and `appliedAt` fields are retained as `never` /
 * optional for migration compatibility but are no longer mutated.
 */
export interface CaptionTrack {
  /** ISO timestamp the track was last (re)derived. */
  generatedAt: string;
  /**
   * v0.12 legacy. Pre-v0.14 this marked the last "Apply changes" instant.
   * Post-v0.14 it's preserved on migration but never written.
   */
  appliedAt?: string;
  /**
   * v0.12 legacy. Pre-v0.14 this gated the bake-back. Post-v0.14 it's
   * always false (the field is kept on the type to avoid migration
   * pain; the bake-back code path no longer exists).
   */
  hasPendingEdits: boolean;
  /**
   * v0.14 — true when the track was derived from script lines because
   * no master transcript exists yet. Replaced (not merged) the moment
   * a transcript becomes available.
   */
  isDraft?: boolean;
  /** Per-scene caption blocks, ordered by sceneIndex. */
  blocks: CaptionBlock[];
}

// ── v0.14 — Caption Template (style + position layer) ──────────────
//
// Goal: replace the implicit "captions live in HTML controlled by the
// AI prompt" model with a piece-level template the user controls via
// sliders/dropdowns. The CaptionOverlay React component renders captions
// directly from this template + the CaptionTrack words; nothing about
// captions ever appears in the AI-generated HTML.

/**
 * Vertical anchor for the caption block within the 9:16 stage.
 *
 * v0.23 (Phase 11) — added "bottom". The four pre-existing values
 * (top/middle/lower-third/lower) all anchor the BLOCK'S TOP edge to
 * a fixed percentage; multi-line blocks then extend downward and
 * could overflow the bottom of the frame at "lower" or "lower-third".
 *
 * "bottom" anchors the BLOCK'S BOTTOM EDGE instead, by positioning
 * `top: 95%` and translating the block up by its own height
 * (`translateY(-100%)`). Adding lines makes the block taller and
 * extends UPWARD into the frame; the bottom edge stays fixed. Bottom
 * overflow is structurally impossible in this mode.
 *
 * The 5% safe area at the bottom is intentional — most reels have
 * platform UI chrome (Instagram Reels' caption + share buttons,
 * YouTube Shorts' description) that overlaps the lowest few percent.
 * Users can fine-tune via `verticalOffsetPct` (which now offsets
 * relative to the bottom anchor: positive moves the block down
 * toward 100%, negative pushes it up).
 */
export type CaptionVerticalAnchor =
  | "top"
  | "middle"
  | "lower-third"
  | "lower"
  | "bottom";

/** How the caption card behind the text is rendered. */
export type CaptionBackgroundMode =
  | "solid"        // solid fill behind text
  | "ink-blur"     // semi-transparent dark with backdrop-filter blur
  | "transparent"  // text floats with no card
  | "outlined"     // text with stroke, no card
  // v0.30 (Phase 1) — sticker-style card: bone fill with a 2px ink
  // border. Used by the new `sticker-tilt` preset where the caption
  // reads as a small, slightly-rotated "decal" pasted on top of the
  // master video. Kept distinct from `solid` (which uses the theme's
  // caption-bg + has no border) so theme changes don't repaint a
  // sticker-tilt caption — the bone+ink contrast is intentional and
  // independent of the active theme.
  | "framed";

/** Per-word reveal animation. */
export type CaptionWordReveal =
  | "instant"      // all words appear at once when scene activates
  | "fade"         // soft opacity fade per word
  | "slam"         // brutalist scale-down + fade
  | "typewriter";  // per-character reveal

/** How the emphasis word in each block is highlighted. */
export type CaptionEmphasisStyle =
  | "underline"    // accent-color bar under the word
  | "highlight"    // accent-color background block
  | "color-swap"   // swap text color to accent
  | "none";

/**
 * v0.14 — Caption template. Replaces the implicit "captions live in
 * HTML controlled by the AI prompt" model with a piece-level template
 * the user controls via sliders/dropdowns. The CaptionOverlay renders
 * directly from this template + the CaptionTrack words; nothing about
 * captions ever appears in the generated HTML.
 */
export interface CaptionTemplate {
  /** Stable id, e.g. "broadcast-tight". User can pick a preset or customize. */
  id: string;
  /** Human label for the picker. */
  label: string;
  fontFamily: string;       // FK → FONT_OPTIONS
  fontWeight: number;       // 400-900
  /**
   * v0.30 (Phase 1) — optional italic toggle. Surfaces specifically
   * for the new `storyteller-serif` / `storyteller-brand` presets
   * which lean on Playfair Display italic for narrative-POV
   * captions. Defaults to "normal" via the render path's
   * `?? "normal"` fallback, so every existing preset (none of
   * which sets `fontStyle`) keeps its non-italic rendering
   * byte-identical. Kept separate from `fontWeight` because the
   * Google Fonts URLs declare italic axes per-font — flipping
   * italic doesn't change which weights are available.
   */
  fontStyle?: "normal" | "italic";
  /**
   * Resolved px (NOT a clamp). Default 24. Range 14-150.
   *
   * v0.30 (Phase 1) — upper bound raised from 48 → 150 to support
   * the new hero-scale presets (`center-hero` ships at 140,
   * `hormozi-bold` at 80, `top-hook` at 75). The TS type stays
   * `number`; the CaptionStudioPanel slider `max` is the only UI
   * surface that needed bumping in lockstep. Existing pieces with
   * stored values ≤ 48 keep rendering identically — the range
   * change only opens the headroom for users who want bigger type.
   */
  fontSizePx: number;
  /** Caption block max-width as % of stage width. Default 78. Range 40-95. */
  maxWidthPct: number;
  /** Horizontal padding inside the caption card (px). Default 16. Range 0-40. */
  paddingX: number;
  /** Vertical padding inside the caption card (px). Default 10. Range 0-30. */
  paddingY: number;
  verticalAnchor: CaptionVerticalAnchor;
  /** ±10 fine-tune from anchor. 0 = anchor's natural position. */
  verticalOffsetPct: number;
  /**
   * v0.30 (Phase 1) — horizontal text alignment INSIDE the caption
   * card. Defaults to "center" via the render path's
   * `?? "center"` fallback, preserving the historical center-
   * aligned rendering for every existing preset. Used by the new
   * `storyteller-serif` / `storyteller-brand` presets which want a
   * left-flushed, indented-staggered look. Distinct from
   * `layoutMode` — this is the CSS `text-align` value; layoutMode
   * controls the DOM structure (one div per visual line vs.
   * inline-flow).
   */
  horizontalAlign?: "left" | "center" | "right";
  /**
   * v0.30 (Phase 1) — rotation applied to the WHOLE caption block
   * as a final transform step. Range -5° to +5°; values are
   * clamped at render time. Defaults to 0 (no rotation) so
   * existing presets are unaffected. Used by `sticker-tilt` for
   * its -3° "decal pasted on" look. The rotation is appended to
   * the existing translate transforms LAST so the anchor
   * (translate by -50%, -100%, etc.) still pins the card to the
   * intended frame position BEFORE the rotation skews its visual
   * orientation.
   */
  tiltDeg?: number;
  backgroundMode: CaptionBackgroundMode;
  textTransform: "none" | "uppercase";
  letterSpacing: string;    // e.g. "0", "0.02em", "-0.01em"
  lineHeight: number;       // e.g. 1.05, 1.2, 1.4
  wordReveal: CaptionWordReveal;
  /** Per-word reveal duration in ms. 0 with wordReveal=instant. Default 60. */
  wordRevealMs: number;
  emphasisStyle: CaptionEmphasisStyle;
  /**
   * v0.30 (Phase 1) — scale multiplier applied to the rendered
   * font-size of words flagged `emphasis: true`. Range 1.0–2.5
   * (clamped at render time). Default 1.0 (no enlargement),
   * preserving existing-preset rendering. Used by `hormozi-bold`
   * (1.4x — punchy value-prop slam), `word-stack` (1.8x — the
   * emphasis word "drops" visibly larger and on its own line), and
   * `storyteller-serif` (1.15x — subtler editorial emphasis).
   * Composes with `emphasisStyle` — color-swap + emphasisScale 1.4
   * gives a recolored AND enlarged word.
   */
  emphasisScale?: number;
  /**
   * v0.30 (Phase 1) — controls whether the emphasis word breaks to
   * its own visual line ("block") or stays inline with neighbouring
   * words ("inline"). Default "inline" — preserves existing-preset
   * rendering. The "block" mode is implemented via
   * `display: block; width: 100%` on the word's outer span so the
   * CSS layout itself produces the line break — no DOM-restructure
   * needed. Used by `word-stack` for its "emphasis word drops to
   * the next line" effect.
   */
  emphasisDisplay?: "inline" | "block";
  /**
   * v0.30 (Phase 1) — explicit color for emphasis decorations
   * (underline / highlight bar / color-swap text fill). Overrides
   * the theme accent that would otherwise be used. Optional;
   * resolving to `themeAccent` when absent preserves existing-
   * preset behaviour. Used by `storyteller-serif` (#FFC107 — warm
   * yellow on the dark-red shadow combo) and `storyteller-brand`
   * (#D4AF37 — legacy gold, paired with #004643 Cyprus Teal
   * shadow). Independent of `dropShadow`, which colors the text
   * shadow itself.
   */
  emphasisColor?: string;
  /**
   * v0.30 Phase 4a — explicit override for the BODY (non-emphasis)
   * caption text fill colour. When unset (the default for every
   * shipping preset), the renderer falls back to the historical
   * theme-driven path: ink-blur returns #ffffff for legibility on
   * the dark card, every other backgroundMode returns
   * `themeCaptionText`. When set, the explicit value wins
   * unconditionally — including over the ink-blur #ffffff default
   * so users who want (e.g.) warm yellow on a dark card can opt in
   * without changing the theme.
   *
   * Distinct from `emphasisColor` (decorates emphasis-flagged
   * words only) and `activeWord.textColor` (recolours the
   * currently-spoken karaoke word). The three colour fields layer:
   * textColor is the baseline, emphasisColor wins on emphasis
   * words, activeWord.textColor wins on the active-word karaoke
   * highlight when active. No preset ships with textColor set; the
   * field is reachable only through the CaptionStudioPanel Color
   * section or per-scene via SceneCaptionTweakPanel.
   */
  textColor?: string;
  /**
   * v0.30 (Phase 1) — hard-edged text drop-shadow specification.
   * When set, takes PRECEDENCE over the `outlined` background
   * mode's stroke shadow at render time (the render path picks
   * dropShadow if both are present). UI in Phase 2 will surface
   * a hard-prevent for the combo; in Phase 1, the rule lives only
   * in computeCardStyle. Used by `storyteller-serif` (red 5/5/0
   * hard-shadow under italic Playfair white type) and
   * `storyteller-brand` (Cyprus Teal 5/5/0 shadow paired with
   * legacy gold emphasis). `blur` defaults to 0 — the
   * narrative-POV aesthetic explicitly wants a sharp offset
   * shadow, not a soft glow.
   */
  dropShadow?: {
    color: string;
    offsetX: number;
    offsetY: number;
    blur?: number;
  };
  /**
   * v0.30 (Phase 1) — karaoke-style active-word decoration. When
   * `highlight: true`, the word currently being spoken (defined
   * by `currentTimeSec` inside `[startSec, endSec]`) gets wrapped
   * in a colored box with a scale-up pop animation. Independent of
   * `emphasisStyle` — active-word fires on every word in turn
   * while `emphasis` fires only on words flagged in the caption
   * track. Used by the `karaoke-pop` preset.
   *
   *  - boxColor: `null` resolves to themeAccent at render time so
   *    the highlight tracks theme changes. A string overrides.
   *  - textColor: ink-on-accent default of "#0a0a0a" reads on
   *    every theme's accent palette.
   *  - scale: 1.0 = no pop. 1.15 (the karaoke-pop preset default)
   *    is the typical IG/TikTok karaoke caption feel.
   *  - popDurationMs: CSS transition duration on the scale; 120ms
   *    matches the perceptual "pop" the captions UX is trying to
   *    sell. Shorter feels jittery; longer feels sluggish.
   */
  activeWord?: {
    highlight?: boolean;
    boxColor?: string | null;
    textColor?: string;
    scale?: number;
    popDurationMs?: number;
  };
  /**
   * v0.30 (Phase 1) — layout mode for the words inside the caption
   * card. Defaults to "centered" (omitted on every existing preset
   * — preserving inline-flow concat + center alignment).
   *
   *  - "centered": the historical render path. All words in one
   *    inline-flow run; CSS wraps as needed; textAlign follows
   *    `horizontalAlign` (default center).
   *  - "left-align": same DOM structure, textAlign forced "left".
   *    Useful for narrative-POV captions where the reader follows
   *    a left margin.
   *  - "staggered": each visual line of the active block becomes
   *    its own <div>, and each line's marginLeft is set to
   *    `8 * (lineIndex % 4)` px. Produces a cascade-indented look
   *    used by `storyteller-serif` / `storyteller-brand`. The
   *    line-split runs through a canvas measureText helper in
   *    CaptionOverlay; output is memoized on the word list +
   *    type-affecting template fields.
   */
  layoutMode?: "centered" | "left-align" | "staggered";
  /**
   * v0.23 (Phase 11) — when true, the caption block ignores its
   * `paddingX` value and spans its full available width subject only
   * to `maxWidthPct`. Useful for full-bleed lower-third captions
   * where the user wants type to genuinely reach the iframe edges
   * instead of having ~16-32px of inset gutter inside the block.
   *
   * Implementation note: only the BLOCK'S OWN `padding-left` /
   * `padding-right` is zeroed when `fullWidth: true`. `paddingY`,
   * the React caption-card border-radius, and the per-text
   * letter-spacing all behave normally. Combined with
   * `maxWidthPct: 100`, the block becomes truly edge-to-edge.
   *
   * Defaults to false (omitted) on every preset to preserve existing
   * Phase-1 visual behavior. Opt-in only.
   */
  fullWidth?: boolean;
}

/**
 * v0.14 — Per-scene caption overrides. ALL fields optional; resolver
 * falls through to the piece's CaptionTemplate. Use this for one-off
 * tweaks ("scene 5's quote needs middle position, larger font").
 */
export interface SceneCaptionOverrides {
  fontSizePx?: number;
  maxWidthPct?: number;
  verticalAnchor?: CaptionVerticalAnchor;
  verticalOffsetPct?: number;
  paddingX?: number;
  paddingY?: number;
  /**
   * v0.30 (Phase 1) — per-scene tweaks for the new caption-template
   * fields. Each one falls through to the piece-level template when
   * unset, same as the existing per-scene fields above. `fontFamily`
   * and `fontWeight` are deliberately NOT scene-overridable —
   * changing the typeface mid-reel breaks the visual rhythm hard
   * enough that we want it forced to a piece-level decision; the
   * resolver in `resolveSceneCaption` simply doesn't read them off
   * the per-scene overrides. Phase 3 surfaces a SceneTweakPanel UI
   * for the ones that ARE here.
   */
  fontStyle?: "normal" | "italic";
  tiltDeg?: number;
  horizontalAlign?: "left" | "center" | "right";
  layoutMode?: "centered" | "left-align" | "staggered";
  emphasisScale?: number;
  emphasisDisplay?: "inline" | "block";
  emphasisColor?: string;
  /**
   * v0.30 Phase 4a — per-scene override for the base text colour.
   * Same semantics as CaptionTemplate.textColor: explicit value
   * wins over the piece-level textColor (if any) and the theme
   * fallback. Unset (the default) inherits whatever the piece-
   * level template resolves to.
   */
  textColor?: string;
  dropShadow?: {
    color: string;
    offsetX: number;
    offsetY: number;
    blur?: number;
  };
  activeWord?: {
    highlight?: boolean;
    boxColor?: string | null;
    textColor?: string;
    scale?: number;
    popDurationMs?: number;
  };
}

/**
 * v0.27.6a — Scene-level mood vocabulary used by the look bridge.
 *
 * Keeping this as a literal union (not just `string`) does two
 * things: (1) the templates module can't accidentally emit a
 * misspelled mood, and (2) the renderer's mood→look bridge has a
 * complete switch — adding a new mood requires a deliberate edit
 * here AND in the bridge function, which is exactly what we want
 * (the bridge needs to know which moods map to a data-look value).
 *
 * The five values mirror the spec's Part 6 token system:
 *   - "editorial"      — bone surface, ink text, gold accent. The
 *                        canonical default. Maps to no look override.
 *   - "poster"         — gold surface, ink text. Hero statements.
 *                        Bridge maps to data-look="poster".
 *   - "darkroom"       — ink surface, bone text, gold accent. Severity,
 *                        warnings. Bridge maps to data-look="dark-frame".
 *   - "transparent"    — master video shows through, bone text. Used
 *                        by lower_third where the strip overlays footage.
 *                        No look override (the composition shape
 *                        carries the visual, not a card variant).
 *   - "editorial-grain" — bone+grain, ink text. Heritage / premium.
 *                        Cinematic quote. No look override yet (cards
 *                        without a soft-grain variant fall through to
 *                        their default).
 *
 * Decision 3 ratified as A: this coexists with cssAnimationLook,
 * does not replace it. See docs/architecture-decisions.md.
 */
export type SceneMood =
  | "editorial"
  | "poster"
  | "darkroom"
  | "transparent"
  | "editorial-grain";

export interface Scene {
  id: string;
  index: number;
  /**
   * @deprecated v0.15 — replaced by `composition` + `primary` +
   * (optional) `secondary` / `tertiary`. Migration backfills the new
   * fields from this string + `assetSlots`. Renderer ignores this
   * field on v0.15+ scenes; v0.16 will drop it. Kept here so the
   * persist `migrate` hook can still read it during hydration.
   */
  treatment: SceneTreatment;
  voice: string; // copied from script line
  visualBrief: string; // freeform note for what to show
  durationSec: number;
  /** Transition applied at the OUT-point of this scene (null = hard cut). */
  outTransition?: TransitionSpec | null;
  /**
   * @deprecated v0.15 — replaced by per-pane `VisualSource.kind`.
   * No longer read by the renderer; preserved for migration.
   */
  assetKind: AssetKind;
  // Populated by Wave 1 shot list page (see /apps/web/src/routes/shotlist.tsx):
  imagePrompt?: string;
  videoPrompt?: string;
  stockSearchQuery?: string;
  /**
   * @deprecated v0.15 — slots are now derived from
   * `primary` / `secondary` / `tertiary` VisualSources. AssetsStep no
   * longer reads this field; the migration unpacks every slot's
   * fileRef + prompt into the matching VisualSource.
   */
  assetSlots?: AssetSlot[];
  /** v0.6: user-overridable burn-in caption. Default = first 40 chars of voice. */
  captionText?: string;
  /** v0.6: only used by `numbered_list` treatment. 3-5 short items.
   *  v0.15 — also surfaces as the `items` prop on the
   *  `numbered-list` CSS animation when migrated to a css_animation
   *  VisualSource. */
  listItems?: string[];
  // v0.9.1 — per-scene visual fine controls. ALL optional; resolver
  // chain in @reelchain/shared/data/sceneOverrides.js falls through to
  // the piece-level style preset's defaults when unset.
  /**
   * @deprecated v0.15 — captions live entirely in the React
   * CaptionOverlay; vertical position is now part of the
   * CaptionTemplate / SceneCaptionOverrides chain. Migration moves
   * any non-default value here onto `captionOverrides.verticalAnchor`.
   * The field is preserved so old persisted pieces still hydrate
   * before the migration walks them.
   */
  captionPosition?: CaptionPosition;
  /**
   * @deprecated v0.15 — the CaptionTemplate sets fontSizePx
   * directly; per-scene overrides go through `captionOverrides`.
   */
  fontSizeScale?: FontSizeScale;
  /**
   * @deprecated v0.15 — entrance animation lives on the
   * CaptionTemplate (`wordReveal`); per-scene overrides are through
   * `captionOverrides` (planned).
   */
  animationOverride?: AnimationOverride;
  /**
   * v0.14 — Per-scene caption template overrides. Resolver falls
   * through to the piece's CaptionTemplate when fields are unset. Use
   * for one-off tweaks like "scene 5's quote needs middle position,
   * larger font" without affecting the rest of the reel.
   */
  captionOverrides?: SceneCaptionOverrides;
  /**
   * v0.15 — Layout shape for this scene. If undefined, the persist
   * migration backfills from `treatment`. The renderer requires this
   * field (asserts non-null after migration runs).
   */
  composition?: Composition;
  /** v0.15 — Primary pane. Required post-migration. */
  primary?: VisualSource;
  /** v0.15 — Secondary pane. Used by split_*, pip_*, overlay, sequence. */
  secondary?: VisualSource;
  /** v0.15 — Tertiary pane. Used only by split_thirds. */
  tertiary?: VisualSource;
  /**
   * v0.27.6a — Scene mood. Drives the look-bridge: when this is set
   * on a v27 scene AND a css_animation pane has no explicit
   * `cssAnimationLook`, the renderer derives `data-look` from the
   * mood:
   *   - "poster"   → data-look="poster"
   *   - "darkroom" → data-look="dark-frame"
   *   - others     → no override (card uses its default editorial look)
   *
   * Templates set this declaratively (a hero_statement scene says
   * "I am a poster scene") so they don't have to repeat
   * cssAnimationLook on every VisualSource. Manually-authored
   * scenes can also set it. An explicit `vs.cssAnimationLook` always
   * wins over the mood-derived value — pinning a look on a single
   * pane stays an escape hatch.
   *
   * v26 scenes are unaffected. The bridge is v27-only; v26 has its
   * own per-VisualSource look field that the renderer reads
   * directly.
   *
   * Undefined → the renderer behaves byte-identically to v0.27.5
   * (no data-look unless vs.cssAnimationLook is set).
   */
  mood?: SceneMood;
  /**
   * v0.27.6b — One-sentence rationale from the AI planner explaining
   * why this template was chosen. Surfaced under the scene's preview
   * in StoryboardStep so the user can read the AI's reasoning and
   * override it scene-by-scene.
   *
   * Set by `applyV27CompositionPlan` from each plan entry's
   * `rationale` field. Untouched by manual scene edits — once the
   * user re-edits a scene, the rationale becomes documentary
   * ("here's what the AI thought, then I changed X"). The auto-derive
   * classifier does NOT set this field; it stays a v0.27.6b+ AI-only
   * affordance.
   *
   * Free-form string; no schema constraints. The UI truncates if too
   * long. Undefined on pre-v0.27.6b pieces and on any scene whose
   * latest plan entry came in without a rationale (the AI is
   * encouraged to provide one but the parser is permissive).
   */
  planRationale?: string;
  /**
   * v0.18 — ISO timestamp of the last user-driven mutation to this scene.
   * Used by Phase-4's hasManualEditsSince() to decide whether the
   * "auto" derive policy should defer to the user on a re-upload
   * (rather than silently overwriting their hand-edits).
   *
   * Distinguish "user-driven" mutations (the user clicked something in
   * the UI) from "system-driven" mutations (the orchestrator's merge
   * step or applyCompositionPlan/applyAssetPrompts). Only user-driven
   * mutations bump this; system mutations leave it alone.
   */
  lastEditedAt?: string;
  /**
   * v0.28.0a — Anchor coordinates for `composition === "anchored_overlay"`.
   * Both are 0–100 percentages of the scene viewport. The renderer
   * emits them as `--hand-x` / `--hand-y` inline CSS vars on the
   * scene root; the overlay card reads them via `top: var(--hand-y)` /
   * `left: var(--hand-x)`.
   *
   * Default policy: `(50, 70)` — center horizontally, lower-third
   * vertically. Matches the spec's default and the most common
   * speaker-with-hand-out-of-pocket framing in Indian jewelry
   * vertical reels.
   *
   * User-input only. v0.28.0a does NOT auto-derive these from
   * video / pose detection; the user clicks the storyboard preview
   * thumbnail (or picks a Left palm / Center / Right palm preset)
   * to set them per-scene.
   *
   * Undefined / not present on non-`anchored_overlay` scenes (the
   * renderer skips emission for other compositions). Existing v27
   * pieces never carry these fields.
   */
  handX?: number;
  handY?: number;
  /**
   * v0.29.0c — Cookbook status palette (Lever 01).
   *
   * Three semantic roles for color treatment, consumed by v29 cards
   * that opt in (`bigstat-takeover`, `stamp-verdict` in this phase).
   * Cards self-scope via `[data-status-mood="alert"]` selectors and
   * read the cascade tokens declared in v0.29.0b
   * (`--bg-stat-{gold,alert,success}`, `--bg-stamp-{...}`,
   * `--glow-{role}-{soft,strong}`).
   *
   *   - "gold"    → aspirational / default. Same treatment as
   *                 omitting the field.
   *   - "alert"   → warning, loss, risk, fraud, lie. Red palette.
   *   - "success" → verdict, win, CTA, certified outcome. Green
   *                 palette.
   *
   * The field is parser-lifted from `templateInputs.statusMood`
   * (mirroring the v0.28.0c handX/handY lift). The AI emits it in
   * the wire format under templateInputs; the parser strips it
   * from inputs and lifts to Scene.statusMood. Templates and cards
   * that don't read it are unaffected.
   *
   * Renderer emits as `data-status-mood="…"` on the
   * `<section class="scene">` root only when set AND the piece is
   * v29 (preserving byte-identical output for v26/v27/v28). Cards
   * that don't read this attribute are unaffected.
   *
   * Optional. Undefined → the gold/default treatment. v26/v27/v28
   * pieces never carry this field.
   */
  statusMood?: "gold" | "alert" | "success";
  /**
   * v0.29.0g / v0.30 Phase 4b — Per-scene size adjustment for v29
   * cards. Four discrete buckets:
   *   - "small"  → 0.85x base sizing
   *   - "medium" → 1.0x base sizing (matches v0.28-era visuals)
   *   - "big"    → 1.30x base sizing (the v29 default; the cards Prem
   *                flagged as "looking small" in v0.29.0f all hit this)
   *   - "large"  → 1.55x base sizing (v0.30 Phase 4b — added for the
   *                "even bigger than Big" demand; ~0.25 step above Big
   *                so the ladder small→medium→big→large feels evenly
   *                paced at the top end. Cards beyond this width hit
   *                the upper cqwClamp / max() guards and stop growing,
   *                so larger multipliers wouldn't yield more pixels.)
   *
   * Renderer emits `data-size="<bucket>"` on the scene root for v29
   * scenes only. v26/v27/v28 scenes never carry it (byte-identical).
   *
   * The v29 cascade declares `--v29-size-mult` per `[data-size]` value;
   * affected cards' CSS scales font-sizes and dimensions via `calc()`
   * with the multiplier. Bigstat / stamp don't subscribe — they have
   * their own content-aware sizing via v0.29.0d's data-text-length
   * attribute and shouldn't double-scale.
   *
   * Default: when omitted on a v29 scene, the renderer treats it as
   * "big" (so existing v29 pieces benefit without per-piece edits).
   * Storing undefined keeps state minimal; the picker writes "small"
   * / "medium" / "large" as explicit overrides and clears back to
   * undefined when the user picks "big" again.
   *
   * v0.30 Phase 4b also closes the export parity gap: pre-Phase-4b
   * the canvas-fallback export path ignored sizeBucket entirely, so
   * the picker affected preview only. The
   * deterministicExport.ts dispatcher now forwards a numeric
   * `_sizeMult` into renderer props, and the 6 size-aware anchored
   * canvas renderers (statbadge / polaroid / sticker / infocard /
   * stamp / miniphone) multiply their `cqwClamp` outputs by it via
   * `cqwClampSized`. Tainted exports now scale to match preview
   * (modulo the pre-existing canvas-vs-CSS base-factor drift from
   * v0.28.2's +30% upsizing never reaching the canvas factors — see
   * CHANGELOG-v0.30.0-phase4b.md for the deferred follow-up).
   */
  sizeBucket?: "small" | "medium" | "big" | "large";
}

export interface StoryboardState {
  scenes: Scene[];
  /**
   * v0.27.6 — Stamped to `script.lastEditedAt` (or now() if that's
   * unset) every time scenes are seeded from script — both the
   * StoryboardStep auto-seed-on-first-visit path and the explicit
   * "Regenerate from script" action. Used to detect script-edits-
   * since-seed:
   *
   *   if (script.lastEditedAt && seededFromScriptAt &&
   *       script.lastEditedAt > seededFromScriptAt) {
   *     // Banner: script has changed since storyboard was built
   *   }
   *
   * Editing a single scene in the storyboard step (composition,
   * voice override, asset attachment) does NOT touch this field —
   * those are deliberate refinements, not a re-derive trigger.
   *
   * Undefined on pieces created before v0.27.6. The banner check
   * requires both timestamps; legacy pieces never trip it.
   */
  seededFromScriptAt?: string;
}

export interface SoundEffectEvent {
  id: string;
  sfxId: string;
  startSec: number;
  gainDb?: number;
}

export interface TransitionSpec {
  type: 'cut' | 'fade' | 'dissolve';
  durationMs: number;
}

// ── The whole piece ───────────────────────────────────────────────
export interface ContentPiece {
  id: string;
  createdAt: string; // ISO
  updatedAt: string; // ISO
  /**
   * v0.26.3 — Renderer format version. Pieces created or last
   * re-rendered under v0.27.x ship the new visual system (token
   * suite, redesigned cards, scene templates, motion arc); pieces
   * stamped "v26" stay on the v0.26.x renderer path forever even
   * after the user upgrades. The renderer branches on this field
   * to avoid surprising users who have already shared a reel and
   * later need to re-export it.
   *
   * Values:
   *   "v26" — current renderer (v0.25/v0.26 visual system).
   *   "v27" — Phase 2+ renderer (Visual System 1.0).
   *   "v28" — v0.28 renderer; introduces `anchored_overlay`
   *           composition and the in-hand overlay variants
   *           (statbadge / sticker / stamp in v0.28.0a; infocard /
   *           polaroid / miniphone / coinstack / scroll in
   *           v0.28.0b).
   *
   * Migration: any piece without this field is treated as "v26"
   * by the renderer. Pieces opt in to "v27" / "v28" explicitly via
   * a "Refresh design" / bulk-redrive action in the editor. Newly-
   * created pieces start at the highest format version available
   * at creation time (v0.28.0a flips the new-piece default from
   * "v27" to "v28").
   *
   * v0.26.3 itself does not branch on this field — both "v26" and
   * (any future) "v27" pieces render identically because the
   * v0.26.3 changes are byte-identical to v0.26.2 output. The
   * field is established now so v0.27.0's card redesigns can
   * branch without an additional schema migration.
   */
  // v0.29.0d — union widened with "v29" so newPiece can default
  // to "v29" without a type error (Task 0 prerequisite for the
  // Task 1 default flip). Also lets storyboard / assemble UI
  // checks read v29 without narrowing tricks.
  rendererFormatVersion?: "v26" | "v27" | "v28" | "v29";
  pipelineStage: PipelineStage;
  research: ResearchState;
  ideation: IdeationState;
  brief: BriefState;
  hook: HookState;
  script: ScriptState;
  storyboard: StoryboardState;
  // Populated when user clicks "Generate Shot List":
  shotListSlug?: string; // shareable URL slug
  // v0.5: user-set display name. Falls back to research.topic, then "Untitled".
  // Set via store.renamePiece() and shown in the library + breadcrumbs.
  label?: string;
  // v0.6: master footage + assembled HTML reel (one per piece).
  masterFootage?: MasterFootage;
  assembledReel?: AssembledReel;
  // v0.9 — per-piece visual identity overrides. If unset, profile
  // defaults are used; if profile has none, falls back to brutalist /
  // gold-on-ink / Anton / Manrope. User overrides via AssembleStep's
  // "Visual style" panel; changing any of these also invalidates
  // assembledReel so the user is prompted to regenerate.
  /** Style preset id. FK → STYLE_PRESETS. */
  styleId?: string;
  /** Color theme id. FK → COLOR_THEMES. */
  themeId?: string;
  /** Display font override. FK → FONT_OPTIONS. Falls back to style.fonts.display. */
  displayFont?: string;
  /** Body font override. FK → FONT_OPTIONS. Falls back to style.fonts.body. */
  bodyFont?: string;
  /**
   * v0.12 — The editable caption track. Created when the AI assembler
   * runs (parsed from the new ===CAPTION_TRACK_JSON=== section); mutated
   * by the React caption editor; baked into HTML on Apply changes.
   * Existing v0.11 pieces have this undefined; the legacy fallback is
   * to derive it from the baked assembledReel.html on demand (lazy, in
   * the AssembleStep component) so old pieces keep working without an
   * eager migration pass over the persisted store.
   */
  captionTrack?: CaptionTrack;
  /**
   * v0.14 — Caption template id. Resolves to CAPTION_TEMPLATES[id];
   * defaults to "broadcast-tight" when unset (existing pieces, fresh
   * pieces). Migration sets this on all v0.13 pieces.
   */
  captionTemplateId?: string;
  /**
   * v0.14 — User customizations on top of the base CaptionTemplate.
   * Merged via resolveCaptionTemplate(piece) at render time. Sliders
   * in the Caption Studio panel mutate this; "Reset to preset" clears
   * it back to undefined.
   */
  captionTemplateOverrides?: Partial<CaptionTemplate>;
  /**
   * v0.30 (Phase 3) — AI-suggested caption template id for this
   * piece. The composition planner emits this alongside the per-scene
   * plan based on the script's tone (storytime → storyteller-serif,
   * value-prop hook → hormozi-bold, etc.).
   *
   * PipelineRunner persists this whenever a fresh plan parses; the
   * Caption Studio panel reads it to render a soft "AI suggests"
   * row above the picker when the recommendation differs from the
   * currently-selected preset.
   *
   * Auto-apply rule: PipelineRunner calls setPieceCaptionTemplateId
   * with this value ONLY IF the piece has no captionTemplateId AND
   * no captionTemplateOverrides yet — i.e. the user has made no
   * manual choice. After any manual pick, this field is preserved
   * but the picker honours the user. The soft row remains visible
   * so the user can opt into the suggestion later.
   *
   * Always one of the 13 known preset ids — the parser falls back
   * to "broadcast-tight" with a console.warn on unknown values so
   * a hallucinated id from the planner never reaches this field.
   * Undefined on pieces pre-Phase-3 or pre-first-assemble (no nag —
   * the panel hides the row).
   */
  recommendedCaptionTemplateId?: string;
  /**
   * v0.31.0p — Cookbook reel-template recommendation. Planner-emitted
   * hint indicating which of the 5 cookbook reel templates fits the
   * piece's content. Optional; older pieces (pre-0p) don't carry it.
   *
   * The IdeationStep surfaces this as a "Try this blueprint" affordance:
   * banner shows the recommended template name + beat count + cookbook
   * role sequence; "Apply Blueprint" seeds piece.storyboard.scenes
   * from REEL_TEMPLATE_BLUEPRINTS[name]. Never affects rendered output —
   * purely advisory metadata.
   *
   * Set by the composition-plan parser (extractRecommendedReelTemplate)
   * when the planner emits a recognised name in the meta-JSON. Unknown
   * names drop silently to undefined; the banner just doesn't surface.
   *
   * Migration: no migration needed. Pre-0p pieces lack the field;
   * IdeationStep's banner is gated on its presence so legacy pieces
   * render identically. Renderer never reads this field —
   * RENDERER_VERSION is unchanged.
   */
  recommendedReelTemplate?: ReelTemplateName;
  /**
   * v0.16 — Phase-3 caption enhancements: per-transcript-segment
   * editorial overrides (per-word emphasis flags + optional splits).
   * Set by `applyCaptionEnhancements`; consumed by
   * `buildCaptionTrackFromTranscript` when building the track.
   * Undefined = use Phase-1's longest-4+-char-word default.
   */
  captionEnhancements?: CaptionEnhancement[];
  /**
   * v0.16 — Phase-3 AssembleStep pipeline state. Tracks which of the
   * three AI stages has run, when, and the last error (if any). Lets
   * the UI show "✓ ran 2m ago · re-run" on each stage card. Survives
   * page refresh so a partial run isn't lost.
   */
  assemblerState?: AssemblerState;
  /**
   * v0.17 — Pending diff from a re-upload. Set by `runFullDerivation`
   * when a re-transcribe lands and `oldTranscript` was present. The
   * MasterChangeBanner reads `resolved === false` to know whether to
   * render. Cleared (set to `resolved: true`) when the user clicks
   * "Apply", "Keep current", or the auto-derivation completes silently
   * under the "auto" policy.
   */
  pendingMasterChange?: MasterChangeDiff;
  /**
   * v0.17 — User's preference for what happens on master change.
   * Default is "auto" (run the full pipeline silently on every
   * transcribe). Set per-piece via the small toggle in AssembleStep.
   */
  autoDerivePolicy?: AutoDerivePolicy;
  /**
   * v0.17 — Asset tray. When master diff drops a scene that had an
   * uploaded asset, we move the (fileRef, originalSceneId,
   * originalPaneSlot) tuple here so the user can drag it onto another
   * scene rather than lose it silently. Cleared when the user
   * dismisses or re-attaches all entries.
   */
  orphanedAssets?: OrphanedAsset[];
  /**
   * v0.18 — Per-piece overrides for the transcript-diff thresholds.
   * Surfaced in AssembleStep's "Advanced" disclosure for users whose
   * recordings consistently land in the wrong classification bucket.
   * Undefined = use the file-private defaults in diffTranscripts.js.
   */
  diffThresholds?: DiffThresholds;
  /**
   * v0.25.21 — Phase 2d caption-scale migration flag. Set to `true`
   * by the persist `migrate(fromVersion < 7)` block on every piece
   * it touches; absence means the piece predates Phase 2d's logical-
   * 1080 caption framing. Used solely to gate the migration's
   * idempotency: pieces with the flag are skipped on subsequent
   * hydrations even if the schema version somehow regresses.
   *
   * Not used at runtime for any rendering or business logic; just
   * a one-time stamp.
   */
  captionScaleMigratedV2?: boolean;
  /**
   * v0.30 (Phase 1) — caption-engine v2 marker. Set to `true` by
   * the persist `migrate(fromVersion < 9)` block on every existing
   * piece, and on newly-created pieces. Marks that the piece's
   * captions should be rendered through the v0.30 expanded engine
   * (8 new presets, fontStyle, tiltDeg, layoutMode, emphasisScale/
   * Display/Color, dropShadow, activeWord, horizontalAlign, and
   * the new "framed" background mode). All v0.30 fields on
   * CaptionTemplate / SceneCaptionOverrides are optional with
   * preservation-of-existing-rendering defaults, so this flag
   * exists not to gate the new field handling (that's data-driven)
   * but to give the overlay an unambiguous branch point for the
   * staggered-layout DOM structure (one <div> per visual line),
   * which is a structural change rather than a styling change. v9
   * is the lowest schema version where the staggered-layout
   * branch may fire.
   */
  captionEngineV2?: boolean;
  /** SFX events attached to this piece, keyed to absolute reel time. */
  sfx?: SoundEffectEvent[];
}

// ── AI provider rotation (free tiers) ─────────────────────────────
export type AIProvider = "groq" | "gemini" | "openrouter" | "anthropic";

export interface AIKey {
  provider: AIProvider;
  // Stored XOR-obfuscated; see utils/secureStore.js:
  obfuscatedKey: string;
  label?: string;
  addedAt: string;
}

// ── v0.16 — Phase-3 pipeline state on a piece ───────────────────────
//
// AssemblerStage (NOT PipelineStage — that name is taken by the legacy
// 6-step workflow stage on every piece). Tracks where the user is in
// the 3-stage AssembleStep pipeline so refreshing the page mid-run
// doesn't lose context. The renderer is fast and free; the AI calls
// are the expensive parts and we want to remember which ones already
// completed.

/**
 * v0.16 — Stage of the AssembleStep pipeline.
 *
 * - "idle":               nothing run yet (fresh piece or never assembled)
 * - "planning_composition": composition planner AI call in flight
 * - "planning_assets":    asset-prompt planner AI call in flight
 * - "enhancing_captions": caption enhancements planner AI call in flight
 * - "rendering":          deterministic renderer building HTML
 * - "ready":              assembledReel exists and is up to date
 * - "error":              last stage threw — see lastError on AssemblerState
 */
export type AssemblerStage =
  | "idle"
  | "planning_composition"
  | "planning_assets"
  | "enhancing_captions"
  | "rendering"
  | "ready"
  | "error";

export interface AssemblerState {
  stage: AssemblerStage;
  /** ISO timestamp of the last successful stage completion. */
  lastRunAt?: string;
  /** Per-stage completion timestamps so the UI can show "✓ ran 2m ago". */
  compositionPlannedAt?: string;
  assetPromptsPlannedAt?: string;
  captionsEnhancedAt?: string;
  renderedAt?: string;
  /** Human-readable error from the most recent failed stage, if any. */
  lastError?: string;
  /** Which stage produced lastError (so the UI can surface it on the right card). */
  lastErrorStage?: AssemblerStage;
  /**
   * v0.18 — Per-stage progress for the live UI ribbon. Set by the
   * orchestrator (`runFullDerivation`) as each stage starts/finishes.
   * Cleared once `stage === "ready"` for ≥ 5 seconds (handled by
   * the consuming component, not the orchestrator).
   */
  progress?: {
    /** 0-3. 0 = "ready"/"idle", 1 = stage 1 running, 2 = stage 1 done + stage 2 running, etc. */
    step: number;
    /** Total stages we expect to run on this transcript. 2 (no caption polish) or 3 (with caption polish). */
    totalSteps: number;
    /** Short label for the current stage, e.g. "Planning compositions…", "Tuning asset prompts…", "Polishing captions…". */
    label: string;
    /** ms timestamp when the current step started. */
    stepStartedAt: number;
  };
}

// ── v0.16 — Phase-3 caption enhancements ───────────────────────────
//
// Editorial overrides on top of Phase 1's per-segment caption track.
// The AI returns these via the buildCaptionEnhancementsPrompt pass;
// the consumer (buildCaptionTrackFromTranscript) reads them at track
// build time. Stored on ContentPiece.captionEnhancements; survives
// hydration so the user's enhancement work isn't lost on refresh.

export interface CaptionEnhancementSplit {
  /** Words[i ≤ afterWordIndex] go into the first sub-block; the rest go after. */
  afterWordIndex: number;
  /** ms relative to the segment's startMs where the split lands. */
  atRelativeMs: number;
}

export interface CaptionEnhancement {
  /** Index into masterFootage.transcript.segments. */
  segmentIndex: number;
  /** Per-word emphasis. Length must equal the segment's word count. */
  emphasis: boolean[];
  /** null = no split; otherwise 1-2 word-boundary splits within the segment. */
  split: CaptionEnhancementSplit[] | null;
}

// ── v0.17 — Phase-4 master change diff + auto-derive ───────────────
//
// When the user re-uploads / re-transcribes master video on a piece
// that already has scenes, we don't want to silently blow away the
// editorial work they did (handpicked compositions, uploaded assets).
// Instead we DIFF the new transcript against the old one and use the
// classification to decide what to preserve and what to re-derive.
// See packages/shared/src/utils/diffTranscripts.js for the algorithm
// and apps/web/src/lib/runFullDerivation.ts for the orchestrator.

/**
 * v0.17 — Diff classification for one segment of a re-uploaded master
 * transcript, against the prior transcript.
 *
 * - "kept":     text matches an old segment closely (similarity ≥ 0.85)
 *               AND timing is similar (durations within ±25%)
 * - "moved":    text matches but the segment is now at a notably
 *               different index in the reel (user re-recorded the
 *               same line in a different position)
 * - "modified": text is similar but not identical (similarity 0.55–0.85);
 *               same scene topically but different wording
 * - "added":    no comparable old segment; this is a new utterance
 * - "removed":  applied to OLD segments that have no comparable new
 *               segment; surfaced separately so the UI can show "your
 *               old scene-3 was dropped, here's its asset"
 */
export type TranscriptSegmentDiffKind =
  | "kept"
  | "moved"
  | "modified"
  | "added"
  | "removed";

export interface TranscriptSegmentDiff {
  kind: TranscriptSegmentDiffKind;
  /** Index in NEW transcript (undefined for "removed"). */
  newSegmentIndex?: number;
  /** Index in OLD transcript (undefined for "added"). */
  oldSegmentIndex?: number;
  /** 0..1 text similarity score for matched pairs (kept/moved/modified). */
  similarity?: number;
  /** Best-match old scene id (for newSegmentIndex's slot). Undefined for added. */
  oldSceneId?: string;
}

export interface MasterChangeDiff {
  /** Generated when the user re-uploads or re-transcribes after a piece has been generated once. */
  detectedAt: string;
  oldTranscriptCreatedAt?: string;
  newTranscriptCreatedAt?: string;
  /** One entry per NEW segment (kept|moved|modified|added) PLUS any removed-only entries at the end. */
  segments: TranscriptSegmentDiff[];
  /** True once the user has reviewed (or auto-resolved) this diff. */
  resolved: boolean;
  resolvedAt?: string;
}

/**
 * v0.17 — Auto-derivation policy. Stored on the piece so the user can
 * opt out of automatic re-derivation on re-upload (some advanced
 * users want full manual control). Default is "auto".
 *
 * - "auto":   run the full pipeline silently on every transcribe
 *             (default for first uploads; for re-uploads, only when no
 *             manual edits exist since last derivation)
 * - "ask":    detect and surface diff via the MasterChangeBanner, but
 *             don't auto-run; user clicks "Apply" to invoke
 * - "off":    never auto-run; the banner shows but the user must
 *             manually run the assembler pipeline
 */
export type AutoDerivePolicy = "auto" | "ask" | "off";

/**
 * v0.17 — One uploaded asset orphaned by a master-change diff.
 *
 * When a scene is classified `removed` and that scene had an
 * uploaded asset (imageRef or videoRef on any pane), we move the
 * file reference here instead of just dropping it. The IndexedDB
 * blob is NOT deleted — the user can drag the orphaned asset onto a
 * different scene's pane to keep their upload work. If they dismiss
 * the orphan, the file stays in IndexedDB until full piece deletion
 * (via deletePiece) reaps it.
 */
export interface OrphanedAsset {
  /** IndexedDB ref — the file is still in storage; we just don't have a scene pointing at it. */
  fileRef: string;
  /** Mime hint for the UI ("image/jpeg" / "video/mp4"). */
  fileMimeType?: string;
  /** Original scene context so the UI can label the asset. */
  fromSceneId: string;
  fromSceneIndex?: number;
  fromPaneSlot: "primary" | "secondary" | "tertiary";
  /** Original prompt — surfaced so the user can decide if this asset still fits anywhere. */
  originalPrompt?: string;
  orphanedAt: string;
}

/**
 * v0.18 — Per-piece overrides for the transcript-diff thresholds.
 * Defaults match the file-private constants in diffTranscripts.js
 * (SIM_KEPT = 0.85, SIM_MOD = 0.50, MOVED_GAP = 2).
 *
 * Surfaced in AssembleStep's "Advanced" disclosure so users whose
 * recordings consistently mis-classify can tune. Most users never
 * touch these.
 */
export interface DiffThresholds {
  /** 0.50 - 1.0, default 0.85. Above this similarity, segments classify as kept/moved. */
  simKept: number;
  /** 0.20 - simKept, default 0.50. Above this similarity (but below simKept), segments classify as modified. */
  simMod: number;
  /** 1 - 5, default 2. Index-shift threshold beyond which a kept segment reclassifies as moved. */
  movedGap: number;
}

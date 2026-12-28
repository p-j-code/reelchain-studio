// Public surface of @reelchain/shared.
//
// Anything not re-exported here is considered internal. Names below
// match the exact exports of the lifted .js files — verified via grep.

export * from "./types.js";

// ── Pure utilities (lifted verbatim from an earlier content-studio prototype) ──
export {
  computeHookScore,
  computeHookScoreForPiece,
  HOOK_SCORE_THRESHOLD,
  HOOK_SCORE_MAX,
  HOOK_SCORE_MIN,
} from "./utils/hookScore.js";

export {
  intToHindi,
  decimalToHindi,
  numberToHindi,
  convertNumbersToHindi,
  HINDI_NUMBERS_REFERENCE,
} from "./utils/hindiNumbers.js";

export {
  setSecret,
  getSecret,
  removeSecret,
  redactSecrets,
} from "./utils/secureStore.js";

export {
  parseIdeas,
  parseStoryboard,
  parseScriptTable,
  parseScriptFlexible,
  extractVoiceover,
  validateStoryboard,
  formatMs,
  copyToClipboard,
} from "./utils/parsers.js";

export {
  generateSceneId,
} from "./utils/sceneId.js";

// v0.37.0c — Phase 3. UI-facing resolvers for MasterFootage status
// machines. See utils/masterFootageStatus.ts for design rationale.
export {
  resolveExportMasterStatus,
  resolvePreviewProxyStatus,
  deriveEtaSeconds,
  isMasterFootageInflight,
  type UIExportMasterStatus,
  type UIPreviewProxyStatus,
} from "./utils/masterFootageStatus.js";

export {
  generateId,
  generatePieceId,
  generateAngleId,
} from "./utils/genId.js";

// v0.15 — transcriptToStoryboard removed: it produced scenes in the
// orphaned v0.13 composition shape that nothing in the app
// consumed. Phase 2 supersedes it.

// ── Data (constants used by both AI prompts and UI) ───────────────
export {
  HOOK_TEMPLATES,
  HOOK_DURATION_RANGE_MS,
  VISUAL_HINT_MOTION_OR_FACE_ENUM,
  isBlacklistedOpener,
} from "./data/hookTemplates.js";

export {
  CONSUMER_PILLARS,
  getConsumerPillar,
} from "./data/consumerPillars.js";

// v0.15 — getImagePrompt is still used by the Shot List page; it's
// re-exported direct from prompts.js now (the imagePrompts.js wrapper
// depended on the orphaned v0.13 COMPOSITION_TYPES module which is
// gone in Phase 2).
export {
  getImagePrompt,
  getCSSAnimationPrompt,
} from "./data/prompts.js";

export {
  getVideoPrompt,
  VIDEO_PROMPT_TARGETS,
  VIDEO_PROMPT_MOTIONS,
  VIDEO_PROMPT_STYLES,
} from "./data/videoPrompts.js";

export {
  getStockSearchGuide,
} from "./data/stockSearchGuide.js";

export {
  CONTENT_PILLARS,
  getPillarById,
  getResearchPrompt,
  getStoryboardPrompt,
  getScriptPrompt,
  getIdeationPromptByPillar,
  getScriptPromptByPillar,
  getSimplifyPrompt,
  getVoiceoverPrompt,
} from "./data/prompts.js";

export { BRAND } from "./data/brand.js";

// ── Creator Niches (generic, public-facing) ──────────────────────
export {
  CREATOR_NICHES,
  GOAL_OPTIONS,
  VOICE_OPTIONS,
  LANGUAGE_OPTIONS,
  PLATFORM_OPTIONS,
  getNicheById,
  getSubNicheById,
} from "./data/creatorNiches.js";

export {
  buildResearchPrompt,
} from "./data/researchPromptBuilder.js";

// ── v0.6: per-scene asset slot map + assembler prompt ────────────
//
// v0.15 — TREATMENT_SLOT_MAP / EXTENDED_TREATMENT_SLOTS /
// EXTRA_TREATMENT_SLOTS are gone (their per-treatment slot specs no
// longer drive the AssetsStep — slots derive from VisualSources).
// LEGACY_TREATMENT_MAP stays because the v0.14→v0.15 scene
// migration in migrateSceneToV15.js consults it to canonicalize
// pre-v0.6 ids before mapping to a Composition.
//
// The remaining helpers (canonicalTreatment, getRequiredSlotsForScene,
// isSceneAssetReady, getTreatmentSlotSpec) have been rewritten to
// understand both the v0.15 VisualSource shape AND the legacy
// scene.assetSlots shape, so existing consumers (Stepper, ShotList,
// AssembleStep status pills) keep working without surface changes.
export {
  LEGACY_TREATMENT_MAP,
  canonicalTreatment,
  getRequiredSlotsForScene,
  isSceneAssetReady,
  getTreatmentSlotSpec,
} from "./data/sceneTreatments.js";

export {
  buildImagePromptForSlot,
  buildVideoPromptForSlot,
  buildStockSearchForSlot,
  buildPromptForSlot,
} from "./data/assetPromptBuilders.js";

// v0.16 — file renamed from reelAssemblerPrompt.js → compositionPlannerPrompt.js
// (the file is JSON-only since Phase 2; the "assembler" name was a
// pre-Phase-2 holdover). Both buildAssemblerPrompt (deprecated alias)
// and buildCompositionPlannerPrompt (canonical) ship through v0.16
// for back-compat; v0.17 will drop the alias.
export {
  buildAssemblerPrompt,
  buildCompositionPlannerPrompt,
} from "./data/compositionPlannerPrompt.js";

// ── v0.9: piece-level styling (style + theme + fonts) ────────────
export {
  STYLE_PRESETS,
  getStylePreset,
  listStylePresets,
  resolvePieceStyleId,
} from "./data/stylePresets.js";

export {
  COLOR_THEMES,
  getColorTheme,
  listColorThemes,
  resolvePieceThemeId,
  resolveCaptionColors,
} from "./data/colorThemes.js";

export {
  FONT_OPTIONS,
  getFont,
  buildGoogleFontsUrl,
  resolvePieceDisplayFont,
  resolvePieceBodyFont,
} from "./data/fontOptions.js";

// ── v0.9.1: per-scene fine controls ──────────────────────────────
export {
  CAPTION_POSITIONS,
  FONT_SIZE_SCALES,
  ANIMATION_OVERRIDES,
  resolveSceneCaptionPosition,
  resolveSceneFontSizeScale,
  resolveSceneAnimation,
  countSceneOverrides,
} from "./data/sceneOverrides.js";

// ── v0.10: master video framing ──────────────────────────────────
export {
  REEL_ASPECT,
  IDENTITY_FRAMING,
  isValidFraming,
  defaultCenteredFraming,
  resolveFraming,
  snapTo916,
  clampFramingToBounds,
  framingToCssVars,
  formatFraming,
} from "./data/framing.js";

// ── v0.12: caption track parser (DUAL OUTPUT contract) ───────────
export {
  parseAssemblerOutput,
  deriveCaptionTrackFromHtml,
} from "./data/captionTrackParser.js";

// ── v0.14: caption template (overlay-only captions) ──────────────
export {
  CAPTION_TEMPLATES,
  CAPTION_TEMPLATE_LIST,
  DEFAULT_CAPTION_TEMPLATE_ID,
  CAPTION_BACKGROUND_MODES,
  CAPTION_TEXT_TRANSFORMS,
  CAPTION_WORD_REVEALS,
  CAPTION_EMPHASIS_STYLES,
  CAPTION_VERTICAL_ANCHORS,
  // v0.30 (Phase 2) — preset groups for the Caption Studio picker.
  CAPTION_TEMPLATE_GROUPS,
  getCaptionTemplate,
  resolveCaptionTemplate,
  resolveSceneCaption,
} from "./data/captionTemplates.js";

// ── v0.14: build a draft CaptionTrack from script lines ─────────
// (used as a fallback when no master transcript exists yet)
export {
  buildCaptionTrackFromScript,
} from "./utils/buildCaptionTrackFromScript.js";

// ── v0.13: transcription + scene-fitting (kept for v0.15) ────
export {
  buildTranscriptionPrompt,
  parseTranscriptResponse,
  transcribeWithGroq,
} from "./utils/transcriptionPrompt.js";

export {
  alignScenesToTranscript,
} from "./utils/alignScenesToTranscript.js";

export {
  fitScenesToDuration,
} from "./utils/fitScenesToDuration.js";
export { captionFromVoice } from "./utils/captionFromVoice.js";

export {
  computeFittedSceneTimeline,
  computeSeekSecForScene,
  masterSeekSecForReelTime,
  normalizeMasterDurationSec,
} from "./utils/sceneTimeline.js";

export {
  buildCaptionTrackFromTranscript,
} from "./utils/buildCaptionTrackFromTranscript.js";

// ── v0.15: composition renderer (replaces AI-emitted HTML) ───
export {
  renderSceneHtml,
  renderPieceHtml,
  defaultAssetPath,
  makeStoragePathContext,
  RENDERER_VERSION,
  hasCurrentRendererMarker,
  type RenderContext,
} from "./render/compositionRenderer.js";

export {
  buildBaseStyles,
  type BuildBaseStylesOpts,
  type StylePresetLike,
  type ColorThemeLike,
  type FramingRectLike,
} from "./render/baseStyles.js";

export {
  CSS_ANIMATION_LIBRARY,
  CSS_ANIMATION_OPTIONS,
  getCssAnimation,
  // v0.28.0d — content-length classes for anchored cards
  contentDensityClass,
  // v0.28.0e — schema-driven editor registry
  ANCHORED_CARD_PROP_SCHEMAS,
  // v0.29.0d — registry rename. CARD_PROP_SCHEMAS is the new name;
  // ANCHORED_CARD_PROP_SCHEMAS above is a deprecated back-compat
  // alias pointing at the same object. bucketTextLength is the
  // shared content-aware sizing helper that v29 cookbook cards
  // call in their render() to emit data-text-length.
  CARD_PROP_SCHEMAS,
  bucketTextLength,
  // v0.29.0k — Display labels for the 4 picker grouping categories.
  // Drives the collapsible <details> headers in SceneCard's
  // css_animation sub-picker and the section titles in
  // CardVisibilityModal. Single source of truth for the strings.
  CATEGORY_LABELS,
  // v0.29.0l — Per-card availability label for a given formatVersion.
  // Returns "" when the card is format-correct on this piece;
  // returns a short user-facing chip string otherwise (e.g.
  // "v29 only", "v28+ only", "v27+ only", "v26 legacy"). Used by
  // CardVisibilityModal to render the inline availability chip
  // next to each card row. Mirrors SceneCard's formatGatePass.
  cardAvailabilityNote,
} from "./render/cssAnimationLibrary.js";
export type {
  // v0.28.0d
  AnchoredCardId,
  ContentDensityClass,
  // v0.28.0e
  AnchoredPropField,
  AnchoredPropFieldType,
  // v0.29.0d — union of every id present in CARD_PROP_SCHEMAS
  // (the 8 anchored ids plus bigstat-takeover + stamp-verdict).
  EditableCardId,
} from "./render/cssAnimationLibrary.js";

export type { CssAnimationDef } from "./render/renderTypes.js";

// ── v0.32 Phase A1: AI CSS animation runtime plumbing ─────────────
//
// Re-exported here (rather than left as deep imports) because the
// web app's tsconfig "paths" map points @reelchain/shared at a
// single index file — deep paths like
// @reelchain/shared/render/aiAnimationAdapter.js would type-check-
// fail. The Vite dev resolver does handle deep paths (via its
// alias), but tsc does not, so the package boundary stays
// "everything through the index" to keep both bundler and
// typecheck happy.
//
// Consumers today:
//   - apps/web/src/store/aiAnimations.ts  → AiCssAnimationV1
//   - apps/web/src/main.tsx               → setAiAnimations,
//                                           adaptAiToDef,
//                                           CssAnimationDef (above)
//
// The registry's getAiAnimation / listAiAnimationIds /
// _resetAiAnimationsForTesting stay INSIDE the shared package
// (used only by cssAnimationLibrary.ts and Phase A1 smoke tests
// that import directly by file path), so they're not re-exported
// here.
export type { AiCssAnimationV1 } from "./render/aiAnimationTypes.js";
export { AI_ANIMATION_V1_SCHEMA_VERSION } from "./render/aiAnimationTypes.js";
export { adaptAiToDef } from "./render/aiAnimationAdapter.js";
export { setAiAnimations } from "./render/aiAnimationsRegistry.js";

// v0.32 Phase A4 — sanitizer types reachable through the package
// index for the same "no deep paths" reason as the A1 exports above.
// The runtime `validateAndSanitize` and its result/reason types are
// the security boundary every A4 ingress consults; surfacing them
// here keeps the web app's import sites uniform with the rest of
// `@reelchain/shared`.
export { validateAndSanitize } from "./render/aiAnimationSanitizer.js";
export type {
  ValidationGate,
  ValidationReason,
  SanitizerResult,
} from "./render/aiAnimationSanitizer.js";

// ── v0.15: scene migration v0.14 → v0.15 (composition + visual sources)
export {
  migrateSceneToV15,
  migratePieceScenesToV15,
} from "./data/migrateSceneToV15.js";

// ── v0.15: composition plan parser (replaces parseAssemblerOutput
//          for the new JSON-only AI contract) ───────────────
export {
  parseCompositionPlan,
  type CompositionPlanEntry,
  // v0.27.7 — diversity validator + revision-pass prompt builder.
  // Used by runFullDerivation Stage 1 to catch editorially-flat
  // plans (over-used composition family, monotonous runs, missing
  // graphic CTA) and run a single revision turn. Pure functions;
  // safe to import in tests.
  validateCompositionDiversity,
  buildDiversityRevisionPrompt,
  compositionFamily,
  // v0.27.8 — kind-diversity floor function. Public so tests and
  // future planners can reason about how many non-master primary
  // scenes a reel needs.
  nonMasterFloor,
  type DiversityViolation,
  type DiversityReport,
  // v0.27.6b — template-first plan parser. Used for v27 pieces; v26
  // pieces continue to call parseCompositionPlan (above) on the
  // composition-and-card wire format. The two parsers have different
  // return types — see compositionPlanParser.ts for the rationale.
  parseV27Plan,
  // v0.28.0c — explicit alias for v28 piece parsing.
  // parseV28Plan(raw) === parseV27Plan(raw, "v28"). Adds anchor-
  // coord clamping, anchored-template stripping for non-anchored
  // templates, and lenient unknown-template fallback.
  parseV28Plan,
  // v0.28.0c — anchored-template registry + helper. Single source of
  // truth for "is this template anchored?" used by the parser, the
  // classifier, and (in v0.29+) the storyboard UI.
  ANCHORED_TEMPLATES,
  isAnchoredTemplate,
  // v0.29.0q — asset-template registry + helper + v28/v29-aware
  // diversity validator. Closes the v28/v29 cookbook gap where no
  // template emitted ai_image / stock_image / ai_video / stock_video.
  // PipelineRunner uses validateV28PlanDiversity + the revision-prompt
  // builder to enforce a non-zero asset-pane floor on 6+ scene reels;
  // mirrors the v0.27.7/v0.27.8 v26 path shape-for-shape.
  ASSET_TEMPLATES,
  isAssetTemplate,
  validateV28PlanDiversity,
  buildV28DiversityRevisionPrompt,
  type V28PlanDiversityViolation,
  type V28PlanDiversityReport,
  type V27PlanEntry,
  type V27ParsedPlanEntry,
  type V27ParseResult,
} from "./data/compositionPlanParser.js";

// ── v0.27.6a: Visual System 1.0 templates ────────────────────────
//
// Five named planner-only presets (Decision 1 = B). Templates expand
// to standard Scene shapes (composition + primary [+ secondary] +
// mood + captionPosition) inside the classifier; the renderer never
// sees a template name. The auto-derive in StoryboardStep classifies
// each script line into a template; v0.27.6b will teach the same
// thinking to the AI planner.
export {
  SCENE_TEMPLATES,
  listSceneTemplates,
  expandTemplate,
  type SceneTemplate,
  type SceneTemplateName,
  type TemplateInputs,
  type ExpandedSceneFields,
} from "./data/sceneTemplates.js";

export {
  classifyTemplate,
  positionFromIndex,
  extractKeyPhrase,
  extractPair,
  extractDataRows,
  deriveEyebrow,
  type ClassifierResult,
  type ScenePosition,
} from "./data/templateClassifier.js";

// ── v0.31.0p — Cookbook reel-template blueprints ─────────────────
//
// Five cookbook reel templates (Gyan / Comparison / Festival / News
// / Myth-bust) map to ordered SceneTemplate sequences via the
// blueprints below. The planner emits a piece-level
// recommendedReelTemplate hint; the IdeationStep banner surfaces it
// and offers an "Apply Blueprint" action that seeds the storyboard
// from the matching blueprint. Normaliser collapses casing/separator
// variants ("Gyan" / "myth-bust" / "  News  ") to canonical names;
// unknowns drop silently to undefined.
//
// ReelTemplateName itself is declared in types.ts (so ContentPiece
// can reference it without a circular import) and re-exported here
// for ergonomics alongside the blueprint surface.
export {
  REEL_TEMPLATE_BLUEPRINTS,
  REEL_TEMPLATE_DISPLAY_NAMES,
  REEL_TEMPLATE_NAMES,
  normalizeReelTemplateName,
  getBlueprintBeatCount,
  type ReelBlueprintBeat,
  type ReelTemplateBlueprint,
} from "./data/reelTemplateBlueprints.js";

// ── v0.16: Phase-3 — asset-prompt + caption-enhancement planners ─
//
// Three small AI prompts orchestrated by the AssembleStep
// PipelineRunner. Each is a thin JSON-output prompt with a paired
// permissive parser. None of them ever returns HTML or caption text;
// they return editorial flags only.
export {
  buildAssetPromptPlannerPrompt,
  ASSET_PROMPTS_DELIMITER_STRING,
} from "./data/assetPromptPlannerPrompt.js";

export {
  parseAssetPrompts,
  type AssetPromptEntry,
  type AssetPromptKind,
  type AssetPromptPaneSlot,
  type AssetPromptsParseResult,
} from "./data/assetPromptsParser.js";

export {
  buildCaptionEnhancementsPrompt,
  CAPTION_ENHANCEMENTS_DELIMITER_STRING,
} from "./data/captionEnhancementsPrompt.js";

export {
  parseCaptionEnhancements,
  type CaptionEnhancement as CaptionEnhancementParsed,
  type CaptionEnhancementSplit as CaptionEnhancementSplitParsed,
  type CaptionEnhancementsParseResult,
} from "./data/captionEnhancementsParser.js";

// ── v0.17: Phase-4 — master-change diff + 3-way scene merge ──────
//
// `diffTranscripts` classifies each new-transcript segment against
// the prior transcript (kept | moved | modified | added | removed).
// `mergeScenesWithDiff` applies that diff to the existing scenes,
// preserving editorial state on matched scenes and emitting
// OrphanedAsset entries for uploads on dropped scenes. The web app's
// `runFullDerivation` orchestrator wires both into the master-upload
// trigger; the shared utils themselves are pure and dependency-free.
export {
  diffTranscripts,
  summarizeDiff,
  DEFAULT_DIFF_THRESHOLDS,
} from "./utils/diffTranscripts.js";

export {
  mergeScenesWithDiff,
  buildScenesFromFirstUploadTranscript,
} from "./utils/mergeScenesWithDiff.js";

// ── v0.33 Phase B0: vault contract ───────────────────────────────
//
// Surfaced through the package index because @reelchain/web's
// tsconfig (and the project-wide "everything through the index"
// convention; see lines 320–325 above) doesn't resolve deep paths
// like @reelchain/shared/vault/vaultTypes. Phase B1's
// manifestSchema.ts + createBackup.ts + restoreBackup.ts consume
// these names from the index.
export {
  VAULT_SCHEMA_VERSION,
  VAULT_PIECE_META_SCHEMA_VERSION,
  VAULT_SHA256_HEX_REGEX,
} from "./vault/vaultTypes.js";
export type {
  VaultManifest,
  VaultPieceIndexEntry,
  VaultAiAnimationIndexEntry,
  VaultPieceMeta,
} from "./vault/vaultTypes.js";

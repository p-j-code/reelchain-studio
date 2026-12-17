// apps/web/src/store/piece/migrationCallback.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts.
//
// The two callbacks Zustand's persist middleware needs:
//
//   - runStoreMigration: the version-based migration walker that
//     bumps persisted pieces from older shape to the current one.
//     Currently handles fromVersion 0–9, all changes preserved
//     verbatim from the pre-phaseD1 file (the migration math is
//     load-bearing — captionScaleMigration.smoke.mjs et al. pin
//     it). Idempotent gating flags (captionScaleMigratedV2,
//     captionEngineV2, rendererFormatVersion) survive untouched.
//
//   - mergeStoreState: rebuilds the `piece` mirror on hydration
//     from persisted pieces[currentPieceId], and heals a stale
//     currentPieceId by falling back to the most-recently-updated
//     piece in the map.
//
// Both functions take the persisted snapshot and either:
//   - return the migrated `{ ...persisted, pieces }` partial
//     (Zustand will pass this into the merge step), OR
//   - return the full hydrated state with the piece mirror
//     recomputed (merge step).
//
// Cross-key v0.4 → v0.5 migration lives in `../migrate.ts` (the
// migrateLegacyPieceStore() script). That's a separate concern —
// it manipulates localStorage keys before the persist middleware
// reads, while this file handles in-key version bumps. See the
// header on apps/web/src/store/migrate.ts.

import {
  migratePieceScenesToV15,
  type ContentPiece,
  type Scene,
} from "@reelchain/shared";

import { mostRecentlyUpdated } from "./coreSlice.js";
import type { PieceStore } from "./index.js";

/** Version-based migration walker. Mirrors the pre-phaseD1 inline
 *  `migrate:` callback exactly. Returns the migrated persisted
 *  snapshot for Zustand to feed into `merge`. */
export function runStoreMigration(
  persistedUnknown: unknown,
  fromVersion: number,
): Partial<PieceStore> {
  // v0.13 → v0.14: every piece gets captionTemplateId =
  //                "broadcast-tight" if missing.
  // v0.14 → v0.15: every scene's composition + primary is
  //                backfilled from its treatment + assetSlots.
  // v0.15 → v0.16: default AssemblerState.
  // v0.16 → v0.17: default autoDerivePolicy.
  const persisted = (persistedUnknown ?? {}) as Partial<{
    pieces: Record<string, ContentPiece>;
    currentPieceId: string;
  }>;
  let pieces = persisted.pieces ?? {};

  if (fromVersion < 1) {
    const next: Record<string, ContentPiece> = {};
    for (const [id, p] of Object.entries(pieces)) {
      next[id] = {
        ...p,
        captionTemplateId: p.captionTemplateId ?? "broadcast-tight",
      };
    }
    pieces = next;
  }

  if (fromVersion < 2) {
    const next: Record<string, ContentPiece> = {};
    for (const [id, p] of Object.entries(pieces)) {
      next[id] = migratePieceScenesToV15(p) as ContentPiece;
    }
    pieces = next;
  }

  if (fromVersion < 3) {
    // v0.15 → v0.16: default AssemblerState. Pieces that already
    // have an assembledReel get { stage: "ready" }; pieces that
    // don't get { stage: "idle" }. Pre-existing assemblerState
    // (none in v0.15 but defensive) is preserved.
    const next: Record<string, ContentPiece> = {};
    for (const [id, p] of Object.entries(pieces)) {
      if (p.assemblerState) {
        next[id] = p;
        continue;
      }
      next[id] = {
        ...p,
        assemblerState: {
          stage: p.assembledReel ? "ready" : "idle",
        },
      };
    }
    pieces = next;
  }

  if (fromVersion < 4) {
    // v0.16 → v0.17: default autoDerivePolicy = "auto" so the
    // user gets the new "drop master → reel in 10 seconds"
    // path on existing pieces too. Pieces with an explicit
    // policy (impossible in v0.16 but defensive) are preserved.
    // pendingMasterChange and orphanedAssets are NOT backfilled
    // — undefined on existing pieces is the correct value.
    const next: Record<string, ContentPiece> = {};
    for (const [id, p] of Object.entries(pieces)) {
      if (p.autoDerivePolicy) {
        next[id] = p;
        continue;
      }
      next[id] = { ...p, autoDerivePolicy: "auto" };
    }
    pieces = next;
  }

  if (fromVersion < 5) {
    // v0.17 → v0.18: purely additive. Phase-5 introduces three
    // new optional fields (Scene.lastEditedAt, ContentPiece.
    // diffThresholds, AssemblerState.progress) that all default
    // to undefined on existing pieces. We deliberately do NOT
    // backfill any of them:
    //   - lastEditedAt: existing scenes have no recorded edits
    //     before v0.18 was deployed; hasManualEditsSince
    //     correctly returns false when the timestamp is absent.
    //   - diffThresholds: undefined falls through to defaults
    //     in diffTranscripts at use time. No behavior change.
    //   - assemblerState.progress: undefined; the next
    //     auto-derivation populates it.
    // The migration is therefore a pass-through; the version
    // bump alone is what matters (it stops Zustand from
    // re-running the v0.16/v0.17 migrations on hydration).
  }

  if (fromVersion < 6) {
    // v0.24 → v0.25 (Phase 13): caption preset DEFAULTS
    // changed for the lower-third group (broadcast-tight,
    // cinematic, bold-lower-third). Existing pieces may carry
    // `captionTemplateOverrides` that were set to the OLD
    // defaults — the user never opened the studio panel; the
    // overrides were either authored by an earlier path or
    // existed by accident. With the new defaults, those
    // overrides now actively pin the OLD values on top of the
    // NEW preset, defeating the bug fix.
    //
    // Strategy: walk each piece. If captionTemplateOverrides
    // has ONLY fields whose values exactly match the OLD
    // preset defaults for that piece's captionTemplateId,
    // clear the overrides entirely. Otherwise (at least one
    // override differs from the old default — i.e. the user
    // genuinely customized at some point), preserve all
    // overrides. The check is an AND across every key in
    // `overrides` — if even one key holds a non-old-default
    // value, the entire overrides object survives.
    //
    // Conservative by design. The user's diamond piece
    // (the one that motivated Phase 13) probably has
    // `captionTemplateOverrides: undefined`, so this
    // migration is a no-op for it — they get the new
    // defaults via the absence of overrides. The migration
    // primarily protects pieces in QA / older test data
    // where overrides may have been baked in.
    const OLD_LOWER_THIRD_DEFAULTS: Record<
      string,
      Record<string, unknown>
    > = {
      "broadcast-tight": {
        maxWidthPct: 78,
        paddingX: 16,
        verticalAnchor: "lower-third",
      },
      cinematic: {
        maxWidthPct: 82,
        paddingX: 12,
        verticalAnchor: "lower",
      },
      "bold-lower-third": {
        maxWidthPct: 86,
        paddingX: 18,
        verticalAnchor: "lower-third",
      },
    };

    const next: Record<string, ContentPiece> = {};
    for (const [id, p] of Object.entries(pieces)) {
      const overrides = p.captionTemplateOverrides;
      const presetId = p.captionTemplateId;

      // Skip if no overrides to evaluate, or preset isn't in
      // the lower-third group (letterbox-hero / minimal /
      // unknown ids → leave alone).
      if (
        !overrides ||
        !presetId ||
        !(presetId in OLD_LOWER_THIRD_DEFAULTS)
      ) {
        next[id] = p;
        continue;
      }

      const oldDefaults = OLD_LOWER_THIRD_DEFAULTS[presetId];
      const overrideKeys = Object.keys(overrides) as Array<
        keyof typeof overrides
      >;

      // Empty overrides object (no keys at all) is a no-op
      // already; let the absence of fields produce defaults.
      if (overrideKeys.length === 0) {
        next[id] = { ...p, captionTemplateOverrides: undefined };
        continue;
      }

      // Every override key must (a) be one we tracked old
      // defaults for AND (b) exactly equal the old default.
      // If ANY key fails either condition, the user's
      // customizations are preserved wholesale.
      const allMatchOld = overrideKeys.every((k) => {
        const stored = overrides[k];
        const oldVal = oldDefaults[k as string];
        return oldVal !== undefined && stored === oldVal;
      });

      if (allMatchOld) {
        // Stale overrides — clear so the new defaults apply.
        next[id] = { ...p, captionTemplateOverrides: undefined };
      } else {
        // Genuine customization (or a mix) — preserve
        // verbatim. The new defaults still apply for any
        // field NOT present in overrides.
        next[id] = p;
      }
    }
    pieces = next;
  }

  // v0.25.20 → v0.25.21 (store version 6 → 7): caption-scale
  // migration.
  //
  // Phase 2d restructured AssembleStep so the CaptionOverlay
  // renders inside ReelPreview's logical-1080×1920 wrapper.
  // Pre-v0.25.21 the overlay sized itself against the visible-
  // frame container (~360px-wide), so user-tuned font sizes
  // like `fontSizePx: 64` rendered at 64 absolute pixels in a
  // 360-wide preview (≈17.8% of frame width) and at 64 pixels
  // in a 1080-wide export canvas (≈5.9% — visibly ⅓ the size).
  // Post-fix the overlay is sized at logical 1080 in both
  // contexts, so 64px = 5.9% in BOTH preview and export — but
  // existing pieces' tuned values were calibrated for the
  // ⅓-as-big-on-export world.
  //
  // Multiplying every overrride field that's measured in CSS
  // pixels by 3 maintains visual continuity for users:
  //   - Preview keeps showing captions at the size users tuned
  //     them to (because the new logical-1080 framing scales
  //     down by 1/3 visibly, and 64*3=192 logical scales to
  //     64 visible — same as before).
  //   - Export now matches preview (192 logical at 1080
  //     captures = 192/1080 = 17.8% of frame, the size users
  //     intended).
  //
  // Per-piece + per-scene fields touched (each missing →
  // skipped, not zeroed):
  //   piece.captionTemplateOverrides.fontSizePx
  //   piece.captionTemplateOverrides.paddingX
  //   piece.captionTemplateOverrides.paddingY
  //   scene.captionOverrides.fontSizePx
  //   scene.captionOverrides.paddingX
  //   scene.captionOverrides.paddingY
  //
  // Idempotency: gated on `piece.captionScaleMigratedV2` —
  // migration only runs on pieces missing the flag, then
  // sets it. Pieces opened twice (or pieces with no overrides
  // at all) get the flag set to true once and never re-
  // migrated. The `lineHeight`/`letterSpacing` fields aren't
  // pixel-measured (unitless number / em-relative string)
  // and don't need migration. Same for `wordRevealMs` (time
  // not size) and `verticalOffsetPct` (percent of frame —
  // dimensionless to scale).
  if (fromVersion < 7) {
    const SCALE = 3;
    const next: Record<string, ContentPiece> = {};
    for (const [id, p] of Object.entries(pieces)) {
      if (p.captionScaleMigratedV2) {
        next[id] = p;
        continue;
      }
      // Guard: mirrors migratePieceScenesToV15's idiom — stamp the flag
      // and skip the scene transform when storyboard or scenes is absent
      // or non-array (corrupt piece, partial write, legacy format).
      if (!Array.isArray(p.storyboard?.scenes)) {
        next[id] = { ...p, captionScaleMigratedV2: true };
        continue;
      }
      const ov = p.captionTemplateOverrides;
      const scaledOv = ov
        ? {
            ...ov,
            ...(typeof ov.fontSizePx === "number"
              ? { fontSizePx: ov.fontSizePx * SCALE }
              : {}),
            ...(typeof ov.paddingX === "number"
              ? { paddingX: ov.paddingX * SCALE }
              : {}),
            ...(typeof ov.paddingY === "number"
              ? { paddingY: ov.paddingY * SCALE }
              : {}),
          }
        : ov;
      const scaledScenes = p.storyboard.scenes.map((scene) => {
        const sov = scene.captionOverrides;
        if (!sov) return scene;
        return {
          ...scene,
          captionOverrides: {
            ...sov,
            ...(typeof sov.fontSizePx === "number"
              ? { fontSizePx: sov.fontSizePx * SCALE }
              : {}),
            ...(typeof sov.paddingX === "number"
              ? { paddingX: sov.paddingX * SCALE }
              : {}),
            ...(typeof sov.paddingY === "number"
              ? { paddingY: sov.paddingY * SCALE }
              : {}),
          },
        };
      });
      next[id] = {
        ...p,
        captionTemplateOverrides: scaledOv,
        storyboard: { ...p.storyboard, scenes: scaledScenes },
        captionScaleMigratedV2: true,
      };
    }
    pieces = next;
  }

  if (fromVersion < 8) {
    // v0.26.2 → v0.26.3: stamp every existing piece with
    // rendererFormatVersion = "v26". Pieces shipped before
    // v0.26.3 have no such field; the renderer treats undefined
    // as "v26" defensively, but stamping the field eagerly
    // means v0.27.0's renderer branch can rely on the value
    // being present on every piece in the store.
    //
    // Newly-created pieces in v0.26.3 also start at "v26"
    // (see newPiece). v0.27.0's "Refresh design" action will
    // bump a piece to "v27" explicitly when the user opts in.
    //
    // This is a pure tag-only migration: no other field is
    // touched, so byte-identical render output is preserved.
    const next: Record<string, ContentPiece> = {};
    for (const [id, p] of Object.entries(pieces)) {
      next[id] = {
        ...p,
        rendererFormatVersion: p.rendererFormatVersion ?? "v26",
      };
    }
    pieces = next;
  }

  if (fromVersion < 9) {
    // v0.29 → v0.30 (Phase 1): caption engine v2 marker.
    //
    // Stamps `captionEngineV2: true` on every existing piece.
    // The flag exists not to gate the new CaptionTemplate /
    // SceneCaptionOverrides fields (those are data-driven —
    // optional fields with preservation-of-existing-rendering
    // defaults in the overlay), but to give the overlay an
    // unambiguous branch point for the staggered-layout DOM
    // structure (one <div> per visual line, used by the new
    // storyteller-serif / storyteller-brand presets).
    //
    // Why a tag-only migration rather than a no-op: future
    // work (Phase 2 / Phase 3) may want to distinguish pieces
    // authored against the v0.30 caption schema from those
    // hydrated through this migration. Stamping eagerly here
    // means subsequent code can rely on the flag being
    // present on every piece in the store — no defensive
    // `?? false` lookups at use sites.
    //
    // Existing CaptionTemplate fields and override values
    // are NOT touched. Existing pieces continue to render
    // byte-identical to v0.29:
    //   - The 5 historical presets unchanged in
    //     captionTemplates.js.
    //   - The 8 new fields on CaptionTemplate
    //     (fontStyle, tiltDeg, layoutMode, emphasisScale,
    //     emphasisDisplay, emphasisColor, dropShadow,
    //     activeWord, horizontalAlign) are all optional;
    //     `?? default` fallbacks in computeCardStyle /
    //     computeWordStyle preserve current behaviour for
    //     any piece that doesn't set them.
    //   - The new "framed" background mode is additive on
    //     the union — pieces that don't set
    //     backgroundMode:"framed" never hit the new switch
    //     case.
    //
    // Idempotency: `captionEngineV2: p.captionEngineV2 ??
    // true` so re-running the migration is a no-op for
    // already-stamped pieces.
    const next: Record<string, ContentPiece> = {};
    for (const [id, p] of Object.entries(pieces)) {
      next[id] = {
        ...p,
        captionEngineV2: p.captionEngineV2 ?? true,
      };
    }
    pieces = next;
  }

  if (fromVersion < 10) {
    pieces = applyV10Migration(pieces as Record<string, unknown>) as Record<
      string,
      ContentPiece
    >;
  }

  return {
    ...persisted,
    pieces,
  } as Partial<PieceStore>;
}

/** Pure v10 migration step: stamps `sfx: []` on pieces missing it
 *  and `outTransition: null` on every scene missing it. Safe against
 *  malformed pieces (missing storyboard / non-array scenes). */
export function applyV10Migration(
  pieces: Record<string, unknown>,
): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [id, p] of Object.entries(pieces)) {
    const piece = p as Record<string, unknown>;
    const storyboard = piece?.storyboard as
      | Record<string, unknown>
      | undefined;
    const scenes = storyboard?.scenes;
    if (!Array.isArray(scenes)) {
      next[id] = { ...piece, sfx: (piece.sfx as unknown[]) ?? [] };
      continue;
    }
    next[id] = {
      ...piece,
      sfx: (piece.sfx as unknown[]) ?? [],
      storyboard: {
        ...storyboard,
        scenes: scenes.map((s: Scene) => ({
          ...s,
          outTransition: s.outTransition ?? null,
        })),
      },
    };
  }
  return next;
}

/** Custom merge: rebuild the `piece` mirror from persisted state.
 *  Without this, hydration would leave `piece` pointing at the
 *  initial-state placeholder while `pieces` has the real data.
 *
 *  Also heals a stale `currentPieceId` (e.g., the user deleted
 *  the previously-current piece on another device and the synced
 *  pointer no longer resolves) by falling back to the most-
 *  recently-updated piece in the map, or "" when the library is
 *  empty. */
export function mergeStoreState(
  persistedUnknown: unknown,
  current: PieceStore,
): PieceStore {
  const persisted = (persistedUnknown ?? {}) as Partial<{
    pieces: Record<string, ContentPiece>;
    currentPieceId: string;
  }>;
  const pieces = persisted.pieces ?? {};
  let currentPieceId = persisted.currentPieceId ?? "";
  // Heal stale pointer: if currentPieceId references a piece that
  // no longer exists, fall back to most-recent or empty.
  if (currentPieceId && !pieces[currentPieceId]) {
    currentPieceId = mostRecentlyUpdated(pieces)?.id ?? "";
  }
  const piece = pieces[currentPieceId] ?? current.piece;
  return { ...current, pieces, currentPieceId, piece };
}

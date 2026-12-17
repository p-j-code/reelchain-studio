// apps/web/src/store/piece/storyboardHelpers.ts
//
// v0.38-phaseD1 — extracted VERBATIM from the monolithic
// store/piece.ts (lines 697–1061 of the pre-phaseD1 file). These
// are the pure-function helpers that applyCompositionPlan and
// applyV27CompositionPlan dispatch through; they have no store
// access and no side effects beyond returning new Scene values.
//
// The phase D1 contract is no behaviour change; any deviation here
// would silently alter what the composition plan parsers produce
// in the storyboard. Two `getPieceIdFromBlobKey` /
// `isUserUploadedPolaroidImage` helpers are file-private (same as
// in the pre-phaseD1 file); only `applyPlanEntryToScene` and
// `applyV27PlanEntryToScene` are exported.
//
// Lifted here (rather than left inline in storyboardSlice.ts) so
// the slice file stays under the 700-line cap. See the phase D1
// plan's "Out of scope" note: when a slice exceeds the cap, the
// remedy is extracting helpers into a sibling file rather than
// splitting the slice.

import type {
  CompositionPlanEntry,
  Scene,
  V27ParsedPlanEntry,
  VisualSource,
  VisualSourceKind,
} from "@reelchain/shared";

/**
 * v0.15 — apply one CompositionPlanEntry to a scene non-destructively.
 *
 * Replaces:
 *   - composition (always, when entry has it)
 *   - primary.kind / secondary.kind / tertiary.kind (when entry has them)
 *
 * v0.23 (Phase 11) — additionally replaces, for any pane whose
 * resulting kind is "css_animation":
 *   - cssAnimationId   — pinned to the entry's *Animation field, or
 *                        defaulted to "caption-card-bg" if the AI
 *                        shipped a `kind: "css_animation"` without
 *                        the matching *Animation. Mirrors the
 *                        parser's default + the renderer's
 *                        defensive fallback.
 *   - cssAnimationProps — pinned to the entry's *AnimationProps if
 *                        present; OTHERWISE explicitly cleared to
 *                        undefined so the renderer falls back to
 *                        the new animation's defaultProps. Old
 *                        props were authored for a different
 *                        animation — preserving them produces
 *                        nonsensical interior content.
 *
 * PRESERVES (does NOT overwrite):
 *   - imageRef / videoRef (the user's actual uploads)
 *   - imagePrompt / videoPrompt / stockSearchQuery
 *   - kenBurns / objectFit / fitFocus
 *   - fileMeta (the upload's metadata is sacred)
 *   - cssAnimationId / cssAnimationProps when kind is NOT
 *     "css_animation" (no reason to disturb stored animation
 *     state on a pane that's now an image / video / master)
 *
 * Rationale: the AI is choosing the layout / kind, but the user has
 * already done the upload work. A re-run of "Generate Reel" must
 * never silently throw away an uploaded asset. The v0.23 extension
 * is symmetric: when the AI's plan picks a CSS animation, the
 * animation id and its props belong to the AI's pick — old
 * (different-animation) props would be wrong for the new card.
 */
export function applyPlanEntryToScene(
  sc: Scene,
  entry: CompositionPlanEntry,
): Scene {
  const composition = entry.composition ?? sc.composition ?? "solo";
  const next: Scene = {
    ...sc,
    composition: composition as Scene["composition"],
  };

  function patchPane(
    existing: VisualSource | undefined,
    newKindRaw: string | undefined,
    newAnimationId: string | undefined,
    newAnimationPropsProvided: boolean,
    newAnimationProps: Record<string, unknown> | undefined,
    newLook: string | undefined,
  ): VisualSource | undefined {
    // No new kind → leave the pane alone (preserves existing uploads).
    if (!newKindRaw) return existing;

    // Resolve the merged pane: keep imageRef / videoRef / fileMeta /
    // imagePrompt / etc.; only the kind and (when applicable) the
    // animation fields are touched.
    const merged: VisualSource = existing
      ? existing.kind === newKindRaw
        ? { ...existing }
        : { ...existing, kind: newKindRaw as VisualSourceKind }
      : { kind: newKindRaw as VisualSourceKind };

    // v0.23 — animation fields. Only meaningful when the resulting
    // kind is "css_animation". For any other kind we leave the
    // animation fields alone (they're irrelevant; the renderer
    // ignores them on non-animation panes).
    if (merged.kind === "css_animation") {
      merged.cssAnimationId = newAnimationId ?? "caption-card-bg";
      if (newAnimationPropsProvided) {
        merged.cssAnimationProps = newAnimationProps;
      } else {
        // The AI didn't ship props for this animation. Old props on
        // `existing` were authored for a DIFFERENT animation —
        // keeping them would feed (e.g.) numbered-list { items }
        // into a now-comparison-chips pane, producing a broken
        // card. Clear so the renderer falls through to the
        // animation's defaultProps.
        merged.cssAnimationProps = undefined;
      }
      // v0.26 (Phase 1) — apply the look for this css_animation pane.
      // Mirrors the props handling: when newLook is defined, write
      // it; when undefined, clear any stale look from a previous
      // (different-card) selection — like props, an old look on
      // `existing` was authored for a DIFFERENT animation and
      // probably isn't supported by the new card. Clearing preserves
      // the renderer's "fall back to editorial" path. (The parser's
      // resolveLookId already guarantees newLook is either undefined
      // or in the new card's supportedLooks.)
      if (newLook !== undefined) {
        merged.cssAnimationLook = newLook;
      } else {
        delete merged.cssAnimationLook;
      }
    }

    return merged;
  }

  // primary always exists post-migration; default to master_video.
  const basePrimary: VisualSource = sc.primary ?? { kind: "master_video" };
  const newPrimary = patchPane(
    basePrimary,
    entry.primaryKind,
    entry.primaryAnimation,
    entry.primaryAnimationProps !== undefined,
    entry.primaryAnimationProps,
    entry.primaryLook,
  );
  if (newPrimary) next.primary = newPrimary;

  // secondary / tertiary: only set when the new composition needs
  // them OR the user already had them. Strip them when composition
  // is "solo" so an unused pane doesn't linger.
  if (composition === "solo") {
    delete next.secondary;
    delete next.tertiary;
  } else {
    const baseSecondary = sc.secondary;
    const newSecondary = patchPane(
      baseSecondary,
      entry.secondaryKind,
      entry.secondaryAnimation,
      entry.secondaryAnimationProps !== undefined,
      entry.secondaryAnimationProps,
      entry.secondaryLook,
    );
    if (newSecondary) next.secondary = newSecondary;

    if (composition === "split_thirds") {
      const baseTertiary = sc.tertiary;
      const newTertiary = patchPane(
        baseTertiary,
        entry.tertiaryKind,
        entry.tertiaryAnimation,
        entry.tertiaryAnimationProps !== undefined,
        entry.tertiaryAnimationProps,
        entry.tertiaryLook,
      );
      if (newTertiary) next.tertiary = newTertiary;
      else if (!baseTertiary) next.tertiary = { kind: "none" };
    } else {
      delete next.tertiary;
    }
  }

  return next;
}

/**
 * v0.27.6b — Apply one V27ParsedPlanEntry to a scene non-destructively.
 *
 * The v27 entry already carries the EXPANDED Scene fields
 * (composition + primary [+ secondary] + mood + captionPosition +
 * planRationale) — `parseV27Plan` ran the template through
 * SCENE_TEMPLATES[name].expandToScene before this point. So this
 * helper is structurally simpler than `applyPlanEntryToScene` (the
 * v26 path): no kind / animation / props / look fork to assemble.
 *
 * Preservation contract — same intent as v26:
 *   - If the new pane's KIND matches the existing pane's KIND AND
 *     the existing pane has an imageRef / videoRef, we keep the
 *     existing pane unchanged. The user's upload survives even
 *     when the planner picked a kind that matches what's already
 *     attached. (For css_animation panes this is moot because
 *     animations don't have imageRef / videoRef; the new pane's
 *     animation id / props win.)
 *   - If the new KIND differs, we replace the pane wholesale —
 *     the old upload was for a different kind anyway.
 *   - If the new composition is "solo", we strip secondary /
 *     tertiary so unused panes don't linger.
 *
 * Other Scene fields (voice, visualBrief, durationSec, captionOverrides,
 * lastEditedAt, asset metadata) are untouched. The plan is
 * EDITORIAL — it doesn't override the script or user's recordings.
 */
// v0.28.0e — Helpers for the polaroid user-upload preservation rule
// in applyV27PlanEntryToScene below.
//
// PolaroidImageEditor stores uploaded photos in IndexedDB blob-store
// under a key shaped `${pieceId}/scene-${sceneId}-secondary-polaroid-image`.
// AI-emitted URLs never use this shape (URLs start with http/https/
// data: schemes), so a `${someId}/` prefix is sufficient to
// distinguish a user-uploaded blob key from anything the AI might
// emit. The blob key includes its own pieceId, which we extract via
// the slash split rather than threading pieceId through the merge
// function.

function getPieceIdFromBlobKey(blobKey: string): string {
  const idx = blobKey.indexOf("/");
  return idx > 0 ? blobKey.slice(0, idx) : "";
}

function isUserUploadedPolaroidImage(
  existing: VisualSource,
  sceneId: string,
): boolean {
  const image = (
    existing.cssAnimationProps as { image?: unknown } | undefined
  )?.image;
  if (typeof image !== "string" || image.length === 0) return false;
  // Blob keys for this scene are shaped `${pieceId}/scene-${sceneId}-...`.
  // We don't know pieceId here without threading it in, but the
  // sceneId substring is a strong signal (an AI URL would never
  // contain `/scene-${sceneId}-`).
  return image.includes(`/scene-${sceneId}-`);
}

export function applyV27PlanEntryToScene(
  sc: Scene,
  entry: V27ParsedPlanEntry,
): Scene {
  const next: Scene = {
    ...sc,
    composition: entry.composition,
  };

  // Primary — preserve user's asset ref when kind matches.
  if (entry.primary) {
    const existing = sc.primary;
    if (
      existing
      && existing.kind === entry.primary.kind
      && (existing.imageRef || existing.videoRef)
    ) {
      // User has an upload on this pane and the new plan keeps the
      // same kind. Don't touch the upload; the planner's intent
      // (composition + kind choice) is honoured by leaving the
      // existing VisualSource in place. css_animation panes don't
      // hit this branch — they have no imageRef / videoRef.
      next.primary = existing;
    } else {
      next.primary = entry.primary;
    }
  }

  // Secondary — only when the composition needs one.
  if (entry.composition === "solo") {
    delete next.secondary;
    delete next.tertiary;
  } else {
    if (entry.secondary) {
      const existing = sc.secondary;
      if (
        existing
        && existing.kind === entry.secondary.kind
        && (existing.imageRef || existing.videoRef)
      ) {
        next.secondary = existing;
      } else if (
        // v0.28.0e — polaroid user-upload preservation rule.
        //
        // The polaroid card stores its image at
        // existing.cssAnimationProps.image (NOT existing.imageRef —
        // css_animation panes don't carry image refs at the pane
        // level; the image lives in the card's prop bag). Without
        // this branch, an AI re-derive would silently clobber a
        // user-uploaded photo with the AI's new plan (which today
        // emits no image at all, so the polaroid would revert to
        // the placeholder gradient).
        //
        // The rule:
        //   IF existing pane is anchored_polaroid AND existing
        //      cssAnimationProps.image is a blob key (starts with
        //      "${pieceId}/" — which AI-emitted URLs never do), AND
        //      the new plan's image is undefined OR another non-blob
        //      string (URL),
        //   THEN keep the user's blob key. The new plan's other
        //      fields (caption etc.) still apply — only the image
        //      slot is preserved.
        //
        // User-upload wins. Console.warn surfaces the preservation
        // for debugging; no UI surface in v0.28.0e (would be v0.29
        // polish to add a banner / parse-result note).
        existing
        && existing.kind === "css_animation"
        && existing.cssAnimationId === "anchored_polaroid"
        && entry.secondary.kind === "css_animation"
        && entry.secondary.cssAnimationId === "anchored_polaroid"
        && isUserUploadedPolaroidImage(existing, sc.id)
      ) {
        const existingImage = (
          existing.cssAnimationProps as { image?: unknown } | undefined
        )?.image as string;
        const newProps =
          (entry.secondary.cssAnimationProps as
            | Record<string, unknown>
            | undefined) ?? {};
        const newImage = newProps.image;
        const newImageIsBlobKey =
          typeof newImage === "string" && newImage.startsWith(`${getPieceIdFromBlobKey(existingImage)}/`);
        if (newImage === undefined || !newImageIsBlobKey) {
          // Preserve the user's blob key; merge the rest of the
          // AI's props.
          // eslint-disable-next-line no-console
          console.warn(
            `[v0.28.0e] Preserved user-uploaded polaroid image on scene ${sc.id}; AI suggested ${
              newImage === undefined ? "placeholder" : `"${newImage}"`
            }.`,
          );
          next.secondary = {
            ...entry.secondary,
            cssAnimationProps: { ...newProps, image: existingImage },
          };
        } else {
          // The AI's plan also has a blob-key image — unusual but
          // not impossible (e.g., a future asset planner that
          // suggests existing user uploads). Take the AI's pick.
          next.secondary = entry.secondary;
        }
      } else {
        next.secondary = entry.secondary;
      }
    } else {
      delete next.secondary;
    }
    // Tertiary — split_thirds only. Templates don't currently emit
    // a tertiary so this branch effectively clears it for v27.
    // Future templates that use split_thirds would land here.
    if (entry.composition === "split_thirds") {
      if (entry.tertiary) {
        const existing = sc.tertiary;
        if (
          existing
          && existing.kind === entry.tertiary.kind
          && (existing.imageRef || existing.videoRef)
        ) {
          next.tertiary = existing;
        } else {
          next.tertiary = entry.tertiary;
        }
      } else if (!sc.tertiary) {
        next.tertiary = { kind: "none" };
      }
    } else {
      delete next.tertiary;
    }
  }

  // Scene-level fields from the expansion.
  if (entry.mood !== undefined) {
    next.mood = entry.mood;
  } else {
    delete next.mood;
  }
  if (entry.captionPosition !== undefined) {
    next.captionPosition = entry.captionPosition;
  }
  // planRationale always REPLACES (or clears). A re-plan is the
  // user asking for a fresh AI take; lingering rationale from a
  // previous plan would be misleading.
  if (entry.planRationale !== undefined) {
    next.planRationale = entry.planRationale;
  } else {
    delete next.planRationale;
  }

  return next;
}

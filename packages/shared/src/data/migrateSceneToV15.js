// v0.15 — Scene migration helper.
//
// Walks every legacy v0.14 (or older) Scene and populates the new
// composition + primary + secondary? + tertiary? fields. The mapping
// table is canonical — see CHANGELOG-v0.15.md for the rationale on
// each treatment-to-composition pick.
//
// Idempotent: if a scene already carries `composition`, the function
// returns it unchanged. Safe to call on every hydration without
// double-migrating.
//
// Pure module — no DOM, no React. Imported by the persist `migrate`
// hook in apps/web/src/store/piece.ts at hydration time.

import { LEGACY_TREATMENT_MAP } from "./sceneTreatments.js";

/**
 * Resolve a slot's runtime fileMeta + fileRef into the equivalent
 * VisualSource. Defaults to ai_image (the most common upload kind);
 * if the slot's `kind` is "ai_video" the kind is preserved.
 *
 * If the slot is missing or has no fileRef, returns an ai_image
 * VisualSource carrying the prompt — the user can still upload
 * later in AssetsStep.
 *
 * @param {{kind?: string, fileRef?: string, fileMeta?: object, prompt?: string, skipped?: boolean} | undefined} slot
 * @returns {{kind: string} & object}
 */
function resolveImageOrVideo(slot) {
  if (!slot) {
    return {
      kind: "ai_image",
      imagePrompt: "",
      objectFit: "cover",
      fitFocus: { x: 0.5, y: 0.5 },
    };
  }
  const isVideo = slot.kind === "ai_video";
  const isStock = slot.kind === "stock";
  const out = {
    // v0.14 had three kinds (ai_image, ai_video, stock) — map "stock" to
    // stock_image as the most common case (stock_video is the same data
    // path, just a different category). The renderer treats both
    // image-y kinds identically.
    kind: isVideo ? "ai_video" : isStock ? "stock_image" : "ai_image",
    objectFit: "cover",
    fitFocus: { x: 0.5, y: 0.5 },
    skipped: !!slot.skipped,
  };
  if (slot.fileRef) {
    if (isVideo) out.videoRef = slot.fileRef;
    else out.imageRef = slot.fileRef;
  }
  if (slot.fileMeta) out.fileMeta = slot.fileMeta;
  if (slot.prompt) {
    if (isVideo) out.videoPrompt = slot.prompt;
    else if (isStock) out.stockSearchQuery = slot.prompt;
    else out.imagePrompt = slot.prompt;
  }
  return out;
}

/** Pick the slot with role === wantRole; falls back to the first slot. */
function slotByRole(slots, wantRole) {
  if (!Array.isArray(slots)) return undefined;
  return slots.find((s) => s && s.role === wantRole) ?? slots[0];
}

/**
 * Map a v0.14 captionPosition value to a v0.15 verticalAnchor on
 * captionOverrides. Returns null when no migration needed (no
 * captionPosition on the scene).
 *
 * @param {string | undefined} pos
 * @returns {"top"|"middle"|"lower"|null}
 */
function captionPositionToAnchor(pos) {
  if (pos === "top") return "top";
  if (pos === "middle") return "middle";
  if (pos === "lower") return "lower";
  return null;
}

/**
 * Migrate a single scene from v0.14 (treatment-based) to v0.15
 * (composition-based). Idempotent — scenes that already have
 * `composition` set are returned unchanged.
 *
 * @param {object} legacyScene  The Scene as persisted in v0.14
 * @returns {object}             The Scene with composition+primary
 *                               (and secondary/tertiary as needed)
 */
export function migrateSceneToV15(legacyScene) {
  if (!legacyScene || typeof legacyScene !== "object") return legacyScene;
  // Idempotency: already migrated. Bail early.
  if (legacyScene.composition && legacyScene.primary) return legacyScene;

  // Resolve the legacy treatment id (canonicalize v0.2 → v0.6 first).
  const rawT = legacyScene.treatment;
  const t = LEGACY_TREATMENT_MAP[rawT] ?? rawT ?? "talking_head_full";

  const slots = Array.isArray(legacyScene.assetSlots)
    ? legacyScene.assetSlots
    : [];
  const slot0 = slots[0];
  const slot1 = slots[1];

  // Caption-card / caption_only / text_letterbox / numbered_list /
  // solution_card all decompose to css_animation primaries (no
  // user-uploaded assets needed — purely parametric cards).
  const masterPrimary = () => ({ kind: "master_video" });
  const empty = () => ({ kind: "none" });
  const cssAnim = (id, props) => {
    const out = { kind: "css_animation", cssAnimationId: id };
    if (props) out.cssAnimationProps = props;
    return out;
  };

  /** @type {{composition: string, primary: object, secondary?: object, tertiary?: object}} */
  let mapped;

  switch (t) {
    case "talking_head_full":
    case "talking_head_caption":
      mapped = { composition: "solo", primary: masterPrimary() };
      break;

    case "caption_card":
    case "caption_only":
      mapped = {
        composition: "solo",
        primary: cssAnim("caption-card-bg"),
      };
      break;

    case "asset_full":
    case "asset_with_caption":
      mapped = {
        composition: "solo",
        primary: resolveImageOrVideo(slot0),
      };
      break;

    case "split_top_bottom":
      mapped = {
        composition: "split_horizontal",
        primary: masterPrimary(),
        secondary: resolveImageOrVideo(slot0),
      };
      break;

    case "split_left_right":
      mapped = {
        composition: "split_vertical",
        primary: masterPrimary(),
        secondary: resolveImageOrVideo(slot0),
      };
      break;

    case "pip_corner":
      // v0.14 behaviour: background is the asset; master video shrinks
      // to the bottom-right circular PIP. Preserved verbatim.
      mapped = {
        composition: "pip_bottom_right",
        primary: resolveImageOrVideo(slot0),
        secondary: masterPrimary(),
      };
      break;

    case "pip_corner_inverse":
      mapped = {
        composition: "pip_top_left",
        primary: masterPrimary(),
        secondary: resolveImageOrVideo(slot0),
      };
      break;

    case "comparison":
      mapped = {
        composition: "split_horizontal",
        primary: resolveImageOrVideo(slot0),
        secondary: resolveImageOrVideo(slotByRole(slots, "asset-2") ?? slot1),
      };
      break;

    case "numbered_list":
    case "list":
      mapped = {
        composition: "solo",
        primary: cssAnim("numbered-list", {
          items: Array.isArray(legacyScene.listItems) ? legacyScene.listItems : [],
        }),
      };
      break;

    case "document_overlay":
      mapped = {
        composition: "overlay",
        primary: masterPrimary(),
        secondary: resolveImageOrVideo(slotByRole(slots, "document") ?? slot0),
      };
      break;

    case "broll_overlay":
      mapped = {
        composition: "overlay",
        primary: masterPrimary(),
        secondary: resolveImageOrVideo(slotByRole(slots, "broll") ?? slot0),
      };
      break;

    case "text_letterbox":
      mapped = {
        composition: "solo",
        primary: cssAnim("letterbox-text-bg"),
      };
      break;

    case "animated_overlay":
      mapped = {
        composition: "overlay",
        primary: masterPrimary(),
        secondary: cssAnim("stamp-reveal", {
          text: legacyScene.captionText ?? "NEW",
        }),
      };
      break;

    case "sequence_grid":
      mapped = {
        composition: "split_thirds",
        primary: masterPrimary(),
        secondary: resolveImageOrVideo(slot0),
        tertiary: slot1 ? resolveImageOrVideo(slot1) : empty(),
      };
      break;

    case "split_video_video":
      mapped = {
        composition: "split_vertical",
        primary: masterPrimary(),
        secondary: resolveImageOrVideo(slot0),
      };
      break;

    case "split_thirds":
      mapped = {
        composition: "split_thirds",
        primary: masterPrimary(),
        secondary: resolveImageOrVideo(slot0),
        tertiary: slot1 ? resolveImageOrVideo(slot1) : empty(),
      };
      break;

    case "alert_banner_hook":
      mapped = {
        composition: "overlay",
        primary: masterPrimary(),
        secondary: cssAnim("alert-banner", {
          severity: "warning",
          headline: legacyScene.captionText ?? "ALERT",
        }),
      };
      break;

    case "kinetic_split_card":
      mapped = {
        composition: "split_vertical",
        primary: cssAnim("caption-card-bg"),
        secondary: masterPrimary(),
      };
      break;

    case "solution_card":
      mapped = {
        composition: "solo",
        primary: cssAnim("solution-card", {
          problem: legacyScene.visualBrief ?? "Problem",
          solution: legacyScene.captionText ?? "Solution",
        }),
      };
      break;

    default:
      // Unknown treatment — render as solo talking head. Safe default.
      mapped = { composition: "solo", primary: masterPrimary() };
      break;
  }

  // captionPosition → captionOverrides.verticalAnchor
  const out = { ...legacyScene, ...mapped };
  const anchor = captionPositionToAnchor(legacyScene.captionPosition);
  if (anchor) {
    out.captionOverrides = {
      ...(legacyScene.captionOverrides ?? {}),
      verticalAnchor: anchor,
    };
  }

  return out;
}

/**
 * Convenience wrapper: walk every scene on a piece. Returns a NEW
 * piece object only if at least one scene needed migrating; otherwise
 * returns the input by reference (so the persist hook can shortcut).
 *
 * @param {object} piece
 * @returns {object}
 */
export function migratePieceScenesToV15(piece) {
  if (!piece || typeof piece !== "object") return piece;
  const scenes = piece?.storyboard?.scenes;
  if (!Array.isArray(scenes) || scenes.length === 0) return piece;

  let changed = false;
  const migrated = scenes.map((s) => {
    const next = migrateSceneToV15(s);
    if (next !== s) changed = true;
    return next;
  });
  if (!changed) return piece;
  return {
    ...piece,
    storyboard: { ...piece.storyboard, scenes: migrated },
  };
}

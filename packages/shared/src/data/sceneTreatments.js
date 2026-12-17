// v0.15 — Scene treatment helpers, slimmed.
//
// TREATMENT_SLOT_MAP is gone — slots no longer derive from a
// per-treatment spec. Slot REQUIREMENTS now derive from the scene's
// VisualSources (primary / secondary / tertiary). The remaining
// helpers below operate on either shape so legacy consumers
// (Stepper, ShotList, AssembleStep status pills) keep working
// during the v0.15 transition.
//
// LEGACY_TREATMENT_MAP is preserved because the v0.15 scene
// migration in migrateSceneToV15.js consults it to canonicalize
// pre-v0.6 treatment ids before mapping to a Composition.

/**
 * Maps each legacy v0.2 treatment id to its closest v0.6 canonical
 * equivalent. The v0.15 migration consults this BEFORE walking the
 * canonical → composition mapping, so v0.5 pieces planned with the
 * old vocabulary land on a sensible composition.
 */
export const LEGACY_TREATMENT_MAP = {
  hook: "talking_head_caption",
  list: "numbered_list",
  document: "document_overlay",
  split: "split_top_bottom",
  pip: "pip_corner",
  fullbg: "asset_full",
  solution: "caption_card",
  cta: "caption_card",
  plain: "talking_head_full",
};

/**
 * Resolves a treatment id to the canonical v0.6 string. v0.15 also
 * understands the new Composition values: when called on a scene
 * with `composition` set, returns that string instead.
 *
 * Used by status / monoculture-warning UIs that surface a stable
 * label per scene.
 *
 * @param {string | object} input  Either a treatment id, or a Scene.
 * @returns {string}
 */
export function canonicalTreatment(input) {
  // v0.15 — passed a Scene → prefer composition.
  if (input && typeof input === "object" && !Array.isArray(input)) {
    if (typeof input.composition === "string" && input.composition.length > 0) {
      return input.composition;
    }
    if (typeof input.treatment === "string") {
      return canonicalTreatmentString(input.treatment);
    }
    return "solo";
  }
  return canonicalTreatmentString(input);
}

function canonicalTreatmentString(treatmentId) {
  if (typeof treatmentId !== "string") return "talking_head_full";
  if (LEGACY_TREATMENT_MAP[treatmentId]) {
    return LEGACY_TREATMENT_MAP[treatmentId];
  }
  return treatmentId;
}

/**
 * Returns the asset slots a scene NEEDS as a synthetic spec list.
 *
 * v0.15: when the scene has VisualSources, derives requirements from
 * `primary` / `secondary` / `tertiary` (kinds that need uploads:
 * ai_image / stock_image / ai_video / stock_video). When the scene
 * predates the v0.15 migration (no `composition` field), returns []
 * conservatively — the caller should run the migration before
 * relying on this for asset coverage UI.
 *
 * @param {object} scene
 * @returns {Array<{role: string, kind: string, required: boolean, hint: string}>}
 */
export function getRequiredSlotsForScene(scene) {
  if (!scene || typeof scene !== "object") return [];

  // v0.15 path: walk VisualSources.
  if (scene.composition || scene.primary) {
    const out = [];
    pushIfRequiresUpload(out, scene.primary, "primary");
    pushIfRequiresUpload(out, scene.secondary, "secondary");
    pushIfRequiresUpload(out, scene.tertiary, "tertiary");
    return out;
  }

  // Legacy fallback (rare — pre-migration). No way to know without
  // the dropped TREATMENT_SLOT_MAP. Return [] so consumers don't
  // double-count requirements.
  return [];
}

function pushIfRequiresUpload(out, vs, role) {
  if (!vs) return;
  if (vs.skipped) return;
  const k = vs.kind;
  if (k === "ai_image" || k === "stock_image") {
    out.push({ role, kind: "ai_image", required: true, hint: `${role} pane` });
  } else if (k === "ai_video" || k === "stock_video") {
    out.push({ role, kind: "ai_video", required: true, hint: `${role} pane` });
  }
}

/**
 * A scene is "asset-ready" if every required pane has a fileRef OR
 * is explicitly skipped. v0.15: walks VisualSources. Legacy fallback
 * uses assetSlots when the scene predates the migration.
 *
 * @param {object} scene
 */
export function isSceneAssetReady(scene) {
  if (!scene || typeof scene !== "object") return true;

  // v0.15 path.
  if (scene.composition || scene.primary) {
    for (const vs of [scene.primary, scene.secondary, scene.tertiary]) {
      if (!vs) continue;
      if (vs.skipped) continue;
      const k = vs.kind;
      const needsUpload =
        k === "ai_image" ||
        k === "stock_image" ||
        k === "ai_video" ||
        k === "stock_video";
      if (!needsUpload) continue;
      const hasFile = !!(vs.imageRef || vs.videoRef);
      if (!hasFile) return false;
    }
    return true;
  }

  // Legacy fallback.
  const slots = Array.isArray(scene.assetSlots) ? scene.assetSlots : [];
  if (slots.length === 0) return true;
  return slots.every((slot) => !!slot.fileRef || slot.skipped === true);
}

/**
 * @deprecated v0.15 — TREATMENT_SLOT_MAP is gone. This helper now
 * always returns []; callers should switch to walking the scene's
 * VisualSources directly. Kept to avoid breaking obscure import
 * paths during the v0.15 transition.
 */
export function getTreatmentSlotSpec(_treatmentId) {
  return [];
}

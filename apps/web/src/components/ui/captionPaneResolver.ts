// v0.27.6c — Caption pane resolver.
//
// Pure function: given the iframe's document and the active scene
// index, return the DOM element the React caption overlay should
// centre its caption card on (or null when the scene's composition
// doesn't have a caption-anchored surface, in which case the overlay
// falls back to the template's verticalAnchor).
//
// Resolution order:
//
//   1. If the scene contains a card-id pane (`caption-card-bg` or
//      `letterbox-text-bg`), return that pane. v26 / pre-v0.27.1
//      contract — these cards exist specifically to host the caption.
//
//   2. If the scene's composition is `lower_third`, return its
//      direct-child `.pane.pane-secondary`. v0.27.1 added this
//      composition: the secondary slot is the lower 25% strip,
//      painted by mood tokens, and it's the canonical caption
//      surface. Works for both populated AND empty (`pane-empty`)
//      secondaries — the empty case is the canonical setup for the
//      `lower_third_caption` template (no secondary VisualSource;
//      the React overlay paints the strip's contents).
//
//   3. Otherwise, return null. Includes pip_badge_*, pip_*, split_*,
//      sequence, overlay, split_thirds, solo, and any future
//      composition that doesn't have a dedicated caption surface.
//
// Lives in its own module so the v0.27.6c smoke can import it and
// run jsdom-constructed DOMs against it without resolving the
// React-component graph (CaptionOverlay imports React, hooks, etc.).
//
// v0.27.6c — added explicit pip_badge_* exclusion smoke. The
// resolver doesn't TREAT pip_badge_* specially (it just doesn't
// match step 2's lower_third gate), but the smoke locks the
// behaviour so a future "match all .pane-secondary" generalisation
// can't silently relocate captions onto badge corners.

export interface CaptionPaneResolverDoc {
  querySelector(selector: string): unknown;
}

/**
 * Find the active scene element by its 1-based scene index, then
 * resolve the caption-anchored pane within it.
 *
 * @param doc        The iframe's document (or any object with a
 *                   `querySelector` method — jsdom Documents satisfy
 *                   this in tests).
 * @param sceneIndex 1-based scene number. Matches the renderer's
 *                   `.scene-N` class. Caller's contract is that
 *                   this is the index of the currently-active scene
 *                   (driven by the active CaptionBlock's sceneIndex).
 * @returns          The pane element to centre the caption card on,
 *                   or null when none applies.
 */
export function resolveCaptionPane(
  doc: CaptionPaneResolverDoc | null | undefined,
  sceneIndex: number,
): Element | null {
  if (!doc) return null;
  const sceneEl = doc.querySelector(`.scene-${sceneIndex}`) as Element | null;
  if (!sceneEl) return null;

  // Step 1 — card-id panes (caption-card-bg, letterbox-text-bg).
  const cardPane = sceneEl.querySelector(
    '[data-anim-id="caption-card-bg"], [data-anim-id="letterbox-text-bg"]',
  ) as Element | null;
  if (cardPane) return cardPane;

  // Step 2 — lower_third composition's secondary strip.
  const composition = (sceneEl as HTMLElement).dataset?.comp
    ?? sceneEl.getAttribute("data-comp")
    ?? null;
  if (composition === "lower_third") {
    const stripPane = sceneEl.querySelector(
      ":scope > .pane.pane-secondary",
    ) as Element | null;
    if (stripPane) return stripPane;
  }

  // Step 3 — no caption-anchored surface. pip_badge_*, pip_*, split_*,
  // overlay, sequence, solo — all return null. Caption falls back to
  // the template's verticalAnchor.
  return null;
}

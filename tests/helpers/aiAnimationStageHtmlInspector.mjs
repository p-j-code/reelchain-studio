// tests/helpers/aiAnimationStageHtmlInspector.mjs
//
// v0.32 Phase A6 — Stage-HTML structural inspector.
//
// Pure text + DOM-walk assertions against the baked stage HTML the
// worker would consume. Runs in Node, no browser, no ffmpeg, no
// network. The inspector is the first gate in each matrix row's
// pipeline: if the structural contract is broken, the pixel-diff
// will fail for a more confusing reason later, so we catch it here
// first with codes you can grep.
//
// Codes (prefix `style.*` / `dom.*`) match the brief's table — they
// stay stable across phases so a failing CI run can be triaged by
// code alone.
//
// Deviations from the brief, with rationale:
//
//   - The brief says "Single <style> block in <head>". The renderer
//     emits TWO by design: one from buildBaseStyles
//     (baseStyles.ts:105), one from renderPieceHtml itself for the
//     collected animation CSS (compositionRenderer.ts:1600-1602).
//     The correct assertion is "all <style> blocks live in <head>,
//     none in <body>, and the combined contents contain the
//     expected AI CSS + keyframes". Asserting "exactly one" would
//     fail on every v0.31+ piece. Code: `style.in_body` for the
//     leak case.
//
//   - The brief says to use linkedom. The codebase doesn't pull
//     linkedom in (grep confirms — only css-tree from A3). We use
//     jsdom, already a root-level dependency (package.json line
//     declared via `"jsdom": "^29.1.1"`). Same DOM API for the
//     walking we need; one less new dep.
//
//   - The brief's "no <script> tags anywhere" needs adjustment:
//     bakePlayerScript LEGITIMATELY emits one canonical <script>
//     at end of body. The intent is "no script tags the AI
//     animation or caption-bake could have introduced". We assert
//     "zero scripts in <head>; at most one in <body>". Anything
//     beyond that surfaces as `dom.unexpected_script`.

import { JSDOM } from "jsdom";

/**
 * @typedef {Object} AnimLocation
 * @property {string} id        AI animation id (the "ai_..." form).
 * @property {number} sceneIndex 1-based scene index.
 * @property {"primary"|"secondary"|"tertiary"} pane Pane slot.
 */

/**
 * @typedef {Object} StageHtmlExpectations
 * @property {string[]}                aiAnimationIds          AI ids that MUST appear in <style> + DOM.
 * @property {AnimLocation[]}          aiAnimationLocations    Where each AI id should be in the DOM.
 * @property {string[]}                [builtInIds]            Built-in card ids also expected (orphan check).
 * @property {number}                  expectedSceneCount      Number of <section class="scene"> expected.
 */

/**
 * @typedef {Object} StageHtmlInspectionResult
 * @property {boolean}  ok       True iff errors.length === 0.
 * @property {string[]} errors   One human-readable message per failed assertion.
 */

/**
 * Inspect baked stage HTML against the expected structure for a row.
 *
 * @param {string} stageHtml
 * @param {StageHtmlExpectations} expect
 * @returns {StageHtmlInspectionResult}
 */
export function inspectStageHtml(stageHtml, expect) {
  const errors = [];

  // ── Parse ────────────────────────────────────────────────────
  let dom;
  try {
    dom = new JSDOM(stageHtml);
  } catch (err) {
    errors.push(
      `dom.parse_failed: jsdom rejected the staged HTML — ${err.message}`,
    );
    return { ok: false, errors };
  }
  const document = dom.window.document;
  const head = document.head;
  const body = document.body;

  // ── (1) <style> block placement ───────────────────────────────
  // All <style> blocks must live in <head>. None in <body>. The
  // renderer emits 2 <style> blocks (base + animCss) — that's fine.
  // What we're catching here is the symptom of someone splitting a
  // <style> block into the body (no current code path should, but
  // a future caption bake injection or sanitizer bug could).
  const headStyles = Array.from(head.querySelectorAll("style"));
  const bodyStyles = Array.from(body.querySelectorAll("style"));
  if (bodyStyles.length > 0) {
    errors.push(
      `style.in_body: found ${bodyStyles.length} <style> block(s) in <body>; all CSS must be in <head>`,
    );
  }
  if (headStyles.length === 0) {
    errors.push(
      `style.missing_head_styles: <head> has no <style> blocks at all`,
    );
  }
  // Combined CSS text from ALL head style blocks — used for the
  // selector / keyframe / external-resource assertions below.
  const combinedCss = headStyles.map((s) => s.textContent || "").join("\n");

  // ── (2) Every AI id's CSS scope is present ────────────────────
  // Selector form is `[data-anim-id="ai_xxxxxxxxxxxx"]` — emitted
  // by the sanitizer (A3) and consumed by the renderer's per-pane
  // wrapper (compositionRenderer.ts:588).
  for (const id of expect.aiAnimationIds) {
    const needle = `[data-anim-id="${id}"]`;
    if (!combinedCss.includes(needle)) {
      errors.push(
        `style.missing_ai_css: id "${id}" — combined <style> blocks do not contain selector "${needle}". ` +
          `Likely cause: the renderer's animCss collection at compositionRenderer.ts:1572 didn't pick up this id ` +
          `(getCssAnimation returned undefined → AI animation registry not populated for this run?)`,
      );
    }
  }

  // ── (3) Every AI id has its @keyframes ───────────────────────
  // Sanitizer convention (aiAnimationSanitizer.ts:582-583):
  //   keyframe name = "ai-<idSuffix>-<authoredName>"
  //   idSuffix = id.slice(3)   (strip "ai_" prefix)
  // We don't know the authored name without parsing the CSS, so we
  // assert the prefix `@keyframes ai-<idSuffix>-` appears at least
  // once. If it doesn't, the keyframes were never inlined and any
  // `animation-name: ai-...` reference would silently render
  // nothing (no keyframe match → animation no-op → broken render).
  for (const id of expect.aiAnimationIds) {
    if (!/^ai_[a-z0-9]{12}$/.test(id)) {
      errors.push(
        `style.invalid_ai_id_shape: id "${id}" does not match /^ai_[a-z0-9]{12}$/ — ` +
          `harness bug, not a renderer bug`,
      );
      continue;
    }
    const idSuffix = id.slice(3);
    const kfRe = new RegExp(`@keyframes\\s+ai-${escapeRegex(idSuffix)}-`);
    if (!kfRe.test(combinedCss)) {
      errors.push(
        `style.missing_keyframes: id "${id}" — combined <style> blocks contain no ` +
          `"@keyframes ai-${idSuffix}-..." rule. animation-name will not match ` +
          `any keyframe → animation no-ops → broken render in both preview AND worker`,
      );
    }
  }

  // ── (4) Scene count ──────────────────────────────────────────
  // Count via .scene class (the canonical selector — matches the
  // baseStyles.ts opacity:0 default rule). data-scene-index would
  // also work; cross-check both and complain if they disagree.
  const sceneEls = Array.from(body.querySelectorAll(".scene"));
  const dataSceneEls = Array.from(body.querySelectorAll("[data-scene-index]"));
  if (sceneEls.length !== expect.expectedSceneCount) {
    errors.push(
      `dom.scene_count_mismatch: expected ${expect.expectedSceneCount} ` +
        `<section class="scene">, found ${sceneEls.length}`,
    );
  }
  if (dataSceneEls.length !== sceneEls.length) {
    errors.push(
      `dom.scene_marker_mismatch: ${sceneEls.length} .scene elements ` +
        `but ${dataSceneEls.length} elements carry data-scene-index — ` +
        `renderer should emit both attributes on every scene root ` +
        `(compositionRenderer.ts:1019)`,
    );
  }

  // ── (5) Every AI id appears on the right scene + pane ────────
  // The renderer emits panes as `<div class="pane pane-${slot}" data-anim-id="...">`
  // (compositionRenderer.ts:686 + :588). We locate the .scene-N
  // element, then look for a `.pane-{slot}` inside it with the
  // matching data-anim-id.
  for (const loc of expect.aiAnimationLocations) {
    const sceneEl = body.querySelector(`.scene-${loc.sceneIndex}`);
    if (!sceneEl) {
      errors.push(
        `dom.missing_scene: aiAnimationLocations entry for id "${loc.id}" ` +
          `expects .scene-${loc.sceneIndex} — that scene root does not exist in the DOM`,
      );
      continue;
    }
    const paneEl = sceneEl.querySelector(`.pane-${loc.pane}`);
    if (!paneEl) {
      errors.push(
        `dom.missing_pane: scene ${loc.sceneIndex} has no .pane-${loc.pane} ` +
          `wrapper (renderer composition emit drop?)`,
      );
      continue;
    }
    const dataAnimId = paneEl.getAttribute("data-anim-id");
    if (dataAnimId !== loc.id) {
      errors.push(
        `dom.wrong_pane: scene ${loc.sceneIndex}, pane ${loc.pane} — ` +
          `expected data-anim-id="${loc.id}", got data-anim-id="${dataAnimId ?? "(none)"}"`,
      );
    }
  }

  // ── (6) No orphan data-anim-id values ────────────────────────
  // Every data-anim-id in the DOM must match either (a) an AI id
  // the row declared OR (b) a built-in card id the row whitelisted
  // (the expectations include built-in ids for matrix rows that
  // mix AI + built-in animations, e.g. row 3, row 4 — see brief).
  //
  // Note: caption-card-bg is the smart-fallback the renderer drops
  // in when cssAnimationId is missing/unknown (compositionRenderer.ts:
  // 565). It's an expected built-in; rows that aren't supposed to
  // produce it but DO are surfacing a real renderer-side fallback
  // they didn't ask for — which is exactly the kind of regression
  // this check is here to catch.
  const expectedAnimIds = new Set([
    ...expect.aiAnimationIds,
    ...(expect.builtInIds ?? []),
  ]);
  const everyAnimIdEl = Array.from(body.querySelectorAll("[data-anim-id]"));
  for (const el of everyAnimIdEl) {
    const id = el.getAttribute("data-anim-id");
    if (id && !expectedAnimIds.has(id)) {
      const sceneClass =
        Array.from(el.closest(".scene")?.classList || []).find((c) =>
          c.startsWith("scene-"),
        ) ?? "(unknown scene)";
      const paneClass =
        Array.from(el.classList).find((c) => c.startsWith("pane-")) ??
        "(unknown pane)";
      errors.push(
        `dom.orphan_anim_id: data-anim-id="${id}" at ${sceneClass}/${paneClass} ` +
          `was not declared in aiAnimationIds or builtInIds. ` +
          `If this is "caption-card-bg", the renderer fell back to it ` +
          `(compositionRenderer.ts:565) — surface as a row-specific bug, NOT widen expectations`,
      );
    }
  }

  // ── (7) No external resources in CSS ─────────────────────────
  // The A3 sanitizer rejects external URLs / @import / @font-face
  // at AI animation registration time. This is defense-in-depth at
  // the bake layer: even if the sanitizer regresses, the combined
  // stage <style> blocks should never reach the worker with
  // remote-URL refs (which would fetch in headless Chrome and
  // either fail offline, leak data, or introduce timing noise).
  //
  // Note: we scan the COMBINED CSS text. The base styles bundle
  // (baseStyles.ts) does NOT reference any external URLs by
  // contract — fonts come in as font-family names that the
  // browser resolves against locally-registered families, never
  // via @font-face src urls. If that ever changes, this assertion
  // will surface it.
  const externalUrlRe = /url\(\s*["']?https?:\/\//i;
  if (externalUrlRe.test(combinedCss)) {
    const match = combinedCss.match(externalUrlRe);
    errors.push(
      `style.external_resource: combined <style> blocks contain an external URL ` +
        `("${match?.[0]}...") — should have been stripped by the sanitizer (A3) ` +
        `or never reached the bake. Defense-in-depth check failed.`,
    );
  }
  // @import (with or without url()) — `@import "https://..."` and
  // `@import url(...)` both bypass the url() regex above.
  if (/@import\b/i.test(combinedCss)) {
    errors.push(
      `style.external_resource: combined <style> blocks contain an "@import" rule ` +
        `— must be stripped at sanitization time`,
    );
  }
  // @font-face — even with a data:-URL src, a font-face declaration
  // would name a family and load asynchronously, introducing
  // preview/worker timing divergence. Reject categorically.
  if (/@font-face\b/i.test(combinedCss)) {
    errors.push(
      `style.external_resource: combined <style> blocks contain an "@font-face" rule ` +
        `— fonts must come from the platform-wide registry, not per-animation CSS`,
    );
  }

  // ── (8) Script tags — at most 1, in <body>, none in <head> ───
  // The renderer leaves a single <script> placeholder at end of
  // body (compositionRenderer.ts:1619) which bakePlayerScript
  // replaces. Anything beyond that is unexpected. AI animation CSS
  // can't introduce script tags (CSS doesn't parse-time inject
  // DOM), so this is a defense-in-depth check against caption-bake
  // injection or a renderer regression that puts a script in the
  // head.
  const headScripts = Array.from(head.querySelectorAll("script"));
  const bodyScripts = Array.from(body.querySelectorAll("script"));
  if (headScripts.length > 0) {
    errors.push(
      `dom.unexpected_script: ${headScripts.length} <script> tag(s) in <head> — ` +
        `the only legitimate script is the canonical player script at end of body`,
    );
  }
  if (bodyScripts.length > 1) {
    errors.push(
      `dom.unexpected_script: ${bodyScripts.length} <script> tags in <body>; ` +
        `expected at most 1 (the canonical player script)`,
    );
  }

  return { ok: errors.length === 0, errors };
}

// ── Small util ─────────────────────────────────────────────────
function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

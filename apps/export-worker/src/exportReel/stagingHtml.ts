// apps/export-worker/src/exportReel/stagingHtml.ts
//
// v0.38-phaseC2 — parse5 replaces regex for every structural HTML
// mutation. The function still does the same four things in the same
// order:
//
//   1. Caption-bake injection (CSS into <head>, scene HTML inside the
//      matching .scene-N <section>, optional runtime <script> before
//      </body>).
//   2. Pane-asset warning (post-mutation walk of <img>/<video> elements
//      for ./assets/scene-N-* references whose files aren't on disk).
//   3. Blob-URL warning (post-mutation walk for any attribute value
//      that starts with "blob:" — assets the client forgot to upload).
//   4. Polaroid blob-key substitution.
//
// Polaroid substitution remains a post-serialize string operation. The
// blob-key values live inside CSS `style="background-image: url('...')"`
// attributes, and parse5 does not tokenise style-attribute values into
// CSS — the entire `style="..."` string is one Attribute. Walking the
// tree to substitute inside style values would require parsing CSS
// (css-tree) AND being able to round-trip CSS back, neither of which
// adds value over a literal-string replace whose unique key has no
// ambiguity with other content (blob-keys are random tokens). See the
// C2 plan's "Out of scope" note for the longer rationale.
//
// Sibling imports policy update (Phase C2): the C1 rule was
// "stagingHtml.ts may import ./htmlInject only". That file is deleted
// in Phase C2 because the tag-balance walker is no longer needed —
// parse5 walks the tree directly. The new rule is "stagingHtml.ts may
// import ./parse5Helpers only".

import { existsSync as fsExistsSync } from "node:fs";
import path from "node:path";
import { parse, parseFragment, serialize } from "parse5";
import type { InternalExportJob } from "../types.js";

import {
  appendChild,
  appendFragmentChildren,
  findBody,
  findFirstElement,
  findHead,
  getAttr,
  hasClass,
  makeElement,
  walkElements,
  type Document,
  type Element,
} from "./parse5Helpers.js";

// Reelchain-specific scene locator. Two-step probe mirroring the
// regex impl's behaviour: the data-scene-index attribute is the
// explicit semantic signal from compositionRenderer.ts:1005, and the
// `scene-N` class token is the fallback for any future renderer that
// drops the attribute but keeps the class. Lives in this file (not in
// parse5Helpers) because the "scene" concept is Reelchain domain
// vocabulary; parse5Helpers stays domain-agnostic.
function findSceneElementInternal(
  doc: Document,
  sceneIndex: number,
): Element | null {
  return findFirstElement(doc, (el) => {
    if (getAttr(el, "data-scene-index") === String(sceneIndex)) return true;
    return hasClass(el, `scene-${sceneIndex}`);
  });
}

export async function applyHtmlMutations(
  stageHtml: string,
  job: InternalExportJob,
  stageDir: string,
  log: (msg: string) => void,
): Promise<string> {
  // Parse once. All structural mutations happen on this tree; the
  // post-serialize polaroid pass is the only string-level operation
  // and it runs on the output of serialize() at the end.
  const doc = parse(stageHtml);

  // ── Caption bake injection ───────────────────────────────────────
  // The renderer emits ZERO caption elements by design
  // (compositionRenderer.ts: captions are the React overlay's job for
  // the in-app preview). For the worker path the client pre-bakes
  // captions in bakeCaptionsForWorker.ts and ships them as
  // job.captionBake; we inject them here.
  //
  // The bake structure:
  //   - job.captionBake.css            → injected into <head>
  //   - job.captionBake.scenes[N].html → injected as the LAST child of
  //                                       the matching .scene-N section
  //   - job.captionBake.runtimeScript  → optional <script> at end of
  //                                       <body>
  //
  // Per-word reveal timing is encoded in CSS animation-delay keyed to
  // scene-relative seconds. The page hook drives the animation clock,
  // so no extra worker-side timing logic is needed here.
  if (job.captionBake) {
    injectCaptionCss(doc, job.captionBake.css, log);
    const injected = injectCaptionScenes(doc, job.captionBake.scenes, log);
    log(
      `injected captions into ${injected}/${job.captionBake.scenes.length} scene(s)`,
    );
    if (job.captionBake.runtimeScript) {
      injectCaptionRuntimeScript(doc, job.captionBake.runtimeScript, log);
    }
  }

  // ── Post-mutation validation (tree walks, not regex) ──────────────
  warnOnBlobUrls(doc, log);
  await warnOnMissingAssets(doc, stageDir, log);

  // Serialise BEFORE the polaroid substitution. The substitution
  // operates on the literal string, which is fine because the
  // blob-keys are unique random tokens — no ambiguity with other
  // content. See file header for why we don't walk style attributes
  // instead.
  let serialized = serialize(doc);

  if (job.polaroidPathMap) {
    let polaroidSubs = 0;
    for (const [key, stagedUrl] of Object.entries(job.polaroidPathMap)) {
      const before = serialized.length;
      // Replace both single- and double-quoted occurrences. The
      // renderer emits single quotes (compositionRenderer.ts polaroid
      // path) but parse5's serialize() may normalise to double quotes
      // around the style attribute value; either way the literal
      // substring inside the value is the blob-key wrapped in the
      // matching style-attribute-string quotes. We handle both forms.
      serialized = serialized
        .split(`'${key}'`)
        .join(`'${stagedUrl}'`);
      serialized = serialized
        .split(`"${key}"`)
        .join(`"${stagedUrl}"`);
      if (serialized.length !== before) polaroidSubs++;
    }
    if (polaroidSubs > 0) {
      log(`rewrote ${polaroidSubs} polaroid blob-key reference(s)`);
    }
  }

  return serialized;
}

// ── Caption injection helpers ────────────────────────────────────────

function injectCaptionCss(
  doc: Document,
  css: string,
  log: (msg: string) => void,
): void {
  const head = findHead(doc);
  const styleEl = makeElement("style", [
    { name: "data-reelchain-caption-bake", value: "" },
  ]);
  // The <style>'s child is a single text node carrying the CSS.
  // parse5's tree model represents text as nodes with nodeName "#text"
  // and a `value` field. We build it inline rather than via parseFragment
  // because parseFragment of CSS-as-text inside <style> works but is
  // overkill for a pure text payload.
  styleEl.childNodes.push({
    nodeName: "#text",
    value: css,
    parentNode: styleEl,
    // sourceCodeLocation is optional; omit.
  } as never);
  if (head) {
    appendChild(head, styleEl as never);
    return;
  }
  // No <head> — fall through to inserting at the start of <body>. The
  // regex impl did the same fallback. parseFragment would handle
  // injection at any point, but the placement contract (CSS visible
  // before page renders) is what matters.
  const body = findBody(doc);
  if (body) {
    body.childNodes.unshift(styleEl as never);
    (styleEl as Element).parentNode = body;
    log(
      "WARNING: stageHtml has no <head>; prepending caption CSS to <body> as a fallback.",
    );
    return;
  }
  // No <head> AND no <body> — degenerate input. Append at document
  // root. Logging once is enough.
  doc.childNodes.push(styleEl as never);
  (styleEl as Element).parentNode = doc as never;
  log(
    "WARNING: stageHtml has neither <head> nor <body>; appending caption CSS at document root.",
  );
}

function injectCaptionScenes(
  doc: Document,
  scenes: Array<{ sceneIndex: number; html: string }>,
  log: (msg: string) => void,
): number {
  let injected = 0;
  for (const sceneBake of scenes) {
    const sceneEl = findSceneElementInternal(doc, sceneBake.sceneIndex);
    if (!sceneEl) {
      log(
        `WARNING: could not find .scene-${sceneBake.sceneIndex} to inject captions into.`,
      );
      continue;
    }
    // Parse the caption HTML payload as a fragment. parseFragment is
    // the right tool here — the payload is a <div class="rc-caption-bake">
    // wrapper with span children, not a full document. Append its
    // children to the scene element so the caption sits as a LAST
    // child of <section class="scene-N">, painting on top of pane
    // content (the renderer's CSS for caption layers depends on this
    // DOM order).
    const fragment = parseFragment(sceneBake.html);
    appendFragmentChildren(sceneEl, fragment);
    injected++;
  }
  return injected;
}

function injectCaptionRuntimeScript(
  doc: Document,
  scriptSource: string,
  log: (msg: string) => void,
): void {
  const scriptEl = makeElement("script", [
    { name: "data-reelchain-caption-runtime", value: "" },
  ]);
  scriptEl.childNodes.push({
    nodeName: "#text",
    value: scriptSource,
    parentNode: scriptEl,
  } as never);
  const body = findBody(doc);
  if (body) {
    appendChild(body, scriptEl as never);
    log("injected caption runtime script");
    return;
  }
  // No </body> — append at document root. Browsers tolerate trailing
  // scripts; the script's DOMContentLoaded guard fires immediately
  // because the document is already loaded by the time it runs.
  doc.childNodes.push(scriptEl as never);
  (scriptEl as Element).parentNode = doc as never;
  log("injected caption runtime script (no <body>; appended at document root)");
}

// ── Validation walks ─────────────────────────────────────────────────

function warnOnBlobUrls(
  doc: Document,
  log: (msg: string) => void,
): void {
  const blobUrls = new Set<string>();
  walkElements(doc, (el) => {
    for (const a of el.attrs) {
      if (a.value.startsWith("blob:")) blobUrls.add(a.value);
    }
  });
  if (blobUrls.size > 0) {
    const sample = blobUrls.values().next().value as string;
    log(
      `WARNING: ${blobUrls.size} unresolved blob: URL(s) remain in the stage HTML. ` +
        "These are assets the client did not upload to the worker. " +
        `Sample: ${sample.slice(0, 80)}${sample.length > 80 ? "…" : ""}`,
    );
  }
}

async function warnOnMissingAssets(
  doc: Document,
  stageDir: string,
  log: (msg: string) => void,
): Promise<void> {
  const refs = new Set<string>();
  // Match the same pattern the regex impl matched: ./assets/scene-N-<slot>.<ext>
  const ASSET_PATH_RE = /^\.\/assets\/scene-\d+-[a-z]+\.[a-z0-9]+$/i;
  walkElements(doc, (el) => {
    if (el.tagName !== "img" && el.tagName !== "video") return;
    const src = getAttr(el, "src");
    if (!src) return;
    if (ASSET_PATH_RE.test(src)) refs.add(src);
  });
  const missing: string[] = [];
  for (const ref of refs) {
    const cleanRel = ref.replace(/^\.\//, "");
    if (!fsExistsSync(path.join(stageDir, cleanRel))) missing.push(ref);
  }
  if (missing.length > 0) {
    log(
      `WARNING: ${missing.length} pane asset path(s) referenced in HTML have no staged file. ` +
        `Sample: ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? ", ..." : ""}`,
    );
  }
}

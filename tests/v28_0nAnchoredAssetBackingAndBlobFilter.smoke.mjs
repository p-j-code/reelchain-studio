// tests/v28_0nAnchoredAssetBackingAndBlobFilter.smoke.mjs
//
// v0.28.0n — Two surgical fixes diagnosed by the v0.28.0m
// diagnostic .txt:
//
// Bug A: ai_image + cssAnimationId="anchored_*" lost the
//        cssAnimationId entirely. Scenes 4 (statbadge-backed)
//        and 7 (polaroid-backed) rendered as full-stage image
//        overlays instead of small anchored cards. Confirmed via
//        the v0.28.0m diagnostic .txt: zero entries for
//        anchored_statbadge / anchored_polaroid in the
//        drawn-directly counts.
//
// Bug B: <img> elements with `blob:` src tripped canvas-taint at
//        frame 0 of every export. The exportCloneFilter at
//        deterministicExport.ts:~4447 only dropped <img> with
//        `https?://` cross-origin src; blob: URLs created by
//        blobUrlForReel in the parent doc are cross-origin to the
//        iframe rasterizer's html-to-image fetch pipeline.
//        Confirmed via the v0.28.0m diagnostic .txt:
//          - "rendered canvas is tainted" verbatim error at
//            frame 0
//          - 18 asset refs found, ALL in the blob: bucket,
//            including 4 <img class="pane-media"> entries.
//
// This smoke covers:
//
//   STATIC TEXT CHECKS
//   - resolveCssAnimationId allows anchored_* IDs through
//     regardless of vs.kind (the source-of-truth check).
//   - emitPaneInterior's ai_image / ai_video / stock_image /
//     stock_video branches check for cssAnimationId starting with
//     "anchored_" BEFORE rendering as a full-bleed asset.
//   - exportCloneFilter drops <img> with blob: src.
//   - The drop-blob-img branch references v0.28.0n in its comment.
//   - package.json reflects 0.28.0-n.
//
//   RUNTIME CHECKS (compositionRenderer)
//   - For a scene with secondary {kind:"ai_image",
//     cssAnimationId:"anchored_polaroid", imageRef, props:{caption,
//     imagePrompt}}: rendered HTML contains data-anim-id=
//     "anchored_polaroid" on the pane-secondary AND the polaroid's
//     image-mode markup (.ovr-polaroid.has-image with the image
//     URL in the .pl-img background).
//   - For a scene with secondary {kind:"ai_image",
//     cssAnimationId:"anchored_statbadge", imageRef, props:{label,
//     num, sub}}: rendered HTML contains data-anim-id=
//     "anchored_statbadge" on the pane-secondary AND the statbadge
//     markup (.ovr-statbadge with the user's num content). The
//     image is NOT in the rendered output — statbadge ignores it.
//   - For a scene with secondary {kind:"ai_image", NO
//     cssAnimationId}: legacy behaviour preserved — full-bleed
//     <img class="pane-media"> is emitted, no data-anim-id.
//   - For a scene with secondary {kind:"ai_image",
//     cssAnimationId:"some-non-anchored"}: legacy behaviour — kind
//     wins, full-bleed <img>, no data-anim-id (we only
//     special-case anchored_* IDs to keep the existing
//     stamp-reveal / pull-quote / data-reveal contracts unchanged).
//
//   Bug B has no jsdom-friendly runtime path (exportCloneFilter is
//   a private function called by html-to-image). Static checks
//   suffice for this iteration; the live verification is the user
//   running another export and posting the new .txt — the absence
//   of taint is the success signal.
//
// Run: tsx tests/v28_0nAnchoredAssetBackingAndBlobFilter.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle).slice(0, 120)}`,
    );
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}

// ── Static text checks ──────────────────────────────────────────
const renderSrc = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);

assertContains(
  "resolveCssAnimationId notes the v0.28.0n anchored exception",
  renderSrc,
  "v0.28.0n — anchored_*",
);
assertContains(
  "resolveCssAnimationId checks isAnchoredCandidate",
  renderSrc,
  "isAnchoredCandidate",
);
assertContains(
  "resolveCssAnimationId allows anchored_ id to pass through non-css_animation kinds",
  renderSrc,
  "if (vs.kind !== \"css_animation\" && !isAnchoredCandidate) return null;",
);

assertContains(
  "emitPaneInterior asset-backed-anchored block exists",
  renderSrc,
  "Asset-backed anchored card.",
);
assertContains(
  "emitPaneInterior special-cases anchored_polaroid for image prop",
  renderSrc,
  'candidateId === "anchored_polaroid"',
);
assertContains(
  "emitPaneInterior threads asset URL into polaroid's image prop",
  renderSrc,
  "image: assetUrl",
);

const detSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
  "utf8",
);
assertContains(
  "exportCloneFilter drops <img> with blob: src",
  detSrc,
  'tag === "img" && src && /^blob:/i.test(src)',
);
assertContains(
  "exportCloneFilter blob-drop comment references v0.28.0n",
  detSrc,
  "v0.28.0n — Also drop <img> with `blob:` src",
);
assertContains(
  "exportCloneFilter blob-drop comment notes drawImagesDirect already paints them",
  detSrc,
  "drawImagesDirect (above the rasterize)",
);

const pkg = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);
// Same forward-compat as the v0.28.0m smoke: any v0.28.0-letter
// version is fine. The v0.28.0n features themselves are validated
// by the runtime + static-text checks above.
const versionOk = /^(0\.28\.(0-[a-z]+|\d+)|0\.29\.(0-[a-z]+|\d+)|0\.[3-9]\d?\.)/.test(pkg.version);
assertEq("root package.json on a v0.28.0-letter version (or later phase: 0.29+)", versionOk, true);

// ── Runtime: render a scene with anchored_polaroid backed by ai_image
// ──────────────────────────────────────────────────────────────────
//
// We import the compositionRenderer and feed it a Scene matching
// the SGB reel's scene 7 shape. Validate the rendered HTML contains
// the polaroid markup with image mode.
const { renderSceneHtml } = await import(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts")
);

// Minimal context — the renderer only uses what it reads.
const ctx = {
  assetUrls: {
    "pc_test/scene-1-secondary": "blob:http://localhost/scene1-blob",
    "pc_test/scene-2-secondary": "blob:http://localhost/scene2-blob",
    "pc_test/scene-3-secondary": "blob:http://localhost/scene3-blob",
    "pc_test/scene-4-secondary": "blob:http://localhost/scene4-blob",
    "pc_test/scene-5-secondary": "blob:http://localhost/scene5-blob",
  },
  masterVideoUrl: "./footage.mp4",
  style: { id: "brutalist", displayFontId: "anton", bodyFontId: "manrope" },
  theme: { id: "gold-on-ink", accent: "#e8b41b", ink: "#0a0a0a", bone: "#faf7f0" },
  displayFontId: "anton",
  bodyFontId: "manrope",
  rendererFormatVersion: "v28",
};

// Scene 7 shape: anchored_overlay + ai_image with anchored_polaroid id
const polaroidScene = {
  id: "sc_polaroid_test",
  index: 7,
  composition: "anchored_overlay",
  durationSec: 3.69,
  primary: { kind: "master_video" },
  secondary: {
    kind: "ai_image",
    cssAnimationId: "anchored_polaroid",
    cssAnimationProps: {
      caption: "Sleek chain, small pendant.",
      imagePrompt: "a photo prompt",
      imagePromptSource: "ai",
    },
    imageRef: "pc_test/scene-1-secondary",
    skipped: false,
  },
};

const polaroidHtml = renderSceneHtml(polaroidScene, ctx, 7);

assertContains(
  "polaroid scene: pane-secondary carries data-anim-id=anchored_polaroid",
  polaroidHtml,
  'data-anim-id="anchored_polaroid"',
);
assertContains(
  "polaroid scene: emits the .ovr-polaroid wrapper",
  polaroidHtml,
  "ovr-polaroid",
);
assertContains(
  "polaroid scene: image-mode CSS class active",
  polaroidHtml,
  "has-image",
);
assertContains(
  "polaroid scene: blob URL flows into the .pl-img background",
  polaroidHtml,
  "blob:http://localhost/scene1-blob",
);
assertContains(
  "polaroid scene: caption text preserved",
  polaroidHtml,
  "Sleek chain, small pendant",
);
assertNotContains(
  "polaroid scene: NO full-bleed <img class=pane-media> any more",
  polaroidHtml,
  '<img class="pane-media"',
);

// Scene 4 shape: anchored_overlay + ai_image with anchored_statbadge id
const statbadgeScene = {
  id: "sc_statbadge_test",
  index: 4,
  composition: "anchored_overlay",
  durationSec: 2.7,
  primary: { kind: "master_video" },
  secondary: {
    kind: "ai_image",
    cssAnimationId: "anchored_statbadge",
    cssAnimationProps: {
      label: "— STYLE —",
      num: "14 INCH",
      sub: "COLLAR FIT",
      mood: "confident",
    },
    imageRef: "pc_test/scene-2-secondary",
    skipped: false,
  },
};
const statbadgeHtml = renderSceneHtml(statbadgeScene, ctx, 4);

assertContains(
  "statbadge scene: data-anim-id=anchored_statbadge on pane-secondary",
  statbadgeHtml,
  'data-anim-id="anchored_statbadge"',
);
assertContains(
  "statbadge scene: emits the .ovr-statbadge wrapper",
  statbadgeHtml,
  "ovr-statbadge",
);
assertContains(
  "statbadge scene: user's num content visible in render",
  statbadgeHtml,
  "14 INCH",
);
assertNotContains(
  "statbadge scene: backing image URL is NOT in the rendered HTML (statbadge ignores it)",
  statbadgeHtml,
  "scene2-blob",
);
assertNotContains(
  "statbadge scene: NO full-bleed <img class=pane-media>",
  statbadgeHtml,
  '<img class="pane-media"',
);

// Negative-control 1: scene with ai_image AND cssAnimationId for a
// NON-anchored animation. We only widened the contract for anchored_*
// IDs; everything else must keep its v0.27.x behaviour (kind wins,
// no data-anim-id leaks). This guards a future regression where the
// widened resolveCssAnimationId branch over-fires.
const nonAnchoredAttachScene = {
  id: "sc_non_anchored_attach",
  index: 8,
  composition: "split_horizontal",
  durationSec: 2.5,
  primary: { kind: "master_video" },
  secondary: {
    kind: "ai_image",
    cssAnimationId: "stamp-reveal", // legitimately registered, NOT anchored_
    cssAnimationProps: { text: "OOPS" },
    imageRef: "pc_test/scene-3-secondary",
    skipped: false,
  },
};
const nonAnchoredHtml = renderSceneHtml(nonAnchoredAttachScene, ctx, 8);
assertNotContains(
  "non-anchored attach: no data-anim-id leak (ai_image+stamp-reveal stays as ai_image)",
  nonAnchoredHtml,
  'data-anim-id="stamp-reveal"',
);
assertContains(
  "non-anchored attach: full-bleed <img.pane-media> emitted as before",
  nonAnchoredHtml,
  '<img class="pane-media"',
);

// Negative-control 2: scene with ai_image AND no cssAnimationId.
// Pure legacy path; rendered HTML must be byte-identical to v0.27.x
// behaviour.
const pureAiImageScene = {
  id: "sc_pure_ai",
  index: 1,
  composition: "split_horizontal",
  durationSec: 2.44,
  primary: { kind: "master_video" },
  secondary: {
    kind: "ai_image",
    imageRef: "pc_test/scene-4-secondary",
    skipped: false,
  },
};
const pureAiImageHtml = renderSceneHtml(pureAiImageScene, ctx, 1);
assertContains(
  "pure ai_image: full-bleed <img.pane-media> emitted",
  pureAiImageHtml,
  '<img class="pane-media"',
);
assertNotContains(
  "pure ai_image: no data-anim-id added",
  pureAiImageHtml,
  "data-anim-id=",
);

// Positive control: a normal css_animation pane (not asset-backed)
// keeps rendering exactly as before.
const cssAnimSoloScene = {
  id: "sc_css_anim_solo",
  index: 2,
  composition: "solo",
  durationSec: 2.12,
  primary: {
    kind: "css_animation",
    cssAnimationId: "stamp-reveal",
    cssAnimationProps: { text: "HIGH FASHION" },
  },
};
const cssAnimHtml = renderSceneHtml(cssAnimSoloScene, ctx, 2);
assertContains(
  "css_animation solo: data-anim-id=stamp-reveal on pane-primary",
  cssAnimHtml,
  'data-anim-id="stamp-reveal"',
);
assertContains(
  "css_animation solo: stamp text preserved",
  cssAnimHtml,
  "HIGH FASHION",
);

// Positive control: anchored_sticker with kind=css_animation also
// keeps working (the v0.28.0n change is purely additive).
const anchoredCssScene = {
  id: "sc_anchored_css",
  index: 9,
  composition: "anchored_overlay",
  durationSec: 2.25,
  primary: { kind: "master_video" },
  secondary: {
    kind: "css_animation",
    cssAnimationId: "anchored_sticker",
    cssAnimationProps: { text: "HOLLOW", sub: "GOLD CHAIN" },
  },
};
const anchoredCssHtml = renderSceneHtml(anchoredCssScene, ctx, 9);
assertContains(
  "css_animation+anchored_sticker still emits data-anim-id",
  anchoredCssHtml,
  'data-anim-id="anchored_sticker"',
);
assertContains(
  "css_animation+anchored_sticker still emits .ovr-sticker",
  anchoredCssHtml,
  "ovr-sticker",
);

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures > 0 ? 1 : 0);

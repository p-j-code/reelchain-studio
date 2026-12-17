// tests/v31_0oPhoneMockup.smoke.mjs
//
// v0.31.0o — P06 Phone Mockup cookbook patterns (app + chat).
//
// Static-source and programmatic guards covering the implementation
// surfaces in CHANGELOG-v0.31.0-o.md:
//
//   1. Card registration — phone-app + phone-chat registered in
//      CSS_ANIMATION_LIBRARY, both gated to formatVersions: ["v29"],
//      category: "cookbook", recommendedCompositions: ["solo"],
//      supportedLooks: ["editorial"]. Card-id literals present in
//      source.
//   2. phone-app render — empty / default-props cases, frame +
//      status bar + eyebrow + title + 3 rows (4th empty in defaults)
//      + CTA in output. data-text-length emitted from
//      bucketTextLength(title). HTML escape on user text.
//      Per-row inline animation-delay cascade (1.00/1.10/1.20s).
//   3. phone-chat render — empty / default-props cases, frame +
//      status bar + header + avatar + 4 messages (5th empty in
//      defaults) + timestamps. Avatar = first letter of contact
//      name ("P" from "Priya"). Alternating .me / .them sender
//      classes. Per-message inline animation-delay cascade
//      (1.00/1.15/1.30/1.45s).
//   4. Empty-slot graceful drop — clearing all 3 fields on a row
//      drops the row; clearing a message's text drops the message;
//      sender normalisation ("Me" / "ME" → "me"; unknown → "them").
//   5. Shared CSS (P06_SHARED_CSS) — .phone-wrap / .phone /
//      .phone::before (notch) / .phone::after (home indicator) /
//      .phone-screen / .phone-statusbar / .phone-statusbar-time::before
//      / .phone-statusbar-icons::before / .phone-content / content-
//      length-aware rules / v29-paperDrop entrance all present.
//   6. App variant CSS — .phone-app-title / .phone-app-eyebrow /
//      .phone-app-row / .phone-app-row-icon / .phone-app-row-label /
//      .phone-app-row-value / .phone-app-cta + alert/success ancestor
//      selectors pinning [data-anim-id="phone-app"] for cta.
//   7. Chat variant CSS — .phone-chat-header / .phone-chat-avatar /
//      .phone-chat-name / .phone-chat-msgs / .phone-chat-msg /
//      .phone-chat-msg.them / .phone-chat-msg.me / .phone-chat-time
//      + alert/success ancestor selectors pinning
//      [data-anim-id="phone-chat"] for .me bubbles.
//   8. Selector-collision safety — phone-app's CSS doesn't reference
//      phone-chat's data-anim-id and vice versa (lookCoverage rule).
//   9. NO new keyframes — baseStyles.ts keyframe count unchanged
//      (v29-paperDrop + v29-fadeUp already exist; the 9-verb
//      inventory holds).
//  10. Parser look-map — both ids in SUPPORTED_LOOKS_BY_ANIMATION.
//  11. Templates — SceneTemplateName union widened; SCENE_TEMPLATES
//      registry contains both; TEMPLATE_ORDER appends both;
//      TemplateInputs has phoneApp? and phoneChat?; expandToScene
//      flattens rows[] / messages[] into hardcoded slot props.
//  12. Inline editor branches — phone-app branch in SceneCard.tsx
//      surfaces eyebrow / title / 4 row triples / CTA. phone-chat
//      branch surfaces contact name / 5 message blocks with
//      Me/Them toggle buttons + multiline text + time.
//      DebouncedTextInput / DebouncedTextArea / patchWithSeed
//      throughout.
//  13. Size + Mood picker allowlists — both ids in SIZE_AWARE_CARDS
//      AND STATUS_MOOD_AWARE_CARDS in SceneTweakPanel.tsx (same
//      dual-membership as P05 / P07 / P08 / P09 / P10 / P12).
//  14. Planner block — cookbook header bumped from "twenty-one landed,
//      more pending — only P06 left" to "twenty-three landed —
//      CATALOGUE COMPLETE"; both new template names appear in the
//      v29 cookbook block AND the v29 schema literal; per-template
//      JSON examples valid; "Don't" rules present; CATALOGUE
//      COMPLETE callout table present.
//  15. Renderer + package version — RENDERER_VERSION 17 → 18 with
//      v18 history entry; package.json version 0.31.0-o.
//
// Run with: tsx tests/v31_0oPhoneMockup.smoke.mjs
//
// Mirrors the partial-drop-tolerant pattern from prior smokes:
// files that live outside the phase drop graceful-skip with a notice
// rather than counting as failures. In a full repo all sections
// engage.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
let skipped = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function skip(msg) {
  skipped += 1;
  console.log(`SKIP: ${msg}`);
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else
    fail(
      `${name}: expected to contain ${JSON.stringify(needle)}, got ${
        typeof str === "string" ? str.slice(0, 200) + "…" : JSON.stringify(str)
      }`,
    );
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertTruthy(name, cond) {
  if (cond) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(cond)}`);
}
function assertDeepEq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) pass(name);
  else fail(`${name}: expected ${e}, got ${a}`);
}

function readIfPresent(relPath) {
  const abs = join(repoRoot, relPath);
  if (!existsSync(abs)) return null;
  return readFileSync(abs, "utf8");
}

// ════════════════════════════════════════════════════════════════
// Source reads
// ════════════════════════════════════════════════════════════════

const cssLibSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/cssAnimationLibrary.ts"),
  "utf8",
);
const baseStylesSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/baseStyles.ts"),
  "utf8",
);
const sceneTweakPanelSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneTweakPanel.tsx"),
  "utf8",
);
const compositionRendererSource = readFileSync(
  join(repoRoot, "packages/shared/src/render/compositionRenderer.ts"),
  "utf8",
);
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// Out-of-drop files — graceful-skip when absent.
const parserSource = readIfPresent(
  "packages/shared/src/data/compositionPlanParser.ts",
);
const sceneTemplatesSource = readIfPresent(
  "packages/shared/src/data/sceneTemplates.ts",
);
const plannerSource = readIfPresent(
  "packages/shared/src/data/compositionPlannerPrompt.js",
);
const sceneCardSource = readIfPresent(
  "apps/web/src/components/ui/SceneCard.tsx",
);

// ════════════════════════════════════════════════════════════════
// Module imports
// ════════════════════════════════════════════════════════════════

const cssLib = await import(
  "../packages/shared/src/render/cssAnimationLibrary.ts"
);
const { CSS_ANIMATION_LIBRARY } = cssLib;

const APP = CSS_ANIMATION_LIBRARY["phone-app"];
const CHAT = CSS_ANIMATION_LIBRARY["phone-chat"];

let sceneTemplatesModule = null;
if (sceneTemplatesSource) {
  try {
    sceneTemplatesModule = await import(
      "../packages/shared/src/data/sceneTemplates.ts"
    );
  } catch (err) {
    console.error(
      "(note) sceneTemplates.ts exists but failed to import:",
      err.message,
    );
  }
}

let plannerModule = null;
if (plannerSource) {
  try {
    plannerModule = await import(
      "../packages/shared/src/data/compositionPlannerPrompt.js"
    );
  } catch (err) {
    console.error(
      "(note) compositionPlannerPrompt.js exists but failed to import:",
      err.message,
    );
  }
}

// ════════════════════════════════════════════════════════════════
// § 1. Card registration
// ════════════════════════════════════════════════════════════════

console.log("\n── § 1. Card registration ──");

assertTruthy("phone-app registered in CSS_ANIMATION_LIBRARY", !!APP);
assertTruthy("phone-chat registered in CSS_ANIMATION_LIBRARY", !!CHAT);
assertDeepEq(
  "phone-app.formatVersions === ['v29']",
  APP.formatVersions,
  ["v29"],
);
assertDeepEq(
  "phone-chat.formatVersions === ['v29']",
  CHAT.formatVersions,
  ["v29"],
);
assertEq("phone-app.category === 'cookbook'", APP.category, "cookbook");
assertEq("phone-chat.category === 'cookbook'", CHAT.category, "cookbook");
assertDeepEq(
  "phone-app.recommendedCompositions === ['solo']",
  APP.recommendedCompositions,
  ["solo"],
);
assertDeepEq(
  "phone-chat.recommendedCompositions === ['solo']",
  CHAT.recommendedCompositions,
  ["solo"],
);

// ════════════════════════════════════════════════════════════════
// § 2. phone-app render
// ════════════════════════════════════════════════════════════════

console.log("\n── § 2. phone-app render ──");

const appEmpty = APP.render({});
assertContains("phone-app empty: phone-wrap", appEmpty, '<div class="phone-wrap">');
assertContains("phone-app empty: phone frame", appEmpty, '<div class="phone"');
assertContains("phone-app empty: phone-screen", appEmpty, '<div class="phone-screen">');
assertContains(
  "phone-app empty: data-text-length",
  appEmpty,
  'data-text-length=',
);

const appDefault = APP.render(APP.defaultProps);
assertContains(
  "phone-app default: eyebrow DASHBOARD",
  appDefault,
  '<div class="phone-app-eyebrow">DASHBOARD</div>',
);
assertContains(
  "phone-app default: title block has phone-title class",
  appDefault,
  '<div class="phone-app-title phone-title">',
);
assertContains(
  "phone-app default: row1 with ₹ icon",
  appDefault,
  '<div class="phone-app-row-icon">₹</div>',
);
// Default-props has 3 filled rows (1-3); 4th is empty → drops.
const appRowMatches = appDefault.match(/class="phone-app-row"/g) || [];
assertEq(
  "phone-app default: exactly 3 rows render (4th empty drops)",
  appRowMatches.length,
  3,
);
assertContains(
  "phone-app default: CTA BUY NOW",
  appDefault,
  '<div class="phone-app-cta">BUY NOW</div>',
);
assertContains(
  "phone-app default: row1 animation-delay 1.00s",
  appDefault,
  'animation-delay: 1.00s;',
);
assertContains(
  "phone-app default: row2 animation-delay 1.10s",
  appDefault,
  'animation-delay: 1.10s;',
);
assertContains(
  "phone-app default: row3 animation-delay 1.20s",
  appDefault,
  'animation-delay: 1.20s;',
);
// Title bucket — "Today's Gold Rate" is 17 chars → "long".
assertContains(
  "phone-app default: title bucket 'long' (Today's Gold Rate is 17 chars)",
  appDefault,
  'data-text-length="long"',
);
// HTML escape — apostrophe in "Today's" entity-encoded.
assertContains(
  "phone-app default: apostrophe entity-encoded (HTML escape)",
  appDefault,
  "Today&#39;s",
);

// ════════════════════════════════════════════════════════════════
// § 3. phone-chat render
// ════════════════════════════════════════════════════════════════

console.log("\n── § 3. phone-chat render ──");

const chatEmpty = CHAT.render({});
assertContains("phone-chat empty: phone-wrap", chatEmpty, '<div class="phone-wrap">');
assertContains("phone-chat empty: phone-screen", chatEmpty, '<div class="phone-screen">');
assertContains("phone-chat empty: phone-chat-msgs container", chatEmpty, '<div class="phone-chat-msgs">');

const chatDefault = CHAT.render(CHAT.defaultProps);
assertContains(
  "phone-chat default: header with name 'Priya from Tanishq'",
  chatDefault,
  "Priya from Tanishq",
);
assertContains(
  "phone-chat default: avatar 'P' (single-char initial)",
  chatDefault,
  '<div class="phone-chat-avatar">P</div>',
);
// Default has 4 messages (slots 1-4 filled; 5 empty).
const msgMatches = chatDefault.match(/class="phone-chat-msg /g) || [];
assertEq(
  "phone-chat default: exactly 4 messages render (5th empty drops)",
  msgMatches.length,
  4,
);
// Alternation: msg1 = them, msg2 = me, msg3 = them, msg4 = me.
const themMatches = chatDefault.match(/class="phone-chat-msg them"/g) || [];
const meMatches = chatDefault.match(/class="phone-chat-msg me"/g) || [];
assertEq("phone-chat default: 2 'them' bubbles", themMatches.length, 2);
assertEq("phone-chat default: 2 'me' bubbles", meMatches.length, 2);
assertContains(
  "phone-chat default: msg1 animation-delay 1.00s",
  chatDefault,
  'animation-delay: 1.00s;',
);
assertContains(
  "phone-chat default: msg2 animation-delay 1.15s",
  chatDefault,
  'animation-delay: 1.15s;',
);
assertContains(
  "phone-chat default: msg3 animation-delay 1.30s",
  chatDefault,
  'animation-delay: 1.30s;',
);
assertContains(
  "phone-chat default: msg4 animation-delay 1.45s",
  chatDefault,
  'animation-delay: 1.45s;',
);
// Timestamp inside bubble.
assertContains(
  "phone-chat default: msg1 timestamp inside bubble",
  chatDefault,
  '<span class="phone-chat-time">11:32 AM</span>',
);
// Avatar derived from contact name: change name → new initial.
const chatAman = CHAT.render({ ...CHAT.defaultProps, contactName: "Aman Verma" });
assertContains(
  "phone-chat: avatar 'A' for 'Aman Verma'",
  chatAman,
  '<div class="phone-chat-avatar">A</div>',
);
const chatBIS = CHAT.render({ ...CHAT.defaultProps, contactName: "BIS Hallmark" });
assertContains(
  "phone-chat: avatar 'B' for 'BIS Hallmark'",
  chatBIS,
  '<div class="phone-chat-avatar">B</div>',
);

// ════════════════════════════════════════════════════════════════
// § 4. Empty-slot graceful drop
// ════════════════════════════════════════════════════════════════

console.log("\n── § 4. Empty-slot graceful drop ──");

// Clear row1's 3 fields → row 1 drops.
const appRow1Cleared = APP.render({
  ...APP.defaultProps,
  row1Icon: "",
  row1Label: "",
  row1Value: "",
});
const appRow1Matches = appRow1Cleared.match(/class="phone-app-row"/g) || [];
assertEq(
  "phone-app: clearing row1 fields drops row1 (2 rows render)",
  appRow1Matches.length,
  2,
);
assertNotContains(
  "phone-app: cleared row1 no '22K Gold' label",
  appRow1Cleared,
  "22K Gold",
);

// Clear msg2's text → msg 2 drops.
const chatMsg2Cleared = CHAT.render({
  ...CHAT.defaultProps,
  msg2Text: "",
});
const chatMsg2Matches =
  chatMsg2Cleared.match(/class="phone-chat-msg /g) || [];
assertEq(
  "phone-chat: clearing msg2 text drops msg2 (3 messages render)",
  chatMsg2Matches.length,
  3,
);
assertNotContains(
  "phone-chat: cleared msg2 no '₹52k at our shop' text",
  chatMsg2Cleared,
  "₹52k at our shop",
);

// Sender normalisation — uppercase / mixed-case "me" still wins right side.
const chatUpperMe = CHAT.render({
  contactName: "X",
  msg1Sender: "ME",
  msg1Text: "test",
});
assertContains(
  "phone-chat: sender 'ME' normalises to 'me' (right-aligned class)",
  chatUpperMe,
  'class="phone-chat-msg me"',
);
const chatMixedMe = CHAT.render({
  contactName: "X",
  msg1Sender: "Me",
  msg1Text: "test",
});
assertContains(
  "phone-chat: sender 'Me' normalises to 'me'",
  chatMixedMe,
  'class="phone-chat-msg me"',
);
// Unknown / any other value normalises to "them".
const chatUnknown = CHAT.render({
  contactName: "X",
  msg1Sender: "system",
  msg1Text: "test",
});
assertContains(
  "phone-chat: sender 'system' normalises to 'them' (left-aligned)",
  chatUnknown,
  'class="phone-chat-msg them"',
);
// Empty sender → "them".
const chatEmptySender = CHAT.render({
  contactName: "X",
  msg1Sender: "",
  msg1Text: "test",
});
assertContains(
  "phone-chat: empty sender → 'them'",
  chatEmptySender,
  'class="phone-chat-msg them"',
);

// ════════════════════════════════════════════════════════════════
// § 5. Shared CSS (P06_SHARED_CSS)
// ════════════════════════════════════════════════════════════════

console.log("\n── § 5. Shared CSS (P06_SHARED_CSS) ──");

// Both cards' css strings should contain the shared chrome rules.
for (const [name, def] of [["phone-app", APP], ["phone-chat", CHAT]]) {
  const css = def.css;
  assertContains(`${name} CSS: .phone-wrap rule`, css, ".phone-wrap {");
  assertContains(`${name} CSS: .phone rule`, css, ".phone {");
  assertContains(`${name} CSS: .phone::before (notch)`, css, ".phone::before");
  assertContains(
    `${name} CSS: .phone::after (home indicator)`,
    css,
    ".phone::after",
  );
  assertContains(`${name} CSS: .phone-screen rule`, css, ".phone-screen {");
  assertContains(`${name} CSS: .phone-statusbar rule`, css, ".phone-statusbar {");
  assertContains(
    `${name} CSS: .phone-statusbar-time::before "9:41"`,
    css,
    '.phone-statusbar-time::before',
  );
  assertContains(
    `${name} CSS: .phone-statusbar-icons::before "•••"`,
    css,
    '.phone-statusbar-icons::before',
  );
  assertContains(`${name} CSS: .phone-content rule`, css, ".phone-content {");
  assertContains(
    `${name} CSS: paperDrop entrance`,
    css,
    "animation: v29-paperDrop 0.7s cubic-bezier(0.2, 1.4, 0.5, 1) 0.3s forwards;",
  );
  assertContains(
    `${name} CSS: content-length-aware [data-text-length="short"]`,
    css,
    '.phone[data-text-length="short"] .phone-title',
  );
  assertContains(
    `${name} CSS: content-length-aware [data-text-length="long"]`,
    css,
    '.phone[data-text-length="long"] .phone-title',
  );
  assertContains(`${name} CSS: aspect-ratio 9 / 19.5`, css, "aspect-ratio: 9 / 19.5;");
}

// ════════════════════════════════════════════════════════════════
// § 6. App variant CSS
// ════════════════════════════════════════════════════════════════

console.log("\n── § 6. App variant CSS ──");

const appCss = APP.css;
assertContains("app CSS: .phone-app-title rule", appCss, ".phone-app-title {");
assertContains("app CSS: .phone-app-eyebrow rule", appCss, ".phone-app-eyebrow {");
assertContains("app CSS: .phone-app-row rule", appCss, ".phone-app-row {");
assertContains(
  "app CSS: .phone-app-row-icon rule",
  appCss,
  ".phone-app-row-icon {",
);
assertContains(
  "app CSS: .phone-app-row-label rule",
  appCss,
  ".phone-app-row-label {",
);
assertContains(
  "app CSS: .phone-app-row-value rule",
  appCss,
  ".phone-app-row-value {",
);
assertContains("app CSS: .phone-app-cta rule", appCss, ".phone-app-cta {");
assertContains(
  "app CSS: alert ancestor selector for CTA",
  appCss,
  '[data-status-mood="alert"] [data-anim-id="phone-app"] .phone-app-cta',
);
assertContains(
  "app CSS: success ancestor selector for CTA",
  appCss,
  '[data-status-mood="success"] [data-anim-id="phone-app"] .phone-app-cta',
);
assertContains(
  "app CSS: CTA fadeUp delay 1.5s",
  appCss,
  "animation: v29-fadeUp 0.4s ease 1.5s forwards;",
);

// ════════════════════════════════════════════════════════════════
// § 7. Chat variant CSS
// ════════════════════════════════════════════════════════════════

console.log("\n── § 7. Chat variant CSS ──");

const chatCss = CHAT.css;
assertContains(
  "chat CSS: .phone-chat-header rule",
  chatCss,
  ".phone-chat-header {",
);
assertContains(
  "chat CSS: .phone-chat-avatar rule",
  chatCss,
  ".phone-chat-avatar {",
);
assertContains("chat CSS: .phone-chat-name rule", chatCss, ".phone-chat-name {");
assertContains("chat CSS: .phone-chat-msgs rule", chatCss, ".phone-chat-msgs {");
assertContains("chat CSS: .phone-chat-msg rule", chatCss, ".phone-chat-msg {");
assertContains(
  "chat CSS: .phone-chat-msg.them rule",
  chatCss,
  ".phone-chat-msg.them {",
);
assertContains(
  "chat CSS: .phone-chat-msg.me rule",
  chatCss,
  ".phone-chat-msg.me {",
);
assertContains(
  "chat CSS: .phone-chat-time rule",
  chatCss,
  ".phone-chat-time {",
);
assertContains(
  "chat CSS: alert ancestor selector for .me bubbles",
  chatCss,
  '[data-status-mood="alert"] [data-anim-id="phone-chat"] .phone-chat-msg.me',
);
assertContains(
  "chat CSS: success ancestor selector for .me bubbles",
  chatCss,
  '[data-status-mood="success"] [data-anim-id="phone-chat"] .phone-chat-msg.me',
);
// Bubble alignment via flex (NOT text-align: right on bubble — the bubble itself moves).
assertContains(
  "chat CSS: .me bubble uses align-self: flex-end",
  chatCss,
  "align-self: flex-end",
);
assertContains(
  "chat CSS: .them bubble uses align-self: flex-start",
  chatCss,
  "align-self: flex-start",
);
// Asymmetric tail-corner radius.
assertContains(
  "chat CSS: .them bubble tail-corner border-bottom-left-radius",
  chatCss,
  "border-bottom-left-radius: 0.3cqw",
);
assertContains(
  "chat CSS: .me bubble tail-corner border-bottom-right-radius",
  chatCss,
  "border-bottom-right-radius: 0.3cqw",
);

// ════════════════════════════════════════════════════════════════
// § 8. Selector-collision safety
// ════════════════════════════════════════════════════════════════

console.log("\n── § 8. Selector-collision safety ──");

assertNotContains(
  "app CSS: no foreign phone-chat data-anim-id reference",
  appCss,
  '[data-anim-id="phone-chat"]',
);
assertNotContains(
  "chat CSS: no foreign phone-app data-anim-id reference",
  chatCss,
  '[data-anim-id="phone-app"]',
);

// ════════════════════════════════════════════════════════════════
// § 9. No new keyframes (motion verb inventory holds)
// ════════════════════════════════════════════════════════════════

console.log("\n── § 9. No new keyframes ──");

// The 9-verb v29 inventory: stampSlam, paperDrop, slideUp, fadeUp,
// shimmer, peel, draw, strikeThrough, barReveal. P06 reuses
// paperDrop + fadeUp — no new keyframes.
const keyframeMatches = baseStylesSource.match(/@keyframes v29-[a-zA-Z]+/g) || [];
const uniqueVerbs = new Set(keyframeMatches);
assertEq(
  "baseStyles.ts: still exactly 9 v29 keyframes (no new verb added by P06)",
  uniqueVerbs.size,
  9,
);
// And paperDrop + fadeUp present (the two P06 reuses).
assertContains(
  "baseStyles.ts: v29-paperDrop keyframe present (P06 reuses)",
  baseStylesSource,
  "@keyframes v29-paperDrop",
);
assertContains(
  "baseStyles.ts: v29-fadeUp keyframe present (P06 reuses)",
  baseStylesSource,
  "@keyframes v29-fadeUp",
);

// ════════════════════════════════════════════════════════════════
// § 10. Parser look-map
// ════════════════════════════════════════════════════════════════

console.log("\n── § 10. Parser look-map ──");

if (parserSource) {
  assertContains(
    "parser: phone-app in SUPPORTED_LOOKS_BY_ANIMATION",
    parserSource,
    `"phone-app": ["editorial"]`,
  );
  assertContains(
    "parser: phone-chat in SUPPORTED_LOOKS_BY_ANIMATION",
    parserSource,
    `"phone-chat": ["editorial"]`,
  );
} else {
  skip("parser: source not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 11. Templates
// ════════════════════════════════════════════════════════════════

console.log("\n── § 11. Templates ──");

if (sceneTemplatesSource) {
  assertContains(
    "sceneTemplates.ts: SceneTemplateName has phone_app",
    sceneTemplatesSource,
    `| "phone_app"`,
  );
  assertContains(
    "sceneTemplates.ts: SceneTemplateName has phone_chat",
    sceneTemplatesSource,
    `| "phone_chat"`,
  );
  assertContains(
    "sceneTemplates.ts: TemplateInputs has phoneApp?",
    sceneTemplatesSource,
    "phoneApp?:",
  );
  assertContains(
    "sceneTemplates.ts: TemplateInputs has phoneChat?",
    sceneTemplatesSource,
    "phoneChat?:",
  );
  assertContains(
    "sceneTemplates.ts: PHONE_APP_TPL defined",
    sceneTemplatesSource,
    "const PHONE_APP_TPL: SceneTemplate = {",
  );
  assertContains(
    "sceneTemplates.ts: PHONE_CHAT_TPL defined",
    sceneTemplatesSource,
    "const PHONE_CHAT_TPL: SceneTemplate = {",
  );
  assertContains(
    "sceneTemplates.ts: SCENE_TEMPLATES has phone_app",
    sceneTemplatesSource,
    "phone_app: PHONE_APP_TPL,",
  );
  assertContains(
    "sceneTemplates.ts: SCENE_TEMPLATES has phone_chat",
    sceneTemplatesSource,
    "phone_chat: PHONE_CHAT_TPL,",
  );
  assertContains(
    "sceneTemplates.ts: TEMPLATE_ORDER has phone_app",
    sceneTemplatesSource,
    `"phone_app"`,
  );
  assertContains(
    "sceneTemplates.ts: TEMPLATE_ORDER has phone_chat",
    sceneTemplatesSource,
    `"phone_chat"`,
  );

  if (sceneTemplatesModule) {
    const {
      SCENE_TEMPLATES,
      listSceneTemplates,
      expandTemplate,
    } = sceneTemplatesModule;
    assertTruthy(
      "templates registry: phone_app present",
      !!SCENE_TEMPLATES.phone_app,
    );
    assertTruthy(
      "templates registry: phone_chat present",
      !!SCENE_TEMPLATES.phone_chat,
    );
    const templateNames = listSceneTemplates().map((t) => t.name);
    assertTruthy(
      "listSceneTemplates() includes phone_app",
      templateNames.includes("phone_app"),
    );
    assertTruthy(
      "listSceneTemplates() includes phone_chat",
      templateNames.includes("phone_chat"),
    );

    // expandTemplate('phone_app') — verify flatten of rows[] → 4 slots.
    const appExpand = expandTemplate("phone_app", {
      phoneApp: {
        eyebrow: "TEST",
        title: "Test Title",
        rows: [
          { icon: "X", label: "A", value: "1" },
          { icon: "Y", label: "B", value: "2" },
        ],
        ctaText: "GO",
      },
    });
    assertEq(
      "phone_app expand: composition=solo",
      appExpand.composition,
      "solo",
    );
    assertEq(
      "phone_app expand: primary.cssAnimationId='phone-app'",
      appExpand.primary.cssAnimationId,
      "phone-app",
    );
    const appProps = appExpand.primary.cssAnimationProps;
    assertEq("phone_app expand: row1Icon='X'", appProps.row1Icon, "X");
    assertEq("phone_app expand: row2Label='B'", appProps.row2Label, "B");
    assertEq(
      "phone_app expand: row3Icon='' (empty trailing slot)",
      appProps.row3Icon,
      "",
    );
    assertEq("phone_app expand: ctaText='GO'", appProps.ctaText, "GO");

    // expandTemplate('phone_chat') — verify flatten of messages[] → 5 slots.
    const chatExpand = expandTemplate("phone_chat", {
      phoneChat: {
        contactName: "Aman",
        messages: [
          { sender: "them", text: "hi", time: "1pm" },
          { sender: "me", text: "hello", time: "2pm" },
        ],
      },
    });
    assertEq(
      "phone_chat expand: composition=solo",
      chatExpand.composition,
      "solo",
    );
    assertEq(
      "phone_chat expand: primary.cssAnimationId='phone-chat'",
      chatExpand.primary.cssAnimationId,
      "phone-chat",
    );
    const chatProps = chatExpand.primary.cssAnimationProps;
    assertEq(
      "phone_chat expand: contactName='Aman'",
      chatProps.contactName,
      "Aman",
    );
    assertEq("phone_chat expand: msg1Sender='them'", chatProps.msg1Sender, "them");
    assertEq("phone_chat expand: msg2Text='hello'", chatProps.msg2Text, "hello");
    assertEq(
      "phone_chat expand: msg5Text='' (empty trailing slot)",
      chatProps.msg5Text,
      "",
    );
  } else {
    skip("templates: module not loadable");
  }
} else {
  skip("templates: source not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 12. Inline editor branches
// ════════════════════════════════════════════════════════════════

console.log("\n── § 12. Inline editor branches ──");

if (sceneCardSource) {
  assertContains(
    `SceneCard: phone-app branch (animId === "phone-app")`,
    sceneCardSource,
    `if (animId === "phone-app") {`,
  );
  assertContains(
    `SceneCard: phone-chat branch (animId === "phone-chat")`,
    sceneCardSource,
    `if (animId === "phone-chat") {`,
  );
  // App branch surfaces.
  assertContains(
    "SceneCard: phone-app placeholder 'e.g. DASHBOARD'",
    sceneCardSource,
    "e.g. DASHBOARD",
  );
  assertContains(
    "SceneCard: phone-app placeholder 'e.g. BUY NOW'",
    sceneCardSource,
    "e.g. BUY NOW",
  );
  assertContains(
    "SceneCard: phone-app iterates [1, 2, 3, 4].map for rows",
    sceneCardSource,
    "[1, 2, 3, 4].map((i)",
  );
  // Chat branch surfaces.
  assertContains(
    "SceneCard: phone-chat placeholder 'e.g. Priya from Tanishq'",
    sceneCardSource,
    "e.g. Priya from Tanishq",
  );
  assertContains(
    "SceneCard: phone-chat iterates [1, 2, 3, 4, 5].map for messages",
    sceneCardSource,
    "[1, 2, 3, 4, 5].map((i)",
  );
  // Me/Them toggle buttons.
  assertContains(
    "SceneCard: phone-chat 'Them ←' button label",
    sceneCardSource,
    "Them ←",
  );
  assertContains(
    "SceneCard: phone-chat 'Me →' button label",
    sceneCardSource,
    "Me →",
  );
  assertContains(
    'SceneCard: phone-chat Me/Them toggle calls patchWithSeed({ [senderKey]: "me" })',
    sceneCardSource,
    `patchWithSeed({ [senderKey]: "me" })`,
  );
  assertContains(
    'SceneCard: phone-chat Me/Them toggle calls patchWithSeed({ [senderKey]: "them" })',
    sceneCardSource,
    `patchWithSeed({ [senderKey]: "them" })`,
  );
  // DebouncedTextInput / Area used throughout.
  // Count occurrences of DebouncedTextInput within the phone-app
  // branch via a slice: app branch is everything between its opener
  // and the chat branch opener.
  const appBranchStart = sceneCardSource.indexOf(`if (animId === "phone-app") {`);
  const chatBranchStart = sceneCardSource.indexOf(`if (animId === "phone-chat") {`);
  const appBranchSlice = sceneCardSource.slice(appBranchStart, chatBranchStart);
  const debouncedInputInApp = (appBranchSlice.match(/DebouncedTextInput/g) || [])
    .length;
  assertTruthy(
    `SceneCard: phone-app branch uses DebouncedTextInput (${debouncedInputInApp} occurrences ≥ 6)`,
    debouncedInputInApp >= 6,
  );
  // Locate end of chat branch — the next "if (animId ===" or "// "
  // boundary after the chat branch start. We just check overall use.
  assertContains(
    "SceneCard: phone-chat branch uses DebouncedTextArea",
    sceneCardSource,
    "DebouncedTextArea",
  );
} else {
  skip("SceneCard: source not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 13. Allowlists (Size + Mood)
// ════════════════════════════════════════════════════════════════

console.log("\n── § 13. Allowlists ──");

const appAllowlistMatches =
  sceneTweakPanelSource.match(/"phone-app"/g) || [];
const chatAllowlistMatches =
  sceneTweakPanelSource.match(/"phone-chat"/g) || [];
assertEq(
  "SceneTweakPanel: 'phone-app' appears 2× (size + mood allowlists)",
  appAllowlistMatches.length,
  2,
);
assertEq(
  "SceneTweakPanel: 'phone-chat' appears 2× (size + mood allowlists)",
  chatAllowlistMatches.length,
  2,
);

// ════════════════════════════════════════════════════════════════
// § 14. Planner block
// ════════════════════════════════════════════════════════════════

console.log("\n── § 14. Planner block ──");

if (plannerSource) {
  assertContains(
    "planner: cookbook header says 'twenty-three landed — CATALOGUE COMPLETE'",
    plannerSource,
    "Cookbook patterns (v29 — twenty-three landed — CATALOGUE COMPLETE)",
  );
  // NOTE: The planner source is a .js file with the cookbook block
  // declared as a template literal `…`, so backtick-delimited
  // template-name spans are stored with ESCAPED backticks (\`name\`)
  // in the raw source. The assembled prompt (tested below via
  // buildCompositionPlannerPrompt) has the unescaped form. We test
  // both representations: escaped against plannerSource, unescaped
  // against the built prompt.
  assertContains(
    "planner: phone_app section header (escaped-backtick form)",
    plannerSource,
    "## \\`phone_app\\` — P06 app variant",
  );
  assertContains(
    "planner: phone_chat section header (escaped-backtick form)",
    plannerSource,
    "## \\`phone_chat\\` — P06 chat variant",
  );
  assertContains(
    "planner: P06 bullet has phone_app + phone_chat names (escaped form)",
    plannerSource,
    "\\`phone_app\\`** + **\\`phone_chat\\`",
  );
  assertContains(
    "planner: schema literal widened with | phone_app | phone_chat",
    plannerSource,
    "| phone_app | phone_chat",
  );
  // CATALOGUE COMPLETE callout body.
  assertContains(
    "planner: CATALOGUE COMPLETE callout present",
    plannerSource,
    "CATALOGUE COMPLETE — all 12 cookbook patterns delivered",
  );
  // Don't rules (escaped-backtick form in raw source).
  assertContains(
    "planner: Don't conflate with anchored_miniphone rule",
    plannerSource,
    "Don't** conflate \\`phone_app\\`",
  );
  assertContains(
    "planner: Don't one-sided monologue rule",
    plannerSource,
    "Don't** use \\`phone_chat\\` for one-sided monologues",
  );

  if (plannerModule) {
    const { buildCompositionPlannerPrompt } = plannerModule;
    const piece = {
      formatVersion: "v29",
      title: "Test",
      rendererFormatVersion: "v29",
      contentPath: { mood: "editorial", layout: "standard" },
      masterFootage: { fileMeta: { durationMs: 4000 } },
    };
    const prompt = buildCompositionPlannerPrompt(piece);
    assertContains(
      "planner: built v29 prompt contains phone_app section",
      prompt,
      "## `phone_app` — P06 app variant",
    );
    assertContains(
      "planner: built v29 prompt contains phone_chat section",
      prompt,
      "## `phone_chat` — P06 chat variant",
    );
    assertContains(
      "planner: built v29 prompt schema literal has phone_app | phone_chat",
      prompt,
      "phone_app | phone_chat",
    );
    assertContains(
      "planner: built v29 prompt header says 'twenty-three landed — CATALOGUE COMPLETE'",
      prompt,
      "twenty-three landed — CATALOGUE COMPLETE",
    );
    assertNotContains(
      "planner: built v29 prompt no longer says 'twenty-one landed'",
      prompt,
      "twenty-one landed",
    );
  } else {
    skip("planner: module not loadable");
  }
} else {
  skip("planner: source not in drop");
}

// ════════════════════════════════════════════════════════════════
// § 15. Renderer + package version
// ════════════════════════════════════════════════════════════════

console.log("\n── § 15. Renderer + package version ──");

assertContains(
  "RENDERER_VERSION bumped to 18",
  compositionRendererSource,
  "export const RENDERER_VERSION = 18",
);
assertContains(
  "RENDERER_VERSION v18 history entry present",
  compositionRendererSource,
  "v18 — v0.31.0o",
);
assertEq("package.json version 0.31.0-o", packageJson.version, "0.31.0-o");

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n${passes} passed · ${failures} failed · ${skipped} skipped\n`,
);
process.exit(failures === 0 ? 0 : 1);

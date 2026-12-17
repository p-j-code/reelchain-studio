// tests/v30_phase4a_textColor.smoke.mjs
//
// v0.30 Phase 4a — base text colour control.
//
// Phase 4 closed canvas-fallback parity for every v0.30 schema field
// except one the schema didn't have: a primary `textColor` override.
// Pre-Phase-4a the body text colour was theme-driven only
// (themeCaptionText with an ink-blur #ffffff legibility default),
// reachable from the Caption Studio Color section only through the
// theme — there was no way to recolour caption text per-piece or
// per-scene without changing every other surface. Phase 4a adds:
//
//   - textColor?: string on CaptionTemplate and SceneCaptionOverrides
//   - Color section picker in CaptionStudioPanel (Section C)
//   - Per-scene picker in SceneCaptionTweakPanel "More overrides"
//   - countOverrides accounts for textColor
//   - CaptionOverlay.computeTextColor honours it (wins over both
//     theme and ink-blur default)
//   - deterministicExport.computeCaptionTextColor mirrors the rule
//     (canvas-fallback exports render the same colour as the live
//     preview)
//   - CaptionRenderingInputs.template type carries textColor?: string
//
// This smoke verifies the schema additions, the renderer wiring (via
// the stub-ctx parity harness), and that defaults are preserved when
// textColor is unset.
//
// Run: tsx tests/v30_phase4a_textColor.smoke.mjs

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
function assertTrue(name, cond, detail) {
  if (cond) pass(name);
  else fail(`${name}${detail ? `: ${detail}` : ""}`);
}
function assertContains(name, str, needle) {
  if (typeof str === "string" && str.includes(needle)) pass(name);
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}

// ── Source-level checks ─────────────────────────────────────────

const typesSrc = readFileSync(
  join(repoRoot, "packages/shared/src/types.ts"),
  "utf8",
);
assertContains(
  "types: CaptionTemplate adds textColor?: string",
  typesSrc,
  "v0.30 Phase 4a — explicit override for the BODY",
);
assertContains(
  "types: SceneCaptionOverrides adds textColor?: string",
  typesSrc,
  "v0.30 Phase 4a — per-scene override for the base text colour",
);

const overlaySrc = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/CaptionOverlay.tsx"),
  "utf8",
);
assertContains(
  "CaptionOverlay: computeTextColor checks tpl.textColor first",
  overlaySrc,
  "if (tpl.textColor) return tpl.textColor;",
);

const exportSrc = readFileSync(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts"),
  "utf8",
);
assertContains(
  "deterministicExport: computeCaptionTextColor checks tpl.textColor first",
  exportSrc,
  "if (tpl.textColor) return tpl.textColor;",
);
assertContains(
  "deterministicExport: CaptionRenderingInputs.template includes textColor?",
  exportSrc,
  "textColor?: string;",
);

const panelSrc = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/CaptionStudioPanel.tsx"),
  "utf8",
);
assertContains(
  "CaptionStudioPanel: Section C exposes a Text color picker",
  panelSrc,
  'label="Text color"',
);
assertContains(
  "CaptionStudioPanel: Text color falls back to 'theme text' when unset",
  panelSrc,
  'defaultLabel="theme text"',
);

const sceneSrc = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCaptionTweakPanel.tsx"),
  "utf8",
);
assertContains(
  "SceneCaptionTweakPanel: 'More overrides' exposes Text color picker",
  sceneSrc,
  'label="Text color"',
);
assertContains(
  "SceneCaptionTweakPanel: textColor counted in override badge",
  sceneSrc,
  "if (o.textColor !== undefined) n++;",
);

// ── Stub canvas (shared with the Phase 4 parity test) ───────────

function makeCtxStub() {
  const ops = [];
  let _font = "";
  let _fillStyle = "";
  let _strokeStyle = "";
  let _lineWidth = 0;
  let _letterSpacing = "";
  return {
    canvas: { width: 1080, height: 1920 },
    set font(v) { _font = v; ops.push({ type: "font", value: v }); },
    get font() { return _font; },
    set fillStyle(v) { _fillStyle = v; ops.push({ type: "fillStyle", value: v }); },
    get fillStyle() { return _fillStyle; },
    set strokeStyle(v) { _strokeStyle = v; ops.push({ type: "strokeStyle", value: v }); },
    get strokeStyle() { return _strokeStyle; },
    set lineWidth(v) { _lineWidth = v; ops.push({ type: "lineWidth", value: v }); },
    get lineWidth() { return _lineWidth; },
    set letterSpacing(v) { _letterSpacing = v; ops.push({ type: "letterSpacing", value: v }); },
    get letterSpacing() { return _letterSpacing; },
    textAlign: "start",
    textBaseline: "alphabetic",
    lineJoin: "miter",
    save() { ops.push({ type: "save" }); },
    restore() { ops.push({ type: "restore" }); },
    beginPath() { ops.push({ type: "beginPath" }); },
    closePath() { ops.push({ type: "closePath" }); },
    moveTo() { ops.push({ type: "moveTo" }); },
    lineTo() { ops.push({ type: "lineTo" }); },
    quadraticCurveTo() { ops.push({ type: "quadraticCurveTo" }); },
    rect() { ops.push({ type: "rect" }); },
    arc() { ops.push({ type: "arc" }); },
    clip() { ops.push({ type: "clip" }); },
    fill() { ops.push({ type: "fill", color: _fillStyle }); },
    stroke() { ops.push({ type: "stroke", color: _strokeStyle, width: _lineWidth }); },
    fillRect(x, y, w, h) { ops.push({ type: "fillRect", rect: { x, y, w, h }, color: _fillStyle }); },
    strokeRect(x, y, w, h) { ops.push({ type: "strokeRect", rect: { x, y, w, h }, color: _strokeStyle, width: _lineWidth }); },
    fillText(text, x, y) { ops.push({ type: "fillText", text, x, y, color: _fillStyle, font: _font }); },
    strokeText(text, x, y) { ops.push({ type: "strokeText", text, x, y, color: _strokeStyle, font: _font }); },
    measureText(text) {
      const sizeMatch = _font.match(/(\d+(?:\.\d+)?)px/);
      const sizePx = sizeMatch ? parseFloat(sizeMatch[1]) : 16;
      return { width: sizePx * 0.55 * text.length };
    },
    translate() { ops.push({ type: "translate" }); },
    rotate(angle) { ops.push({ type: "rotate", angle }); },
    scale(sx, sy) { ops.push({ type: "scale", sx, sy }); },
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    _ops: ops,
  };
}

// ── Renderer + presets ──────────────────────────────────────────

const exportMod = await import(
  join(repoRoot, "apps/web/src/lib/deterministicExport.ts")
);
const { renderCaptionsToCanvas } = exportMod;

const sharedMod = await import(
  join(repoRoot, "packages/shared/src/data/captionTemplates.js")
);
const { CAPTION_TEMPLATES } = sharedMod;

// ── Helpers ─────────────────────────────────────────────────────

const scenesMeta = [{ index: 1, startSec: 0, endSec: 3 }];

function makeBlock() {
  // Plain 3-word block with no emphasis flags — keeps the
  // assertion narrow to the BASE text colour path, not the
  // emphasis-colour-swap path.
  return {
    sceneIndex: 1,
    treatment: "default",
    words: [
      { text: "hello", startSec: 0, endSec: 1 },
      { text: "world", startSec: 1, endSec: 2 },
      { text: "here", startSec: 2, endSec: 3 },
    ],
  };
}

function renderWith(template, themeCaptionText = "#ffffff") {
  const ctx = makeCtxStub();
  renderCaptionsToCanvas(ctx, 1080, 1920, 2.5, scenesMeta, {
    track: { blocks: [makeBlock()] },
    template,
    themeAccent: "#E8B41B",
    themeCaptionBg: "#0a0a0a",
    themeCaptionText,
  });
  return ctx._ops;
}

// Helper: collect all distinct fillStyle values used by fillText
// ops (the BASE text fill is what wins for non-emphasis words).
function textFillColors(ops) {
  return new Set(
    ops
      .filter((o) => o.type === "fillText")
      .map((o) => (typeof o.color === "string" ? o.color.toUpperCase() : "")),
  );
}

// ── Test 1: textColor explicit override on a transparent preset ─

{
  const base = CAPTION_TEMPLATES["cinematic"]; // backgroundMode: "transparent"
  const customTextColor = "#FF00FF"; // magenta — never produced by any other code path
  const tplWithColor = { ...base, textColor: customTextColor };
  const colors = textFillColors(renderWith(tplWithColor));
  assertTrue(
    "cinematic + textColor #FF00FF → magenta appears in fillText ops",
    colors.has("#FF00FF"),
    `colors: ${[...colors].join(", ")}`,
  );
}

// ── Test 2: textColor wins over ink-blur #ffffff default ────────

{
  const base = CAPTION_TEMPLATES["broadcast-tight"]; // backgroundMode: "ink-blur"
  // Without textColor, ink-blur returns #ffffff regardless of theme.
  const colorsDefault = textFillColors(renderWith(base, "#abcdef"));
  assertTrue(
    "broadcast-tight (ink-blur, no textColor) → uses #ffffff (theme ignored)",
    colorsDefault.has("#FFFFFF") && !colorsDefault.has("#ABCDEF"),
    `colors: ${[...colorsDefault].join(", ")}`,
  );

  // With textColor:"#FFFF00", the explicit override wins over ink-blur's #ffffff.
  const tplWithColor = { ...base, textColor: "#FFFF00" };
  const colorsWithOverride = textFillColors(renderWith(tplWithColor));
  assertTrue(
    "broadcast-tight + textColor #FFFF00 → yellow wins over ink-blur #ffffff",
    colorsWithOverride.has("#FFFF00") && !colorsWithOverride.has("#FFFFFF"),
    `colors: ${[...colorsWithOverride].join(", ")}`,
  );
}

// ── Test 3: textColor unset preserves pre-Phase-4a behaviour ────

{
  // broadcast-tight (ink-blur) → #ffffff regardless of theme.
  const inkBlur = textFillColors(renderWith(CAPTION_TEMPLATES["broadcast-tight"], "#0a0a0a"));
  assertTrue(
    "broadcast-tight (no textColor) honours ink-blur #ffffff override",
    inkBlur.has("#FFFFFF"),
    `colors: ${[...inkBlur].join(", ")}`,
  );

  // cinematic (transparent) → themeCaptionText.
  const cinematic = textFillColors(renderWith(CAPTION_TEMPLATES["cinematic"], "#123456"));
  assertTrue(
    "cinematic (no textColor) honours themeCaptionText",
    cinematic.has("#123456"),
    `colors: ${[...cinematic].join(", ")}`,
  );
}

// ── Test 4: emphasisColor still wins on emphasis words even with textColor set ──

{
  const base = CAPTION_TEMPLATES["cinematic"];
  const tpl = { ...base, textColor: "#0000FF" /* blue body */, emphasisColor: "#00FF00" /* green emphasis */ };
  const ctx = makeCtxStub();
  renderCaptionsToCanvas(ctx, 1080, 1920, 2.5, scenesMeta, {
    track: {
      blocks: [
        {
          sceneIndex: 1,
          treatment: "default",
          words: [
            { text: "hello", startSec: 0, endSec: 1 },
            { text: "world", startSec: 1, endSec: 2, emphasis: true },
            { text: "here", startSec: 2, endSec: 3 },
          ],
        },
      ],
    },
    template: tpl,
    themeAccent: "#E8B41B",
    themeCaptionBg: "#0a0a0a",
    themeCaptionText: "#ffffff",
  });
  const colors = textFillColors(ctx._ops);
  assertTrue(
    "textColor #0000FF + emphasisColor #00FF00 → both colours present (body blue, emphasis green)",
    colors.has("#0000FF") && colors.has("#00FF00"),
    `colors: ${[...colors].join(", ")}`,
  );
}

// ── Test 5: per-scene textColor (via resolveSceneTemplate) wins over piece textColor ──

{
  // The renderer's resolveSceneTemplate callback supplies a
  // per-scene template that overlays scene-level fields onto the
  // piece template. Phase 4a's contract: a scene's textColor wins
  // over the piece's textColor. We simulate by constructing the
  // resolved scene template directly and passing it via the
  // resolveSceneTemplate callback in the rendering inputs.
  const piece = { ...CAPTION_TEMPLATES["cinematic"], textColor: "#0000FF" };
  const scene = { ...piece, textColor: "#00FFFF" /* cyan wins */ };
  const ctx = makeCtxStub();
  renderCaptionsToCanvas(ctx, 1080, 1920, 2.5, scenesMeta, {
    track: { blocks: [makeBlock()] },
    template: piece,
    resolveSceneTemplate: () => scene,
    themeAccent: "#E8B41B",
    themeCaptionBg: "#0a0a0a",
    themeCaptionText: "#ffffff",
  });
  const colors = textFillColors(ctx._ops);
  assertTrue(
    "per-scene textColor #00FFFF wins over piece textColor #0000FF",
    colors.has("#00FFFF") && !colors.has("#0000FF"),
    `colors: ${[...colors].join(", ")}`,
  );
}

// ── Test 6: shipping presets don't set textColor (preserved defaults) ──

{
  for (const id of Object.keys(CAPTION_TEMPLATES)) {
    const preset = CAPTION_TEMPLATES[id];
    assertTrue(
      `preset ${id} ships WITHOUT textColor (preserves theme-driven default)`,
      preset.textColor === undefined,
      `got textColor=${JSON.stringify(preset.textColor)}`,
    );
  }
}

// ── Summary ─────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) {
  process.exit(1);
}

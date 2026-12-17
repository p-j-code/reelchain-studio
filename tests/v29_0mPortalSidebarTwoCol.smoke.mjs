// tests/v29_0mPortalSidebarTwoCol.smoke.mjs
//
// v0.29.0m — Three coupled UX improvements:
//
//   (1) CardVisibilityModal renders via React.createPortal to
//       document.body. Bypasses the SceneCard ancestor chain so
//       upstream containing-block creators (transform, will-change,
//       contain, etc.) can't make `position: fixed` resolve relative
//       to anything other than the viewport.
//
//   (2) Collapsible left sidebar in AppShell. New
//       useSidebarCollapsedStore (Zustand persist, mirrors
//       useCardSettingsStore shape). AppShell swaps the grid
//       template column width based on the flag and renders a
//       toggle button above the Stepper. Stepper accepts a new
//       `compact?: boolean` prop and renders a flat column of
//       icon-sized squares when true.
//
//   (3) AssembleStep two-column layout when a scene is selected.
//       Preview & export sits on the left (1fr); Edit scene in
//       place sits on the right (capped at 560px), sticky-positioned
//       so it stays in view while the user scrolls. Falls back to
//       single-column when no scene is selected, byte-identical to
//       v0.29.0l.
//
// Sections:
//    1. CardVisibilityModal: imports createPortal from react-dom    (1)
//    2. CardVisibilityModal: return wraps in createPortal(...,
//       document.body)                                              (2)
//    3. CardVisibilityModal: inner `fixed inset-0` overlay JSX
//       preserved (positioning unchanged inside the portal)         (1)
//    4. useSidebarCollapsedStore exists with collapsed,
//       setCollapsed, toggle                                        (3)
//    5. Store: persist key `reelchain.sidebarCollapsed.v1`          (1)
//    6. Store: default collapsed === false                          (1)
//    7. Store: toggle() flips, setCollapsed(true) sets              (2)
//    8. AppShell: imports useSidebarCollapsedStore                  (1)
//    9. AppShell: reads `collapsed` and `toggle` selectors          (2)
//   10. AppShell: grid template switches between
//       lg:grid-cols-[56px_1fr] and lg:grid-cols-[260px_1fr]        (2)
//   11. AppShell: sidebar toggle button JSX with onClick={toggle…}  (2)
//   12. AppShell: Stepper invoked with compact={sidebarCollapsed}   (1)
//   13. Stepper: declares StepperProps interface with compact?      (2)
//   14. Stepper: COMPACT_STEPS includes shotlist row                (1)
//   15. Stepper: compact branch renders aspect-square w-10 + title  (2)
//   16. AssembleStep: outer wrapper grid uses
//       lg:grid-cols-[1fr_minmax(0,560px)] when scene selected      (1)
//   17. AssembleStep: grid-cols-1 fallback when no scene selected   (1)
//   18. AssembleStep: right column wrapper has
//       xl:sticky xl:top-24 self-start min-w-0
//       (v0.29.0n: was lg:sticky lg:top-24)                        (1)
//   19. AssembleStep: existing Edit scene in place Card content
//       (SceneCard + props) preserved verbatim                      (3)
//   20. RENDERER_VERSION still 8                                    (1)
//   21. package.json version starts with 0.29.0
//       (v0.29.0n widening: was strict === 0.29.0-m, loosened to
//       startsWith — matches the v0.29.0a precedent)                (1)
//
// Run with: tsx tests/v29_0mPortalSidebarTwoCol.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
function pass(msg) {
  passes += 1;
  console.log(`  ✓ ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`  ✗ ${msg}`);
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
  else fail(`${name}: expected to contain ${JSON.stringify(needle)}`);
}
function assertNotContains(name, str, needle) {
  if (typeof str === "string" && !str.includes(needle)) pass(name);
  else fail(`${name}: expected NOT to contain ${JSON.stringify(needle)}`);
}
function assertMatch(name, str, regex) {
  if (typeof str === "string" && regex.test(str)) pass(name);
  else fail(`${name}: expected to match ${regex}`);
}

// ════════════════════════════════════════════════════════════════
// Module + source reads
// ════════════════════════════════════════════════════════════════

const modalSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/CardVisibilityModal.tsx"),
  "utf8",
);
const appShellSource = readFileSync(
  join(repoRoot, "apps/web/src/components/layout/AppShell.tsx"),
  "utf8",
);
const stepperSource = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/Stepper.tsx"),
  "utf8",
);
const sidebarStoreSource = readFileSync(
  join(repoRoot, "apps/web/src/store/sidebarCollapsed.ts"),
  "utf8",
);
const assembleSource = readFileSync(
  join(repoRoot, "apps/web/src/steps/assemble/PreviewSection.tsx"),
  "utf8",
);
const rootPackageJson = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ════════════════════════════════════════════════════════════════
// Section 1 — CardVisibilityModal imports createPortal
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 1: modal imports createPortal from react-dom ─────");

assertContains(
  "Modal: imports createPortal from react-dom",
  modalSource,
  'import { createPortal } from "react-dom";',
);

// ════════════════════════════════════════════════════════════════
// Section 2 — Modal return wraps in createPortal(..., document.body)
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 2: modal returns createPortal call ──────────────");

// The return statement should now begin with `return createPortal(`
// rather than `return (` followed immediately by JSX.
assertContains(
  "Modal: return statement uses createPortal(...)",
  modalSource,
  "return createPortal(",
);

// And the second arg must be document.body so the modal mounts at
// the body level (not at a custom portal root).
assertContains(
  "Modal: createPortal target is document.body",
  modalSource,
  "document.body,",
);

// ════════════════════════════════════════════════════════════════
// Section 3 — Inner overlay JSX preserved
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 3: inner fixed inset-0 overlay preserved ────────");

// The overlay div's class string is unchanged — the portal only
// re-parents the DOM, it doesn't change the JSX.
assertContains(
  "Modal: inner overlay still has fixed inset-0 ... z-50",
  modalSource,
  'className="fixed inset-0 bg-ink/40 flex items-center justify-center z-50"',
);

// ════════════════════════════════════════════════════════════════
// Section 4 — useSidebarCollapsedStore shape
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 4: useSidebarCollapsedStore shape ───────────────");

assertContains(
  "Store: declares interface field `collapsed: boolean`",
  sidebarStoreSource,
  "collapsed: boolean;",
);
assertContains(
  "Store: declares `setCollapsed: (v: boolean) => void`",
  sidebarStoreSource,
  "setCollapsed: (v: boolean) => void;",
);
assertContains(
  "Store: declares `toggle: () => void`",
  sidebarStoreSource,
  "toggle: () => void;",
);

// ════════════════════════════════════════════════════════════════
// Section 5 — Persist key
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 5: persist key reelchain.sidebarCollapsed.v1 ────");

assertContains(
  "Store: persist key 'reelchain.sidebarCollapsed.v1'",
  sidebarStoreSource,
  '"reelchain.sidebarCollapsed.v1"',
);

// ════════════════════════════════════════════════════════════════
// Section 6 — Default state collapsed === false
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 6: default collapsed === false ──────────────────");

// Source-side smoke: the default literal in the store body. The
// runtime smoke below (Section 7) is the authoritative check.
assertContains(
  "Store: default `collapsed: false`",
  sidebarStoreSource,
  "collapsed: false,",
);

// ════════════════════════════════════════════════════════════════
// Section 7 — Runtime: toggle and setCollapsed work
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 7: runtime store behaviour ──────────────────────");

// The store relies on Zustand's persist middleware which prefers
// localStorage. In Node we shim a minimal storage so the persist
// middleware initialises without crashing. Reset it before each
// test so leakage doesn't make the smoke flaky.
const memoryStorage = (() => {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    get length() {
      return map.size;
    },
    key: (i) => Array.from(map.keys())[i] ?? null,
  };
})();
globalThis.localStorage = memoryStorage;

const { useSidebarCollapsedStore } = await import(
  "../apps/web/src/store/sidebarCollapsed.ts"
);

// Reset to default before testing.
useSidebarCollapsedStore.setState({ collapsed: false });

useSidebarCollapsedStore.getState().toggle();
assertEq(
  "toggle() flips false → true",
  useSidebarCollapsedStore.getState().collapsed,
  true,
);
useSidebarCollapsedStore.getState().setCollapsed(false);
assertEq(
  "setCollapsed(false) resets to false",
  useSidebarCollapsedStore.getState().collapsed,
  false,
);

// ════════════════════════════════════════════════════════════════
// Section 8 — AppShell imports the store
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 8: AppShell imports useSidebarCollapsedStore ─────");

assertContains(
  "AppShell: imports useSidebarCollapsedStore",
  appShellSource,
  'import { useSidebarCollapsedStore } from "../../store/sidebarCollapsed.ts";',
);

// ════════════════════════════════════════════════════════════════
// Section 9 — AppShell reads collapsed + toggle selectors
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 9: AppShell reads collapsed + toggle ─────────────");

assertContains(
  "AppShell: reads `collapsed` selector",
  appShellSource,
  "useSidebarCollapsedStore((s) => s.collapsed)",
);
assertContains(
  "AppShell: reads `toggle` selector",
  appShellSource,
  "useSidebarCollapsedStore((s) => s.toggle)",
);

// ════════════════════════════════════════════════════════════════
// Section 10 — Grid template swap between 56px and 260px
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 10: grid template swap (56px ↔ 260px) ───────────");

assertContains(
  "AppShell: collapsed → lg:grid-cols-[56px_1fr]",
  appShellSource,
  '"lg:grid-cols-[56px_1fr]"',
);
assertContains(
  "AppShell: expanded → lg:grid-cols-[260px_1fr]",
  appShellSource,
  '"lg:grid-cols-[260px_1fr]"',
);

// ════════════════════════════════════════════════════════════════
// Section 11 — Sidebar toggle button
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 11: sidebar toggle button JSX ───────────────────");

assertContains(
  "AppShell: toggle button has onClick={toggleSidebar}",
  appShellSource,
  "onClick={toggleSidebar}",
);
// The button is hidden on <lg viewports — toggle is irrelevant
// when the sidebar already stacks above content.
assertContains(
  "AppShell: toggle button is `hidden lg:flex` (only on lg:+)",
  appShellSource,
  "hidden lg:flex",
);

// ════════════════════════════════════════════════════════════════
// Section 12 — AppShell passes compact prop to Stepper
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 12: Stepper invoked with compact prop ───────────");

assertContains(
  "AppShell: <Stepper compact={sidebarCollapsed} />",
  appShellSource,
  "<Stepper compact={sidebarCollapsed} />",
);

// ════════════════════════════════════════════════════════════════
// Section 13 — Stepper accepts compact prop
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 13: Stepper declares compact?: boolean ──────────");

assertContains(
  "Stepper: StepperProps interface declared",
  stepperSource,
  "interface StepperProps {",
);
assertContains(
  "Stepper: function signature destructures `compact = false`",
  stepperSource,
  "export function Stepper({ compact = false }: StepperProps) {",
);

// ════════════════════════════════════════════════════════════════
// Section 14 — COMPACT_STEPS includes shotlist row
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 14: COMPACT_STEPS includes shotlist ─────────────");

assertContains(
  "Stepper: COMPACT_STEPS contains shotlist entry with label 'Shot List'",
  stepperSource,
  '{ slug: "shotlist", num: "★", label: "Shot List", sec: "deliverable" as const }',
);

// ════════════════════════════════════════════════════════════════
// Section 15 — Compact branch JSX shape
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 15: compact branch renders 40px squares ──────────");

assertContains(
  "Stepper: compact branch uses aspect-square w-10",
  stepperSource,
  "aspect-square w-10",
);
assertContains(
  "Stepper: compact branch sets title={step.label} for tooltips",
  stepperSource,
  "title={step.label}",
);

// ════════════════════════════════════════════════════════════════
// Section 16 — AssembleStep grid template
//
// v0.29.0n widening: was originally lg:grid-cols-[1fr_minmax(0,560px)];
// updated to xl:grid-cols-[minmax(0,1fr)_minmax(0,480px)] when
// the v0.29.0n responsive fix moved the breakpoint up.
//
// v0.29.0o widening: that outer 2-column grid was removed entirely.
// SceneCard editor now lives INSIDE the Preview Card next to the
// iframe (where export controls used to sit), and export controls
// moved to a full-width section below the iframe row. The grid
// being asserted here is now the INNER grid inside the Preview
// Card body, with template `xl:grid-cols-[auto_1fr]` (iframe is
// auto-width, right pane absorbs remainder).
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 16: AssembleStep inner grid template ────────────");

assertContains(
  "AssembleStep: inner grid uses xl:grid-cols-[auto_1fr]",
  assembleSource,
  "xl:grid-cols-[auto_1fr]",
);

// ════════════════════════════════════════════════════════════════
// Section 17 — SceneCard mounts inside Preview Card right pane
//
// v0.29.0o widening: original assertion was a ternary regex
// asserting selectedScene swaps the outer grid template (now
// removed). v0.29.0o has no such top-level swap — the layout is
// fixed and the SceneCard appears inside the Preview Card right
// pane via a `selectedScene ? <SceneCard /> : <hint />` ternary
// inside the body of that Card. This widened assertion verifies
// the new mount-point shape: a SceneCard is rendered inside the
// inner grid's right pane.
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── Section 17: SceneCard mounts inside Preview Card ─────────",
);

assertMatch(
  "AssembleStep: ternary `selectedScene ? <SceneCard ...` inside Preview Card",
  assembleSource,
  /selectedScene\s*\?\s*\(\s*<SceneCard/,
);

// ════════════════════════════════════════════════════════════════
// Section 18 — No separate Edit Card / no sticky positioning
//
// v0.29.0o widening: original asserted the v0.29.0m sticky
// right-column wrapper. v0.29.0o removed both the sticky wrapper
// AND the separate `<Card eyebrow="Edit scene in place">` Card —
// SceneCard now lives inside the Preview Card directly. This
// assertion flipped to a regression guard: NO separate Edit Card,
// NO sticky positioning at the AssembleStep top level.
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 18: no separate Edit Card / no sticky ───────────");

assertNotContains(
  'AssembleStep: no separate <Card eyebrow="Edit scene in place"> at top level',
  assembleSource,
  '<Card eyebrow="Edit scene in place">',
);

// ════════════════════════════════════════════════════════════════
// Section 19 — SceneCard prop wiring preserved
//
// v0.29.0o widening: dropped the assertion that pinned
// `<Card eyebrow="Edit scene in place">` (the wrapping Card was
// removed in v0.29.0o; SceneCard now mounts directly inside the
// Preview Card's right pane). The two SceneCard prop-wiring
// assertions remain valid — the editor still receives the same
// patch handlers and asset-upload context, just at a different
// mount point.
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 19: SceneCard prop wiring preserved ─────────────");

// SceneCard prop wiring untouched.
assertContains(
  "AssembleStep: SceneCard receives onPatchComposition",
  assembleSource,
  "onPatchComposition={handlePatchSelectedComposition}",
);
assertContains(
  "AssembleStep: SceneCard receives assetUploadContext with hasMaster",
  assembleSource,
  "hasMaster: !!piece.masterFootage,",
);

// ════════════════════════════════════════════════════════════════
// Section 20 — RENDERER_VERSION still 8 (no renderer change)
// ════════════════════════════════════════════════════════════════

console.log("\n── Section 20: RENDERER_VERSION === 8 ──────────────────────");

const rendererModule = await import(
  "../packages/shared/src/render/compositionRenderer.ts"
);
assertEq("RENDERER_VERSION === 8", rendererModule.RENDERER_VERSION, 8);

// ════════════════════════════════════════════════════════════════
// Section 21 — package.json version starts with 0.29.0
// (v0.29.0n widening: original was strict "0.29.0-m"; loosened to
// startsWith matching the v0.29.0a precedent. Same rationale as
// the v0.29.0l → v0.29.0m widening of the v0.29.0l smoke.)
// ════════════════════════════════════════════════════════════════

console.log(
  "\n── Section 21: package.json version starts with 0.29.0 ─────",
);

const ver = rootPackageJson.version;
// v0.31.0a — widened from `startsWith("0.29.0")` to accept later
// 0.X.Y phases. The m-phase invariant ("portal sidebar two-column
// layout landed") is true for any version >= 0.29.0-m.
const VER_OK = /^0\.(29\.0-[m-z]|29\.\d+|[3-9]\d?\.\d+(?:-[a-z]+)?)$/;
if (typeof ver === "string" && VER_OK.test(ver)) {
  pass(`package.json: version is ${ver} (≥ 0.29.0-m)`);
} else {
  fail(
    `package.json: expected version >= 0.29.0-m, got ${JSON.stringify(ver)}`,
  );
}

// ════════════════════════════════════════════════════════════════
// Bonus — defence against accidental regressions
// ════════════════════════════════════════════════════════════════

console.log("\n── Bonus: defensive regression checks ──────────────────────");

// Modal must NOT also keep the old `return (` immediately followed
// by the overlay div as its very first non-comment chars after
// the close of `useEffect(...)`. Hard to assert positionally; the
// presence of `return createPortal(` and absence of a stray
// `return (\n    <div\n      className="fixed inset-0` is good
// enough.
assertNotContains(
  "Modal: no stray pre-portal `return (` before the overlay div",
  modalSource,
  'return (\n    <div\n      className="fixed inset-0 bg-ink/40 flex items-center justify-center z-50"',
);

// AppShell must NOT still have the old hard-coded grid template.
// (The new code references both via the conditional, so we just
// guard against the literal full string from v0.29.0l.)
assertNotContains(
  "AppShell: no stale `lg:grid-cols-[260px_1fr] gap-10 w-full` string",
  appShellSource,
  "lg:grid-cols-[260px_1fr] gap-10 w-full",
);

// ════════════════════════════════════════════════════════════════
// Summary
// ════════════════════════════════════════════════════════════════

console.log(
  `\n──────────────────────────────────────────────────────────────\n${passes} passed, ${failures} failed\n`,
);
if (failures > 0) process.exit(1);

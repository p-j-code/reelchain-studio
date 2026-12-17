// tests/v31_0fb_assembleEditorMountStability.smoke.mjs
//
// v0.31.0f-b — Keep AssembleStep's editor pane mounted across the
// brief rebuild-gap window. Source-level guards covering the JSX
// restructure documented in CHANGELOG-v0.31.0-f-b.md:
//
//   §1 The pre-0fb State B branch (`) : !piece.assembledReel ? (` ...
//      `) : (` STATE C opener) is GONE. The Preview Card's outer
//      ternary now collapses State A/B/C into State A or State C.
//   §2 State C's iframe column now branches internally on
//      `piece.assembledReel ? <ReelPreview/> : <placeholder>` —
//      the placeholder text "Rendering preview…" lives ONCE in the
//      whole file, inside that inner ternary, alongside the
//      `showFallback` "Render now" button.
//   §3 EditPaneTabs (the editor that hosts SceneCard +
//      DebouncedTextInput descendants) is rendered OUTSIDE the
//      assembledReel ternary — i.e., it's mounted whether or not the
//      cache exists.
//   §4 No store-schema changes: every `assembledReel: undefined`
//      site in store/piece.ts is preserved (count unchanged from
//      v0.31.0f-a). REBUILD_DEBOUNCE_MS still 100; auto-rebuild
//      effect still calls rebuildAssembledReel() inside a
//      setTimeout. v0.31.0e/f-a memo wraps still in place.
//   §5 Forward-compat — package.json.version >= "0.31.0-f-b".
//
// Run with: tsx tests/v31_0fb_assembleEditorMountStability.smoke.mjs

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = join(__dirname, "..");

let passed = 0;
let failed = 0;
const failures = [];
function ok(name, cond, detail) {
  if (cond) {
    passed++;
  } else {
    failed++;
    failures.push(`✗ ${name}${detail ? " — " + detail : ""}`);
  }
}

// v0.38-phaseD2 — concerns originally in one AssembleStep monolith now
// span PreviewSection.tsx (iframe ternary, EditPaneTabs mount),
// OutputPanel.tsx (assembledReel gate, returns null), and
// hooks/useBakedReelHtml.ts (REBUILD_DEBOUNCE_MS, auto-rebuild
// setTimeout / clearTimeout). The substring intent is preserved by
// concatenating these three files.
const assembleStep = [
  readFileSync(
    join(repoRoot, "apps/web/src/steps/assemble/PreviewSection.tsx"),
    "utf8",
  ),
  readFileSync(
    join(repoRoot, "apps/web/src/steps/assemble/OutputPanel.tsx"),
    "utf8",
  ),
  readFileSync(
    join(repoRoot, "apps/web/src/steps/assemble/hooks/useBakedReelHtml.ts"),
    "utf8",
  ),
].join("\n");
const piecesStore = readFileSync(
  join(repoRoot, "apps/web/src/store/piece.ts"),
  "utf8",
);
const pkg = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);

// ── §1. State B branch removed ────────────────────────────────────
//
// The pre-0fb signature of the deleted branch was the literal
// `) : !piece.assembledReel ? (` operator chain between State A's
// close and the State B body. It cannot appear anywhere else in the
// file (it's specifically the second ternary arm of the Preview-Card
// state machine), so a substring check is sufficient.
ok(
  "§1.1 deleted: `) : !piece.assembledReel ? (` (State B branch opener) absent",
  !assembleStep.includes(") : !piece.assembledReel ? ("),
);

// The empty right-column div was unique to State B (`min-w-0
// hidden md:block` with no children). Its absence confirms the
// branch body is gone, not just the conditional.
ok(
  "§1.2 deleted: empty right-column div from State B (space-y-4 min-w-0 hidden md:block /)",
  !/space-y-4 min-w-0 hidden md:block"\s*\/>/.test(assembleStep),
);

// v0.38-phaseD2 — the outer state branch is now an early return in
// the parent AssembleStep.tsx (`if (noScenes) return (...)`) rather
// than an inline JSX ternary inside the Preview Card. The
// architectural intent is unchanged: scene-count vs main render is
// a single binary check at the top of the parent, with no middle
// "State B" branch anywhere. The assertion checks the parent file
// directly for that shape.
const parentRaw = readFileSync(
  join(repoRoot, "apps/web/src/steps/AssembleStep.tsx"),
  "utf8",
);
ok(
  "§1.3 outer Preview-Card ternary is scene-count vs State C (no middle branch)",
  /if\s*\(\s*noScenes\s*\)\s*\{[\s\S]{0,1200}return/.test(parentRaw),
);

// ── §2. State C's iframe column has the inner placeholder ─────────
//
// "Rendering preview…" appears twice in the file: once in the v0.31.0f-b
// changelog comment block above the State C branch (descriptive prose),
// and once as the actual rendered JSX inside State C's iframe column.
// What matters is that the JSX (an element following a `<div className=…
// font-mono text-xs text-ink/60>` open tag) appears exactly once — there
// is no leftover State B placeholder elsewhere in the file.
const renderingPreviewJsxMatches =
  assembleStep.match(
    /<div className="font-mono text-xs text-ink\/60">\s*Rendering preview…/g,
  ) ?? [];
ok(
  "§2.1 'Rendering preview…' rendered JSX present exactly once",
  renderingPreviewJsxMatches.length === 1,
  `actual count: ${renderingPreviewJsxMatches.length}`,
);

// The placeholder must live INSIDE a `piece.assembledReel ?
// <ReelPreview> : <placeholder>` conditional gating the iframe
// column. Note the file ALSO contains a pre-existing
// `{piece.assembledReel ? (` at the Output Card gate higher up
// (line ~1684, unchanged since v0.18) — we want the SECOND one,
// which sits inside the iframe-column wrapper. Anchor the walk
// past iframeColIdx to skip the Output Card gate cleanly.
const iframeColIdx = assembleStep.indexOf('md:w-[360px] mx-auto md:mx-0 w-full');
const placeholderJsxIdx = assembleStep.indexOf(
  '<div className="font-mono text-xs text-ink/60">',
);
const innerTernaryIdx = assembleStep.indexOf("piece.assembledReel ? (", iframeColIdx);
const reelPreviewIdx = assembleStep.indexOf("<ReelPreview", innerTernaryIdx);
ok(
  "§2.2 iframe-column wrapper precedes inner `piece.assembledReel ? (` ternary",
  iframeColIdx > 0 && innerTernaryIdx > iframeColIdx,
);
ok(
  "§2.3 `<ReelPreview` sits inside the inner ternary's truthy arm",
  reelPreviewIdx > innerTernaryIdx && reelPreviewIdx < placeholderJsxIdx,
);
ok(
  "§2.4 placeholder JSX sits inside the inner ternary's falsy arm (after ReelPreview)",
  placeholderJsxIdx > reelPreviewIdx,
);

// The `showFallback` / "↻ Render now" button still hangs off the
// placeholder, gated by the 1.5s timer effect — unchanged from
// pre-0fb behaviour, just relocated.
ok(
  "§2.5 'Render now' fallback button still wired to rebuildAssembledReel",
  /onClick=\{rebuildAssembledReel\}[\s\S]{0,200}↻ Render now/.test(assembleStep),
);
ok(
  "§2.6 `showFallback ?` gate still wraps the Render-now button",
  /showFallback \?[\s\S]{0,300}↻ Render now/.test(assembleStep),
);

// ── §3. EditPaneTabs mounted outside the assembledReel ternary ────
//
// The whole point of v0.31.0f-b: EditPaneTabs must NOT be inside
// the `piece.assembledReel ? (...) : (...)` conditional that gates
// ReelPreview. Pre-0fb it was a sibling of ReelPreview inside the
// State-C-only branch (and absent in State B); post-0fb State B is
// gone so it sits in the unconditional grid right column.
//
// Static proof: find the inner ternary's closing `)}` and assert
// `<EditPaneTabs` is AFTER it (not between `piece.assembledReel ? (`
// and the matching `)}`).
const editPaneTabsIdx = assembleStep.indexOf("<EditPaneTabs");
ok(
  "§3.1 <EditPaneTabs is present in AssembleStep",
  editPaneTabsIdx > 0,
);
// The inner ternary's truthy arm contains `<ReelPreview`. The falsy
// arm contains "Rendering preview…". The ternary closes with `)}`
// after the placeholder. EditPaneTabs must sit after the close, i.e.
// after the placeholder index plus the closing chars.
//
// Pre-0fb in State C, EditPaneTabs was at column ~1943. Post-0fb the
// inner ternary expanded it down ~30 lines but EditPaneTabs is
// still in the grid's right column.
ok(
  "§3.2 <EditPaneTabs renders AFTER the assembledReel ternary closes (mounted unconditionally in State C)",
  editPaneTabsIdx > placeholderJsxIdx,
);

// Look 1500 chars before <EditPaneTabs and make sure there's no
// open `piece.assembledReel ? (` without a corresponding `) :` and
// `)}` close — i.e., EditPaneTabs is genuinely outside the
// conditional, not nested inside its truthy arm. Counting balanced
// parens this way is fragile, so the simpler proof:
// v0.38-phaseD2 — `piece.assembledReel ? (` now appears exactly
// once across the relevant subcomponents. Pre-D2 it appeared twice:
// the Output Card gate (~line 1684) and the iframe-column ternary
// (PreviewSection). The Output Card gate became an early
// `if (!piece.assembledReel) return null` at the top of OutputPanel
// when the section was extracted in phase D2 step 2.13 — same
// behaviour, cleaner control flow. The remaining single occurrence
// is the iframe-column ternary in PreviewSection.tsx. If a third
// `? (` gate were introduced (e.g. wrapping EditPaneTabs), we'd
// see two — the original spirit of the assertion.
const assembledReelGateMatches =
  assembleStep.match(/piece\.assembledReel \? \(/g) ?? [];
ok(
  "§3.3 `piece.assembledReel ? (` appears exactly once post-D2 (iframe-column ternary only; OutputPanel gate became early-return-null)",
  assembledReelGateMatches.length === 1,
  `actual count: ${assembledReelGateMatches.length}`,
);

// ── §4. No store / debounce / memo regressions ────────────────────
//
// `assembledReel: undefined` site count in piece.ts unchanged from
// v0.31.0f-a — the fix is UI-only.
const nullingSites =
  piecesStore.match(/assembledReel: undefined/g) ?? [];
ok(
  "§4.1 store/piece.ts still nulls assembledReel in the same 16 user-edit + structural sites (no schema change)",
  nullingSites.length === 16,
  `actual count: ${nullingSites.length}`,
);

// REBUILD_DEBOUNCE_MS still 100 (v0.31.0b/c constant unchanged).
ok(
  "§4.2 REBUILD_DEBOUNCE_MS = 100 (auto-rebuild debounce unchanged)",
  /const REBUILD_DEBOUNCE_MS = 100;/.test(assembleStep),
);

// Auto-rebuild effect body still inside a setTimeout — the body
// shape from v0.31.0b is preserved verbatim.
ok(
  "§4.3 auto-rebuild effect still uses `setTimeout(() => { ... }, REBUILD_DEBOUNCE_MS)`",
  /const timer = setTimeout\(\(\) => \{[\s\S]+?\}, REBUILD_DEBOUNCE_MS\);/.test(
    assembleStep,
  ),
);
ok(
  "§4.4 auto-rebuild effect's cleanup still calls clearTimeout",
  /return \(\) => clearTimeout\(timer\);/.test(assembleStep),
);

// v0.31.0e/f-a memo wraps untouched.
const reelPreview = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/ReelPreview.tsx"),
  "utf8",
);
ok(
  "§4.5 v0.31.0e ReelPreview memo wrap still in place",
  /export const ReelPreview = memo\(\s*forwardRef</.test(reelPreview),
);
const sceneCard = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/SceneCard.tsx"),
  "utf8",
);
ok(
  "§4.6 v0.31.0e SceneCard memo wrap still in place",
  /export const SceneCard = memo\(SceneCardImpl\);/.test(sceneCard),
);
const captionPanel = readFileSync(
  join(repoRoot, "apps/web/src/components/ui/CaptionStudioPanel.tsx"),
  "utf8",
);
ok(
  "§4.7 v0.31.0f-a CaptionStudioPanel memo wrap still in place",
  /memo\(function CaptionStudioPanel\(/.test(captionPanel),
);

// v0.31.0c/d debounced inputs still in use.
ok(
  "§4.8 v0.31.0d AnchoredField text branch still uses DebouncedTextInput",
  /case "text": \{[\s\S]+?<DebouncedTextInput[\s\S]+?onCommit=\{onChange\}/.test(
    sceneCard,
  ),
);

// ── §5. Version pin ───────────────────────────────────────────────
function geVersion(a, b) {
  // String-compare is enough for the linear 0.31.0-{a,b,c,…} suffix
  // we ship today; v0.31.0-f-b > v0.31.0-f-a > v0.31.0-f > v0.31.0-e.
  return a >= b;
}
ok(
  "§5.1 package.json.version >= 0.31.0-f-b",
  geVersion(pkg.version, "0.31.0-f-b"),
  `actual: ${pkg.version}`,
);

// ── Report ────────────────────────────────────────────────────────
if (failed === 0) {
  console.log(
    `✓ v0.31.0f-b editor-mount-stability smokes: ${passed} passed, 0 failed`,
  );
} else {
  console.log(
    `✗ v0.31.0f-b editor-mount-stability smokes: ${passed} passed, ${failed} failed`,
  );
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}

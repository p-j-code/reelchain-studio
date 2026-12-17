// tools/comparison-harness/buildComparison.mjs
//
// v0.27.3 — Diamond-reel comparison harness.
//
// Renders the same fixture twice (once tagged "v26", once tagged
// "v27") and emits three HTML files:
//
//   tools/comparison-harness/output/v26.html  — the v26-format render
//   tools/comparison-harness/output/v27.html  — the v27-format render
//   tools/comparison-harness/output/index.html — both in iframes,
//                                                 side-by-side
//
// Open output/index.html in any modern browser to see the two
// renders together. The harness intentionally outputs three files
// (not one combined doc with both renders inlined) so:
//   1. Each render is fully isolated — the v0.25.16 player JS
//      attaches a window-scoped scene-state machine that can't
//      coexist with a second instance in the same document.
//   2. Either side can be opened standalone in a separate tab for
//      a deeper look (DevTools, "Save As", etc.) without dragging
//      the other render along.
//   3. The diff is visible at the iframe-grid level — same
//      viewport size, same baked CSS variables, same scene timing,
//      different visual identity per data-fv branch.
//
// Run with: node --experimental-strip-types tools/comparison-harness/buildComparison.mjs
//
// What this harness does NOT do:
//   - Pixel-level diff. The spec called the eye-check "the cheapest
//     possible filter"; an automated pixel-diff would need a
//     headless-browser layer (Playwright / Puppeteer) and a baseline
//     image suite, which is its own focused phase.
//   - Asset-loading. The fixture's master video URL points at
//     ./footage.mp4 which doesn't exist; the renderer's <video>
//     tag stays in the HTML but plays as black. That's fine for
//     visual inspection — the side-by-side proves the CSS branching
//     works; verifying with real footage is a manual app-level test.
//   - App-route integration. This is a Node-runnable tool, not a
//     route in the web app. Opening the harness in the browser =
//     opening a static HTML file in the file:// scheme.

import { register } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Register the .js → .ts resolver hook BEFORE importing the renderer.
// The shared package uses NodeNext-style ".js" import specifiers
// (the convention is: source is .ts but specifiers reference the
// emitted .js); raw Node can't resolve those without a hook. The
// hook is in jsToTsResolver.mjs alongside this file.
register("./jsToTsResolver.mjs", pathToFileURL(__filename));

// Imports that depend on the loader hook are deferred until after
// register() has been called. Static imports execute too early —
// they run during module-evaluation, before register's effect
// reaches the resolver. Dynamic import() is what makes the hook
// actually fire on the first .js → .ts rewrite.
const { renderPieceHtml, makeStoragePathContext } = await import(
  "../../packages/shared/src/render/compositionRenderer.ts"
);
const { buildV26Fixture, buildV27Fixture, HARNESS_PROFILE } = await import(
  "./diamondReelFixture.mjs"
);

const outputDir = join(__dirname, "output");
mkdirSync(outputDir, { recursive: true });

// ── Render both pieces ────────────────────────────────────────────

const ctx = makeStoragePathContext({
  style: HARNESS_PROFILE.style,
  theme: HARNESS_PROFILE.theme,
  displayFontId: HARNESS_PROFILE.displayFontId,
  bodyFontId: HARNESS_PROFILE.bodyFontId,
  framing: undefined,
});

const v26Piece = buildV26Fixture();
const v27Piece = buildV27Fixture();

const v26Html = renderPieceHtml(v26Piece, ctx);
const v27Html = renderPieceHtml(v27Piece, ctx);

// renderPieceHtml emits a fragment (the .stage element + injected
// styles + inline script). For standalone viewing we wrap each
// fragment in a minimal HTML document. The script tag the renderer
// emits is self-bootstrapping; just dropping it inside <body> works.
//
// Note: the rendered HTML from renderPieceHtml already includes the
// <style> block (from buildBaseStyles) and the player <script>. The
// wrapping document just needs <html>/<head>/<body> shell.
function wrapStandalone(title, body) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${title}</title>
  <style>
    /* Page-level frame — keep it minimal so it doesn't fight the
       renderer's own .stage 9:16 layout. */
    html, body { margin: 0; padding: 0; background: #000; min-height: 100vh; }
  </style>
</head>
<body>
${body}
</body>
</html>`;
}

writeFileSync(
  join(outputDir, "v26.html"),
  wrapStandalone("Diamond reel — v0.26 render", v26Html),
  "utf8",
);
writeFileSync(
  join(outputDir, "v27.html"),
  wrapStandalone("Diamond reel — v0.27 render", v27Html),
  "utf8",
);

// ── Side-by-side index page ────────────────────────────────────────

// Two iframes sized to a fixed 9:16 box each, with sticky labels
// above them. The grid wraps to a column on narrow screens. Plain
// CSS, no framework — this is a inspection tool, not a product
// surface.
const indexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Reelchain v26 vs v27 — diamond reel comparison</title>
  <style>
    :root {
      --gap: 24px;
      --label-h: 56px;
      --frame-w: 360px;
      --frame-aspect: 9 / 16;
    }
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0;
      background: #1a1a1a;
      color: #eee;
      font-family: system-ui, -apple-system, sans-serif;
      min-height: 100vh;
    }
    header {
      padding: 20px var(--gap);
      border-bottom: 1px solid #333;
      background: #111;
    }
    header h1 {
      margin: 0 0 4px;
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    header p {
      margin: 0;
      font-size: 13px;
      color: #999;
      max-width: 700px;
      line-height: 1.5;
    }
    main {
      padding: var(--gap);
      display: grid;
      grid-template-columns: repeat(2, var(--frame-w));
      gap: var(--gap);
      justify-content: center;
      align-items: start;
    }
    @media (max-width: 800px) {
      main { grid-template-columns: var(--frame-w); }
    }
    .panel {
      display: flex; flex-direction: column;
      background: #000;
      border-radius: 4px;
      overflow: hidden;
    }
    .panel header {
      padding: 12px 16px;
      background: #222;
      border-bottom: 1px solid #333;
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #ccc;
    }
    .panel .meta {
      font-size: 11px;
      color: #888;
      letter-spacing: 0;
      text-transform: none;
      font-weight: 400;
      margin-top: 2px;
      display: block;
    }
    .panel iframe {
      display: block;
      width: var(--frame-w);
      aspect-ratio: var(--frame-aspect);
      border: 0;
      background: #000;
    }
    footer {
      padding: 20px var(--gap);
      border-top: 1px solid #333;
      background: #111;
      font-size: 12px;
      color: #777;
      line-height: 1.6;
    }
    footer code {
      background: #222;
      padding: 1px 4px;
      border-radius: 2px;
      font-size: 11px;
      color: #ccc;
    }
  </style>
</head>
<body>
  <header>
    <h1>Reelchain — diamond reel comparison</h1>
    <p>The same 6-scene fixture rendered twice. Left iframe is tagged <code style="background:#222;padding:1px 4px;border-radius:2px;font-size:11px;color:#ccc;">data-fv="v26"</code> (legacy v0.25/v0.26 visual). Right iframe is <code style="background:#222;padding:1px 4px;border-radius:2px;font-size:11px;color:#ccc;">data-fv="v27"</code> (Visual System 1.0 — redesigned cards, brand gold #D4AF37, hero-emphasize, 400ms transitions).</p>
  </header>
  <main>
    <div class="panel">
      <header>
        v0.26 render
        <span class="meta">data-fv="v26" · gold #e8b41b · 80ms transitions · no hero scale</span>
      </header>
      <iframe src="./v26.html" title="v26 render"></iframe>
    </div>
    <div class="panel">
      <header>
        v0.27 render
        <span class="meta">data-fv="v27" · gold #D4AF37 · 400ms transitions · 4% hero scale</span>
      </header>
      <iframe src="./v27.html" title="v27 render"></iframe>
    </div>
  </main>
  <footer>
    <p>What to look for, scene by scene:</p>
    <p>
      <strong>Scene 1 (talking head):</strong> Should look identical — no card CSS in either render.<br>
      <strong>Scene 2 (data card):</strong> v26 = receipt mockup with rotation, dotted lines, mono type. v27 = editorial typography, eyebrow + hero stat (₹6,420 /g) + detail rows.<br>
      <strong>Scene 3 (PIP list):</strong> v26 = numbered list with "01" "02" "03" zero-padded numerals + left gold rule. v27 = display-tier number, body-tier text, no chrome.<br>
      <strong>Scene 4 (comparison):</strong> v26 = chips with per-side borders. v27 = no borders, hero-tier stats, eyebrow labels.<br>
      <strong>Scene 5 (stamp):</strong> v26 = rotated stamp with inner tint, mid-tier type. v27 = pure typography, no rotation, hero-tier (84-180px) type. Watch the gold colour — v27 is more amber.<br>
      <strong>Scene 6 (CTA):</strong> v26 = caption-card-bg blank surface (caption is from React overlay, missing here). v27 = pull-quote with the actual line displayed.
    </p>
    <p>Open <code style="background:#222;padding:1px 4px;border-radius:2px;font-size:11px;color:#ccc;">v26.html</code> or <code style="background:#222;padding:1px 4px;border-radius:2px;font-size:11px;color:#ccc;">v27.html</code> directly in a new tab for a full-viewport view.</p>
  </footer>
</body>
</html>`;

writeFileSync(join(outputDir, "index.html"), indexHtml, "utf8");

// ── Sanity output ──────────────────────────────────────────────────

console.log("Wrote:");
console.log(`  ${join(outputDir, "v26.html")} (${v26Html.length} bytes)`);
console.log(`  ${join(outputDir, "v27.html")} (${v27Html.length} bytes)`);
console.log(`  ${join(outputDir, "index.html")} (${indexHtml.length} bytes)`);
console.log("");
console.log("Open the index in a browser to see the side-by-side comparison.");

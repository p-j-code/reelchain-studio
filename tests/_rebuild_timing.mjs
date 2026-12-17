// Diagnostic — time useRebuildAssembledReel's synchronous work against a
// 12-scene piece resembling the user's video. NOT a smoke test; not part
// of the acceptance set. Run with: tsx tests/_rebuild_timing.mjs

import {
  CSS_ANIMATION_LIBRARY,
  getStylePreset,
  getColorTheme,
} from "../packages/shared/src/index.ts";

// We import buildAssembledHtml directly from the web app's lib, which in
// turn pulls in renderPieceHtml from @reelchain/shared and bakePlayerScript
// from the local apps tree. tsx resolves the workspace import.
import { buildAssembledHtml } from "../apps/web/src/lib/renderPiece.ts";

// Build a synthetic 12-scene piece. Scene 08 carries the cookbook cards
// the user was clicking through (stamp-verdict, then bigstat-takeover).
// The other 11 scenes use mixed master_video + css_animation panes so the
// renderer has to walk the full collectPanes() path.

const now = new Date().toISOString();

function makeScene(i, primary, secondary) {
  return {
    id: `s${i}`,
    durationSec: 4,
    voice: `Scene ${i} voice line — Hindi-English mix sample text for rendering.`,
    treatment: "talking_head",
    visualBrief: "Indian creator talking to camera; gold/jewelry theme.",
    composition: "solo",
    primary,
    secondary,
    statusMood: "neutral",
    sizeBucket: "medium",
    lastEditedAt: now,
  };
}

const scenes = [];
for (let i = 1; i <= 12; i++) {
  scenes.push(
    makeScene(
      i,
      {
        kind: "css_animation",
        cssAnimationId: i === 8 ? "bigstat-takeover" : "stamp-reveal",
        cssAnimationProps: i === 8 ? { label: "— 2026 KA RATE —", stat: "qwe", sub: "PER GRAM · GOLD" } : { text: "NEW" },
        cssAnimationLook: "editorial",
      },
      i % 3 === 0
        ? { kind: "stock_image", imageRef: `piece1/scene-${i}-secondary` }
        : undefined,
    ),
  );
}

const piece = {
  id: "piece1",
  title: "Central Bank Gold Update",
  rendererFormatVersion: "v29",
  storyboard: { scenes, totalDurationSec: 48 },
  masterFootage: { fileRef: "piece1/master", framing: undefined, transcript: undefined },
  script: { lines: [], totalDurationSec: 48, lastEditedAt: now },
};

const style = getStylePreset("editorial");
const theme = getColorTheme("ink-gold");

// 5 warmups, then 20 timed runs.
for (let i = 0; i < 5; i++) buildAssembledHtml(piece, style, theme, "Anton", "Manrope");

const times = [];
for (let i = 0; i < 20; i++) {
  const t0 = performance.now();
  const html = buildAssembledHtml(piece, style, theme, "Anton", "Manrope");
  const t1 = performance.now();
  times.push(t1 - t0);
  if (i === 0) console.log(`First timed run: HTML size = ${html.length.toLocaleString()} chars`);
}

times.sort((a, b) => a - b);
const median = times[10];
const p95 = times[19];
const min = times[0];
const max = times[19];
const avg = times.reduce((a, b) => a + b, 0) / times.length;
console.log(`Build time over 20 runs (ms): median=${median.toFixed(2)}  p95=${p95.toFixed(2)}  min=${min.toFixed(2)}  max=${max.toFixed(2)}  avg=${avg.toFixed(2)}`);

// Sanity — confirm the user's typed "qwe" is actually in the output and
// the bigstat-takeover card's renderer is reached without throwing.
const html = buildAssembledHtml(piece, style, theme, "Anton", "Manrope");
console.log("\nContains 'qwe':", html.includes("qwe"));
console.log("Contains bigstat-takeover marker:", html.includes('data-anim-id="bigstat-takeover"'));
console.log("Contains rcrenderer marker:", /<!--rcrenderer:v\d+-->/.test(html));

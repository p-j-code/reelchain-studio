// tests/captionTiming.smoke.mjs
//
// Which caption shows when, how a long spoken line is shortened, and that
// bullet cards keep their bullets in the exported video.
//
// Run:
//   npx tsx tests/captionTiming.smoke.mjs

import assert from "node:assert/strict";
import { captionFromVoice } from "@reelchain/shared";
import { activeCaptionIndex } from "../apps/web/src/lib/activeCaption.ts";
import { genericCookbookFallback } from "../apps/web/src/lib/cssAnimationCanvasFallback.ts";

const caption = (startSec, endSec) => ({ words: [{ startSec, endSec }] });

// Scenes run back to back, so the first caption is still lingering when the
// second one starts. The second must win straight away.
const track = [caption(0, 5), caption(5.1, 9), { words: [] }, caption(20, 21)];
assert.equal(activeCaptionIndex(track, 4), 0);
assert.equal(activeCaptionIndex(track, 5.05), 0, "lingers until the next one starts");
assert.equal(activeCaptionIndex(track, 5.1), 1, "new caption replaces a lingering one");
assert.equal(activeCaptionIndex(track, 10.9), 1, "stays up to two seconds after its last word");
assert.equal(activeCaptionIndex(track, 12), -1);
assert.equal(activeCaptionIndex([], 1), -1);

assert.equal(captionFromVoice("Short line."), "Short line.");
assert.equal(captionFromVoice(undefined), "");
assert.equal(
  captionFromVoice("Five steps. One big pan. This is how a Mumbai stall makes pav bhaji."),
  "Five steps. One big pan. This is how a Mumbai stall makes",
  "never ends in half a word",
);
assert.equal(captionFromVoice("a".repeat(80)).length, 60);

// A stand-in canvas that records the text drawn on it.
const drawn = [];
const ctx = new Proxy({}, {
  get: (target, key) => {
    if (key === "measureText") return (text) => ({ width: text.length * 10 });
    if (key === "fillText") return (text) => drawn.push(text);
    return key in target ? target[key] : () => {};
  },
});
const theme = new Proxy({}, { get: () => "#ffffff" });
genericCookbookFallback(
  ctx,
  { x: 0, y: 0, w: 1080, h: 960 },
  { tab: "3 steps", title: "Make it", bullet1: "Chop", bullet2: "Cook", bullet3: "Mash" },
  5,
  theme,
);
for (const text of ["3 STEPS", "Make it", "• Chop", "• Cook", "• Mash"]) {
  assert.ok(drawn.includes(text), `bullet card draws "${text}", got ${JSON.stringify(drawn)}`);
}

console.log("captionTiming: all checks passed");

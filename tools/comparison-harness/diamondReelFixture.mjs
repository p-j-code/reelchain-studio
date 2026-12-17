// tools/comparison-harness/diamondReelFixture.mjs
//
// v0.27.3 — A diamond-reel-shaped fixture for the v26 vs v27
// comparison harness.
//
// The Visual System 1.0 spec calls out the diamond reel as the
// canonical regression suite — "screenshot the diamond reel scene-
// by-scene with v0.26.1 [now v0.26.3], then mock up each scene in
// Figma using the templates above." This fixture plays that role
// at the *renderer* level: 6 scenes covering the spec's main scene
// types, used by the harness to render the SAME piece twice (once
// tagged v26, once v27) so a reviewer can put the two outputs
// side-by-side.
//
// What the scenes cover:
//   1. solo + master video — establish the talking head. Tests the
//      no-card baseline; should look identical in v26 and v27 since
//      no card CSS applies.
//   2. solo + bill-card / data-reveal — tests the rename pair.
//      v26 piece references "bill-card" id; v27 piece references
//      "data-reveal" id. Different visuals deliberate.
//   3. pip_top_right + numbered-list / enumeration — tests the
//      other rename pair, with PIP geometry in play (where the
//      v0.26.2 PIP-text overrides matter).
//   4. split_vertical + comparison-chips — tests an in-place
//      redesign. Same id in v26 and v27; visual difference comes
//      from the .scene[data-fv="v27"] cascade in cssAnimationLibrary.
//   5. solo + stamp-reveal — tests the in-place stamp redesign.
//      v26 has rotation + inner tint; v27 drops both, hero-tier type.
//   6. solo + pull-quote (v27 only) — tests Template E content.
//      v0.27.1 added this card; v26 doesn't reference it.
//
// The fixture is shape-only — every cell is a JSON object that
// makeStoragePathContext + renderPieceHtml can ingest. No asset
// loading, no app dependencies; the master video URL points at a
// missing file and the renderer copes (the <video> tag stays in
// the HTML output but fails to play, which is fine for a visual
// inspection harness).

/**
 * Build the v26-flavoured fixture. References v0.26 card ids
 * (bill-card, numbered-list) and stamps rendererFormatVersion as
 * "v26" so the renderer takes the legacy CSS path.
 */
export function buildV26Fixture() {
  return {
    id: "diamond-reel-v26",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    pipelineStage: "ready",
    rendererFormatVersion: "v26",
    research: { topic: "Diamond reel comparison", sources: [], synthesis: "" },
    ideation: { angles: [], selectedAngleId: null },
    brief: {
      targetDurationSec: 18,
      primaryPlatform: "instagram",
      pillarId: "ai-x-gold",
      audienceNote: "",
      toneNote: "",
    },
    hook: { templateId: "", text: "", score: 0, scoreReady: false },
    script: { lines: [], totalDurationSec: 18 },
    storyboard: {
      scenes: [
        // Scene 1 — establish the talking head
        {
          id: "s1",
          index: 0,
          treatment: "talking_head_full",
          voice: "Yeh diamond bill mein dekhna zaruri hai.",
          visualBrief: "Talking head full bleed",
          durationSec: 3,
          assetKind: "talking_head",
          composition: "solo",
          primary: { kind: "master_video" },
        },
        // Scene 2 — receipt detail (v26: bill-card)
        {
          id: "s2",
          index: 1,
          treatment: "broll_data_card",
          voice: "Receipt mein gold rate dikhna chahiye.",
          visualBrief: "Receipt mockup",
          durationSec: 3,
          assetKind: "data_card",
          composition: "solo",
          primary: {
            kind: "css_animation",
            cssAnimationId: "bill-card",
            cssAnimationLook: "editorial",
            cssAnimationProps: {
              lines: [
                { label: "Gold rate (24K)", amount: "₹6,420 /g" },
                { label: "Diamond carat", amount: "0.45" },
                { label: "Making charge", amount: "12%" },
                { label: "GST", amount: "3%" },
              ],
            },
          },
        },
        // Scene 3 — numbered list in a PIP corner (v26: numbered-list)
        {
          id: "s3",
          index: 2,
          treatment: "broll_list_pip",
          voice: "Teen cheezein check kijiye.",
          visualBrief: "Three checks list, pip top-right",
          durationSec: 3,
          assetKind: "list_pip",
          composition: "pip_top_right",
          primary: { kind: "master_video" },
          secondary: {
            kind: "css_animation",
            cssAnimationId: "numbered-list",
            cssAnimationLook: "editorial",
            cssAnimationProps: {
              items: [
                "Hallmark check",
                "Receipt verification",
                "Carat certification",
              ],
            },
          },
        },
        // Scene 4 — comparison-chips (in-place redesign)
        {
          id: "s4",
          index: 3,
          treatment: "broll_comparison",
          voice: "Pehle aur ab.",
          visualBrief: "Before vs after comparison",
          durationSec: 3,
          assetKind: "comparison",
          composition: "split_vertical",
          primary: {
            kind: "css_animation",
            cssAnimationId: "comparison-chips",
            cssAnimationLook: "editorial",
            cssAnimationProps: {
              before: { label: "Old rate", stat: "₹4,820" },
              after: { label: "New rate", stat: "₹6,420" },
            },
          },
        },
        // Scene 5 — stamp-reveal (in-place redesign)
        {
          id: "s5",
          index: 4,
          treatment: "broll_stamp",
          voice: "Mandatory!",
          visualBrief: "Stamp reveal",
          durationSec: 3,
          assetKind: "stamp",
          composition: "solo",
          primary: {
            kind: "css_animation",
            cssAnimationId: "stamp-reveal",
            cssAnimationLook: "editorial",
            cssAnimationProps: { text: "MANDATORY" },
          },
        },
        // Scene 6 — closing CTA. v26 uses caption-card-bg (the
        // pre-Phase 1 idiom for closing scenes). The harness
        // intentionally chooses different cards for v26 vs v27 here
        // because the spec deprecates caption-card-bg and replaces
        // it with pull-quote / lower_third.
        {
          id: "s6",
          index: 5,
          treatment: "broll_cta",
          voice: "Aise smart videos ke liye follow kijiye.",
          visualBrief: "Closing CTA",
          durationSec: 3,
          assetKind: "cta",
          composition: "solo",
          primary: {
            kind: "css_animation",
            cssAnimationId: "caption-card-bg",
            cssAnimationLook: "editorial",
            cssAnimationProps: {},
          },
        },
      ],
    },
    masterFootage: {
      fileRef: "lab/diamond-reel-master",
      fileMeta: {
        name: "diamond-reel-master.mp4",
        type: "video/mp4",
        sizeBytes: 12000,
        width: 540,
        height: 960,
        durationMs: 18000,
      },
    },
  };
}

/**
 * Build the v27-flavoured fixture. Same scenes, but uses v0.27 card
 * ids (data-reveal, enumeration, pull-quote) and stamps
 * rendererFormatVersion as "v27" so the renderer takes the v27 CSS
 * path (in-place redesigns scoped under `.scene[data-fv="v27"]`,
 * brand gold #D4AF37 cascade, hero-emphasize beat, 400ms
 * transitions).
 *
 * Scene structure mirrors the v26 fixture so the harness can render
 * BOTH side-by-side and the reviewer can scrub frame-by-frame.
 */
export function buildV27Fixture() {
  return {
    id: "diamond-reel-v27",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    pipelineStage: "ready",
    rendererFormatVersion: "v27",
    research: { topic: "Diamond reel comparison", sources: [], synthesis: "" },
    ideation: { angles: [], selectedAngleId: null },
    brief: {
      targetDurationSec: 18,
      primaryPlatform: "instagram",
      pillarId: "ai-x-gold",
      audienceNote: "",
      toneNote: "",
    },
    hook: { templateId: "", text: "", score: 0, scoreReady: false },
    script: { lines: [], totalDurationSec: 18 },
    storyboard: {
      scenes: [
        {
          id: "s1",
          index: 0,
          treatment: "talking_head_full",
          voice: "Yeh diamond bill mein dekhna zaruri hai.",
          visualBrief: "Talking head full bleed",
          durationSec: 3,
          assetKind: "talking_head",
          composition: "solo",
          primary: { kind: "master_video" },
        },
        {
          id: "s2",
          index: 1,
          treatment: "broll_data_card",
          voice: "Receipt mein gold rate dikhna chahiye.",
          visualBrief: "Data reveal",
          durationSec: 3,
          assetKind: "data_card",
          composition: "solo",
          primary: {
            kind: "css_animation",
            cssAnimationId: "data-reveal",
            cssAnimationLook: "editorial",
            cssAnimationProps: {
              eyebrow: "Pricing",
              heroIndex: 0,
              lines: [
                { label: "Gold rate (24K)", amount: "₹6,420 /g" },
                { label: "Diamond carat", amount: "0.45" },
                { label: "Making charge", amount: "12%" },
                { label: "GST", amount: "3%" },
              ],
            },
          },
        },
        {
          id: "s3",
          index: 2,
          treatment: "broll_list_pip",
          voice: "Teen cheezein check kijiye.",
          visualBrief: "Enumeration in PIP",
          durationSec: 3,
          assetKind: "list_pip",
          composition: "pip_top_right",
          primary: { kind: "master_video" },
          secondary: {
            kind: "css_animation",
            cssAnimationId: "enumeration",
            cssAnimationLook: "editorial",
            cssAnimationProps: {
              items: [
                "Hallmark check",
                "Receipt verification",
                "Carat certification",
              ],
            },
          },
        },
        {
          id: "s4",
          index: 3,
          treatment: "broll_comparison",
          voice: "Pehle aur ab.",
          visualBrief: "Comparison redesign",
          durationSec: 3,
          assetKind: "comparison",
          composition: "split_vertical",
          primary: {
            kind: "css_animation",
            cssAnimationId: "comparison-chips",
            cssAnimationLook: "editorial",
            cssAnimationProps: {
              before: { label: "Old rate", stat: "₹4,820" },
              after: { label: "New rate", stat: "₹6,420" },
            },
          },
        },
        {
          id: "s5",
          index: 4,
          treatment: "broll_stamp",
          voice: "Mandatory!",
          visualBrief: "Stamp redesign — pure typography",
          durationSec: 3,
          assetKind: "stamp",
          composition: "solo",
          primary: {
            kind: "css_animation",
            cssAnimationId: "stamp-reveal",
            cssAnimationLook: "editorial",
            cssAnimationProps: { text: "MANDATORY" },
          },
        },
        // v27 closing: pull-quote (Template E content; introduced in
        // v0.27.1). Replaces v26's caption-card-bg as the
        // closing-CTA idiom.
        {
          id: "s6",
          index: 5,
          treatment: "broll_cta",
          voice: "Aise smart videos ke liye follow kijiye.",
          visualBrief: "Closing pull-quote",
          durationSec: 3,
          assetKind: "cta",
          composition: "solo",
          primary: {
            kind: "css_animation",
            cssAnimationId: "pull-quote",
            cssAnimationLook: "editorial",
            cssAnimationProps: {
              text: "Aise smart videos ke liye follow kijiye",
              attribution: "Prem | Gold & Jewelry Expert",
            },
          },
        },
      ],
    },
    masterFootage: {
      fileRef: "lab/diamond-reel-master",
      fileMeta: {
        name: "diamond-reel-master.mp4",
        type: "video/mp4",
        sizeBytes: 12000,
        width: 540,
        height: 960,
        durationMs: 18000,
      },
    },
  };
}

/**
 * Render-context profile shared by both fixtures. This is what the
 * renderer needs to know about fonts and theme; the comparison is
 * about CSS branching on data-fv, NOT theme variation.
 */
export const HARNESS_PROFILE = {
  style: {
    id: "brutalist",
    fonts: {
      display: "Anton",
      body: "Manrope",
      mono: "JetBrains Mono",
    },
  },
  theme: {
    id: "gold-on-ink",
    ink: "#0a0a0a",
    bone: "#faf7f0",
    accent: "#e8b41b",
    accentDeep: "#b8860b",
    accentGlow: "#ffd96b",
  },
  displayFontId: "Anton",
  bodyFontId: "Manrope",
  monoFontId: "JetBrains Mono",
};

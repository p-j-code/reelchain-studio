# Fixture 06 — attribute-order-variant

## What it tests

The input HTML places the master video's `id="master"` attribute at the
end of the attribute list, AFTER the `src` attribute:

```html
<video muted playsinline preload="auto" src="./footage.mp4" autoplay loop id="master"></video>
```

This is non-canonical (the renderer emits `id` first), but valid HTML.
The Phase C2 plan predicted that the regex implementation might
mishandle this ordering and the parse5 rewrite would correctly handle
it — making fixture 06 the demonstration case for the upgrade.

## What we actually observed

In the harness as run by the C2 behaviour-pin smoke
(`v38_phaseC2_stagingHtmlBehaviourPin.smoke.mjs`), the regex impl AND
the parse5 impl produce the **same** structural snapshot for this
fixture. Both end up with:

- `masterImg.exists: true`
- `masterImg.classesIncludeMasterFrame: true`
- `masterImg.dataAttrs: ["data-reelchain-master-img"]`
- `masterVideo.exists: false`
- `unrewrittenFootageClones: 0`

The snapshot was NOT regenerated post-C2.

## Why the impls match here (and where the regex IS still latently broken)

Reading the regex impl's two passes carefully:

1. **Src rewrite** (`/(<video[^>]*\bid\s*=\s*["']master["'][^>]*\bsrc\s*=\s*)(["'])[^"']*\2/i`)
   requires `id="master"` to appear BEFORE `src=` in the attribute list.
   On fixture 06 (src first, id last), this regex does NOT match, and
   the WARNING "master <video> src rewrite found no match" fires. The
   src attribute is NOT rewritten — it stays `./footage.mp4`.

2. **Video→img surgery**
   (`/<video\b([^>]*\bid\s*=\s*["']master["'][^>]*)>\s*(<\/video\s*>)?/i`)
   uses the more permissive `[^>]*` capture before `\bid\s*=\s*["']master["']`,
   so it matches regardless of where `id="master"` appears in the
   attribute list. The surgery strips the `src` attribute as part of
   its standard "drop muted/playsinline/preload/autoplay/loop/src" pass.

The behaviour-pin harness always passes `masterFrameUrls=["./master-frames/000000.jpg"]`,
which engages the surgery in step 2 — and the surgery's src-stripping
masks the bug introduced in step 1. The visible output has no src
attribute on the master element regardless of which implementation
produced it.

## The latent regex bug (not covered by the snapshot)

If pre-extract fails or produces zero frames (`masterFrameUrls = []`),
step 2 does NOT engage. In that path:

- The regex impl leaves `src="./footage.mp4"` unchanged on the master
  video, which the worker's stage server does NOT serve at that path
  — the master video silently fails to load. Result: a black master
  layer for the entire export.

- The parse5 impl finds the master video element by walking the tree,
  rewrites its src attribute regardless of position, and the master
  video loads from `master.mp4`.

This is a real improvement of the C2 rewrite. It is not exercised by
the current fixture harness (which always passes a non-empty
`masterFrameUrls`). A follow-up phase or an additional fixture could
test the no-pre-extract path explicitly — but doing so within sub-step
1 of C2 was out of scope: the contract the snapshot pins is the
common case, and that contract is preserved by both implementations.

## Bottom line

- Snapshot matches between the regex impl and the parse5 impl on this
  fixture as harnessed.
- The C2 rewrite is still a robustness improvement: it removes the
  latent src-rewrite bug exposed in the no-pre-extract code path,
  which the snapshot doesn't observe.
- This file documents the difference between "snapshot matches" and
  "implementations are equivalent" — the former is what the test
  asserts; the latter is stronger than what the test demonstrates.

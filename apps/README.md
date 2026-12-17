# v0.36-phase-B11 — caption-export-animation-parity fix (Branch 4, defensive)

**Status:** First-shot fix. Static evidence does not point at a specific bug in this codebase; this patch ships the smallest, most-defensive change that could plausibly resolve the symptom. If it doesn't fix the bug on your tree, that's actionable information — see "If this doesn't fix it" below.

## What this is

One additive change to `apps/export-worker/src/exportReel.ts`:

The `findSceneStartForNode` helper (line 255 in the v0.37-b10.9 baseline) gains a `data-scene-index` fast-path that runs BEFORE the existing `.scene-N` className ancestor walk. If the attribute resolves to a known `scenesMeta` entry, the helper returns that entry's `startSec`. If the attribute is missing, empty, NaN, or doesn't match any meta entry, the helper silently falls through to the original walk.

The bake already emits `data-scene-index` on every `.rc-caption-bake` wrapper (`bakeCaptionsForWorker.ts:322`), and the composition renderer emits it on every `<section class="scene scene-N">` (`compositionRenderer.ts:1019`). The data has been sitting in the DOM unread; this patch just reads it.

**Net: +35 lines, single file, zero deletions, zero modifications to existing code.**

## Why this is a defensive shot, not a confirmed fix

The B11 spec listed five hypothesis branches. Static analysis of the v0.37-b10.9 codebase weakened each one:

| Branch | Verdict |
|---|---|
| 1 — React added motion modes the bake doesn't render | No evidence. `CaptionOverlay.tsx`'s last addition was v0.30 (`fontStyle`). No v0.32+ caption changelogs. |
| 2 — CSS transition collapsed by `.finish()` | Ruled out. Bake emits zero CSS transitions for captions. |
| 3 — bake resolver missing a field | No target. Field-read set and `wordReveal` value set are byte-identical between React and bake. |
| 4 — `findSceneStartForNode` returns 0 | No specific mechanism. `SceneMetaEntry.index` is 1-based everywhere, the regex `\bscene-(\d+)\b` is correct after template literal processing, the className walk should resolve. |
| 5 — captions not in DOM at freeze | Unlikely. Bake produces static pre-paint HTML; runtime script only adjusts position. |

The diagnostic (`B11_DIAG` instrumentation + five gathers) was designed to point at one branch with one export run. Without it, this patch is the smallest defensive shot in the family — additive to Branch 4 — chosen because:

- Even if Branch 4 isn't the bug, this patch is genuinely a no-op (the original walk still runs)
- Even if Branch 4 IS the bug via some mechanism the static analysis missed, this catches it
- ~35 lines, one file, smoke-locked — easy to revert

This is the lowest-risk first shot. It's also genuinely a guess. Both can be true.

## Apply

```sh
cd ~/reelchain
unzip /path/to/reelchain-v0_36-phase-B11-caption-export-fix.zip
# Copy the patched worker source (overwrites)
cp reelchain-v0_36-phase-B11-caption-export-fix/apps/export-worker/src/exportReel.ts \
   apps/export-worker/src/exportReel.ts
# Copy the smoke test (new file)
cp reelchain-v0_36-phase-B11-caption-export-fix/tests/v36_phaseB11_captionExportParity.smoke.mjs \
   tests/v36_phaseB11_captionExportParity.smoke.mjs
```

**If you previously applied the `reelchain-b11-diagnostic` patch (the `B11_DIAG` instrumentation), revert it first:**

```sh
git checkout apps/export-worker/src/exportReel.ts  # if you have git, OR
# overwrite from the pristine v0.37-b10.9-complete snapshot
```

Then apply this fix on top of the clean baseline. The two patches edit the same file at different line ranges and shouldn't conflict, but mixing them risks confusion if the bug isn't resolved.

## Verify

```sh
# Smoke must pass
npx tsx tests/v36_phaseB11_captionExportParity.smoke.mjs
# Expected: Results: 14 passed, 0 failed

# Typecheck must be clean for the patched file
cd apps/export-worker
npx tsc --noEmit
cd ../..
```

## Build + deploy

```sh
cd apps/export-worker
npm run build
cd ../..
docker-compose up -d --build export-worker
docker ps --filter name=export-worker --format "{{.CreatedAt}}"
```

## Test

Re-export the same reel you've been using to verify caption animations. Compare side-by-side against the in-app preview at the same timestamps. The bar is **visually-equivalent**, not pixel-exact.

## If this DOES fix it

Then either:
- Branch 4 was the actual bug via a mechanism static analysis couldn't see (e.g. a class-list mutation between page load and freeze, an SVG element in the walk path returning `SVGAnimatedString` for className that the regex doesn't match against, or a Chromium quirk)
- The fast-path coincidentally short-circuits past something else broken

Either way: keep the patch. Write the changelog. Done.

## If this does NOT fix it

You've ruled out Branch 4 with high confidence. That's real information — it leaves Branch 1 and 3 (joint family: bake doesn't render some capability the React component renders) and the diagnostic-evidence rejection of every static-analysis-weakened hypothesis. At that point the diagnostic patch (`reelchain-b11-diagnostic.zip`) is no longer optional — the next session needs the gathers to discriminate.

To revert this patch:

```sh
git checkout apps/export-worker/src/exportReel.ts
rm tests/v36_phaseB11_captionExportParity.smoke.mjs
```

Or replace the patched file from the pristine v0.37-b10.9-complete snapshot.

## Smoke detail (what's locked)

`tests/v36_phaseB11_captionExportParity.smoke.mjs` — 14 assertions across two parts:

**PART A (9 assertions) — `findSceneStartForNode` contract:**
- Function still defined inside `PAGE_HOOK_SCRIPT`
- `v0.36-phase-B11` marker present (the fast-path is in place)
- Fast-path uses `node.closest("[data-scene-index]")` and reads the attribute
- Fast-path guards against `NaN` and empty meta
- Original `/\bscene-(\d+)\b/` regex preserved
- Original `.scene`-class ancestor walk preserved
- Fast-path runs BEFORE the ancestor walk (order matters when both could resolve)

**PART B (5 assertions) — emission contract:**
- Bake emits `data-scene-index` on `.rc-caption-bake` wrapper
- Bake comment confirms `sceneIndex` is 1-based
- `compositionRenderer` emits `data-scene-index` on every `.scene-N` section
- Renderer comment confirms `sceneIndex` is 1-based
- `SceneMetaEntry.index` is documented as 1-based (the lookup pattern depends on this)

The smoke is sensitive: it FAILS (5/14) on an un-patched tree, PASSES (14/14) on the patched tree. So it actually discriminates rather than rubber-stamping.

## Out of scope

- Changelog file. Held until the patch's effect is verified — writing "what this fixed" before knowing what it fixed risks misrepresenting the work.
- Removal of the `B11_DIAG` diagnostic patch (it's a separate zip; revert it independently if applied).
- Any other branch's fix shape. If this doesn't land, the diagnostic gathers point at the right branch.
- v0.37.0c progress UI / cancel-on-replace work (parallel-safe; zero file overlap).

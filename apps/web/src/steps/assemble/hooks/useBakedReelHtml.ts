// apps/web/src/steps/assemble/hooks/useBakedReelHtml.ts
//
// v0.38-phaseD2 step 2.21 — extracted from AssembleStep.tsx:
//   - REBUILD_DEBOUNCE_MS constant + comment (L194–235)
//   - auto-rebuild-on-staleness effect (L830–909)
//
// `useRebuildAssembledReel` STAYS in apps/web/src/lib/ because
// AssetsStep also consumes it (resolved Open Question 1 in the
// inventory). This hook wraps it with the staleness check + debounce.
//
// v0.31.0b/c — auto-rebuild debounce window
// ─────────────────────────────────────────
//
// History
// -------
// v0.31.0b: introduced this debounce at 300ms to absorb per-keystroke
// store mutations from inline editors. Symptom it targeted: every
// onChange in CssAnimPropsForm wrote to the store, scene
// `lastEditedAt` stamped, this effect fired, iframe srcDoc swapped
// → visible flicker on every letter. Wrapping the effect body in
// `setTimeout(..., 300)` collapsed the flicker to one swap per
// typing burst.
//
// The miss in v0.31.0b: the rebuild was debounced, but the upstream
// store mutation still fired on every keystroke, re-rendering all of
// AssembleStep (scene chips, caption panel, export controls, the
// sticky right-column editor). The user saw "the whole section
// reloads" even when the iframe itself only swapped once.
//
// v0.31.0c: moved the debounce up to the inputs themselves. Inline
// editor inputs use DebouncedTextInput / DebouncedTextArea, which
// hold local React state and only commit to the store after 250ms
// of idle (or on blur). The store therefore mutates ONCE per typing
// burst — AssembleStep re-renders once, this effect fires once.
//
// With that change, the rebuild-effect debounce no longer needs to
// absorb typing bursts (it never sees them now). 100ms is a tighter
// window kept only to coalesce back-to-back DISCRETE mutations: drag
// reorder of two scenes in quick succession, a kind-picker click
// landing in the same render commit as a composition swap, planner
// batch outputs. Removing the debounce entirely would work, but
// keeping a small window is cheap defence-in-depth against any
// burst-mutation path that hasn't been audited.
//
// Total typing-to-iframe-update lag post-v0.31.0c:
//   250ms (input commit) + 100ms (rebuild debounce) = ~350ms.
// Kind-picker click → iframe update: ~100ms.
//
// If QA flags 100ms as too tight on a slow machine (effect runs
// reach the rebuild before related state has settled), bump to
// 150ms. Don't go back to 300ms without re-confirming the input
// debounce is still doing its job.
export const REBUILD_DEBOUNCE_MS = 100;

import { useEffect } from "react";
import { hasCurrentRendererMarker } from "@reelchain/shared";
import { useRebuildAssembledReel } from "../../../lib/useRebuildAssembledReel.ts";
import { hasCurrentPlayerScript } from "../../../lib/bakePlayerScript.ts";
import { usePieceStore } from "../../../store/piece.ts";

// v0.19 — Phase-7 §2: auto-rebuild when stale.
//
// When the user navigates to AssembleStep and `assembledReel` is
// missing OR older than the most recent scene edit, silently
// rebuild — same effect as the user clicking "Re-render only," but
// without requiring the click. This is the primary fix for the
// user-reported "Preview Card vanishes after asset uploads" bug:
// patchScenePane invalidates the cache; this effect refills it on
// the next AssembleStep mount.
//
// v0.25.13 — Also rebuild when the cached HTML's baked player
// script predates the current PLAYER_SCRIPT_VERSION. Without this,
// a user who assembled their reel before v0.25.11 keeps running
// the old script (no pane-video sync) forever — neither
// `lastEditedAt` nor the cache-presence check catch a code-only
// change to bakePlayerScript.ts. The marker check covers that gap.
//
// v0.28.0-u — Same pattern, this time for the renderer / CSS
// layer. v0.28.0-t shipped CSS fixes (rgba fallbacks before
// color-mix, scoped stamp pane-transparent, anchored_overlay
// pane-secondary transparency) that never reached the user
// because the cached `assembledReel.html` was baked at v0.28.0-s
// and none of v0.25.13's three rebuild triggers fired for a
// pure CSS/renderer change. The renderer now bakes
// `<!--rcrenderer:vN-->` into its output; this effect calls
// `hasCurrentRendererMarker` and rebuilds when the marker is
// missing or out of date. Bumping `RENDERER_VERSION` in the
// shared package is sufficient to invalidate every existing
// cache the next time the user opens AssembleStep.
//
// No infinite loop: after rebuild, `assembledReel.generatedAt` is
// strictly later than any existing scene `lastEditedAt`, so the
// staleness check passes on the next render. The rebuild is
// idempotent + cheap, so any spurious re-runs are harmless.
// v0.31.0b — Debounce the auto-rebuild trigger so live typing in
// inline editors (P02/P04/data-reveal/etc.) doesn't thrash the
// iframe srcDoc per-keystroke. The whole staleness check runs
// inside a setTimeout; each scene mutation re-renders this effect
// (because `piece.storyboard.scenes` is in the dep list), the
// cleanup fires and clears the prior timer, and a fresh timer is
// scheduled. The rebuild therefore only fires after
// REBUILD_DEBOUNCE_MS of idle. Composition / kind-picker clicks
// are still discrete events (one click → one mutation → one
// ~100ms wait → one rebuild) so they remain snappy. See the
// REBUILD_DEBOUNCE_MS comment above for why 100ms.
export function useBakedReelHtml(): void {
  const pieceId = usePieceStore((s) => s.piece.id);
  const scenes = usePieceStore((s) => s.piece.storyboard.scenes);
  const assembledReel = usePieceStore((s) => s.piece.assembledReel);
  const rebuildAssembledReel = useRebuildAssembledReel();

  useEffect(() => {
    if (scenes.length === 0) return;
    const timer = setTimeout(() => {
      const cached = assembledReel;
      if (!cached) {
        rebuildAssembledReel();
        return;
      }
      if (!hasCurrentPlayerScript(cached.html)) {
        rebuildAssembledReel();
        return;
      }
      if (!hasCurrentRendererMarker(cached.html)) {
        rebuildAssembledReel();
        return;
      }
      const cachedAtMs = Date.parse(cached.generatedAt);
      const newestSceneEditMs = scenes
        .map((sc) => (sc.lastEditedAt ? Date.parse(sc.lastEditedAt) : 0))
        .reduce((a, b) => Math.max(a, b), 0);
      if (
        Number.isFinite(cachedAtMs) &&
        Number.isFinite(newestSceneEditMs) &&
        newestSceneEditMs > cachedAtMs
      ) {
        rebuildAssembledReel();
      }
    }, REBUILD_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [pieceId, scenes, assembledReel, rebuildAssembledReel]);
}

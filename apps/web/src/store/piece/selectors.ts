// apps/web/src/store/piece/selectors.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts.
//
// Narrow selectors that subscribe to a subset of the store. Used
// across components that want to avoid re-rendering on every
// piece mutation.

import type { Scene } from "@reelchain/shared";

import { usePieceStore } from "./index.js";

// ── v0.31.0e — Narrow scene selector ──────────────────────────────
//
// Why this exists
// ---------------
// Pre-v0.31.0e, every consumer that wanted "this one scene from the
// current piece" subscribed to `(s) => s.piece` (the whole piece) and
// `.find()`d the scene at render time. Every mutation replaces `piece`
// wholesale (see mutateCurrent), so every subscriber re-rendered on
// every store write — even when the mutation didn't touch the scene
// they care about.
//
// `useScene` subscribes to the scene's own object reference. The
// store's mutation actions (patchScene, patchScenePane, etc.)
// reconstruct the scenes array AND the single mutated scene; sibling
// scenes keep the same reference, so `find` returns the same value on
// every other scene's mutation and React's default `===` equality
// keeps the consumer's render quiet. Only mutations that touch THIS
// scene cause this hook's consumers to re-render.
//
// Returns `null` when `sceneId` is null OR when the id doesn't exist
// in the current piece (e.g. just after a scene removal). Callers
// already null-check `selectedScene` so the contract matches.
//
// Note: do NOT pass a `useShallow` comparator here. The selector
// returns a single scene reference, not an object built per-call;
// reference equality is exactly what we want.
export function useScene(sceneId: string | null): Scene | null {
  return usePieceStore((s) => {
    if (!sceneId) return null;
    return s.piece.storyboard.scenes.find((sc) => sc.id === sceneId) ?? null;
  });
}

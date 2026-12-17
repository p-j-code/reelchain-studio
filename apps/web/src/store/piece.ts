// apps/web/src/store/piece.ts
//
// v0.38-phaseD1 — re-export shim. The store implementation moved
// to ./piece/ (a per-concern slice composition); this file
// preserves the original public surface so the ~30 consumer files
// that import from "./store/piece" don't need to change.
//
// Re-exports
// ----------
//   - usePieceStore    — the Zustand hook (composed from 8 slices)
//   - PieceStore       — the composed store type
//   - PIECES_STORE_VERSION — version constant (vault backup writer)
//   - sortPiecesByRecency, deepLinkPath — library-side selectors
//   - useScene         — the per-scene narrow subscription hook
//
// Nothing else needs to be re-exported: the action surface is
// reached through usePieceStore((s) => s.<action>) by callers,
// which works as long as usePieceStore exposes the composed slice
// shape.

export {
  usePieceStore,
  type PieceStore,
} from "./piece/index.js";
export {
  PIECES_STORE_VERSION,
  sortPiecesByRecency,
  deepLinkPath,
} from "./piece/coreSlice.js";
export { useScene } from "./piece/selectors.js";

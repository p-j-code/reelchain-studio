// apps/web/src/store/piece/assetsMasterFootageRunner.ts
//
// v0.38-phaseD1 — extracted from the monolithic store/piece.ts so
// assetsSlice.ts stays under the 700-line cap.
//
// What lives here
// ---------------
// The v0.37.0a (normalize) and v0.37.0b (preview proxy) runner
// callbacks that setMasterFootage schedules. In the pre-phaseD1
// file these were inline closures inside the setMasterFootage
// action body; here they're factory functions that take `set` /
// `get` and return the same callback object literal.
//
// The action body is unchanged from the user's point of view: it
// commits the initial master mutation via mutateCurrent, then
// schedules the runner with these callbacks. The split is purely
// physical — the closures behave identically (same set/get
// bindings, same dual-update branches, same currentPieceId === id
// mirror guards).
//
// Why not move setMasterFootage entirely here
// -------------------------------------------
// The initial set((s) => mutateCurrent(s, (p) => {...})) call is
// the only per-piece mutation in the action — it belongs in the
// slice with the other mutateCurrent-routed actions. Only the
// async runner callbacks, which mutate pieces BY-ID from outside
// the current-piece context (proxy can complete after the user
// switches pieces), are extracted. This preserves the rule that
// per-piece state changes funnel through mutateCurrent (the
// runners are the documented exception) and keeps the slice's
// action surface intact for grep / IDE search.
//
// Dual-update invariant pinned by these callbacks
// -----------------------------------------------
// Each callback updates BOTH state.pieces[id] AND state.piece
// (when currentPieceId === id). This is load-bearing: the editor
// preview reads from state.piece (the active-piece mirror), so a
// reducer that only patched state.pieces[id] would leave the
// active piece's preview stale even though the underlying data is
// correct. Background-piece completions correctly skip the mirror
// update via the currentPieceId === id guard. Verified by
// v37_phase2_consumerWiring.smoke.mjs (PART 4).

import type { ContentPiece } from "@reelchain/shared";

import type {
  NormalizeRunCallbacks,
} from "../../lib/normalizeMasterClient.js";
import {
  isPreviewProxySupported,
  runMasterPreviewProxy,
  type ProxyRunCallbacks,
} from "../../lib/previewProxyClient.js";

import type { PieceStore } from "./index.js";

type ZustandSet = (
  partial:
    | Partial<PieceStore>
    | ((state: PieceStore) => Partial<PieceStore> | PieceStore),
) => void;
type ZustandGet = () => PieceStore;

/** v0.37.0b — Phase 2 preview-proxy runner callbacks. Each reducer
 *  patches BOTH state.pieces[id] AND state.piece (when
 *  currentPieceId === id). The dual update is load-bearing — the
 *  editor preview reads from state.piece. */
export function buildProxyRunCallbacks(
  set: ZustandSet,
  get: ZustandGet,
): ProxyRunCallbacks {
  return {
    readPiece: (id) => get().pieces[id] ?? null,
    markProxyPending: (id) => {
      set((s) => {
        const target = s.pieces[id];
        if (!target?.masterFootage) return s;
        const updated: ContentPiece = {
          ...target,
          masterFootage: {
            ...target.masterFootage,
            previewProxyStatus: "pending",
            previewProxyError: undefined,
          },
        };
        return {
          pieces: { ...s.pieces, [id]: updated },
          piece: s.currentPieceId === id ? updated : s.piece,
        };
      });
    },
    markProxyReady: (id, previewProxyRef) => {
      set((s) => {
        const target = s.pieces[id];
        if (!target?.masterFootage) return s;
        const updated: ContentPiece = {
          ...target,
          masterFootage: {
            ...target.masterFootage,
            previewProxyRef,
            previewProxyStatus: "ready",
            previewProxyError: undefined,
          },
        };
        return {
          pieces: { ...s.pieces, [id]: updated },
          piece: s.currentPieceId === id ? updated : s.piece,
        };
      });
    },
    markProxyFailed: (id, errorMessage) => {
      set((s) => {
        const target = s.pieces[id];
        if (!target?.masterFootage) return s;
        const updated: ContentPiece = {
          ...target,
          masterFootage: {
            ...target.masterFootage,
            previewProxyStatus: "failed",
            previewProxyError: errorMessage,
          },
        };
        return {
          pieces: { ...s.pieces, [id]: updated },
          piece: s.currentPieceId === id ? updated : s.piece,
        };
      });
    },
  };
}

/** v0.37.0a — Phase 1 upload-time normalize runner callbacks.
 *
 *  Same dual-update pattern as the proxy callbacks. markReady
 *  additionally schedules the preview proxy run inside a
 *  queueMicrotask, gated on isPreviewProxySupported(), so the
 *  proxy's getBlob(exportMasterRef) happens-after the normalize's
 *  putBlob. */
export function buildNormalizeRunCallbacks(
  set: ZustandSet,
  get: ZustandGet,
  proxyCallbacks: ProxyRunCallbacks,
): NormalizeRunCallbacks {
  return {
    readPiece: (id) => get().pieces[id] ?? null,
    markPending: (id) => {
      set((s) => {
        const target = s.pieces[id];
        if (!target?.masterFootage) return s;
        const updated: ContentPiece = {
          ...target,
          masterFootage: {
            ...target.masterFootage,
            exportMasterStatus: "pending",
            exportMasterError: undefined,
          },
        };
        return {
          pieces: { ...s.pieces, [id]: updated },
          piece: s.currentPieceId === id ? updated : s.piece,
        };
      });
    },
    markReady: (id, exportMasterRef, _transcoded) => {
      set((s) => {
        const target = s.pieces[id];
        if (!target?.masterFootage) return s;
        const updated: ContentPiece = {
          ...target,
          masterFootage: {
            ...target.masterFootage,
            exportMasterRef,
            exportMasterStatus: "ready",
            exportMasterError: undefined,
          },
        };
        return {
          pieces: { ...s.pieces, [id]: updated },
          piece: s.currentPieceId === id ? updated : s.piece,
        };
      });
      // v0.37.0b — Phase 2. Schedule the 720p preview proxy
      // now that 1080p is committed in both the store AND
      // IndexedDB (normalize's putBlob happened before this
      // markReady fired — see normalizeMasterClient.ts step
      // 10/11). Gating on markReady (vs scheduling in
      // parallel from setMasterFootage) guarantees the
      // proxy's getBlob(exportMasterRef) happens-after the
      // normalize's putBlob. queueMicrotask defers the run
      // past the current set() so the proxy reads back a
      // fully-committed store snapshot.
      //
      // isPreviewProxySupported() is functionally identical
      // to isMasterNormalizeSupported() (both gate on
      // SharedArrayBuffer + WebAssembly), but calling it
      // separately at the proxy schedule site keeps the
      // gating obvious. If support is missing, normalize
      // wouldn't have run either, so this branch is mostly
      // defensive against direct invocation of markReady.
      if (isPreviewProxySupported()) {
        queueMicrotask(() => {
          runMasterPreviewProxy(id, proxyCallbacks).catch((err) => {
            // Backstop: the runner has its own try/catch
            // and calls markProxyFailed. If something
            // escapes anyway, log loudly and silently
            // degrade — preview falls back to
            // exportMasterRef (Phase 1 behavior).
            // eslint-disable-next-line no-console
            console.error(
              "[reelchain/v0.37.0b] runMasterPreviewProxy backstop error:",
              err,
            );
          });
        });
      }
    },
    markFailed: (id, errorMessage) => {
      set((s) => {
        const target = s.pieces[id];
        if (!target?.masterFootage) return s;
        const updated: ContentPiece = {
          ...target,
          masterFootage: {
            ...target.masterFootage,
            exportMasterStatus: "failed",
            exportMasterError: errorMessage,
          },
        };
        return {
          pieces: { ...s.pieces, [id]: updated },
          piece: s.currentPieceId === id ? updated : s.piece,
        };
      });
    },
  };
}

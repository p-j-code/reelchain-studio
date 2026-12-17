import { useLayoutEffect } from "react";
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useParams,
} from "react-router-dom";
import { AppShell } from "./components/layout/AppShell.tsx";
import { HomeRoute } from "./routes/Home.tsx";
import { KeysRoute } from "./routes/Keys.tsx";
import { PiecesRoute } from "./routes/Pieces.tsx";
import { ProfileRoute } from "./routes/Profile.tsx";
// v0.34.0 — Quick Start: upload → transcribe → AssembleStep bypass.
// Sibling to pieces/profile/settings; does its own piece creation on
// mount (does not use the PieceLoader URL-param pattern below).
import { QuickStartRoute } from "./routes/QuickStart.tsx";
import { ShotListRoute } from "./routes/ShotList.tsx";
// v0.32 Phase A7 — AI animations library (Settings → AI Animations).
// Sibling to settings/keys; gated behind FEATURE_FLAGS.AI_ANIMATIONS
// internally (the component redirects when the flag is off, so a
// stale bookmark doesn't 404-equivalent the user). The header NavLink
// in AppShell is the only normal entry path.
import { AiAnimationsLibraryRoute } from "./routes/settings/AiAnimationsLibrary.tsx";
// v0.36 Phase B1 — Vault backup + restore. Sibling to A7's settings
// route. No feature flag — backup is universally available.
import { BackupRoute } from "./routes/settings/Backup.tsx";
import { ResearchStep } from "./steps/ResearchStep.tsx";
import { IdeationStep } from "./steps/IdeationStep.tsx";
import { BriefStep } from "./steps/BriefStep.tsx";
import { HookStep } from "./steps/HookStep.tsx";
import { ScriptStep } from "./steps/ScriptStep.tsx";
import { StoryboardStep } from "./steps/StoryboardStep.tsx";
import { AssetsStep } from "./steps/AssetsStep.tsx";
import { AssembleStep } from "./steps/AssembleStep.tsx";
// v0.25.15 — Composition Lab. Imported unconditionally (Vite tree-
// shakes the unreachable route below in production builds), but
// REGISTERED only when `import.meta.env.DEV` is true so the route
// itself is unreachable in shipped bundles.
import { CompositionLab } from "./routes/CompositionLab.tsx";
import { usePieceStore } from "./store/piece.ts";

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomeRoute />} />
        <Route path="pieces" element={<PiecesRoute />} />
        <Route path="profile" element={<ProfileRoute />} />
        {/* v0.34.0 — Quick Start: upload + transcribe in one page,
            then jump to AssembleStep with scenes pre-built. */}
        <Route path="quick-start" element={<QuickStartRoute />} />
        <Route path="settings/keys" element={<KeysRoute />} />
        {/* v0.32 Phase A7 — Library / stewardship surface for AI
            animations. Sibling to settings/keys, registered
            unconditionally; FEATURE_FLAGS.AI_ANIMATIONS gates the
            actual render (false → redirect to /settings/keys). */}
        <Route
          path="settings/ai-animations"
          element={<AiAnimationsLibraryRoute />}
        />
        {/* v0.36 Phase B1 — Vault backup + restore (manual zip). */}
        <Route path="settings/backup" element={<BackupRoute />} />

        {/* Workflow routes. PieceLoader makes :pieceId the source of truth:
            it switches the store's currentPieceId to match the URL before
            children render. If the URL points at a piece that doesn't exist
            (deleted, stale bookmark, mistyped), it redirects to /pieces. */}
        <Route path="piece/:pieceId" element={<PieceLoader />}>
          <Route index element={<Navigate to="research" replace />} />
          <Route path="research" element={<ResearchStep />} />
          <Route path="ideation" element={<IdeationStep />} />
          <Route path="brief" element={<BriefStep />} />
          <Route path="hook" element={<HookStep />} />
          <Route path="script" element={<ScriptStep />} />
          <Route path="storyboard" element={<StoryboardStep />} />
          <Route path="assets" element={<AssetsStep />} />
          <Route path="assemble" element={<AssembleStep />} />
          <Route path="shotlist" element={<ShotListRoute />} />
        </Route>

        {/* v0.25.15 — Composition Lab (dev-only).
            Gated behind `import.meta.env.DEV` so production bundles do
            not register this route at all. Production users hitting
            /lab/compositions fall through to the catch-all redirect. */}
        {import.meta.env.DEV ? (
          <Route path="lab/compositions" element={<CompositionLab />} />
        ) : null}

        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

/**
 * Bridges the URL `:pieceId` param to the store's currentPieceId.
 *
 * The step components are unaware of multi-piece state — they just read
 * `usePieceStore((s) => s.piece)`. This wrapper makes sure that mirror
 * matches the URL before the step renders, so navigating from
 * /piece/A/research to /piece/B/research correctly swaps which piece's
 * data the form fields reflect.
 *
 * Why useLayoutEffect (not useEffect)? Effect runs after commit. We render
 * `null` until the store is in sync to avoid a one-frame flash of stale
 * data — useLayoutEffect fires before browser paint, so the empty render
 * isn't visible.
 */
function PieceLoader() {
  const { pieceId } = useParams();
  const exists = usePieceStore((s) => (pieceId ? !!s.pieces[pieceId] : false));
  const currentId = usePieceStore((s) => s.currentPieceId);
  const selectPiece = usePieceStore((s) => s.selectPiece);

  const synced = !!pieceId && pieceId === currentId;

  useLayoutEffect(() => {
    if (pieceId && exists && !synced) {
      selectPiece(pieceId);
    }
  }, [pieceId, exists, synced, selectPiece]);

  if (!pieceId || !exists) {
    // Stale bookmark / deleted piece — kick to the library.
    return <Navigate to="/pieces" replace />;
  }

  if (!synced) {
    // One-tick gap while useLayoutEffect re-syncs. Empty render keeps the
    // step components from briefly showing the previous piece's fields.
    return null;
  }

  return <Outlet />;
}

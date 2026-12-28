import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Stepper } from "../ui/Stepper.tsx";
import { displayName } from "../ui/PieceCard.tsx";
import { usePieceStore } from "../../store/piece.ts";
import { useSidebarCollapsedStore } from "../../store/sidebarCollapsed.ts";
import { relativeTime } from "../../lib/relativeTime.ts";
// v0.32 Phase A7 — Feature-flag gate for the Library nav link.
// Hides the link entirely when the AI animations feature is off
// (matches the SceneCard picker integration's gating). The route
// itself also redirects when the flag is off, so this is the
// primary visibility control + a redirect backstop.
import { FEATURE_FLAGS } from "../../lib/featureFlags.ts";
// v0.36 Phase B2 — Vault folder sync footer badge + boot logic.
// The badge hides itself on non-Chromium browsers and when no folder
// is connected. tryStartVaultSync runs once on AppShell mount with
// requestIfPrompt: false (no user gesture available); a "needs_gesture"
// outcome surfaces a banner whose onClick re-runs with true.
import { VaultSyncStatusBadge } from "../ui/VaultSyncStatusBadge.tsx";
import { tryStartVaultSync } from "../../lib/vault/vaultSyncSingleton.ts";
// v0.36 Phase B3 — Auto-recovery banner. Surfaces ONLY when local
// state is empty AND a vault folder is connected with read permission
// AND its manifest has content. Independent of B2's ReconnectBanner
// (which handles the permission-prompt state, not the local-empty
// state). See VaultAutoRecoveryBanner.tsx for the full decision tree.
import { VaultAutoRecoveryBanner } from "../ui/VaultAutoRecoveryBanner.tsx";
// v0.36 Phase B5 — Storage-quota banner. Self-gates via
// getStorageStatus + shouldShowBanner; renders null below 80%.
// Mounts alongside the B3 banner — both are legitimate concerns and
// may legitimately co-display (vault has content + storage is full).
import { StorageQuotaBanner } from "../ui/StorageQuotaBanner.tsx";

export function AppShell() {
  const { pathname } = useLocation();
  const isHome = pathname === "/";
  // /pieces and /profile and /settings/* are full-bleed too — only the
  // step routes (/piece/:id/...) get the 2-col stepper sidebar.
  const isStepRoute = pathname.startsWith("/piece/");

  // v0.29.0m — Persisted compact-mode flag for the Stepper sidebar.
  // The toggle button (only visible on lg:+) flips this; AppShell
  // swaps the grid template column width and Stepper renders its
  // icon-only branch when collapsed === true. On <lg viewports the
  // sidebar already stacks above the content (single-column grid),
  // so the toggle is irrelevant there and stays hidden.
  const sidebarCollapsed = useSidebarCollapsedStore((s) => s.collapsed);
  const toggleSidebar = useSidebarCollapsedStore((s) => s.toggle);

  // v0.36 Phase B2 — Vault folder sync boot.
  //
  // On first mount, ask the engine module to bring itself up against
  // the saved handle. We pass requestIfPrompt: false because there's
  // no user gesture at boot. Outcomes:
  //   - started:            engine is now running; badge will show.
  //   - reason="no_handle": user has never connected. No UI.
  //   - reason="denied":    permission revoked. No UI; user can re-pick
  //                         from Settings → Backup.
  //   - reason="needs_gesture": we surface the banner below; its onClick
  //                         re-calls with requestIfPrompt: true.
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await tryStartVaultSync({ requestIfPrompt: false });
      if (cancelled) return;
      if (
        result.started === false &&
        "reason" in result &&
        result.reason === "needs_gesture"
      ) {
        setNeedsReconnect(true);
      }
    })().catch(() => {
      /* swallow — boot errors land on the badge once we connect */
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleReconnect = async () => {
    setReconnecting(true);
    try {
      const result = await tryStartVaultSync({ requestIfPrompt: true });
      if (
        result.started ||
        (result.started === false && result.reason !== "needs_gesture")
      ) {
        setNeedsReconnect(false);
      }
    } finally {
      setReconnecting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      {/* v0.36 B3 — Auto-recovery banner. Self-gates via
          shouldShowAutoRecoveryBanner(); renders null in the common
          case (local non-empty, or no folder connected, or already
          dismissed). When visible, sits above the ReconnectBanner so
          B3's recovery path takes visual precedence over B2's
          permission flow — they shouldn't both surface at once in
          practice (auto-recovery requires permission granted), but
          ordering here is defensive. */}
      <VaultAutoRecoveryBanner />
      {/* v0.36 B5 — Storage-quota banner. Renders alongside B3 if
          both want to show simultaneously (e.g. a fresh browser with
          a populated vault AND storage near full). Both are legitimate
          surfaces with different actions; stacking is correct. */}
      <StorageQuotaBanner />
      {needsReconnect && (
        <ReconnectBanner
          onReconnect={handleReconnect}
          onDismiss={() => setNeedsReconnect(false)}
          reconnecting={reconnecting}
        />
      )}
      {isStepRoute ? (
        <main
          className={[
            "flex-1 mx-auto px-6 py-10 grid grid-cols-1 gap-10 w-full",
            sidebarCollapsed
              ? "lg:grid-cols-[56px_1fr]"
              : "lg:grid-cols-[260px_1fr]",
          ].join(" ")}
        >
          <aside className="lg:sticky lg:top-24 self-start">
            {/* v0.29.0m — Sidebar toggle. Only renders on lg:+ since
                below that breakpoint the sidebar stacks above
                content (the grid-cols-1 default), making collapse
                meaningless. Asymmetric labels on purpose: expanded
                shows the verb, collapsed just shows the arrow —
                the 56px slot is too tight for a verb anyway. */}
            <button
              type="button"
              onClick={toggleSidebar}
              className="hidden lg:flex items-center justify-end w-full font-mono text-[10px] uppercase tracking-wider text-ink/50 hover:text-ink mb-2 px-2"
              aria-label={
                sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
              }
              aria-pressed={sidebarCollapsed}
            >
              {sidebarCollapsed ? "▶" : "◀ Collapse"}
            </button>
            <Stepper compact={sidebarCollapsed} />
          </aside>
          <section className="min-w-0">
            <Outlet />
          </section>
        </main>
      ) : isHome ? (
        <main className="flex-1">
          <Outlet />
        </main>
      ) : (
        <main className="flex-1 mx-auto px-6 py-10 w-full">
          <Outlet />
        </main>
      )}
      <Footer />
    </div>
  );
}

function Header() {
  const { pathname } = useLocation();
  // Only show "saved X ago" inside an actual step route — outside (home,
  // pieces, profile) it's confusing because there's no active piece.
  const isStepRoute = pathname.startsWith("/piece/");
  const piece = usePieceStore((s) => s.piece);
  const piecesCount = usePieceStore((s) => Object.keys(s.pieces).length);

  const displayNameText = displayName(piece);
  const shortName =
    displayNameText.length > 20
      ? displayNameText.lastIndexOf(" ", 20) > 0
        ? displayNameText.slice(0, displayNameText.lastIndexOf(" ", 20)) + "..."
        : displayNameText.slice(0, 20) + "..."
      : displayNameText;

  // The links don't fit next to the logo on a phone, so below `sm` they
  // move into a menu that closes when you pick one, press Escape or go
  // to another page.
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const links = [
    { to: "/pieces", label: "Reels", count: piecesCount },
    { to: "/profile", label: "Profile" },
    { to: "/settings/keys", label: "AI Setup" },
    // v0.32 Phase A7 — Library nav link. Feature-flag gated; the route
    // itself also redirects when the flag is off (defence in depth for
    // direct URL access). The "AI" prefix is intentional: parallels
    // "AI Setup" so users can see both AI-related surfaces at a glance.
    ...(FEATURE_FLAGS.AI_ANIMATIONS
      ? [{ to: "/settings/ai-animations", label: "AI Library" }]
      : []),
  ];
  const renderLink = (link: (typeof links)[number], extra = "") => (
    <NavLink
      key={link.to}
      to={link.to}
      onClick={() => setMenuOpen(false)}
      className={({ isActive }) =>
        [
          "font-display uppercase text-sm tracking-wide transition-colors whitespace-nowrap",
          isActive ? "text-gold-deep" : "hover:text-gold-deep",
          extra,
        ].join(" ")
      }
    >
      {link.label}
      {link.count ? (
        <span className="font-mono text-xs text-ink/40 ml-1">
          ({link.count})
        </span>
      ) : null}
    </NavLink>
  );

  return (
    <header className="border-b-2 border-ink bg-bone sticky top-0 z-10 backdrop-blur-sm">
      <div className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between gap-4">
        <Link to="/" className="flex items-baseline gap-2 group min-w-0">
          <span className="font-display text-3xl tracking-tight whitespace-nowrap">
            REEL<span className="text-gold">CHAIN</span>
          </span>
          <span className="font-editorial italic text-xs text-gold-deep mt-1 hidden md:inline truncate">
            production OS for Indian creators
          </span>
        </Link>

        <div className="flex items-center gap-5 sm:gap-6">
          {isStepRoute ? (
            <span className="font-mono text-xs text-ink/60 hidden md:inline whitespace-nowrap">
              <span className="hidden lg:inline truncate max-w-[140px] inline-block align-bottom">
                {shortName}
              </span>
              <span className="lg:hidden">saved</span>
              <span className="lg:inline">
                {" "}
                · {relativeTime(piece.updatedAt)}
              </span>
            </span>
          ) : null}
          <nav aria-label="Main" className="hidden sm:flex items-center gap-6">
            {links.map((link) => renderLink(link))}
          </nav>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-controls="phone-menu"
            className="sm:hidden min-h-[44px] border-2 border-ink px-4 font-display uppercase text-sm tracking-wide"
          >
            {menuOpen ? "Close" : "Menu"}
          </button>
        </div>
      </div>
      {menuOpen ? (
        <nav
          id="phone-menu"
          aria-label="Main"
          className="sm:hidden border-t-2 border-ink bg-bone px-6 py-2 flex flex-col"
        >
          {links.map((link) => renderLink(link, "py-3"))}
        </nav>
      ) : null}
    </header>
  );
}

function Footer() {
  return (
    <footer className="border-t-2 border-ink bg-ink text-bone mt-auto">
      <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="font-editorial italic text-sm">
          Plan, preview and export a reel in one tab. Your work stays in this
          browser.
        </div>
        <div className="flex items-center gap-4">
          {/* v0.36 Phase B2 — Folder sync status. Self-hides on
              non-Chromium and when no folder is connected. */}
          <div className="bg-bone text-ink px-2 py-1 rounded">
            <VaultSyncStatusBadge />
          </div>
          <div className="font-mono text-xs opacity-60">
            open source · MIT licensed
          </div>
        </div>
      </div>
    </footer>
  );
}

/**
 * v0.36 Phase B2 — Banner asking the user to re-grant vault folder
 * permission. Shown when the saved handle exists but the browser's
 * permission state is "prompt" at boot — we couldn't call
 * requestPermission ourselves because that needs a user gesture.
 *
 * Click "Reconnect" → tryStartVaultSync({requestIfPrompt: true}) →
 * the click handler IS the gesture, so requestPermission is safe.
 */
function ReconnectBanner({
  onReconnect,
  onDismiss,
  reconnecting,
}: {
  onReconnect: () => void;
  onDismiss: () => void;
  reconnecting: boolean;
}) {
  return (
    <div className="bg-amber-100 border-b-2 border-amber-700">
      <div className="max-w-7xl mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-sm text-amber-900">
          ⚠ Reelchain needs permission to sync your vault folder again.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onReconnect}
            disabled={reconnecting}
            className="font-mono text-xs uppercase tracking-widest bg-ink text-bone px-3 py-1.5 hover:bg-ink/90 disabled:opacity-50"
          >
            {reconnecting ? "Reconnecting…" : "Reconnect"}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="font-mono text-xs uppercase tracking-widest text-amber-900 hover:underline"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}

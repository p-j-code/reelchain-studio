// apps/web/src/components/ui/StorageQuotaBanner.tsx
//
// v0.36 Phase B5 — Storage quota banner.
//
// A non-blocking top-of-app strip that surfaces when browser storage
// crosses 80% (warning) or 95% (critical). Wording adapts to current
// vault state — connected vs not — but the banner appears either way.
// Quota is a real concern regardless of backup posture; hiding the
// banner from vault-connected users would be paternalism, exactly
// what the B5 spec calls out as an anti-pattern.
//
// Boot-time decision:
//   1. getStorageStatus() — reads navigator.storage.estimate +
//      the saved vault handle (one async pair of calls).
//   2. shouldShowBanner(status) — returns "warning" | "critical" | null,
//      honouring the level-scoped sessionStorage dismissal flags.
//   3. If null → render nothing. Otherwise → render at the matching
//      severity with the matching CTAs.
//
// CTAs by state:
//
//   Warning, vault NOT connected:
//     ▸ Connect vault folder      → navigate to /settings/backup
//     ▸ Download backup           → navigate to /settings/backup
//     ▸ Dismiss                    → dismissBanner("warning")
//
//   Warning, vault connected:
//     ▸ Open pieces list          → navigate to /pieces
//     ▸ Run vault backup          → runScheduledBackupNow()
//     ▸ Dismiss                    → dismissBanner("warning")
//
//   Critical (state-agnostic; same urgency for everyone):
//     ▸ Download backup           → navigate to /settings/backup
//     ▸ Open pieces list          → navigate to /pieces
//     ▸ Dismiss                    → dismissBanner("critical")
//
// Why navigate for Download instead of triggering createBackup
// directly? The B5 spec is additive — we don't reach into B1's
// download flow. Sending the user to /settings/backup lands them
// in front of the existing Download button, one click away from
// the same outcome with zero duplication. The user gets a tiny
// extra step; the codebase gets a clean separation of concerns.
//
// "Run vault backup" is different because it uses runScheduledBackupNow
// — a public, idempotent function exported by B4 for exactly this use
// case. Calling it here doesn't touch B4 internals.
//
// Anti-patterns refused (verbatim from the B5 dev prompt):
//   - No polling. Status is computed once on mount; refresh happens
//     only on subsequent mounts (page navigation re-mounts the
//     banner via React lifecycle).
//   - No blocking modal at 95%. Banner only.
//   - No auto-delete to free space. Surface the issue; never destroy.
//   - No persistent off-switch. sessionStorage means "this session";
//     the banner returns on a new browser session, which is correct
//     because the underlying state (storage usage) is persistent too.

import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  dismissBanner,
  getStorageStatus,
  shouldShowBanner,
  type StorageStatus,
} from "../../lib/vault/storageTelemetry.ts";
import { runScheduledBackupNow } from "../../lib/vault/scheduledBackup.ts";

// =================================================================
// Component
// =================================================================

export function StorageQuotaBanner() {
  const [status, setStatus] = useState<StorageStatus | null>(null);
  /** Bump to force a re-fetch + re-evaluation of shouldShowBanner.
   *  Incremented by handleDismiss so the visible/hidden derivation
   *  re-runs against the just-updated sessionStorage flag. */
  const [tick, setTick] = useState(0);
  const [running, setRunning] = useState(false);
  const navigate = useNavigate();

  // ── Boot-time status fetch ────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    getStorageStatus()
      .then((s) => {
        if (!cancelled) setStatus(s);
      })
      .catch(() => {
        // getStorageStatus is designed not to throw, but defend
        // anyway — a banner that crashes on boot is worse than no
        // banner.
        if (!cancelled) setStatus(null);
      });
    return () => {
      cancelled = true;
    };
    // `tick` is intentionally NOT a dependency here — dismissal
    // doesn't change the underlying status, only the flag. We
    // re-derive `bannerLevel` below from `tick` so the re-render
    // is enough; no need to re-fetch.
  }, []);

  // ── Dismissal handler ─────────────────────────────────────────
  const handleDismiss = useCallback(
    (level: "warning" | "critical") => {
      dismissBanner(level);
      // Bump the tick so the next render re-evaluates the dismissal
      // state. shouldShowBanner reads the freshly-written flag and
      // returns null, hiding the banner without a reload.
      setTick((t) => t + 1);
    },
    [],
  );

  // ── "Run vault backup" handler ────────────────────────────────
  const handleRunBackup = useCallback(async () => {
    setRunning(true);
    try {
      // B4's public force-now path. Idempotent + same-day overwrites
      // today's snapshot rather than creating a duplicate. Result is
      // surfaced through B4's status accessor (not here) — the
      // banner just kicks off the work and trusts settings to show
      // the outcome.
      await runScheduledBackupNow();
    } finally {
      setRunning(false);
    }
  }, []);

  // ── Render decision ───────────────────────────────────────────
  if (!status) return null;
  // The `tick` reference here is intentional — it pulls the
  // dismissal re-render onto the dependency graph so React knows
  // to re-evaluate after handleDismiss bumps it. The actual flag
  // value is read inside shouldShowBanner via sessionStorage.
  void tick;
  const bannerLevel = shouldShowBanner(status);
  if (!bannerLevel) return null;

  const pct = Math.round(status.ratio * 100);
  const isCritical = bannerLevel === "critical";

  // Palette: yellow tones for warning, red tones for critical.
  // Distinct from B2's amber ReconnectBanner and B3's emerald
  // auto-recovery — three banners that can theoretically coexist
  // would each be visually unambiguous.
  const wrapperClass = isCritical
    ? "bg-red-100 border-b-2 border-red-700"
    : "bg-yellow-100 border-b-2 border-yellow-700";
  const textClass = isCritical ? "text-red-900" : "text-yellow-900";

  return (
    <div className={wrapperClass}>
      <div className="max-w-7xl mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className={`font-mono text-sm ${textClass}`}>
          <strong>
            {isCritical ? "🔴" : "⚠"} Browser storage {pct}% full
          </strong>{" "}
          ({formatBytesLocal(status.usage)} /{" "}
          {formatBytesLocal(status.quota)})
          {isCritical ? (
            <>
              {" "}
              — new uploads may fail. Free space or back up now.
            </>
          ) : status.vaultConnected ? (
            <>
              {" "}
              — your vault is in sync. Consider deleting old pieces
              to free local space; they'll stay safe in the vault.
            </>
          ) : (
            <>
              {" "}
              — Reelchain might fail to save new uploads soon.
              Connecting a vault folder protects your work first.
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Primary CTA varies by state. */}
          {isCritical ? (
            <>
              <BannerButton
                primary
                onClick={() => navigate("/settings/backup")}
              >
                Download backup ▸
              </BannerButton>
              <BannerButton onClick={() => navigate("/pieces")}>
                Open pieces list ▸
              </BannerButton>
            </>
          ) : status.vaultConnected ? (
            <>
              <BannerButton
                primary
                onClick={() => navigate("/pieces")}
              >
                Open pieces list ▸
              </BannerButton>
              <BannerButton
                onClick={handleRunBackup}
                disabled={running}
              >
                {running ? "Backing up…" : "Run vault backup ▸"}
              </BannerButton>
            </>
          ) : (
            <>
              <BannerButton
                primary
                onClick={() => navigate("/settings/backup")}
              >
                Connect vault folder ▸
              </BannerButton>
              <BannerButton
                onClick={() => navigate("/settings/backup")}
              >
                Download backup ▸
              </BannerButton>
            </>
          )}
          <button
            type="button"
            onClick={() => handleDismiss(bannerLevel)}
            className={`font-mono text-xs uppercase tracking-widest hover:underline ${textClass}`}
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}

// =================================================================
// Local helpers
// =================================================================

/** BannerButton — same visual treatment used across other banner
 *  CTAs (B2's Reconnect, B3's Restore from vault). Inlined rather
 *  than reaching into ../ui/Button.tsx because banners use a
 *  distinct "uppercase mono pill" treatment that the design-system
 *  Button component doesn't currently model. Three reuses across
 *  banners is the threshold for promoting this; we're at two. */
function BannerButton({
  children,
  onClick,
  primary = false,
  disabled = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  const className = primary
    ? "font-mono text-xs uppercase tracking-widest bg-ink text-bone px-3 py-1.5 hover:bg-ink/90 disabled:opacity-50"
    : "font-mono text-xs uppercase tracking-widest bg-bone text-ink border border-ink px-3 py-1.5 hover:bg-ink/10 disabled:opacity-50";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={className}
    >
      {children}
    </button>
  );
}

/** Inline formatBytes — same shape as blobStore.formatBytes. Inlined
 *  to keep this component decoupled from blobStore (the banner is a
 *  UI surface; blobStore is a data layer). If the formatting ever
 *  needs to diverge, this is the place to do it. */
function formatBytesLocal(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

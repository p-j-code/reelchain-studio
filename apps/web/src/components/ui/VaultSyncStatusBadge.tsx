// apps/web/src/components/ui/VaultSyncStatusBadge.tsx
//
// v0.36 Phase B2 — Footer badge for vault sync status.
//
// Shows the connected state at a glance. Hidden entirely when:
//   - the browser doesn't support the FSA API (non-Chromium), OR
//   - no folder is connected.
//
// Click navigates to Settings → Backup so the user can see the
// folder, click "Sync now", or reconnect.
//
// States:
//   🟢 Synced · 3s ago    — last sync resolved cleanly
//   🟡 Syncing 2 pieces…  — writes in flight
//   🔴 Sync error · click — last write failed
//
// We intentionally do NOT show the synced state's relative time
// when it's >24h ago (since the wording "Synced 5d ago" looks like
// staleness rather than reassurance). After a day, the badge just
// reads "Synced".

import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { useVaultSyncStatus } from "../../lib/vault/vaultSyncSingleton.ts";
import { isFolderSyncSupported } from "../../lib/vault/folderHandleStore.ts";
import { relativeTime } from "../../lib/relativeTime.ts";

export function VaultSyncStatusBadge() {
  const status = useVaultSyncStatus();

  // Re-render every 30s so the "X ago" copy stays fresh without us
  // touching the status. Cheap — only matters while connected.
  const [, forceTick] = useState(0);
  useEffect(() => {
    if (status.state === "disconnected") return undefined;
    const timer = window.setInterval(() => forceTick((n) => n + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [status.state]);

  if (!isFolderSyncSupported()) return null;
  if (status.state === "disconnected") return null;

  let icon: string;
  let label: string;
  let tone: string;
  if (status.state === "error") {
    icon = "🔴";
    label = "Sync error · click to fix";
    tone = "text-red-700";
  } else if (status.state === "syncing") {
    icon = "🟡";
    const n = Math.max(1, status.inFlightCount);
    label = `Syncing ${n} ${n === 1 ? "piece" : "pieces"}…`;
    tone = "text-amber-700";
  } else if (status.state === "synced") {
    icon = "🟢";
    label = status.lastSyncedAt
      ? `Synced · ${formatSyncTime(status.lastSyncedAt)}`
      : "Synced";
    tone = "text-emerald-700";
  } else {
    // "idle" — engine installed but hasn't reported a state yet.
    icon = "⚪";
    label = "Connected";
    tone = "text-ink/70";
  }

  return (
    <Link
      to="/settings/backup"
      className={`inline-flex items-center gap-1.5 font-mono text-xs ${tone} hover:underline`}
      aria-label={`Vault sync status: ${label}`}
      title={
        status.folderName
          ? `Folder: ${status.folderName} — click to open Backup settings`
          : "Click to open Backup settings"
      }
    >
      <span aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </Link>
  );
}

function formatSyncTime(iso: string): string {
  // Mirror the codebase's relativeTime, but soften >24h cases.
  const then = new Date(iso).getTime();
  const ageMs = Date.now() - then;
  if (Number.isNaN(then) || ageMs < 0) return "just now";
  if (ageMs > 24 * 60 * 60 * 1000) return "today"; // intentionally vague
  return relativeTime(iso);
}

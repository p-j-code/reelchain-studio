// apps/web/src/routes/settings/Backup.tsx
//
// v0.36 Phase B1 — Settings → Backup route.
//
// Pure wrapper around VaultBackupPanel. Lives here (next to A7's
// AiAnimationsLibrary.tsx) for symmetry with the existing settings
// route structure. No feature flag — backup/restore is universally
// available from day one (unlike the AI animations work, which
// shipped behind a flag for the first phase).
//
// Why a wrapper instead of registering VaultBackupPanel directly
// in App.tsx:
//   - Matches the A7 pattern. Route components live under routes/;
//     UI components live under components/ui/.
//   - Keeps the door open for a future feature flag if the backup
//     flow ever needs to ship dark (we'd add the check here, not
//     in the panel itself).

import { VaultBackupPanel } from "../../components/ui/VaultBackupPanel.tsx";

export function BackupRoute() {
  return <VaultBackupPanel />;
}

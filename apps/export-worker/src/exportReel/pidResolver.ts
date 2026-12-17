// apps/export-worker/src/exportReel/pidResolver.ts
//
// v0.38-phaseC1 — extracted from exportReel.ts. Leaf module: depends
// only on node builtins and playwright. No sibling imports.

import fs from "node:fs/promises";
import type { Browser } from "playwright";

/**
 * Resolve the Playwright-managed Chromium PID for later /proc/<pid>/status
 * reads. Playwright's `Browser` API does not expose the underlying
 * process handle (that's only on BrowserServer from `launchServer()`).
 * Walk /proc instead: find the child of our own PID whose `comm` is
 * one of the chrome/chromium variants. This is Linux-specific — fine
 * for the worker which always runs in a Linux container.
 *
 * Best-effort: returns null on any failure. `takeResourceSnapshot`
 * tolerates null and skips RSS reads silently.
 */
export async function resolveChromePid(
  _browser: Browser,
  log: (msg: string) => void,
): Promise<number | null> {
  try {
    const ourPid = process.pid;
    const entries = await fs.readdir("/proc");
    const candidates: { pid: number; comm: string }[] = [];
    for (const e of entries) {
      if (!/^\d+$/.test(e)) continue;
      const pid = parseInt(e, 10);
      if (pid === ourPid) continue;
      // Read /proc/<pid>/stat for parent PID and comm. The `comm`
      // field can contain spaces or parens; the kernel wraps it in
      // (...) and the field after the closing paren is `state`, then
      // ppid. Defensive parse: rfind ")" to handle comm like "chrome".
      let stat: string;
      try {
        stat = await fs.readFile(`/proc/${pid}/stat`, "utf8");
      } catch {
        continue;
      }
      const closeParen = stat.lastIndexOf(")");
      if (closeParen < 0) continue;
      const comm = stat.slice(stat.indexOf("(") + 1, closeParen);
      const rest = stat.slice(closeParen + 2).split(/\s+/);
      // rest[0] = state, rest[1] = ppid
      if (rest.length < 2) continue;
      const ppid = parseInt(rest[1], 10);
      if (ppid !== ourPid) continue;
      // Chrome variants: "chrome", "chromium", "headless_shell",
      // "chrome_crashpad_h" (crashpad helper — skip), Microsoft
      // Playwright image launches "chrome".
      if (/^(chrome|chromium|headless_shell)$/.test(comm)) {
        candidates.push({ pid, comm });
      }
    }
    if (candidates.length === 0) {
      log(
        "[timing] no chrome/chromium/headless_shell child found in /proc; " +
          "RSS samples disabled",
      );
      return null;
    }
    // If multiple matches (rare; happens if a previous browser hasn't
    // fully torn down), pick the lowest PID — the main browser
    // process is launched first and gets the lowest of the cluster.
    candidates.sort((a, b) => a.pid - b.pid);
    log(
      `[timing] resolved chrome PID ${candidates[0].pid} (comm=${candidates[0].comm})`,
    );
    return candidates[0].pid;
  } catch (err) {
    log(`[timing] could not resolve chrome pid: ${(err as Error).message}`);
    return null;
  }
}

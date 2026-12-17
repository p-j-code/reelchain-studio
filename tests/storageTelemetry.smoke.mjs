// tests/storageTelemetry.smoke.mjs
//
// v0.36 Phase B5 — Storage telemetry smoke.
//
// Four groups, pure logic + shimmed sessionStorage. No DOM, no React.
//
//   L — Level computation (7 tests). Verifies classifyLevel and the
//       full getStorageStatus path that derives level from ratio.
//       Pins the inclusive-threshold semantics + the no-divide-by-zero
//       behaviour + the missing-API fallback.
//
//   B — Banner decision (6 tests). Verifies shouldShowBanner against
//       the sessionStorage flag set produced by dismissBanner.
//       Critical case: the warning-dismissal must NOT silence the
//       critical banner.
//
//   F — Formatting (3 tests). formatStorageLine shape + edge cases.
//
//   V — Vault state inclusion (3 tests). vaultConnected flag derived
//       from the injected loadHandle + the handle's queryPermission.
//
// Run:
//   tsx tests/storageTelemetry.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// ─────────────────────────────────────────────────────────────────
// In-memory sessionStorage shim. MUST be installed before importing
// the module under test (the module reads globalThis.sessionStorage
// at call time via a typeof guard; without this shim the guard
// short-circuits to "undefined" and the B-group dismissal tests
// can't exercise the real read/write path).
// ─────────────────────────────────────────────────────────────────

class SessionStorageShim {
  constructor() {
    this.map = new Map();
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

const sessionStorageShim = new SessionStorageShim();
globalThis.sessionStorage = sessionStorageShim;

// ─────────────────────────────────────────────────────────────────
// Test harness
// ─────────────────────────────────────────────────────────────────

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
const groupCounts = { L: 0, B: 0, F: 0, V: 0 };

function pass(msg) {
  passes += 1;
  const m = msg.match(/^([A-Z])\d+/);
  if (m && groupCounts[m[1]] !== undefined) groupCounts[m[1]] += 1;
  console.log(`PASS: ${msg}`);
}

function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}

function assertTrue(name, cond, hint = "") {
  if (cond) pass(name);
  else fail(`${name}${hint ? " (" + hint + ")" : ""}`);
}

function assertEq(name, actual, expected) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}

// ─────────────────────────────────────────────────────────────────
// Load module under test
// ─────────────────────────────────────────────────────────────────

const {
  classifyLevel,
  getStorageStatus,
  shouldShowBanner,
  dismissBanner,
  formatStorageLine,
  WARNING_THRESHOLD,
  CRITICAL_THRESHOLD,
  SESSION_DISMISS_KEY_WARNING,
  SESSION_DISMISS_KEY_CRITICAL,
} = await import(
  join(repoRoot, "apps/web/src/lib/vault/storageTelemetry.ts")
);

// Sanity: the dismissal keys must match the spec verbatim. The
// keys are user-visible (they appear in DevTools → Application →
// Session Storage); a casual rename would silently break dismissal
// continuity for users already mid-session.
assertEq(
  "S0a: SESSION_DISMISS_KEY_WARNING constant pinned",
  SESSION_DISMISS_KEY_WARNING,
  "reelchainStorageBannerDismissed_warning",
);
assertEq(
  "S0b: SESSION_DISMISS_KEY_CRITICAL constant pinned",
  SESSION_DISMISS_KEY_CRITICAL,
  "reelchainStorageBannerDismissed_critical",
);
assertEq("S0c: WARNING_THRESHOLD constant pinned", WARNING_THRESHOLD, 0.8);
assertEq("S0d: CRITICAL_THRESHOLD constant pinned", CRITICAL_THRESHOLD, 0.95);

// ─────────────────────────────────────────────────────────────────
// Test helpers
// ─────────────────────────────────────────────────────────────────

function resetSession() {
  sessionStorageShim.clear();
}

/** Build a deps object that drives getStorageStatus deterministically.
 *  Defaults give a "fine" status with no vault — tests override the
 *  bits they care about. */
function deps({
  usage = 0,
  quota = 1000,
  handle = null,
  permission = "granted",
  estimateReturnsNull = false,
} = {}) {
  return {
    storageEstimate: async () =>
      estimateReturnsNull ? null : { usage, quota },
    loadHandle: async () => {
      if (!handle) return null;
      // Decorate the supplied handle with the queryPermission method.
      // Tests pass plain objects so we attach the perm-returning
      // function here rather than wiring it into every test fixture.
      return {
        ...handle,
        queryPermission: async () => permission,
      };
    },
  };
}

// ─────────────────────────────────────────────────────────────────
// Group L — Level computation
// ─────────────────────────────────────────────────────────────────

async function groupL() {
  // L1: ratio < 0.80 → "fine"
  assertEq(
    "L1: classifyLevel(0.5) === 'fine'",
    classifyLevel(0.5),
    "fine",
  );
  // Also exercise via full getStorageStatus.
  const s1 = await getStorageStatus(deps({ usage: 100, quota: 1000 }));
  assertEq("L1b: getStorageStatus ratio 0.10 → 'fine'", s1.level, "fine");

  // L2: ratio === 0.80 → "warning" (threshold inclusive)
  assertEq(
    "L2: classifyLevel(0.80) === 'warning' (inclusive)",
    classifyLevel(0.8),
    "warning",
  );
  const s2 = await getStorageStatus(deps({ usage: 800, quota: 1000 }));
  assertEq(
    "L2b: getStorageStatus ratio 0.80 → 'warning'",
    s2.level,
    "warning",
  );

  // L3: between 0.80 and 0.95 → "warning"
  assertEq(
    "L3: classifyLevel(0.87) === 'warning'",
    classifyLevel(0.87),
    "warning",
  );
  const s3 = await getStorageStatus(deps({ usage: 870, quota: 1000 }));
  assertEq(
    "L3b: getStorageStatus ratio 0.87 → 'warning'",
    s3.level,
    "warning",
  );

  // L4: ratio === 0.95 → "critical" (threshold inclusive)
  assertEq(
    "L4: classifyLevel(0.95) === 'critical' (inclusive)",
    classifyLevel(0.95),
    "critical",
  );
  const s4 = await getStorageStatus(deps({ usage: 950, quota: 1000 }));
  assertEq(
    "L4b: getStorageStatus ratio 0.95 → 'critical'",
    s4.level,
    "critical",
  );

  // L5: ratio > 0.95 → "critical"
  assertEq(
    "L5: classifyLevel(0.99) === 'critical'",
    classifyLevel(0.99),
    "critical",
  );
  const s5 = await getStorageStatus(deps({ usage: 990, quota: 1000 }));
  assertEq(
    "L5b: getStorageStatus ratio 0.99 → 'critical'",
    s5.level,
    "critical",
  );

  // L6: quota === 0 → ratio === 0 → "fine" (no division-by-zero)
  const s6 = await getStorageStatus(deps({ usage: 0, quota: 0 }));
  assertEq("L6a: quota=0 → ratio=0", s6.ratio, 0);
  assertEq("L6b: quota=0 → level 'fine'", s6.level, "fine");

  // L7: navigator.storage missing (estimate returns null) → defaults,
  //     level "fine".
  const s7 = await getStorageStatus(deps({ estimateReturnsNull: true }));
  assertEq("L7a: missing API → usage 0", s7.usage, 0);
  assertEq("L7b: missing API → quota 0", s7.quota, 0);
  assertEq("L7c: missing API → level 'fine'", s7.level, "fine");
}

// ─────────────────────────────────────────────────────────────────
// Group B — Banner decision
// ─────────────────────────────────────────────────────────────────

async function groupB() {
  // B1: level "fine" → shouldShowBanner returns null
  resetSession();
  assertEq(
    "B1: shouldShowBanner({fine}) === null",
    shouldShowBanner({
      usage: 0,
      quota: 1000,
      ratio: 0,
      level: "fine",
      vaultConnected: false,
    }),
    null,
  );

  // B2: level "warning" + no dismissal → returns "warning"
  resetSession();
  assertEq(
    "B2: shouldShowBanner({warning}) === 'warning' when no dismissal",
    shouldShowBanner({
      usage: 800,
      quota: 1000,
      ratio: 0.8,
      level: "warning",
      vaultConnected: false,
    }),
    "warning",
  );

  // B3: level "warning" + warning-dismissal set → returns null
  resetSession();
  dismissBanner("warning");
  assertEq(
    "B3: warning + warning-dismissed → null",
    shouldShowBanner({
      usage: 800,
      quota: 1000,
      ratio: 0.8,
      level: "warning",
      vaultConnected: false,
    }),
    null,
  );

  // B4: level "critical" + warning-dismissal set BUT no critical-
  //     dismissal → returns "critical" (separate dismissal scopes)
  resetSession();
  dismissBanner("warning");
  // sanity: warning key is set
  assertTrue(
    "B4a: dismissBanner('warning') set the warning key",
    sessionStorageShim.getItem(SESSION_DISMISS_KEY_WARNING) === "1",
  );
  // sanity: critical key is NOT set
  assertTrue(
    "B4b: dismissBanner('warning') did NOT set the critical key",
    sessionStorageShim.getItem(SESSION_DISMISS_KEY_CRITICAL) !== "1",
  );
  assertEq(
    "B4c: critical + only-warning-dismissed → 'critical'",
    shouldShowBanner({
      usage: 950,
      quota: 1000,
      ratio: 0.95,
      level: "critical",
      vaultConnected: false,
    }),
    "critical",
  );

  // B5: level "critical" + critical-dismissal set → returns null
  resetSession();
  dismissBanner("critical");
  assertEq(
    "B5: critical + critical-dismissed → null",
    shouldShowBanner({
      usage: 990,
      quota: 1000,
      ratio: 0.99,
      level: "critical",
      vaultConnected: false,
    }),
    null,
  );

  // B6: dismissBanner('warning') sets only the warning key, not critical
  resetSession();
  dismissBanner("warning");
  assertEq(
    "B6a: dismissBanner('warning') wrote warning key",
    sessionStorageShim.getItem(SESSION_DISMISS_KEY_WARNING),
    "1",
  );
  assertEq(
    "B6b: dismissBanner('warning') left critical key null",
    sessionStorageShim.getItem(SESSION_DISMISS_KEY_CRITICAL),
    null,
  );
  // Symmetric check for the other direction.
  resetSession();
  dismissBanner("critical");
  assertEq(
    "B6c: dismissBanner('critical') wrote critical key",
    sessionStorageShim.getItem(SESSION_DISMISS_KEY_CRITICAL),
    "1",
  );
  assertEq(
    "B6d: dismissBanner('critical') left warning key null",
    sessionStorageShim.getItem(SESSION_DISMISS_KEY_WARNING),
    null,
  );
}

// ─────────────────────────────────────────────────────────────────
// Group F — Formatting
// ─────────────────────────────────────────────────────────────────

function groupF() {
  // F1: formatStorageLine produces the "X / Y (Z%)" shape.
  // Don't pin the exact decimal precision — the underlying
  // blobStore.formatBytes owns that and may evolve. We pin the
  // STRUCTURE: a unit-suffixed usage, " / ", a unit-suffixed quota,
  // " (", an integer percentage, "%)".
  const line = formatStorageLine({
    usage: 1024 * 1024 * 1024, // 1 GB exact
    quota: 1024 * 1024 * 1024 * 2, // 2 GB exact
    ratio: 0.5,
    level: "fine",
    vaultConnected: false,
  });
  assertTrue(
    "F1a: format shape '<x> / <y> (<n>%)'",
    /^[\d.]+ (B|KB|MB|GB) \/ [\d.]+ (B|KB|MB|GB) \(\d+%\)$/.test(line),
    `got: ${line}`,
  );
  assertTrue(
    "F1b: percentage in formatted line equals round(ratio*100)",
    line.includes("(50%)"),
    `got: ${line}`,
  );

  // F2: handles 0 bytes gracefully — usage=0, quota nonzero.
  const z = formatStorageLine({
    usage: 0,
    quota: 1024 * 1024 * 1024 * 2,
    ratio: 0,
    level: "fine",
    vaultConnected: false,
  });
  assertTrue(
    "F2: usage=0 produces a clean line including '0 B' and '(0%)'",
    z.startsWith("0 B / ") && z.endsWith("(0%)"),
    `got: ${z}`,
  );

  // F3: handles quota=0 (shows "unknown")
  const u = formatStorageLine({
    usage: 12345,
    quota: 0,
    ratio: 0,
    level: "fine",
    vaultConnected: false,
  });
  assertTrue(
    "F3: quota=0 → line ends with 'unknown' (no percentage)",
    u.endsWith("/ unknown") && !u.includes("%"),
    `got: ${u}`,
  );
}

// ─────────────────────────────────────────────────────────────────
// Group V — Vault state inclusion
// ─────────────────────────────────────────────────────────────────

async function groupV() {
  // V1: no handle → vaultConnected false
  const v1 = await getStorageStatus(
    deps({ usage: 100, quota: 1000, handle: null }),
  );
  assertEq("V1: no handle → vaultConnected false", v1.vaultConnected, false);

  // V2: handle exists but permission denied → vaultConnected false
  const v2 = await getStorageStatus(
    deps({
      usage: 100,
      quota: 1000,
      handle: { kind: "directory", name: "vault" },
      permission: "denied",
    }),
  );
  assertEq(
    "V2: handle + permission 'denied' → vaultConnected false",
    v2.vaultConnected,
    false,
  );

  // Also exercise the "prompt" branch — same outward result.
  const v2b = await getStorageStatus(
    deps({
      usage: 100,
      quota: 1000,
      handle: { kind: "directory", name: "vault" },
      permission: "prompt",
    }),
  );
  assertEq(
    "V2b: handle + permission 'prompt' → vaultConnected false",
    v2b.vaultConnected,
    false,
  );

  // V3: handle + granted → vaultConnected true
  const v3 = await getStorageStatus(
    deps({
      usage: 100,
      quota: 1000,
      handle: { kind: "directory", name: "vault" },
      permission: "granted",
    }),
  );
  assertEq(
    "V3: handle + permission 'granted' → vaultConnected true",
    v3.vaultConnected,
    true,
  );
}

// ─────────────────────────────────────────────────────────────────
// Run all groups
// ─────────────────────────────────────────────────────────────────

await groupL();
await groupB();
groupF();
await groupV();

// ─────────────────────────────────────────────────────────────────
// Summary
// ─────────────────────────────────────────────────────────────────

console.log("");
console.log(
  `Group L: ${groupCounts.L} passed; ` +
    `Group B: ${groupCounts.B} passed; ` +
    `Group F: ${groupCounts.F} passed; ` +
    `Group V: ${groupCounts.V} passed.`,
);
console.log(`TOTAL: ${passes} passed, ${failures} failed.`);

if (failures > 0) {
  process.exit(1);
}

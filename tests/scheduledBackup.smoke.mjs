// tests/scheduledBackup.smoke.mjs
//
// v0.36 Phase B4 — Scheduled auto-backup smoke.
//
// Four groups of tests, all pure logic + a mock FSA directory handle:
//
//   Group T — Trigger gate logic (8 tests). Verifies that
//             maybeRunScheduledBackup correctly skips when any of the
//             four gates (opt-in / 24h / handle / permission) fails,
//             and runs when they all pass.
//   Group R — Rotation (6 tests). Verifies rotateBackups keeps the
//             newest N, sorts by filename (ISO date), and leaves
//             non-matching files alone.
//   Group F — Force-now path (3 tests). Verifies runScheduledBackupNow
//             bypasses the 24h gate but still enforces opt-in +
//             folder connection.
//   Group S — Status accessor + toggle (3 tests). Verifies the
//             getScheduledBackupStatus + setScheduledBackupEnabled
//             surfaces.
//
// All tests run in Node under tsx; no DOM, no React. The
// MockFileSystemDirectoryHandle mirrors the one in
// vaultFolderSync.smoke.mjs but is local to this file to avoid
// cross-test coupling.
//
// Run:
//   tsx tests/scheduledBackup.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { webcrypto } from "node:crypto";

if (typeof globalThis.crypto === "undefined") {
  // @ts-ignore Node's webcrypto is API-compatible.
  globalThis.crypto = webcrypto;
}

if (typeof globalThis.DOMException === "undefined") {
  class ShimDOMException extends Error {
    constructor(message, name) {
      super(message);
      this.name = name ?? "DOMException";
    }
  }
  globalThis.DOMException = ShimDOMException;
}

// ─────────────────────────────────────────────────────────────────
// In-memory localStorage shim (must be installed BEFORE the module
// under test is imported, because the module reads from globalThis
// .localStorage at call time only — but tsx caches the module once
// loaded, so the shim's behaviour is what gets used in every call).
// ─────────────────────────────────────────────────────────────────

class LocalStorageShim {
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

const localStorageShim = new LocalStorageShim();
globalThis.localStorage = localStorageShim;

// ─────────────────────────────────────────────────────────────────
// Test harness
// ─────────────────────────────────────────────────────────────────

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
const groupCounts = { T: 0, R: 0, F: 0, S: 0 };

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
// MockFileSystemDirectoryHandle (local copy; intentionally not
// imported from vaultFolderSync.smoke.mjs to avoid cross-test
// coupling — if that file grows test-private extensions tomorrow we
// don't want this smoke to break).
// ─────────────────────────────────────────────────────────────────

function fsError(name, message) {
  return new globalThis.DOMException(message, name);
}

class MockFileHandle {
  constructor(name, parent) {
    this.kind = "file";
    this.name = name;
    this.parent = parent;
    this.bytes = new Uint8Array();
  }
  async getFile() {
    const bytes = this.bytes;
    return {
      arrayBuffer: async () =>
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      size: bytes.byteLength,
    };
  }
  async createWritable() {
    const self = this;
    return {
      async write(data) {
        if (typeof data === "string") {
          self.bytes = new TextEncoder().encode(data);
        } else if (data instanceof Uint8Array) {
          self.bytes = new Uint8Array(data);
        } else if (data && typeof data.arrayBuffer === "function") {
          self.bytes = new Uint8Array(await data.arrayBuffer());
        } else {
          throw new Error("MockFileHandle.write: unsupported data type");
        }
      },
      async close() {},
    };
  }
}

class MockDirHandle {
  constructor(name) {
    this.kind = "directory";
    this.name = name;
    this.entries = new Map();
    /** Permission state returned by queryPermission. Tests set this
     *  directly to simulate granted/prompt/denied. */
    this.__permission = "granted";
  }
  async queryPermission(_opts) {
    return this.__permission;
  }
  async getDirectoryHandle(name, options = {}) {
    const existing = this.entries.get(name);
    if (existing) {
      if (existing.kind !== "directory") {
        throw fsError("TypeMismatchError", `${name} is a file`);
      }
      return existing;
    }
    if (!options.create) {
      throw fsError("NotFoundError", `Directory ${name} not found`);
    }
    const dir = new MockDirHandle(name);
    this.entries.set(name, dir);
    return dir;
  }
  async getFileHandle(name, options = {}) {
    const existing = this.entries.get(name);
    if (existing) {
      if (existing.kind !== "file") {
        throw fsError("TypeMismatchError", `${name} is a directory`);
      }
      return existing;
    }
    if (!options.create) {
      throw fsError("NotFoundError", `File ${name} not found`);
    }
    const file = new MockFileHandle(name, this);
    this.entries.set(name, file);
    return file;
  }
  async removeEntry(name, _options = {}) {
    if (!this.entries.has(name)) {
      throw fsError("NotFoundError", `Entry ${name} not found`);
    }
    this.entries.delete(name);
  }
  async *values() {
    for (const entry of this.entries.values()) {
      yield entry;
    }
  }
  // Test-only convenience.
  __listFiles(subdir) {
    const dir = this.entries.get(subdir);
    if (!dir || dir.kind !== "directory") return [];
    return Array.from(dir.entries.values())
      .filter((e) => e.kind === "file")
      .map((e) => e.name);
  }
  __seedFile(subdir, name, bytes = new Uint8Array([1, 2, 3])) {
    let dir = this.entries.get(subdir);
    if (!dir) {
      dir = new MockDirHandle(subdir);
      this.entries.set(subdir, dir);
    }
    const f = new MockFileHandle(name, dir);
    f.bytes = bytes;
    dir.entries.set(name, f);
    return f;
  }
}

// ─────────────────────────────────────────────────────────────────
// Load the module under test
// ─────────────────────────────────────────────────────────────────

const {
  LS_ENABLED_KEY,
  LS_LAST_RUN_KEY,
  maybeRunScheduledBackup,
  runScheduledBackupNow,
  rotateBackups,
  getScheduledBackupStatus,
  setScheduledBackupEnabled,
} = await import(
  join(repoRoot, "apps/web/src/lib/vault/scheduledBackup.ts")
);

// Sanity: the LS key constants must match what B3 expects to find
// when cross-referencing. The exported values are the single source
// of truth, but the smoke pins them too so a casual rename trips
// here rather than silently desyncs the cross-phase contract.
assertEq(
  "S0: LS_ENABLED_KEY constant matches the cross-phase spec",
  LS_ENABLED_KEY,
  "reelchainAutoBackupEnabled",
);
assertEq(
  "S0b: LS_LAST_RUN_KEY constant matches the cross-phase spec",
  LS_LAST_RUN_KEY,
  "reelchainAutoBackupLastRun",
);

// ─────────────────────────────────────────────────────────────────
// Test helpers
// ─────────────────────────────────────────────────────────────────

function resetState() {
  localStorageShim.clear();
}

function fakeBlob(bytes = new Uint8Array([0xff, 0xfe, 0xfd])) {
  return {
    async arrayBuffer() {
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
    size: bytes.byteLength,
    type: "application/zip",
  };
}

function makeDeps({
  handle = null,
  blob = fakeBlob(),
  now = Date.now(),
  buildBackupThrows = null,
} = {}) {
  const counter = { count: 0 };
  return {
    deps: {
      loadHandle: async () => handle,
      buildBackup: async () => {
        counter.count += 1;
        if (buildBackupThrows) throw buildBackupThrows;
        return blob;
      },
      now: () => now,
    },
    counter,
  };
}

// ─────────────────────────────────────────────────────────────────
// Group T — Trigger gate logic
// ─────────────────────────────────────────────────────────────────

async function groupT() {
  // T1: opt-in flag is "0" / missing.
  resetState();
  {
    const handle = new MockDirHandle("vault");
    const { deps } = makeDeps({ handle });
    const status = await maybeRunScheduledBackup(deps);
    assertEq("T1a: skipped when enabled flag absent", status.lastRunOutcome, "skipped");
    assertEq("T1b: status.enabled is false", status.enabled, false);
  }

  // T2: last run < 24h ago.
  resetState();
  setScheduledBackupEnabled(true);
  {
    const now = Date.parse("2026-01-15T10:00:00.000Z");
    const recent = new Date(now - 6 * 60 * 60 * 1000).toISOString();
    localStorageShim.setItem(LS_LAST_RUN_KEY, recent);
    const handle = new MockDirHandle("vault");
    const { deps, counter } = makeDeps({ handle, now });
    const status = await maybeRunScheduledBackup(deps);
    assertEq("T2a: skipped when last run < 24h ago", status.lastRunOutcome, "skipped");
    assertEq("T2b: lastRunAt unchanged by skip", status.lastRunAt, recent);
    assertEq("T2c: buildBackup NOT invoked on 24h skip", counter.count, 0);
    assertTrue(
      "T2d: nextEligibleAt is 24h after lastRunAt",
      status.nextEligibleAt === new Date(Date.parse(recent) + 24 * 60 * 60 * 1000).toISOString(),
    );
  }

  // T3: no handle.
  resetState();
  setScheduledBackupEnabled(true);
  {
    const { deps, counter } = makeDeps({ handle: null });
    const status = await maybeRunScheduledBackup(deps);
    assertEq("T3a: skipped when no vault handle", status.lastRunOutcome, "skipped");
    assertEq("T3b: lastError mentions no folder", status.lastError, "No vault folder connected.");
    assertEq("T3c: buildBackup NOT invoked when no handle", counter.count, 0);
  }

  // T4: permission "denied".
  resetState();
  setScheduledBackupEnabled(true);
  {
    const handle = new MockDirHandle("vault");
    handle.__permission = "denied";
    const { deps, counter } = makeDeps({ handle });
    const status = await maybeRunScheduledBackup(deps);
    assertEq("T4a: skipped when permission denied", status.lastRunOutcome, "skipped");
    assertEq("T4b: lastError mentions permission", status.lastError, "Vault folder permission not granted.");
    assertEq("T4c: buildBackup NOT invoked when denied", counter.count, 0);
  }
  // T4d: permission "prompt" also skips (no user gesture on boot).
  resetState();
  setScheduledBackupEnabled(true);
  {
    const handle = new MockDirHandle("vault");
    handle.__permission = "prompt";
    const { deps } = makeDeps({ handle });
    const status = await maybeRunScheduledBackup(deps);
    assertEq("T4d: skipped when permission 'prompt'", status.lastRunOutcome, "skipped");
  }

  // T5: all gates pass → success.
  resetState();
  setScheduledBackupEnabled(true);
  {
    const handle = new MockDirHandle("vault");
    const now = Date.parse("2026-01-15T09:14:00.000Z");
    const { deps, counter } = makeDeps({ handle, now });
    const status = await maybeRunScheduledBackup(deps);
    assertEq("T5a: success when all gates pass", status.lastRunOutcome, "success");
    assertEq("T5b: buildBackup invoked exactly once", counter.count, 1);
    assertTrue("T5c: lastError is null on success", status.lastError === null);
  }

  // T5+ (no prior last-run is also OK).
  resetState();
  setScheduledBackupEnabled(true);
  {
    const handle = new MockDirHandle("vault");
    const { deps } = makeDeps({ handle });
    const status = await maybeRunScheduledBackup(deps);
    assertEq("T5d: success with no prior lastRunAt", status.lastRunOutcome, "success");
  }

  // T6: file written to backups/reelchain-YYYY-MM-DD.zip.
  resetState();
  setScheduledBackupEnabled(true);
  {
    const handle = new MockDirHandle("vault");
    const now = Date.parse("2026-03-09T12:00:00.000Z");
    // YYYY-MM-DD is computed from LOCAL time inside the module; this
    // test runs in Node where the env tz could be anything. We
    // therefore allow either the local-day-of(now) OR the one before
    // it, depending on tz offset — but the format must match.
    const { deps } = makeDeps({ handle, now });
    await maybeRunScheduledBackup(deps);
    const files = handle.__listFiles("backups");
    assertEq("T6a: exactly one file written", files.length, 1);
    assertTrue(
      "T6b: filename matches reelchain-YYYY-MM-DD.zip",
      /^reelchain-\d{4}-\d{2}-\d{2}\.zip$/.test(files[0]),
      `got "${files[0]}"`,
    );
  }

  // T7: lastRunAt updated to ISO of `now`.
  resetState();
  setScheduledBackupEnabled(true);
  {
    const handle = new MockDirHandle("vault");
    const now = Date.parse("2026-02-20T15:30:00.000Z");
    const { deps } = makeDeps({ handle, now });
    const status = await maybeRunScheduledBackup(deps);
    assertEq(
      "T7a: lastRunAt set to ISO of now",
      status.lastRunAt,
      new Date(now).toISOString(),
    );
    assertEq(
      "T7b: localStorage LS_LAST_RUN_KEY persisted",
      localStorageShim.getItem(LS_LAST_RUN_KEY),
      new Date(now).toISOString(),
    );
  }

  // T8: idempotent — calling twice in same session, second call skips.
  resetState();
  setScheduledBackupEnabled(true);
  {
    const handle = new MockDirHandle("vault");
    const t0 = Date.parse("2026-04-01T10:00:00.000Z");
    const { deps: d1 } = makeDeps({ handle, now: t0 });
    const r1 = await maybeRunScheduledBackup(d1);
    assertEq("T8a: first call succeeds", r1.lastRunOutcome, "success");

    // Second call 5 minutes later — still well within 24h.
    const t1 = t0 + 5 * 60 * 1000;
    const { deps: d2, counter: counter2 } = makeDeps({ handle, now: t1 });
    const r2 = await maybeRunScheduledBackup(d2);
    assertEq("T8b: second call within 24h skips", r2.lastRunOutcome, "skipped");
    assertEq("T8c: second call did NOT invoke buildBackup", counter2.count, 0);
  }
}

// ─────────────────────────────────────────────────────────────────
// Group R — Rotation
// ─────────────────────────────────────────────────────────────────

async function groupR() {
  // R1: empty backups/ deletes nothing.
  {
    const handle = new MockDirHandle("vault");
    const result = await rotateBackups(handle, 7);
    assertEq("R1: empty backups/ → no deletions", result.deleted, []);
  }

  // R2: 5 files, keepCount=7 → keeps all 5.
  {
    const handle = new MockDirHandle("vault");
    for (let i = 1; i <= 5; i += 1) {
      handle.__seedFile("backups", `reelchain-2026-01-0${i}.zip`);
    }
    const result = await rotateBackups(handle, 7);
    assertEq("R2a: under keepCount → no deletions", result.deleted, []);
    assertEq("R2b: all 5 files survive", handle.__listFiles("backups").length, 5);
  }

  // R3: 8 files → deletes the oldest 1.
  {
    const handle = new MockDirHandle("vault");
    for (let i = 1; i <= 8; i += 1) {
      handle.__seedFile("backups", `reelchain-2026-01-0${i}.zip`);
    }
    const result = await rotateBackups(handle, 7);
    assertEq("R3a: 8 files → 1 deletion", result.deleted, [
      "reelchain-2026-01-01.zip",
    ]);
    const remaining = handle.__listFiles("backups").sort();
    assertEq(
      "R3b: oldest file removed, newest 7 remain",
      remaining,
      [
        "reelchain-2026-01-02.zip",
        "reelchain-2026-01-03.zip",
        "reelchain-2026-01-04.zip",
        "reelchain-2026-01-05.zip",
        "reelchain-2026-01-06.zip",
        "reelchain-2026-01-07.zip",
        "reelchain-2026-01-08.zip",
      ],
    );
  }

  // R4: 15 files → deletes the oldest 8.
  {
    const handle = new MockDirHandle("vault");
    for (let i = 1; i <= 15; i += 1) {
      const dd = String(i).padStart(2, "0");
      handle.__seedFile("backups", `reelchain-2026-01-${dd}.zip`);
    }
    const result = await rotateBackups(handle, 7);
    assertEq("R4a: 15 files → 8 deletions", result.deleted.length, 8);
    assertEq("R4b: 7 files remain", handle.__listFiles("backups").length, 7);
    // The 8 deleted are the OLDEST (01..08).
    const deletedSorted = [...result.deleted].sort();
    assertEq(
      "R4c: the 8 oldest were the ones deleted",
      deletedSorted,
      [
        "reelchain-2026-01-01.zip",
        "reelchain-2026-01-02.zip",
        "reelchain-2026-01-03.zip",
        "reelchain-2026-01-04.zip",
        "reelchain-2026-01-05.zip",
        "reelchain-2026-01-06.zip",
        "reelchain-2026-01-07.zip",
        "reelchain-2026-01-08.zip",
      ],
    );
  }

  // R5: non-matching files survive rotation.
  {
    const handle = new MockDirHandle("vault");
    // Seed 8 matching files PLUS a user-stashed file.
    for (let i = 1; i <= 8; i += 1) {
      handle.__seedFile("backups", `reelchain-2026-01-0${i}.zip`);
    }
    handle.__seedFile("backups", "important-2025-12-31.zip");
    handle.__seedFile("backups", "notes.txt");
    const result = await rotateBackups(handle, 7);
    // Only 1 deletion from the matching set; non-matching files
    // ignored.
    assertEq("R5a: only matching files counted", result.deleted, [
      "reelchain-2026-01-01.zip",
    ]);
    const survivors = handle.__listFiles("backups");
    assertTrue(
      "R5b: user-stashed file survived rotation",
      survivors.includes("important-2025-12-31.zip"),
    );
    assertTrue(
      "R5c: unrelated txt file survived rotation",
      survivors.includes("notes.txt"),
    );
  }

  // R6: ordering is by filename, not by insertion order.
  {
    const handle = new MockDirHandle("vault");
    // Seed in REVERSE chronological order to prove the sort doesn't
    // rely on insertion.
    const names = [
      "reelchain-2026-01-08.zip",
      "reelchain-2026-01-03.zip",
      "reelchain-2026-01-07.zip",
      "reelchain-2026-01-01.zip",
      "reelchain-2026-01-05.zip",
      "reelchain-2026-01-02.zip",
      "reelchain-2026-01-04.zip",
      "reelchain-2026-01-06.zip",
    ];
    for (const n of names) handle.__seedFile("backups", n);
    const result = await rotateBackups(handle, 7);
    assertEq(
      "R6: rotation order is by filename, not insertion",
      result.deleted,
      ["reelchain-2026-01-01.zip"],
    );
  }
}

// ─────────────────────────────────────────────────────────────────
// Group F — Force-now path
// ─────────────────────────────────────────────────────────────────

async function groupF() {
  // F1: runScheduledBackupNow bypasses 24h gate.
  resetState();
  setScheduledBackupEnabled(true);
  {
    const handle = new MockDirHandle("vault");
    const t0 = Date.parse("2026-05-01T10:00:00.000Z");

    // Seed a "just ran 5 minutes ago" lastRunAt.
    const fiveMinAgo = new Date(t0 - 5 * 60 * 1000).toISOString();
    localStorageShim.setItem(LS_LAST_RUN_KEY, fiveMinAgo);

    const { deps, counter } = makeDeps({ handle, now: t0 });
    const result = await runScheduledBackupNow(deps);
    assertEq("F1a: force-now succeeds despite recent lastRunAt", result.lastRunOutcome, "success");
    assertEq("F1b: buildBackup invoked once", counter.count, 1);
    assertEq(
      "F1c: lastRunAt advanced to now",
      result.lastRunAt,
      new Date(t0).toISOString(),
    );
  }

  // F2: opt-in disabled → error (not skipped).
  resetState();
  {
    const handle = new MockDirHandle("vault");
    const { deps, counter } = makeDeps({ handle });
    const result = await runScheduledBackupNow(deps);
    assertEq("F2a: force-now errors when disabled", result.lastRunOutcome, "error");
    assertTrue(
      "F2b: error message mentions disabled",
      typeof result.lastError === "string" &&
        /disabled/i.test(result.lastError),
    );
    assertEq("F2c: buildBackup NOT invoked when disabled", counter.count, 0);
  }

  // F3: opt-in but no folder.
  resetState();
  setScheduledBackupEnabled(true);
  {
    const { deps } = makeDeps({ handle: null });
    const result = await runScheduledBackupNow(deps);
    assertEq("F3a: force-now skips when no folder", result.lastRunOutcome, "skipped");
    assertEq("F3b: lastError surfaces folder reason", result.lastError, "No vault folder connected.");
  }
}

// ─────────────────────────────────────────────────────────────────
// Group S — Status accessor + opt-in toggle
// ─────────────────────────────────────────────────────────────────

async function groupS() {
  // S1: status mirrors localStorage state.
  resetState();
  {
    const s1 = getScheduledBackupStatus();
    assertEq("S1a: enabled=false when no flag", s1.enabled, false);
    assertEq("S1b: lastRunAt=null when no key", s1.lastRunAt, null);
    assertEq("S1c: nextEligibleAt=null when no lastRunAt", s1.nextEligibleAt, null);

    setScheduledBackupEnabled(true);
    const iso = "2026-01-15T10:00:00.000Z";
    localStorageShim.setItem(LS_LAST_RUN_KEY, iso);
    const s2 = getScheduledBackupStatus();
    assertEq("S1d: enabled=true after toggle on", s2.enabled, true);
    assertEq("S1e: lastRunAt reflected from LS", s2.lastRunAt, iso);
    assertEq(
      "S1f: nextEligibleAt = lastRunAt + 24h",
      s2.nextEligibleAt,
      new Date(Date.parse(iso) + 24 * 60 * 60 * 1000).toISOString(),
    );
  }

  // S2: setScheduledBackupEnabled(true) writes "1".
  resetState();
  {
    setScheduledBackupEnabled(true);
    assertEq(
      "S2: setEnabled(true) writes '1' to LS_ENABLED_KEY",
      localStorageShim.getItem(LS_ENABLED_KEY),
      "1",
    );
  }

  // S3: setScheduledBackupEnabled(false) clears the flag.
  resetState();
  {
    setScheduledBackupEnabled(true);
    setScheduledBackupEnabled(false);
    assertEq(
      "S3: setEnabled(false) clears the flag",
      localStorageShim.getItem(LS_ENABLED_KEY),
      null,
    );
  }
}

// ─────────────────────────────────────────────────────────────────
// Run all groups
// ─────────────────────────────────────────────────────────────────

await groupT();
await groupR();
await groupF();
await groupS();

// ─────────────────────────────────────────────────────────────────
// Summary
// ─────────────────────────────────────────────────────────────────

console.log("");
console.log(
  `Group T: ${groupCounts.T} passed; ` +
    `Group R: ${groupCounts.R} passed; ` +
    `Group F: ${groupCounts.F} passed; ` +
    `Group S: ${groupCounts.S} passed.`,
);
console.log(`TOTAL: ${passes} passed, ${failures} failed.`);

if (failures > 0) {
  process.exit(1);
}

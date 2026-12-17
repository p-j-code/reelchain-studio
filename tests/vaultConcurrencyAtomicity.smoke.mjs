// tests/vaultConcurrencyAtomicity.smoke.mjs
//
// v0.38 Phase 9 — OPFS/FSA concurrency + write-atomicity smoke.
//
// Covers the three CONFIRMED concurrency findings:
//
//   Group M — M8: FSA write abort on failure. writeFileIfChanged must
//             call writable.abort() when write()/close() throws, must
//             suppress a secondary abort() failure, and must leave the
//             canonical file uncorrupted so a retry succeeds.
//   Group L — M10: cross-tab lock. maybeRunScheduledBackup must acquire
//             a lock before the FSA write and re-check the 24h gate
//             inside it, so two concurrent tabs can't both run a backup.
//   Group N — M11: sync-engine pause. restoreWithEnginePause must
//             stop() the engine before the restore and start() it in a
//             finally, so a running engine can't queue FSA writes
//             against the folder the restore is reading.
//
// All tests run in Node under tsx — no DOM, no React. Mocks mirror the
// MockFileSystemDirectoryHandle pattern from vaultBackupRestore.smoke /
// scheduledBackup.smoke and the in-process serializer the prompt
// specifies for the lock.
//
// Run:
//   npx tsx tests/vaultConcurrencyAtomicity.smoke.mjs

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

// In-memory localStorage shim — installed BEFORE importing the module
// under test, since scheduledBackup reads globalThis.localStorage at
// call time.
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
// Harness
// ─────────────────────────────────────────────────────────────────

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
const groupCounts = { M: 0, L: 0, N: 0 };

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
async function assertRejects(name, fn, matcher) {
  try {
    await fn();
    fail(`${name} (did not throw)`);
  } catch (err) {
    if (matcher && !matcher(err)) {
      fail(`${name} (threw wrong error: ${err && err.message})`);
    } else {
      pass(name);
    }
  }
}
const tick = () => new Promise((r) => setTimeout(r, 0));

// ─────────────────────────────────────────────────────────────────
// Mock FSA handles for Group M — model the WICG atomicity contract:
// a writable buffers bytes and only commits them to the file on a
// successful close(); abort() discards the buffer; the committed
// (canonical) bytes are never touched until close() resolves.
// ─────────────────────────────────────────────────────────────────

function notFound(name) {
  const e = new Error(`Entry ${name} not found`);
  e.name = "NotFoundError";
  return e;
}

function toBytes(data) {
  if (typeof data === "string") return new TextEncoder().encode(data);
  if (data instanceof Uint8Array) return new Uint8Array(data);
  throw new Error("MockFileHandle.write: unsupported data type");
}

class MockFileHandle {
  constructor(name) {
    this.kind = "file";
    this.name = name;
    this.committedBytes = null; // null until first successful close()
    // Failure injection (set by the dir's per-file config).
    this.failWrite = null;
    this.failClose = null;
    this.failAbort = null;
    this.calls = { write: 0, close: 0, abort: 0 };
  }
  async getFile() {
    const bytes = this.committedBytes ?? new Uint8Array();
    return {
      arrayBuffer: async () =>
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      size: bytes.byteLength,
    };
  }
  async createWritable() {
    const self = this;
    let buffer = new Uint8Array();
    return {
      async write(data) {
        self.calls.write += 1;
        if (self.failWrite) throw self.failWrite;
        buffer = toBytes(data);
      },
      async close() {
        self.calls.close += 1;
        if (self.failClose) throw self.failClose;
        self.committedBytes = buffer; // atomic commit point
      },
      async abort() {
        self.calls.abort += 1;
        if (self.failAbort) throw self.failAbort;
        buffer = new Uint8Array();
      },
    };
  }
}

class MockDirHandle {
  constructor(name) {
    this.kind = "directory";
    this.name = name;
    this.entries = new Map();
    this.fileConfig = new Map();
  }
  configureFile(name, cfg) {
    this.fileConfig.set(name, cfg);
  }
  async getFileHandle(name, options = {}) {
    const existing = this.entries.get(name);
    if (existing) return existing;
    if (!options.create) throw notFound(name);
    const f = new MockFileHandle(name);
    const cfg = this.fileConfig.get(name);
    if (cfg) Object.assign(f, cfg);
    this.entries.set(name, f);
    return f;
  }
}

// ─────────────────────────────────────────────────────────────────
// Load modules under test
// ─────────────────────────────────────────────────────────────────

const { writeFileIfChanged } = await import(
  join(repoRoot, "apps/web/src/lib/vault/vaultSyncEngine.ts")
);

const {
  LS_ENABLED_KEY,
  LS_LAST_RUN_KEY,
  maybeRunScheduledBackup,
  setScheduledBackupEnabled,
} = await import(join(repoRoot, "apps/web/src/lib/vault/scheduledBackup.ts"));

const { restoreWithEnginePause } = await import(
  join(repoRoot, "apps/web/src/lib/vault/restoreWithEnginePause.ts")
);

// ─────────────────────────────────────────────────────────────────
// Group M — FSA write abort on failure (M8)
// ─────────────────────────────────────────────────────────────────

console.log("\n── Group M — FSA write abort on failure (M8) ──");

const content = new TextEncoder().encode("hello-vault");

// M1: successful write — close() called, no abort.
{
  const dir = new MockDirHandle("d");
  const res = await writeFileIfChanged(dir, "a.json", content);
  const fh = dir.entries.get("a.json");
  assertEq("M1: successful write returns skipped:false", res, { skipped: false });
  assertTrue("M1b: close() was called once", fh.calls.close === 1);
  assertTrue("M1c: abort() NOT called on success", fh.calls.abort === 0);
  assertTrue(
    "M1d: canonical bytes committed",
    fh.committedBytes &&
      new TextDecoder().decode(fh.committedBytes) === "hello-vault",
  );
}

// M2: write() throws → abort() called before re-throw.
{
  const dir = new MockDirHandle("d");
  const boom = new Error("write boom");
  dir.configureFile("a.json", { failWrite: boom });
  await assertRejects(
    "M2: write() failure propagates",
    () => writeFileIfChanged(dir, "a.json", content),
    (err) => err === boom,
  );
  const fh = dir.entries.get("a.json");
  assertTrue("M2b: abort() called after write() throws", fh.calls.abort === 1);
  assertTrue("M2c: close() never reached", fh.calls.close === 0);
  assertTrue("M2d: no canonical bytes committed", fh.committedBytes === null);
}

// M3: close() throws → abort() called before re-throw.
{
  const dir = new MockDirHandle("d");
  const boom = new Error("close boom");
  dir.configureFile("a.json", { failClose: boom });
  await assertRejects(
    "M3: close() failure propagates",
    () => writeFileIfChanged(dir, "a.json", content),
    (err) => err === boom,
  );
  const fh = dir.entries.get("a.json");
  assertTrue("M3b: write() was attempted", fh.calls.write === 1);
  assertTrue("M3c: abort() called after close() throws", fh.calls.abort === 1);
}

// M4: abort() itself throws → the ORIGINAL write error still wins.
{
  const dir = new MockDirHandle("d");
  const writeErr = new Error("primary write error");
  const abortErr = new Error("secondary abort error");
  dir.configureFile("a.json", { failWrite: writeErr, failAbort: abortErr });
  await assertRejects(
    "M4: original write error thrown, abort failure suppressed",
    () => writeFileIfChanged(dir, "a.json", content),
    (err) => err === writeErr,
  );
  const fh = dir.entries.get("a.json");
  assertTrue("M4b: abort() was attempted", fh.calls.abort === 1);
}

// M5: after a failed write, a second write to the same file succeeds —
// the canonical file was never corrupted by the failed attempt.
{
  const dir = new MockDirHandle("d");
  const boom = new Error("transient write boom");
  dir.configureFile("a.json", { failWrite: boom });
  await assertRejects(
    "M5: first (failing) write rejects",
    () => writeFileIfChanged(dir, "a.json", content),
    (err) => err === boom,
  );
  const fh = dir.entries.get("a.json");
  assertTrue("M5b: canonical still empty after failed write", fh.committedBytes === null);
  // Clear the injected failure (simulate transient condition resolving).
  fh.failWrite = null;
  const res2 = await writeFileIfChanged(dir, "a.json", content);
  assertEq("M5c: retry write returns skipped:false", res2, { skipped: false });
  assertTrue(
    "M5d: canonical bytes correct after retry (not corrupted)",
    fh.committedBytes &&
      new TextDecoder().decode(fh.committedBytes) === "hello-vault",
  );
}

// ─────────────────────────────────────────────────────────────────
// Group L — Lock prevents concurrent backup (M10)
// ─────────────────────────────────────────────────────────────────

console.log("\n── Group L — Lock prevents concurrent backup (M10) ──");

// In-process serializer standing in for navigator.locks.request — each
// fn runs only after the previous one settles (success OR failure).
function makeMutex() {
  let tail = Promise.resolve();
  return (fn) => (tail = tail.then(fn, fn));
}

function fakeBlob() {
  const bytes = new Uint8Array([0xff, 0xfe, 0xfd]);
  return {
    async arrayBuffer() {
      return bytes.buffer.slice(0, bytes.byteLength);
    },
    size: bytes.byteLength,
    type: "application/zip",
  };
}

// Mock granted folder handle that records the zip write + rotation.
function makeBackupHandle() {
  const writes = [];
  const backups = new MockBackupDir(writes);
  return {
    handle: {
      async queryPermission() {
        return "granted";
      },
      async getDirectoryHandle(name, opts = {}) {
        if (name === "backups") return backups;
        if (opts.create) return new MockBackupDir([]);
        throw notFound(name);
      },
    },
    writes,
  };
}
class MockBackupDir {
  constructor(writes) {
    this.kind = "directory";
    this.name = "backups";
    this.entries = new Map();
    this.writes = writes;
  }
  async getFileHandle(name, opts = {}) {
    let f = this.entries.get(name);
    if (f) return f;
    if (!opts.create) throw notFound(name);
    const writes = this.writes;
    f = {
      kind: "file",
      name,
      async createWritable() {
        return {
          async write() {
            writes.push(name);
          },
          async close() {},
        };
      },
    };
    this.entries.set(name, f);
    return f;
  }
  async removeEntry() {}
  async *values() {
    for (const e of this.entries.values()) yield e;
  }
}

function resetLs() {
  localStorageShim.clear();
}

// L1: single call, all gates pass → buildBackup called once, lock once.
{
  resetLs();
  setScheduledBackupEnabled(true);
  const { handle } = makeBackupHandle();
  const now = Date.parse("2026-05-24T09:00:00.000Z");
  let buildCount = 0;
  let lockCount = 0;
  const mutex = makeMutex();
  const status = await maybeRunScheduledBackup({
    loadHandle: async () => handle,
    buildBackup: async () => {
      buildCount += 1;
      return fakeBlob();
    },
    now: () => now,
    acquireLock: (fn) => {
      lockCount += 1;
      return mutex(fn);
    },
  });
  assertEq("L1: single call succeeds", status.lastRunOutcome, "success");
  assertEq("L1b: buildBackup called once", buildCount, 1);
  assertEq("L3: acquireLock called exactly once per call", lockCount, 1);
}

// L2: two concurrent calls — first acquires, second re-checks inside the
// lock and skips because the first stamped lastRunAt.
{
  resetLs();
  setScheduledBackupEnabled(true);
  const { handle } = makeBackupHandle();
  const now = Date.parse("2026-05-24T09:00:00.000Z");
  let buildCount = 0;
  const mutex = makeMutex();
  const deps = {
    loadHandle: async () => handle,
    buildBackup: async () => {
      buildCount += 1;
      return fakeBlob();
    },
    now: () => now,
    acquireLock: mutex,
  };
  // Kick both off WITHOUT awaiting between — both pass the pre-check
  // (lastRun null) and queue behind the same mutex.
  const p1 = maybeRunScheduledBackup(deps);
  const p2 = maybeRunScheduledBackup(deps);
  const [s1, s2] = await Promise.all([p1, p2]);
  const outcomes = [s1.lastRunOutcome, s2.lastRunOutcome].sort();
  assertEq("L2: one success + one skipped", outcomes, ["skipped", "success"]);
  assertEq("L2b: buildBackup ran exactly once (no double-run)", buildCount, 1);
}

// L4: lock releases after success — a follow-up acquisition still runs.
{
  resetLs();
  setScheduledBackupEnabled(true);
  const { handle } = makeBackupHandle();
  const now = Date.parse("2026-05-24T09:00:00.000Z");
  const mutex = makeMutex();
  const deps = {
    loadHandle: async () => handle,
    buildBackup: async () => fakeBlob(),
    now: () => now,
    acquireLock: mutex,
  };
  await maybeRunScheduledBackup(deps);
  let ran = false;
  await mutex(async () => {
    ran = true;
  });
  assertTrue("L4: lock released after success (follow-up acquired)", ran);
}

// L5: lock releases after a backup FAILURE — the mutex is not wedged,
// and a later run can still proceed.
{
  resetLs();
  setScheduledBackupEnabled(true);
  const { handle } = makeBackupHandle();
  const now = Date.parse("2026-05-24T09:00:00.000Z");
  const mutex = makeMutex();
  let build = 0;
  const deps = {
    loadHandle: async () => handle,
    buildBackup: async () => {
      build += 1;
      if (build === 1) throw new Error("disk full");
      return fakeBlob();
    },
    now: () => now,
    acquireLock: mutex,
  };
  const s1 = await maybeRunScheduledBackup(deps);
  assertEq("L5: first run reports error (buildBackup threw)", s1.lastRunOutcome, "error");
  // lastRunAt was NOT stamped on error, so a second run passes the gate.
  const s2 = await maybeRunScheduledBackup(deps);
  assertEq("L5b: lock released after failure; second run succeeds", s2.lastRunOutcome, "success");
}

// ─────────────────────────────────────────────────────────────────
// Group N — Sync engine paused during restore (M11)
// ─────────────────────────────────────────────────────────────────

console.log("\n── Group N — Sync engine paused during restore (M11) ──");

function makeFakeEngine() {
  const order = [];
  return {
    order,
    subscriberActive: true,
    stopped: false,
    async stop() {
      order.push("stop");
      this.stopped = true;
      this.subscriberActive = false; // mirrors pieceUnsub/aiUnsub teardown
    },
    start() {
      order.push("start");
      this.stopped = false;
      this.subscriberActive = true;
    },
  };
}

// N1: engine.stop() is called BEFORE the restore body runs.
{
  const engine = makeFakeEngine();
  const result = await restoreWithEnginePause(engine, async () => {
    engine.order.push("restore");
    return { ok: true };
  });
  assertEq("N1: result returned from restore", result, { ok: true });
  assertEq("N1b: stop precedes restore", engine.order.slice(0, 2), ["stop", "restore"]);
}

// N2: during the restore, the engine is stopped — so a store mutation
// would NOT reach a live subscriber (no queued FSA write).
{
  const engine = makeFakeEngine();
  let subscriberSawMutationWhilePaused = false;
  await restoreWithEnginePause(engine, async () => {
    // Simulate upsertPiece → setState → would-trigger-subscriber.
    if (engine.subscriberActive) subscriberSawMutationWhilePaused = true;
    return null;
  });
  assertTrue(
    "N2: store mutation during restore did not reach a live subscriber",
    subscriberSawMutationWhilePaused === false,
  );
}

// N3: engine.start() runs in the finally even when the restore throws,
// and the restore error still propagates.
{
  const engine = makeFakeEngine();
  const boom = new Error("restore failed");
  await assertRejects(
    "N3: restore error propagates",
    () => restoreWithEnginePause(engine, async () => { throw boom; }),
    (err) => err === boom,
  );
  await tick(); // start() is fire-and-forget on a microtask
  assertTrue("N3b: start() called in finally after throw", engine.order.includes("start"));
  assertEq("N3c: stop ran before the throw", engine.order[0], "stop");
}

// N4: null engine → restore runs as-is, no stop/start, no crash.
{
  const result = await restoreWithEnginePause(null, async () => "done");
  assertEq("N4: null engine restore returns result", result, "done");
}

// ─────────────────────────────────────────────────────────────────
// Summary
// ─────────────────────────────────────────────────────────────────

console.log(
  `\nGroup M: ${groupCounts.M} passed; Group L: ${groupCounts.L} passed; Group N: ${groupCounts.N} passed.`,
);
console.log(`TOTAL: ${passes} passed, ${failures} failed.`);
// Reference the LS key exports so an accidental rename trips here too.
void LS_ENABLED_KEY;
void LS_LAST_RUN_KEY;
if (failures > 0) process.exit(1);

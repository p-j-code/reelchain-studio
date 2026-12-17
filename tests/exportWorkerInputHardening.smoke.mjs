// tests/exportWorkerInputHardening.smoke.mjs
//
// Phase 5 smoke — Export-worker network-input hardening.
//
// What this covers (all pure validators, no Fastify server spin-up):
//
//   Group A — jobId validation (M4). assertJobIdSafe rejects any id that
//             could escape workRoot as a path component.
//   Group B — masterVideoUrl allowlist (M3). assertMasterVideoUrlSafe
//             rejects SSRF / file: / arbitrary-host URLs; accepts null,
//             local-path-inside-workRoot, and allowlisted origins.
//   Group S — secret validation (D2). isWorkerSecretValid fail-safes when
//             the config secret is empty (unconfigured).
//
// Limitations (noted in the completion report):
//   - The onRequest auth hook, the 401 responses, and the /stage route
//     400 are NOT exercised here — they require a running Fastify
//     instance. The pure validators they delegate to ARE tested.
//   - The %2e%2e / %2f Fastify-decoding behavior is investigated
//     separately (see report); the regex rejects both the decoded form
//     (`..`, `/`) and the literal percent form (`%2e%2e`).
//
// Run:
//   npx tsx tests/exportWorkerInputHardening.smoke.mjs

import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";

import {
  assertJobIdSafe,
  assertMasterVideoUrlSafe,
  isWorkerSecretValid,
} from "../apps/export-worker/src/validation.ts";

// ─────────────────────────────────────────────────────────────────────────────
// Harness
// ─────────────────────────────────────────────────────────────────────────────

let passCount = 0;
let failCount = 0;

function pass(name) {
  passCount++;
  console.log(`PASS: ${name}`);
}

function fail(name, err) {
  failCount++;
  console.error(`FAIL: ${name}: ${err?.message ?? String(err)}`);
}

function assertThrows(name, fn) {
  try {
    fn();
    fail(name, new Error("expected throw, but no error was raised"));
  } catch {
    pass(name);
  }
}

function assertNoThrow(name, fn) {
  try {
    fn();
    pass(name);
  } catch (err) {
    fail(name, err);
  }
}

function assertEq(name, actual, expected) {
  if (actual === expected) {
    pass(name);
  } else {
    fail(name, new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`));
  }
}

// A throwaway workRoot for the local-path checks. It does not need to
// exist on disk — the validator only resolves + compares strings.
const workRoot = path.join(tmpdir(), `smoke-harden-${randomBytes(4).toString("hex")}`);

// ─────────────────────────────────────────────────────────────────────────────
// Group A — jobId validation (M4)
// ─────────────────────────────────────────────────────────────────────────────

console.log("\n── Group A: jobId validation (M4) ──────────────────────────────");

assertNoThrow("A1: BullMQ numeric id '1' accepted", () => assertJobIdSafe("1"));
assertNoThrow("A2: alphanumeric 'abc123' accepted", () => assertJobIdSafe("abc123"));
assertNoThrow("A3: hyphen/underscore 'job_1-2' accepted", () => assertJobIdSafe("job_1-2"));
assertThrows("A4: '..' rejected", () => assertJobIdSafe(".."));
assertThrows("A5: '../etc/passwd' rejected", () => assertJobIdSafe("../etc/passwd"));
assertThrows("A6: percent-encoded '%2e%2e' rejected (contains '%')", () => assertJobIdSafe("%2e%2e"));
assertThrows("A7: empty string rejected", () => assertJobIdSafe(""));

// ─────────────────────────────────────────────────────────────────────────────
// Group B — masterVideoUrl allowlist (M3)
// ─────────────────────────────────────────────────────────────────────────────

console.log("\n── Group B: masterVideoUrl allowlist (M3) ──────────────────────");

assertNoThrow("B1: null accepted", () => assertMasterVideoUrlSafe(null, workRoot, []));
assertNoThrow("B2: undefined accepted", () => assertMasterVideoUrlSafe(undefined, workRoot, []));
assertNoThrow("B3: local path inside workRoot accepted", () =>
  assertMasterVideoUrlSafe(path.join(workRoot, "upload-123/master.mp4"), workRoot, []),
);
assertThrows("B4: local path outside workRoot rejected", () =>
  assertMasterVideoUrlSafe("/tmp/other/master.mp4", workRoot, []),
);
assertThrows("B5: cloud metadata IP rejected", () =>
  assertMasterVideoUrlSafe("http://169.254.169.254/latest/meta-data/", workRoot, []),
);
assertThrows("B6: file:// rejected", () =>
  assertMasterVideoUrlSafe("file:///etc/passwd", workRoot, []),
);
assertThrows("B7: arbitrary https rejected by default", () =>
  assertMasterVideoUrlSafe("https://evil.example.com/video.mp4", workRoot, []),
);
assertNoThrow("B8: allowlisted origin accepted", () =>
  assertMasterVideoUrlSafe("https://assets.example.com/video.mp4", workRoot, [
    "https://assets.example.com",
  ]),
);
assertThrows("B9: non-matching origin rejected despite other allowlist entries", () =>
  assertMasterVideoUrlSafe("https://other.example.com/video.mp4", workRoot, [
    "https://assets.example.com",
  ]),
);

// ─────────────────────────────────────────────────────────────────────────────
// Group S — secret validation (D2)
// ─────────────────────────────────────────────────────────────────────────────

console.log("\n── Group S: secret validation (D2) ─────────────────────────────");

assertEq("S1: correct secret accepted", isWorkerSecretValid("abc123", "abc123"), true);
assertEq("S2: wrong secret rejected", isWorkerSecretValid("wrong", "abc123"), false);
assertEq("S3: missing provided secret rejected", isWorkerSecretValid(undefined, "abc123"), false);
assertEq("S4: empty config secret always fails", isWorkerSecretValid("anything", ""), false);
assertEq("S5: both empty fails (fail-safe deny)", isWorkerSecretValid("", ""), false);

// ─────────────────────────────────────────────────────────────────────────────
// Summary
// ─────────────────────────────────────────────────────────────────────────────

console.log(`\n${passCount} passed, ${failCount} failed`);
process.exit(failCount > 0 ? 1 : 0);

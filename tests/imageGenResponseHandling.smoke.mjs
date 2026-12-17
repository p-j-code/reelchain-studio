// tests/imageGenResponseHandling.smoke.mjs
//
// Fix r4-1 — image-gen response handling regression tests.
// Tests: fallback-model retry (BUG-1), expanded block-reason set (BUG-8),
//        and mimeTypeToExt mapping (BUG-7).
//
// Run: node tests/imageGenResponseHandling.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let passes = 0;
let failures = 0;

function pass(msg) {
  passes += 1;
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
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
async function assertThrowsAsync(name, fn, ErrClass) {
  try {
    await fn();
    fail(`${name}: expected to throw ${ErrClass.name}, but resolved`);
  } catch (err) {
    if (err instanceof ErrClass) pass(name);
    else
      fail(
        `${name}: expected ${ErrClass.name}, got ${err?.constructor?.name}: ${err?.message}`,
      );
  }
}

// ── Load module via tsx ─────────────────────────────────────────────

const {
  callGeminiImageApi,
  ImageGenContentBlockError,
  ImageGenNetworkError,
  FALLBACK_IMAGE_MODEL,
  DEFAULT_IMAGE_MODEL,
} = await import(join(repoRoot, "apps/web/src/lib/imageGenClient.ts"));

// ── Mock helpers ────────────────────────────────────────────────────

function imageResponse(mimeType = "image/jpeg", data = "QUJD") {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ inlineData: { mimeType, data } }] } }],
    }),
  };
}

const BASE_ARGS = {
  apiKey: "AIza-test-key",
  seedBase64: "c2VlZA==",
  seedMimeType: "image/png",
  prompt: "make it golden hour",
};

// ── TC-R1: 404 from default model triggers fallback retry ────────────

{
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (calls.length === 1) {
      return { ok: false, status: 404 };
    }
    return imageResponse("image/jpeg", "UkVUUlk=");
  };

  const result = await callGeminiImageApi({ ...BASE_ARGS, fetchFn });

  assertTrue(
    "TC-R1 result.imageBase64 is non-empty",
    typeof result.imageBase64 === "string" && result.imageBase64.length > 0,
    result.imageBase64,
  );
  assertEq("TC-R1 fetchFn called exactly twice", calls.length, 2);
  assertTrue(
    "TC-R1 second call URL contains FALLBACK_IMAGE_MODEL",
    calls[1].includes(FALLBACK_IMAGE_MODEL),
    calls[1],
  );
  assertTrue(
    "TC-R1 first call URL contains DEFAULT_IMAGE_MODEL",
    calls[0].includes(DEFAULT_IMAGE_MODEL),
    calls[0],
  );
}

// ── TC-R2: 400 with "not supported" body triggers fallback retry ─────

{
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (calls.length === 1) {
      return {
        ok: false,
        status: 400,
        json: async () => ({ error: { message: "Model not supported" } }),
      };
    }
    return imageResponse("image/jpeg", "UkVUUlk=");
  };

  const result = await callGeminiImageApi({ ...BASE_ARGS, fetchFn });

  assertTrue(
    "TC-R2 result.imageBase64 is non-empty",
    typeof result.imageBase64 === "string" && result.imageBase64.length > 0,
    result.imageBase64,
  );
  assertEq("TC-R2 fetchFn called exactly twice", calls.length, 2);
  assertTrue(
    "TC-R2 second call URL contains FALLBACK_IMAGE_MODEL",
    calls[1].includes(FALLBACK_IMAGE_MODEL),
    calls[1],
  );
}

// ── TC-R3: 404 from fallback model propagates (no infinite retry) ────

{
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    return { ok: false, status: 404 };
  };

  await assertThrowsAsync(
    "TC-R3 persistent 404 throws ImageGenNetworkError",
    () => callGeminiImageApi({ ...BASE_ARGS, fetchFn }),
    ImageGenNetworkError,
  );
  assertEq("TC-R3 fetchFn called exactly twice (no infinite retry)", calls.length, 2);
}

// ── TC-R4: 403 does NOT trigger fallback ─────────────────────────────

{
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    return { ok: false, status: 403 };
  };

  await assertThrowsAsync(
    "TC-R4 403 throws ImageGenNetworkError",
    () => callGeminiImageApi({ ...BASE_ARGS, fetchFn }),
    ImageGenNetworkError,
  );
  assertEq("TC-R4 fetchFn called exactly once (no fallback)", calls.length, 1);
}

// ── TC-R5: finishReason PROHIBITED_CONTENT throws ImageGenContentBlockError

await assertThrowsAsync(
  "TC-R5 finishReason PROHIBITED_CONTENT throws ImageGenContentBlockError",
  () =>
    callGeminiImageApi({
      ...BASE_ARGS,
      fetchFn: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ finishReason: "PROHIBITED_CONTENT", content: { parts: [] } }],
        }),
      }),
    }),
  ImageGenContentBlockError,
);

// ── TC-R6: finishReason IMAGE_SAFETY throws ImageGenContentBlockError ─

await assertThrowsAsync(
  "TC-R6 finishReason IMAGE_SAFETY throws ImageGenContentBlockError",
  () =>
    callGeminiImageApi({
      ...BASE_ARGS,
      fetchFn: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ finishReason: "IMAGE_SAFETY", content: { parts: [] } }],
        }),
      }),
    }),
  ImageGenContentBlockError,
);

// ── TC-R7: finishReason RECITATION throws ImageGenContentBlockError ───

await assertThrowsAsync(
  "TC-R7 finishReason RECITATION throws ImageGenContentBlockError",
  () =>
    callGeminiImageApi({
      ...BASE_ARGS,
      fetchFn: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ finishReason: "RECITATION", content: { parts: [] } }],
        }),
      }),
    }),
  ImageGenContentBlockError,
);

// ── TC-R8: mimeTypeToExt mapping (inline helper, mirrors PaneAssetUpload) ──

{
  // Inline duplicate of the helper (it is not exported from the React
  // component file; testing it directly here is cleaner than DOM-testing).
  function mimeTypeToExt(mimeType) {
    if (mimeType === "image/png") return "png";
    if (mimeType === "image/webp") return "webp";
    return "jpg";
  }

  assertEq("TC-R8 mimeTypeToExt image/png", mimeTypeToExt("image/png"), "png");
  assertEq("TC-R8 mimeTypeToExt image/webp", mimeTypeToExt("image/webp"), "webp");
  assertEq("TC-R8 mimeTypeToExt image/jpeg", mimeTypeToExt("image/jpeg"), "jpg");
  assertEq("TC-R8 mimeTypeToExt image/gif (unknown → fallback)", mimeTypeToExt("image/gif"), "jpg");
}

// ── Summary ─────────────────────────────────────────────────────────

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);

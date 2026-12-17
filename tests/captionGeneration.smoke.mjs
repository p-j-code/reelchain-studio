// tests/captionGeneration.smoke.mjs
//
// v0.35.0 — Caption + Hashtag Generator smoke.
//
// What this smoke proves:
//   Group A — buildCaptionPrompt prompt assembly (4 cases)
//   Group B — generateCaption pipeline with mocked AI (5 cases)
//   Group C — ingestPastedCaption manual paste path (2 cases)
//   Group D — formatClipboardPayload (1 case)
//
// Total: 12 cases. All run in milliseconds; the AI is mocked via
// __setPromptRunnerForTesting (same seam pattern Track A's A4 uses).
//
// Convention note: .smoke.mjs to match the 100+ existing tests under
// tests/. No new fixtures — the piece used here is built inline.
//
// Run: tsx tests/captionGeneration.smoke.mjs

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");

let failures = 0;
let passes = 0;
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
function assertEqual(name, actual, expected) {
  const ok = actual === expected;
  if (ok) pass(name);
  else fail(`${name} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
}

// ── Load runtime modules ─────────────────────────────────────────
//
// Direct path imports under tsx. handler.ts pulls in ai.ts at module
// load time; ai.ts imports from @reelchain/shared (secureStore handles
// missing `window` via "server::" fallback, so Node-side import works).
// The smoke never causes a real network call because every test
// installs a mock runner via __setPromptRunnerForTesting.

const {
  buildCaptionPrompt,
  truncateAtWordBoundary,
} = await import(
  join(repoRoot, "apps/web/src/lib/captionGeneration/buildPrompt.ts")
);

const {
  generateCaption,
  ingestPastedCaption,
  formatClipboardPayload,
  normalizeHashtag,
  __setPromptRunnerForTesting,
} = await import(
  join(repoRoot, "apps/web/src/lib/captionGeneration/handler.ts")
);

// ── Helpers ──────────────────────────────────────────────────────

/** Build a minimal ContentPiece-shaped object for prompt + handler
 *  tests. Only the fields buildPrompt actually reads are populated;
 *  everything else is omitted (TypeScript wouldn't allow this in the
 *  app, but the smoke runs as plain JS and the prompt builder uses
 *  optional chaining throughout, so the partial is sufficient). */
function piece(overrides = {}) {
  const base = {
    id: "test_piece",
    createdAt: "2026-05-18T00:00:00Z",
    updatedAt: "2026-05-18T00:00:00Z",
    pipelineStage: "assemble",
    research: { topic: "Gold prices in Mumbai 2026" },
    ideation: { angles: [], selectedAngleId: null },
    brief: {
      primaryPlatform: "instagram",
      audienceNote: "",
      toneNote: "",
      targetDurationSec: 30,
      pillarId: "gold_gyan",
    },
    hook: {},
    script: {},
    storyboard: { scenes: [] },
    label: "Mumbai Gold Reel",
    masterFootage: {
      fileRef: "test/master",
      fileMeta: { name: "master.mp4", type: "video/mp4", sizeBytes: 0, width: 1080, height: 1920, durationMs: 30000 },
      transcript: {
        createdAt: "2026-05-18T00:00:00Z",
        source: "groq_whisper",
        sourceFileRef: "test/master",
        segments: [
          { startMs: 0, endMs: 2000, text: "Aaj baat karte hain gold ke prices ki." },
          { startMs: 2000, endMs: 5000, text: "Mumbai mein 24-karat gold ka rate kya hai?" },
        ],
      },
    },
  };
  // Shallow-merge overrides into base (sufficient for these tests).
  const out = { ...base, ...overrides };
  if (overrides.brief) out.brief = { ...base.brief, ...overrides.brief };
  if (overrides.masterFootage) {
    out.masterFootage = { ...base.masterFootage, ...overrides.masterFootage };
  }
  return out;
}

/** Create a mock runner that returns the given text once, then throws
 *  if called again (defensive — tests should only trigger one AI
 *  call). The throw helps surface accidental double-calls. */
function mockRunnerReturning(text) {
  let called = false;
  return async (_prompt) => {
    if (called) throw new Error("mock runner called twice");
    called = true;
    return { text, providerUsed: "groq" };
  };
}

// =================================================================
// Group A — buildCaptionPrompt
// =================================================================

// Test 1: audienceNote interpolation
{
  const p = piece({ brief: { audienceNote: "Mumbai bullion traders" } });
  const prompt = buildCaptionPrompt({ piece: p });
  assertTrue(
    "A1 buildCaptionPrompt interpolates audienceNote when present",
    prompt.includes("AUDIENCE: Mumbai bullion traders"),
  );
}

// Test 2: defaults when brief is empty
{
  const p = piece({
    brief: { audienceNote: "", toneNote: "", primaryPlatform: "instagram" },
  });
  const prompt = buildCaptionPrompt({ piece: p });
  assertTrue(
    "A2 buildCaptionPrompt falls back to default audience when brief is empty",
    prompt.includes("AUDIENCE: general viewers"),
  );
  assertTrue(
    "A2b buildCaptionPrompt falls back to default tone when brief is empty",
    prompt.includes("Hinglish, trust-first, educational"),
  );
}

// Test 3: includes transcript text
{
  const p = piece();
  const prompt = buildCaptionPrompt({ piece: p });
  assertTrue(
    "A3 buildCaptionPrompt includes transcript text",
    prompt.includes("Aaj baat karte hain gold ke prices ki.") &&
      prompt.includes("Mumbai mein 24-karat gold ka rate kya hai?"),
  );
}

// Test 4: transcript truncates at ~1500 chars
{
  // Build one giant segment > 1500 chars.
  const longText = "word ".repeat(400).trim(); // 2000 chars: 400 × "word " = "word " 400 times = 2000 chars including the last space; .trim() drops it → 1999
  const p = piece({
    masterFootage: {
      fileRef: "test/master",
      fileMeta: { name: "x", type: "video/mp4", sizeBytes: 0, width: 1080, height: 1920, durationMs: 30000 },
      transcript: {
        createdAt: "2026-05-18T00:00:00Z",
        source: "manual_paste",
        sourceFileRef: "test/master",
        segments: [{ startMs: 0, endMs: 60000, text: longText }],
      },
    },
  });
  const prompt = buildCaptionPrompt({ piece: p });
  // The truncated transcript section sits between "WHAT THE SPEAKER SAYS"
  // and "TITLE". Extract that slice and verify length <= 1500.
  const startMarker = "WHAT THE SPEAKER SAYS IN THE VIDEO (full transcript):\n";
  const endMarker = "\n\nTITLE";
  const startIdx = prompt.indexOf(startMarker) + startMarker.length;
  const endIdx = prompt.indexOf(endMarker, startIdx);
  const transcriptSlice = prompt.slice(startIdx, endIdx);
  assertTrue(
    "A4 buildCaptionPrompt truncates transcript at ~1500 chars",
    transcriptSlice.length > 0 && transcriptSlice.length <= 1500,
    `transcript slice length = ${transcriptSlice.length}`,
  );
}

// =================================================================
// Group B — generateCaption with mocked AI
// =================================================================

// Test 5: valid JSON → success
{
  const aiResponse = JSON.stringify({
    caption: "Aaj samjhaate hain gold ka asli rate kaise check karein. Aapne kabhi try kiya?",
    hashtags: ["gold", "mumbaijewellers", "jewelry", "reels", "goldprice"],
  });
  __setPromptRunnerForTesting(mockRunnerReturning(aiResponse));
  const outcome = await generateCaption({ piece: piece() });
  __setPromptRunnerForTesting(null);

  assertEqual("B5 generateCaption valid JSON → kind = success", outcome.kind, "success");
  if (outcome.kind === "success") {
    assertTrue(
      "B5b generateCaption preserves caption text",
      outcome.caption.startsWith("Aaj samjhaate hain"),
    );
    assertEqual("B5c generateCaption hashtag count", outcome.hashtags.length, 5);
  }
}

// Test 6: plain-text refusal → parse_error
{
  __setPromptRunnerForTesting(mockRunnerReturning("I can't help with that request."));
  const outcome = await generateCaption({ piece: piece() });
  __setPromptRunnerForTesting(null);

  assertEqual("B6 generateCaption plain-text refusal → kind = parse_error", outcome.kind, "parse_error");
}

// Test 6b: JSON refusal {"error": "..."} → parse_error (different
// failure mode: parses fine but lacks the required shape)
{
  __setPromptRunnerForTesting(
    mockRunnerReturning(JSON.stringify({ error: "I can't help with that" })),
  );
  const outcome = await generateCaption({ piece: piece() });
  __setPromptRunnerForTesting(null);

  assertEqual(
    "B6b generateCaption JSON refusal (no caption field) → kind = parse_error",
    outcome.kind,
    "parse_error",
  );
}

// Test 7: 35 hashtags clamped to 5 (Instagram's hard cap; Dec 2025
// policy update). Was clamped to 30 in v0.35.0 before the cap was
// confirmed; current behaviour matches the platform.
{
  const tags = Array.from({ length: 35 }, (_, i) => `tag${i}`);
  __setPromptRunnerForTesting(
    mockRunnerReturning(
      JSON.stringify({ caption: "Test caption goes here.", hashtags: tags }),
    ),
  );
  const outcome = await generateCaption({ piece: piece() });
  __setPromptRunnerForTesting(null);

  assertEqual("B7 generateCaption clamps hashtag count to 5", outcome.kind, "success");
  if (outcome.kind === "success") {
    assertEqual("B7b generateCaption hashtag count is exactly 5", outcome.hashtags.length, 5);
  }
}

// Test 8: invalid hashtag chars filtered out
{
  __setPromptRunnerForTesting(
    mockRunnerReturning(
      JSON.stringify({
        caption: "Test caption goes here.",
        hashtags: [
          "validtag",      // keep
          "mumbai-gold",    // drop (hyphen)
          "gold price",     // drop (space)
          "VALID2",         // keep (after lowercase → "valid2")
          "tag!",           // drop (punct)
          "सोना",           // drop (Devanagari)
        ],
      }),
    ),
  );
  const outcome = await generateCaption({ piece: piece() });
  __setPromptRunnerForTesting(null);

  assertEqual("B8 generateCaption filters invalid hashtags", outcome.kind, "success");
  if (outcome.kind === "success") {
    assertEqual("B8b generateCaption keeps only valid hashtags", outcome.hashtags.length, 2);
    assertTrue(
      "B8c generateCaption hashtag content is exactly the valid ones",
      outcome.hashtags.includes("validtag") && outcome.hashtags.includes("valid2"),
    );
  }
}

// Test 9: duplicate hashtags deduped
{
  __setPromptRunnerForTesting(
    mockRunnerReturning(
      JSON.stringify({
        caption: "Test caption goes here.",
        hashtags: ["gold", "jewelry", "gold", "GOLD", "reels", "jewelry"],
      }),
    ),
  );
  const outcome = await generateCaption({ piece: piece() });
  __setPromptRunnerForTesting(null);

  assertEqual("B9 generateCaption dedupes hashtags", outcome.kind, "success");
  if (outcome.kind === "success") {
    // Unique after lowercase: gold, jewelry, reels = 3
    assertEqual("B9b generateCaption dedup count", outcome.hashtags.length, 3);
  }
}

// =================================================================
// Group C — ingestPastedCaption
// =================================================================

// Test 10: valid JSON → success
{
  const outcome = ingestPastedCaption({
    jsonText: JSON.stringify({
      caption: "Pasted caption from external tool.",
      hashtags: ["gold", "test"],
    }),
  });
  assertEqual("C10 ingestPastedCaption valid JSON → success", outcome.kind, "success");
  if (outcome.kind === "success") {
    assertEqual("C10b ingestPastedCaption caption preserved", outcome.caption, "Pasted caption from external tool.");
    assertEqual("C10c ingestPastedCaption hashtag count", outcome.hashtags.length, 2);
  }
}

// Test 11: empty string → parse_error (no crash)
{
  const outcome = ingestPastedCaption({ jsonText: "" });
  assertEqual("C11 ingestPastedCaption empty string → parse_error", outcome.kind, "parse_error");
}

// Bonus test 11b: malformed (non-JSON) text → parse_error (no crash)
{
  const outcome = ingestPastedCaption({ jsonText: "this is not JSON at all" });
  assertEqual(
    "C11b ingestPastedCaption malformed text → parse_error",
    outcome.kind,
    "parse_error",
  );
}

// Bonus test 11c: JSON-with-code-fences (common ChatGPT/Claude output)
// should still parse via stripCodeFences
{
  const fenced = "```json\n" + JSON.stringify({ caption: "Fenced caption.", hashtags: ["fenced"] }) + "\n```";
  const outcome = ingestPastedCaption({ jsonText: fenced });
  assertEqual("C11c ingestPastedCaption strips code fences", outcome.kind, "success");
}

// =================================================================
// Group D — formatClipboardPayload
// =================================================================

// Test 12: clipboard payload format
{
  const payload = formatClipboardPayload(
    "Hello world.",
    ["gold", "jewelry", "reels"],
  );
  assertEqual(
    "D12 formatClipboardPayload format = caption\\n\\nhashtagsString",
    payload,
    "Hello world.\n\n#gold #jewelry #reels",
  );
}

// Bonus test 12b: empty hashtags → just caption
{
  const payload = formatClipboardPayload("Solo caption.", []);
  assertEqual("D12b formatClipboardPayload empty hashtags → just caption", payload, "Solo caption.");
}

// Bonus test 12c: empty caption → just hashtags
{
  const payload = formatClipboardPayload("", ["tag"]);
  assertEqual("D12c formatClipboardPayload empty caption → just hashtags", payload, "#tag");
}

// =================================================================
// Bonus — normalizeHashtag (used by the "+ add hashtag" input)
// =================================================================

{
  assertEqual("E1 normalizeHashtag strips leading #", normalizeHashtag("#gold"), "gold");
  assertEqual("E2 normalizeHashtag lowercases", normalizeHashtag("Gold"), "gold");
  assertEqual("E3 normalizeHashtag rejects hyphen", normalizeHashtag("mumbai-gold"), null);
  assertEqual("E4 normalizeHashtag rejects whitespace inside", normalizeHashtag("gold price"), null);
  assertEqual("E5 normalizeHashtag rejects empty", normalizeHashtag(""), null);
}

// =================================================================
// Bonus — truncateAtWordBoundary
// =================================================================

{
  const r = truncateAtWordBoundary("hello world foo bar baz", 11);
  assertEqual("F1 truncateAtWordBoundary cuts at word boundary", r, "hello world");
}

// =================================================================
// Group G — stage 1 composition feed-in (v0.35.1)
// =================================================================
//
// The prompt should pull in research topic, selected ideation angle,
// hook text, and pillar info — not just the brief + transcript. Each
// of these is optional; the prompt should render cleanly with any
// subset present and skip the STRATEGIC CONTEXT block entirely when
// all four are absent.

// G1: empty stage 1 → no STRATEGIC CONTEXT block at all
{
  const p = piece({
    research: { topic: "" },
    ideation: { angles: [], selectedAngleId: null },
    hook: { text: "", templateId: "", score: 0, scoreReady: false },
    brief: { audienceNote: "", toneNote: "", primaryPlatform: "instagram", pillarId: "" },
    label: "",
  });
  const prompt = buildCaptionPrompt({ piece: p });
  assertTrue(
    "G1 empty stage 1 omits STRATEGIC CONTEXT block",
    !prompt.includes("STRATEGIC CONTEXT"),
  );
}

// G2: research topic flows through
{
  const p = piece({ research: { topic: "BIS hallmark verification" } });
  const prompt = buildCaptionPrompt({ piece: p });
  assertTrue(
    "G2 buildCaptionPrompt surfaces research.topic in STRATEGIC CONTEXT",
    prompt.includes("STRATEGIC CONTEXT") &&
      prompt.includes("Topic: BIS hallmark verification"),
  );
}

// G3: selected ideation angle flows through
{
  const p = piece({
    ideation: {
      angles: [
        {
          id: "a1",
          title: "Three hallmark fakes most jewelers won't tell you about",
          angle: "Walk viewers through the three most common BIS-stamp counterfeits using macro shots.",
          pillarId: "gold-detective",
        },
        { id: "a2", title: "Other angle", angle: "Other pitch", pillarId: "wedding-guide" },
      ],
      selectedAngleId: "a1",
    },
  });
  const prompt = buildCaptionPrompt({ piece: p });
  assertTrue(
    "G3 buildCaptionPrompt surfaces selected angle title",
    prompt.includes("Three hallmark fakes most jewelers won't tell you about"),
  );
  assertTrue(
    "G3b buildCaptionPrompt surfaces selected angle pitch",
    prompt.includes("Walk viewers through the three most common BIS-stamp counterfeits"),
  );
  assertTrue(
    "G3c buildCaptionPrompt does NOT include unselected angle",
    !prompt.includes("Other angle"),
  );
}

// G4: hook text flows through verbatim (with surrounding quotes)
{
  const p = piece({
    hook: {
      text: "99% logo ko ye nahi pata ki BIS hallmark mein 4 cheezein hoti hain",
      templateId: "curiosity_99_percent",
      score: 85,
      scoreReady: true,
    },
  });
  const prompt = buildCaptionPrompt({ piece: p });
  assertTrue(
    "G4 buildCaptionPrompt surfaces hook.text in STRATEGIC CONTEXT",
    prompt.includes('Hook the video opens with: "99% logo ko ye nahi pata'),
  );
}

// G5: pillar lookup — consumer pillar by kebab-case id
{
  const p = piece({ brief: { pillarId: "gold-detective" } });
  const prompt = buildCaptionPrompt({ piece: p });
  assertTrue(
    "G5 buildCaptionPrompt resolves consumer pillar by id",
    prompt.includes("Content pillar: Gold Detective"),
  );
  assertTrue(
    "G5b buildCaptionPrompt surfaces pillar CTA convention",
    prompt.includes("Pillar CTA convention:"),
  );
}

// G6: unknown pillarId → no pillar line (the getPillarById goldGyan
// fallback is bypassed, so a typo'd id doesn't silently produce a
// wrong-pillar caption).
{
  const p = piece({ brief: { pillarId: "nonexistent-pillar-xyz" } });
  const prompt = buildCaptionPrompt({ piece: p });
  // STRATEGIC CONTEXT might still appear if other fields are populated;
  // the assertion is that no "Content pillar:" line was emitted.
  assertTrue(
    "G6 unknown pillarId skips the pillar block",
    !prompt.includes("Content pillar:"),
  );
}

// =================================================================
// Group H — current Instagram algorithm guidance is in the prompt
// =================================================================

// H1: prompt instructs 3-5 hashtags for Instagram (not 12-25)
{
  const prompt = buildCaptionPrompt({
    piece: piece({ brief: { primaryPlatform: "instagram" } }),
  });
  assertTrue(
    "H1 buildCaptionPrompt asks for 3-5 hashtags on Instagram",
    prompt.includes("EXACTLY 3-5 hashtags") &&
      prompt.includes("hard cap of 5"),
  );
  assertTrue(
    "H1b buildCaptionPrompt does NOT ask for 12-25 hashtags",
    !prompt.includes("12-25"),
  );
}

// H2: prompt covers Instagram SEO (caption keywords > hashtags)
{
  const prompt = buildCaptionPrompt({ piece: piece() });
  assertTrue(
    "H2 buildCaptionPrompt covers FIRST 125 CHARACTERS critical-opening rule",
    prompt.includes("FIRST 125 CHARACTERS"),
  );
  assertTrue(
    "H2b buildCaptionPrompt frames hashtags as categorization signals",
    prompt.includes("CATEGORIZATION SIGNALS"),
  );
  assertTrue(
    "H2c buildCaptionPrompt warns against mega-tags",
    prompt.includes("AVOID mega-tags"),
  );
}

// =================================================================
// Summary
// =================================================================

console.log("");
console.log(`${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);

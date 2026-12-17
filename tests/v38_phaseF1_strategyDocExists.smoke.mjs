// tests/v38_phaseF1_strategyDocExists.smoke.mjs
//
// v0.38-phaseF1 — Locks the export-strategy architecture document
// into the repo. F1 is a documentation phase; this smoke is its
// hygiene guard, not a behavioural test.
//
// Run via: `node tests/v38_phaseF1_strategyDocExists.smoke.mjs`
//
// What it checks:
//   1. docs/architecture/export-strategy.md exists.
//   2. Each of the seven required section headers appears, in
//      numerical order — the structure the F1 brief mandated.
//   3. Both appendices (A: paths to retire, B: open questions)
//      appear.
//   4. The document is non-trivial (≥ 200 lines).
//   5. The root README.md links to the new document.
//   6. docs/architecture/README.md (the architecture index) exists
//      and references export-strategy.md.
//
// What it deliberately does NOT check:
//   - The content of any section. F1 is the decision phase; the
//     decision is what's in the document, not what a smoke test
//     thinks it should say. If you want to change the decision,
//     edit the document and re-ratify — don't add an assertion here.
//   - Word count. The F1 brief proposes 1,500–2,500 words; a smoke
//     that polices that range is the kind of thing that fails on a
//     legitimate clarifying edit. Author judgement, not a fence.

import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = join(__dirname, "..");

const DOC = join(repoRoot, "docs/architecture/export-strategy.md");
const ARCH_INDEX = join(repoRoot, "docs/architecture/README.md");
const ROOT_README = join(repoRoot, "README.md");

const REQUIRED_SECTION_HEADERS = [
  "## 1. Primary path",
  "## 2. Fallback policy",
  "## 3. Retirement schedule",
  "## 4. CSS animation library implications",
  "## 5. `vercel.json` header dependency",
  "## 6. Back-compatibility with legacy baked HTML",
  "## 7. Smoke test consolidation",
];

const REQUIRED_APPENDIX_HEADERS = [
  "## Appendix A",
  "## Appendix B",
];

const MIN_LINES = 200;

let failed = 0;
let passed = 0;

function check(label, ok, detail = "") {
  if (ok) {
    console.log(`  [PASS] ${label}`);
    passed += 1;
  } else {
    console.log(`  [FAIL] ${label}${detail ? `\n         ${detail}` : ""}`);
    failed += 1;
  }
}

console.log("v0.38-phaseF1 — export-strategy.md hygiene smoke");
console.log("───────────────────────────────────────────────");

// 1. Document exists
const docExists = existsSync(DOC);
check("docs/architecture/export-strategy.md exists", docExists);
if (!docExists) {
  console.log(`\nResult: ${passed} passed, ${failed} failed.`);
  process.exit(1);
}

const docText = readFileSync(DOC, "utf8");
const docLines = docText.split("\n").length;

// 2. Section headers present in numerical order
let lastIndex = -1;
let orderingHeld = true;
for (const header of REQUIRED_SECTION_HEADERS) {
  const idx = docText.indexOf(header);
  check(`section header present: "${header}"`, idx !== -1);
  if (idx !== -1 && idx < lastIndex) {
    orderingHeld = false;
  }
  if (idx !== -1) lastIndex = idx;
}
check("section headers appear in numerical order (1 → 7)", orderingHeld);

// 3. Both appendices present
for (const header of REQUIRED_APPENDIX_HEADERS) {
  check(
    `appendix header present: "${header}"`,
    docText.includes(header),
  );
}

// 4. Document is non-trivial
check(
  `document is at least ${MIN_LINES} lines`,
  docLines >= MIN_LINES,
  `actual: ${docLines} lines`,
);

// 5. Root README links to the document
const readmeText = readFileSync(ROOT_README, "utf8");
check(
  "root README.md links to docs/architecture/export-strategy.md",
  readmeText.includes("docs/architecture/export-strategy.md"),
);

// 6. Architecture index exists and references export-strategy.md
const archIndexExists = existsSync(ARCH_INDEX);
check("docs/architecture/README.md (architecture index) exists", archIndexExists);
if (archIndexExists) {
  const indexText = readFileSync(ARCH_INDEX, "utf8");
  check(
    "architecture index references export-strategy.md",
    indexText.includes("export-strategy.md"),
  );
}

console.log("───────────────────────────────────────────────");
console.log(`Result: ${passed} passed, ${failed} failed.`);
process.exit(failed === 0 ? 0 : 1);

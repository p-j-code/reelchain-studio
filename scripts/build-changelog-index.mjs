// scripts/build-changelog-index.mjs
//
// Auto-generate docs/changelogs/INDEX.md — a navigable rollup of all
// per-version + per-phase changelogs grouped by minor version, with
// the first heading of each file as a one-line summary.
//
// Authored under Phase E1 (v0.38). Regenerate after adding new
// changelogs by re-running this script:
//   node scripts/build-changelog-index.mjs

import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const CHANGELOGS_DIR = "docs/changelogs";

function parseVersion(filename) {
  // Extract version components from filenames like
  //   CHANGELOG-v0.36-phase-B12-caption-anim-gate.md
  //   CHANGELOG-v0.31.0-p-parity-fix-D.md
  //   CHANGELOG-v0.25.10.md
  const m = filename.match(/^CHANGELOG-v(\d+)\.(\d+)(?:[.-]?(\d+|\w+))?/);
  if (!m) return null;
  const [, major, minor, patch] = m;
  return {
    major: Number(major),
    minor: Number(minor),
    patch: patch ?? "",
    raw: filename,
  };
}

async function extractFirstHeading(path) {
  const content = await readFile(path, "utf8");
  // First markdown H1 or H2 after any front matter.
  const lines = content.split("\n");
  for (const line of lines) {
    if (line.startsWith("# ") || line.startsWith("## ")) {
      return line.replace(/^#+\s+/, "").trim();
    }
  }
  return "(no heading found)";
}

const entries = await readdir(CHANGELOGS_DIR);
const changelogs = entries
  .filter((f) => f.startsWith("CHANGELOG-v") && f.endsWith(".md"))
  .map((f) => ({ filename: f, version: parseVersion(f) }))
  .filter((e) => e.version !== null);

// Group by minor version (major.minor).
const groups = new Map();
for (const c of changelogs) {
  const key = `${c.version.major}.${c.version.minor}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(c);
}

// Sort groups descending (newest minor first); sort entries within each
// group descending by filename (which naturally puts later patches first
// for the dotted .N form; phase-suffixed entries sort lexically).
const sortedKeys = [...groups.keys()].sort((a, b) => {
  const [aMaj, aMin] = a.split(".").map(Number);
  const [bMaj, bMin] = b.split(".").map(Number);
  return bMaj - aMaj || bMin - aMin;
});

let out = "# Changelog index\n\n";
out += "Auto-generated. Run `node scripts/build-changelog-index.mjs` to regenerate.\n\n";
out += `Total entries: ${changelogs.length}.\n\n`;
for (const key of sortedKeys) {
  out += `## v${key}\n\n`;
  const list = groups.get(key).sort((a, b) =>
    b.filename.localeCompare(a.filename),
  );
  for (const c of list) {
    const heading = await extractFirstHeading(join(CHANGELOGS_DIR, c.filename));
    out += `- [${c.filename}](./${c.filename}) — ${heading}\n`;
  }
  out += "\n";
}

await writeFile(join(CHANGELOGS_DIR, "INDEX.md"), out, "utf8");
console.log(`Wrote ${changelogs.length} entries to ${CHANGELOGS_DIR}/INDEX.md`);

#!/usr/bin/env node
//
// Usage: node scripts/release.mjs <version>
//
// Bumps the version field in root + web + shared + export-worker
// package.json files to <version>. Leaves apps/api alone (it's a
// skeleton at 0.1.0). Idempotent — safe to run multiple times.
//
// After running, manually run `npm install` to update the lockfile,
// then commit both. The script does not run npm install itself —
// keeping the install step explicit catches mistakes in CI logs.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

const newVersion = process.argv[2];
if (!newVersion) {
  console.error("usage: node scripts/release.mjs <version>");
  console.error("       e.g. node scripts/release.mjs 0.39.0");
  process.exit(1);
}

// Basic shape check. Allow phase suffixes like "0.39.0-phaseA1".
if (!/^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(newVersion)) {
  console.error(`invalid version: ${newVersion}`);
  console.error("expected semver, optionally with a -suffix");
  process.exit(1);
}

const targets = [
  "package.json",
  "apps/web/package.json",
  "apps/export-worker/package.json",
  "packages/shared/package.json",
];

for (const rel of targets) {
  const path = resolve(repoRoot, rel);
  const content = await readFile(path, "utf8");
  const pkg = JSON.parse(content);
  const old = pkg.version;
  pkg.version = newVersion;
  // Preserve trailing newline if present.
  const trailing = content.endsWith("\n") ? "\n" : "";
  await writeFile(path, JSON.stringify(pkg, null, 2) + trailing, "utf8");
  console.log(`  ${rel}: ${old} → ${newVersion}`);
}

console.log(`\nDone. Run 'npm install' to update the lockfile, then commit.`);

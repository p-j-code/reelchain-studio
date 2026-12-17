#!/usr/bin/env node
// Runs the Node smoke tests in tests/*.smoke.mjs through tsx.
//
//   node scripts/run-smoke.mjs          # core suite (tests/core-suite.txt)
//   node scripts/run-smoke.mjs --all    # every *.smoke.mjs file
//   node scripts/run-smoke.mjs vault    # only files whose name contains "vault"
//
// The core suite is the set expected to pass on every change. The rest
// are older, version-pinned checks (they assert on exact source text from
// past releases) and may fail; see CONTRIBUTING.md.

import { readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const testsDir = join(root, "tests");
const tsx = join(root, "node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");

const args = process.argv.slice(2);
const all = args.includes("--all");
const filter = args.find((a) => !a.startsWith("--"));

let files;
if (all || filter) {
  files = readdirSync(testsDir).filter((f) => f.endsWith(".smoke.mjs"));
} else {
  files = readFileSync(join(testsDir, "core-suite.txt"), "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
}
if (filter) files = files.filter((f) => f.includes(filter));
files.sort();

const failed = [];
for (const f of files) {
  const r = spawnSync(tsx, [join(testsDir, f)], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  if (r.status === 0) {
    console.log(`  ok    ${f}`);
  } else {
    failed.push(f);
    console.log(`  FAIL  ${f}`);
    const tail = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n").slice(-8);
    for (const line of tail) console.log(`        ${line}`);
  }
}

console.log(`\n${files.length - failed.length}/${files.length} passed`);
process.exit(failed.length ? 1 : 0);

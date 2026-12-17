#!/usr/bin/env node
// First-time setup. Idempotent — safe to re-run.
//
// 1. Verifies Node + Bun are installed
// 2. Copies apps/*/.env.example → apps/*/.env if not present
// 3. Tells you the next command to run
//
// Run: npm run setup

import { existsSync, copyFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const c = {
  reset: "\x1b[0m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
};

console.log(`${c.bold}${c.cyan}╔═══════════════════════════════════════════════╗${c.reset}`);
console.log(`${c.bold}${c.cyan}║       REELCHAIN · first-time setup           ║${c.reset}`);
console.log(`${c.bold}${c.cyan}╚═══════════════════════════════════════════════╝${c.reset}\n`);

// ── 1. prereq checks ────────────────────────────────────────────
const nodeVer = process.versions.node.split(".").map(Number)[0];
if (nodeVer < 20) {
  console.error(`${c.red}✗ Node ${nodeVer} detected — need >= 20${c.reset}`);
  console.error(`  Install via: nvm install 20`);
  process.exit(1);
}
console.log(`${c.green}✓${c.reset} Node ${process.versions.node}`);
console.log(`${c.dim}·${c.reset} Both web + api run on Node — no other runtimes needed`);

// ── 2. .env files ───────────────────────────────────────────────
const envFiles = [
  ["apps/web/.env.example", "apps/web/.env"],
  ["apps/api/.env.example", "apps/api/.env"],
];

let copied = 0;
for (const [src, dst] of envFiles) {
  const srcPath = resolve(root, src);
  const dstPath = resolve(root, dst);
  if (!existsSync(srcPath)) continue;
  if (existsSync(dstPath)) {
    console.log(`${c.dim}·${c.reset} ${dst} already exists — skip`);
  } else {
    copyFileSync(srcPath, dstPath);
    console.log(`${c.green}✓${c.reset} created ${dst}`);
    copied++;
  }
}

// ── 3. node_modules check ───────────────────────────────────────
if (!existsSync(resolve(root, "node_modules"))) {
  console.log(`\n${c.yellow}⚠${c.reset} node_modules missing — running install…\n`);
  execSync("npm install", { cwd: root, stdio: "inherit" });
}

// ── 4. next steps ───────────────────────────────────────────────
console.log(`\n${c.bold}${c.green}done.${c.reset}\n`);
console.log(`${c.bold}next:${c.reset}`);
console.log(`  ${c.cyan}npm run dev${c.reset}        ${c.dim}# starts web (5317) + api (8787)${c.reset}`);
console.log(`  ${c.cyan}npm run typecheck${c.reset}  ${c.dim}# verifies all workspaces compile${c.reset}\n`);

if (copied > 0) {
  console.log(`${c.dim}tip: open apps/api/.env and apps/web/.env to add real keys when you have them${c.reset}\n`);
}

// tests/v38_phaseE2_depsHygiene.smoke.mjs
//
// Locks the Phase E2 contract: dependency hygiene across workspaces.
// Static checks across package.json files — no install or build required.
//
// PART A — apps/web declares jsdom exactly once (no JSON-shadow duplicate)
// PART B — root package.json contains none of the dead deps
// PART C — root/web/shared/export-worker all share one version
// PART D — every workspace pins typescript to the same exact version (no ^ or ~)
// PART E — scripts/release.mjs exists
// PART F — @types/node and tsx are aligned between api and export-worker

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

let passed = 0;
let failed = 0;
function assert(cond, label) {
  if (cond) { passed++; console.log(`  ok    ${label}`); }
  else { failed++; console.log(`  FAIL  ${label}`); }
}

async function readPkg(rel) {
  const raw = await readFile(resolve(repoRoot, rel), "utf8");
  return { raw, json: JSON.parse(raw) };
}

console.log("PART A — duplicate deps");
const web = await readPkg("apps/web/package.json");
const jsdomCount = (web.raw.match(/"jsdom"\s*:/g) || []).length;
assert(jsdomCount === 1, `apps/web jsdom appears exactly once (found ${jsdomCount})`);

console.log("\nPART B — root deps cleanup");
const root = await readPkg("package.json");
const rootDeps = root.json.dependencies || {};
const forbiddenRoot = ["@sparticuz/chromium", "chromium", "tsx", "typescript"];
for (const d of forbiddenRoot) {
  assert(!(d in rootDeps), `root has no ${d}`);
}

console.log("\nPART C — version unification");
const targets = [
  ["package.json", "reelchain"],
  ["apps/web/package.json", "@reelchain/web"],
  ["apps/export-worker/package.json", "@reelchain/export-worker"],
  ["packages/shared/package.json", "@reelchain/shared"],
];
const versions = new Set();
for (const [path, name] of targets) {
  const pkg = await readPkg(path);
  versions.add(pkg.json.version);
}
assert(versions.size === 1, `root/web/shared/export-worker share one version (found ${[...versions].join(", ")})`);

console.log("\nPART D — TypeScript pin uniformity");
const tsVersions = new Set();
for (const path of [
  "apps/web/package.json",
  "apps/api/package.json",
  "apps/export-worker/package.json",
  "packages/shared/package.json",
]) {
  const pkg = await readPkg(path);
  const v = pkg.json.devDependencies?.typescript;
  if (v) tsVersions.add(v);
}
assert(tsVersions.size === 1, `every workspace pins the same typescript (found ${[...tsVersions].join(", ")})`);
const tsVersion = [...tsVersions][0] || "";
assert(!tsVersion.startsWith("^") && !tsVersion.startsWith("~"), `typescript pin is exact (got "${tsVersion}")`);

console.log("\nPART E — release script exists");
try {
  await readFile(resolve(repoRoot, "scripts/release.mjs"), "utf8");
  assert(true, "scripts/release.mjs exists");
} catch {
  assert(false, "scripts/release.mjs exists");
}

console.log("\nPART F — @types/node and tsx aligned between api and export-worker");
const api = await readPkg("apps/api/package.json");
const worker = await readPkg("apps/export-worker/package.json");
const typesNodeApi = api.json.devDependencies?.["@types/node"];
const typesNodeWorker = worker.json.devDependencies?.["@types/node"];
assert(
  typesNodeApi === typesNodeWorker && typesNodeApi != null,
  `@types/node matches (api="${typesNodeApi}", export-worker="${typesNodeWorker}")`,
);
const tsxApi = api.json.devDependencies?.tsx;
const tsxWorker = worker.json.devDependencies?.tsx;
assert(
  tsxApi === tsxWorker && tsxApi != null,
  `tsx matches (api="${tsxApi}", export-worker="${tsxWorker}")`,
);

console.log(`\n${passed}/${passed + failed} checks passed`);
process.exit(failed > 0 ? 1 : 0);

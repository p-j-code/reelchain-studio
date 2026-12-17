// tools/comparison-harness/jsToTsResolver.mjs
//
// Node ESM loader hook for the comparison harness.
//
// The shared package's source code uses ".js" extensions in its
// import specifiers — the NodeNext / Bundler convention where the
// final emitted file IS .js but the source IS .ts. The web app's
// bundler (Vite) understands this convention; raw Node does not.
//
// This loader hook is registered for the harness only. When Node
// fails to resolve a relative ".js" import, this hook tries the
// same path with ".ts" instead. If neither exists, the original
// resolution error propagates.
//
// Why a loader instead of a build step:
//   - The shared package's import graph is wide; rewriting source
//     would either need a copy of every file (big diff) or in-
//     place edits (would conflict with the actual web build).
//   - The loader runs once at module-resolution time per file;
//     no perf cost worth optimising for a tool that runs manually.
//
// Registered via:
//   node --experimental-strip-types --import ./tools/comparison-harness/jsToTsResolver.mjs ...
// or programmatically via register() in the harness entrypoint.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export async function resolve(specifier, context, nextResolve) {
  // Only intercept relative ".js" imports. Bare imports (npm
  // packages) and absolute file:// URLs go through unchanged.
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    specifier.endsWith(".js")
  ) {
    try {
      // Try the .js path first — if it actually exists on disk, use
      // it. (Some files in the repo may legitimately be .js.)
      const resolved = await nextResolve(specifier, context);
      const onDisk = fileURLToPath(resolved.url);
      if (existsSync(onDisk)) return resolved;
      // .js path resolved to a path that doesn't exist on disk —
      // fall through to the .ts variant.
      throw new Error("synthetic-fallthrough");
    } catch {
      // Either resolution failed, or we threw the synthetic error
      // above. Try the .ts variant.
      const tsSpecifier = specifier.replace(/\.js$/, ".ts");
      try {
        return await nextResolve(tsSpecifier, context);
      } catch {
        // .ts also failed — let the original .js error surface
        // for diagnostics.
        return await nextResolve(specifier, context);
      }
    }
  }
  return nextResolve(specifier, context);
}

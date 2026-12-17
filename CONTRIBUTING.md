# Contributing to ReelChain

Thanks for taking a look. Bug reports, fixes, docs and new templates are
all welcome.

## Getting set up

```bash
npm install
npm run setup
npm run dev        # http://localhost:5317
```

Node 20+ is required; 22 is recommended.

## Before opening a pull request

```bash
npm run typecheck  # all workspaces, must be clean
npm test           # core smoke suite, must pass
npm run build      # web production build
```

If you touched the export worker, also run `npm run build:export-worker`.

## Tests

Tests are plain Node scripts in `tests/*.smoke.mjs`, run through `tsx`
so they can import the TypeScript sources directly.

```bash
npm test                          # core suite (tests/core-suite.txt)
npm run test:all                  # every smoke file
node scripts/run-smoke.mjs vault  # files matching "vault"
npx tsx tests/<name>.smoke.mjs    # one file
```

**About the two tiers.** The project grew release by release, and many
older smoke files pin exact source text from the release they were
written for. As the code moved on, some of those stopped matching. The
**core suite** lists the files that pass today and must keep passing.
Files outside it are kept as history and as a source of useful
assertions. If you fix one so it passes against the current code, add it
to `tests/core-suite.txt`.

When you add a test, give it a descriptive name, use `node:assert/strict`
or the small `assert` helpers the neighbouring files use, and add it to
`tests/core-suite.txt`.

## Code conventions

- TypeScript everywhere except the smoke tests (ESM `.mjs`).
- State lives in Zustand stores under `apps/web/src/store/`. If you change
  the persisted piece shape, bump the store version and add a new
  `migrate` case. Never edit old cases.
- All disk IO under `apps/web/src/lib/vault/` goes through the sync engine
  (`vaultSyncEngine.ts`) and the restore module (`restoreBackup.ts`).
- Untrusted CSS (from AI output) passes through the allowlist sanitizer in
  `packages/shared/src/render/aiAnimationSanitizer.ts`. Extend its
  allowlist; don't add denylist checks.
- In the export worker, validate user input at the HTTP edge
  (`validation.ts`) before it can reach ffmpeg, use `fs/promises`, and
  clean up working directories in `finally` blocks.
- Build filesystem paths with `path.join` or `path.resolve`, never string
  concatenation.

## Reporting bugs

Open an issue with your browser and OS, what you did, what you expected,
and what happened. For export problems, include the reel length, the
master video's resolution and codec, and whether you used the in-browser
exporter or the worker.

For security issues, see [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contributions will be licensed under
the [MIT License](LICENSE).

// apps/web/src/lib/vault/manifestSchema.ts
//
// v0.36 Phase B1 — Zod schema mirroring B0's VaultManifest +
// VaultPieceMeta interfaces. This is the validation library deferred
// from B0 (B0's vaultTypes.ts JSDoc explicitly cites B1 as the home).
//
// Two consumers, two motivations:
//
//   1. planRestore() in restoreBackup.ts — runs untrusted zip input
//      through this schema BEFORE any other gate fires. A zip with a
//      malformed manifest.json is rejected with a structured error;
//      the whole restore aborts atomically (no partial application).
//      This matches the contract in the dev-prompt's anti-patterns:
//      "If a zip's manifest fails this schema, the whole restore is
//      aborted with a structured error (no partial application —
//      atomic abort)."
//
//   2. createBackup() in createBackup.ts — runs its OWN output
//      through this schema as a self-check before assembling the
//      zip. A backup produced by this codebase MUST satisfy the
//      schema; if it doesn't, that's a bug in the writer, not a bad
//      input. The self-check makes that bug visible at write time
//      rather than at the next user's restore time.
//
// Why a separate file (not inlined into restoreBackup.ts):
//   - The schema is the cross-cutting contract; both writer and
//     reader depend on it. Inlining would force one to import the
//     other.
//   - It mirrors the structure of B0: types live in shared, schema
//     lives in web (zod is a runtime concern, not a contract one).
//
// Why not in @reelchain/shared:
//   - The export-worker package consumes @reelchain/shared but has
//     no interaction with the vault. Keeping the schema in apps/web
//     means the worker's bundle stays smaller. If B3+ adds a server-
//     side restore path, this can be hoisted; until then, web-only.
//
// Pure module: types + schemas + JSDoc. No I/O. No side effects.

import { z } from "zod";
import {
  VAULT_SCHEMA_VERSION,
  VAULT_PIECE_META_SCHEMA_VERSION,
  VAULT_SHA256_HEX_REGEX,
} from "@reelchain/shared";

// ─────────────────────────────────────────────────────────────────────
// Primitive validators
// ─────────────────────────────────────────────────────────────────────

/** ISO 8601 timestamp. zod's .datetime() is loose about trailing
 *  precision but rejects bare dates and timezone-less strings — that
 *  matches what the writer produces (`new Date().toISOString()`) and
 *  what the B0 fixtures use. Empty strings or non-strings are
 *  rejected by the .string() base. */
const IsoDatetime = z.string().datetime({
  // Allow milliseconds (`.000Z`) since toISOString() emits them; the
  // option's name in zod is `offset` for timezone offsets, not ms —
  // ms are allowed by default. Listed here only to surface the
  // dependency on zod's default behaviour.
});

/** Lowercase hex SHA-256 (64 chars). Mirrors B0's VAULT_SHA256_HEX_REGEX. */
const Sha256Hex = z.string().regex(VAULT_SHA256_HEX_REGEX, {
  message: "must be lowercase 64-char hex SHA-256",
});

/** Piece ID. The generatePieceId() helper currently emits `pc_*` but
 *  the B0 fixtures use `piece_*` (hand-authored). Both shapes are
 *  filesystem-safe; the schema allows the union. The actual format
 *  isn't enforced beyond "non-empty string of safe characters" —
 *  the directory layer in the zip is what gives ids their structural
 *  role, and the smoke verifies round-trip integrity through that
 *  layer. */
const PieceId = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9_-]+$/, {
    message: "piece id must be filesystem-safe (alphanumeric, _, -)",
  });

/** AI animation ID. Format pinned by AiCssAnimationV1.id: `ai_` +
 *  exactly 12 lowercase alphanumeric chars. Matches the
 *  packages/shared/src/render/aiAnimationTypes.ts contract. */
const AiAnimationId = z
  .string()
  .regex(/^ai_[a-z0-9]{12}$/, {
    message: "must match /^ai_[a-z0-9]{12}$/",
  });

/** Renderer format version, mirrored from VaultPieceIndexEntry. */
const RendererFormatVersion = z.enum(["v26", "v27", "v28", "v29"]);

// ─────────────────────────────────────────────────────────────────────
// Per-piece manifest entry
// ─────────────────────────────────────────────────────────────────────

const VaultPieceIndexEntrySchema = z
  .object({
    id: PieceId,
    title: z.string().max(500),
    rendererFormatVersion: RendererFormatVersion,
    lastModified: IsoDatetime,
    sceneCount: z.number().int().nonnegative(),
    assetCount: z.number().int().nonnegative(),
    pieceJsonSha256: Sha256Hex,
    referencedAiAnimationIds: z.array(AiAnimationId),
  })
  // Disallow excess properties on untrusted input — a forged manifest
  // shouldn't get to smuggle hints past us into the rest of the
  // restore pipeline. The writer never emits excess fields, so this
  // strictness is free for legitimate backups.
  .strict();

// ─────────────────────────────────────────────────────────────────────
// Per-AI-animation manifest entry
// ─────────────────────────────────────────────────────────────────────

const VaultAiAnimationIndexEntrySchema = z
  .object({
    id: AiAnimationId,
    label: z.string().max(500),
    jsonSha256: Sha256Hex,
    referencedByPieces: z.array(PieceId),
  })
  .strict();

// ─────────────────────────────────────────────────────────────────────
// Top-level manifest
// ─────────────────────────────────────────────────────────────────────

/** The single zod schema that gates untrusted vault input. Every
 *  restore must pass through this BEFORE any zip entry is read for
 *  application to live state. Failures yield a structured
 *  z.ZodError that the UI surfaces unchanged. */
export const VaultManifestSchema = z
  .object({
    vaultSchemaVersion: z.literal(VAULT_SCHEMA_VERSION),
    createdAt: IsoDatetime,
    lastSyncedAt: IsoDatetime,
    client: z
      .object({
        appVersion: z.string().min(1).max(200),
        rendererDefaultFormatVersion: z.string().min(1).max(20),
        piecesStoreVersion: z.number().int().nonnegative(),
        aiAnimationsStoreVersion: z.number().int().nonnegative(),
      })
      .strict(),
    pieces: z.array(VaultPieceIndexEntrySchema),
    aiAnimations: z.array(VaultAiAnimationIndexEntrySchema),
  })
  .strict()
  // Cross-entry referential integrity: every id in any piece's
  // referencedAiAnimationIds[] must appear in aiAnimations[]. Catches
  // tampered manifests that reference animations not present in the
  // zip. Conversely: every animation in aiAnimations[] whose
  // referencedByPieces contains a piece id must have a matching
  // piece entry (or the piece entry was stripped — also corruption).
  .superRefine((manifest, ctx) => {
    const animationIds = new Set(manifest.aiAnimations.map((a) => a.id));
    const pieceIds = new Set(manifest.pieces.map((p) => p.id));

    for (const piece of manifest.pieces) {
      for (const refId of piece.referencedAiAnimationIds) {
        if (!animationIds.has(refId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["pieces", "referencedAiAnimationIds"],
            message:
              `piece "${piece.id}" references AI animation "${refId}" ` +
              `which is not in manifest.aiAnimations[]`,
          });
        }
      }
    }

    for (const anim of manifest.aiAnimations) {
      for (const refId of anim.referencedByPieces) {
        if (!pieceIds.has(refId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["aiAnimations", "referencedByPieces"],
            message:
              `AI animation "${anim.id}" is referenced by piece ` +
              `"${refId}" which is not in manifest.pieces[]`,
          });
        }
      }
    }
  });

export type VaultManifestParsed = z.infer<typeof VaultManifestSchema>;

// ─────────────────────────────────────────────────────────────────────
// Per-piece meta.json
// ─────────────────────────────────────────────────────────────────────

/** Validates pieces/<id>/meta.json bytes. Used by planRestore() to
 *  reject corrupted per-piece metadata before any blob writes
 *  happen. Note: assetSha256s keys are asset filenames (not blob
 *  keys); the regex on keys would have to be stricter to encode
 *  that, but the structural check ("string → 64-char hex") is what
 *  matters for integrity verification. */
export const VaultPieceMetaSchema = z
  .object({
    metaSchemaVersion: z.literal(VAULT_PIECE_META_SCHEMA_VERSION),
    firstSyncedAt: IsoDatetime,
    lastSyncedAt: IsoDatetime,
    assetSha256s: z.record(z.string(), Sha256Hex),
  })
  .strict();

export type VaultPieceMetaParsed = z.infer<typeof VaultPieceMetaSchema>;

// ─────────────────────────────────────────────────────────────────────
// Convenience: structured error for the UI to surface
// ─────────────────────────────────────────────────────────────────────

/** Thrown by planRestore() when the manifest fails the schema. The
 *  UI catches and renders `message` verbatim; the `zodError` is
 *  attached so a future "show details" affordance can render the
 *  per-field issues. */
export class VaultManifestError extends Error {
  readonly zodError: z.ZodError;
  constructor(message: string, zodError: z.ZodError) {
    super(message);
    this.name = "VaultManifestError";
    this.zodError = zodError;
  }
}

/** Parse-or-throw helper. Used by the restore path; the writer's
 *  self-check uses .safeParse() directly so it can surface failures
 *  as assert-like errors instead. */
export function parseManifestStrict(input: unknown): VaultManifestParsed {
  const result = VaultManifestSchema.safeParse(input);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const where = firstIssue?.path?.length
      ? ` at ${firstIssue.path.join(".")}`
      : "";
    throw new VaultManifestError(
      `Backup manifest is malformed${where}: ${firstIssue?.message ?? "unknown error"}`,
      result.error,
    );
  }
  return result.data;
}

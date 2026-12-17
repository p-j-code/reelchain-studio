# B0 fixture vault — sample-vault

Hand-authored reelchain vault used by `tests/vaultSchema.smoke.mjs`.
The shape is locked by the v0.33 Phase B0 contract (see
`packages/shared/src/vault/vaultTypes.ts`).

## Layout

```
sample-vault/
├── manifest.json                          VaultManifest
├── README.md                              This file
├── pieces/
│   ├── piece_b0_test_one/
│   │   ├── piece.json                     Verbatim ContentPiece
│   │   ├── meta.json                      VaultPieceMeta
│   │   └── assets/
│   │       ├── master.mp4
│   │       ├── scene-s1-primary.jpg
│   │       └── scene-s2-secondary.jpg
│   └── piece_b0_test_two/
│       ├── piece.json
│       ├── meta.json
│       └── assets/
│           └── master.mp4
└── ai-animations/
    └── ai_b0test1234ab.json               Verbatim AiCssAnimationV1
```

## What each piece exercises

**piece_b0_test_one** — Two scenes, masterFootage, mixed pane kinds.
Scene `s1` is a solo composition with an uploaded `stock_image`
primary. Scene `s2` is a split_horizontal with a `css_animation`
primary (referencing `ai_b0test1234ab`) and a `stock_image`
secondary. Total 3 assets in the vault: master + 2 scene images.
Exercises: AI animation reference (manifest.aiAnimations cross-link),
multi-scene index entry, full assets/ subdir.

**piece_b0_test_two** — One scene, master_video only. No AI animation
references, no per-scene uploaded assets. Total 1 asset: master.
Exercises: minimum-viable piece in the vault layout; empty
`referencedAiAnimationIds`; verifies the smoke handles non-AI pieces
in the same vault as AI-touching ones.

## What's hashed

Every SHA-256 in `manifest.json` and each `meta.json` is computed
from the actual bytes of the referenced file on disk:

- `manifest.pieces[i].pieceJsonSha256` — SHA-256 of
  `pieces/<id>/piece.json` bytes.
- `manifest.aiAnimations[i].jsonSha256` — SHA-256 of
  `ai-animations/<id>.json` bytes.
- `pieces/<id>/meta.json#assetSha256s` — SHA-256 of each
  `pieces/<id>/assets/<filename>` bytes.

Re-running the authoring script over the same inputs reproduces the
fixture byte-identical. The smoke validates every hash matches the
bytes-on-disk.

## What this fixture is NOT

- Not generated from a live store. The pieces here are hand-authored
  ContentPiece JSON shapes — minimal enough to satisfy the structural
  smoke, NOT round-trippable through a v29 renderer (no script lines,
  no hook, no transcript). The vault layer does not depend on
  rendering, so this is fine for B0.
- Not encrypted. The vault format ships plain JSON. Encryption (if it
  ever ships) is a later phase.
- Not a B1 zip. B1 zips the layout in this directory; B0 owns only
  the layout itself.

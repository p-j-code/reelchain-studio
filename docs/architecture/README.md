# Architecture documents

Authoritative references for architectural decisions that span releases
and need a single source of truth. These are distinct from the
per-version changelogs under `../changelogs/` (which record what
shipped) and the in-flight specs under `../specs/` (which propose what
to build): documents here record _committed direction_ that subsequent
work follows.

| Document | Subject | Decided in |
|---|---|---|
| [`export-strategy.md`](./export-strategy.md) | The export-worker is the primary export path for v0.38+. Retires the five in-app export implementations across v0.39 phases G1–G4. | v0.38 phase F1 |

When adding a document here, link it from the table above and from the
root `README.md`'s "Repository layout" section. Documents in this
directory should answer specific architectural questions
unambiguously — if "we'll decide later" appears in one, it belongs in
`../specs/`, not here.

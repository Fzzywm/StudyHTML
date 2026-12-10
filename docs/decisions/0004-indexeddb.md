# ADR 0004: Keep IndexedDB/Dexie For The Shared Core

Status: Accepted

## Context

The Web/PWA and future APP need the same document, revision, stroke, note, review, progress, and settings model. The current Dexie v4 schema already has transactional ownership validation and backup/restore.

## Decision

Keep IndexedDB/Dexie v4 and the nine-table model. Optimize query shape where safe, but do not migrate to SQLite or change schema in milestone B.

## Alternatives

- SQLite/native database: possible APP integration but requires a new synchronization/migration layer for the shared Web core.
- Replace Dexie: no evidence of a schema-level problem and high regression risk.
- Keep Dexie and narrow query improvements: preserves data and existing guarantees.

## Reasons And Evidence

Current pain is a potential full-revision read during ownership checks, not a demonstrated need for a new database. The existing `documentId` index can validate ownership without loading HTML values.

## Costs And Limits

IndexedDB behavior and quotas still depend on the browser/WebView. Physical-device persistence and migration remain acceptance items.

## Revisit When

Revisit if real APP diagnostics show storage bottlenecks that cannot be addressed within IndexedDB or if a native-only capability requires a different storage boundary.

## Related Milestone And State

Accepted. Milestone B keeps schema version 4 and all existing data.

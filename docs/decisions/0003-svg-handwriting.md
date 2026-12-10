# ADR 0003: Retain The SVG Handwriting Engine

Status: Accepted

## Context

Body annotations and independent notes already use vector strokes, anchor-relative coordinates, undo/redo, erasing, pressure, and transactional persistence. Historical Chrome 81 performance issues prompted concern about the rendering engine.

## Decision

Retain the current SVG engine and shared handwriting core. Fix only verified geometry/overflow defects. Do not migrate to Canvas/WebGL or rewrite the engine in the current milestone.

## Alternatives

- Canvas/WebGL rewrite: potentially different performance characteristics but large migration and compatibility risk.
- Full SVG rewrite: unnecessary while the current engine works on updated browsers.
- Narrow SVG correction: lowest risk and directly addresses the observed stale-height mechanism.

## Reasons And Evidence

The user reports severe lag disappeared after updating Chrome. Existing automated tests cover drawing, scrolling, collapsing, erasing, persistence, rollback, and incremental rendering.

## Costs And Limits

Very large stroke counts may still be expensive on a low-powered WebView. This must be measured on the actual APP build before further optimization.

## Revisit When

Revisit if the target Android WebView shows reproducible latency or memory problems with the real textbook and representative notes.

## Related Milestone And State

Accepted. Milestone B corrects overlay self-overflow without changing stroke data or interaction semantics.

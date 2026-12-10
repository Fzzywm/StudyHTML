# ADR 0001: Keep The Shared Web Core

Status: Accepted

## Context

StudyHTML already has document adapters, an isolated iframe runtime, SVG handwriting, IndexedDB persistence, review tools, backup/restore, and PWA behavior. The final product must also become an independent offline Android APP.

## Decision

Keep one React/TypeScript/Vite Web core and place future native capabilities behind a narrow platform adapter. Do not rewrite the reader as a fully native application.

## Alternatives

- Full Kotlin/Java or ArkTS rewrite: maximum native control but duplicates document parsing, rendering, handwriting, storage, and test logic.
- Remote webpage shell: simple but violates offline independence and security requirements.
- Shared Web core with native shell: maximum reuse and testable platform boundaries.

## Reasons And Evidence

The existing Web implementation covers the required learning workflows and has automated regression coverage. A native rewrite would add risk without evidence that the current WebView cannot meet the product requirements.

## Costs And Limits

APP behavior depends on the actual WebView provider/version. Performance and compatibility must be measured on the target device rather than assumed.

## Revisit When

Revisit if the target WebView cannot run the medical textbook, preserve data, provide safe file access, or meet acceptable interaction latency after evidence-driven fixes.

## Related Milestone And State

Accepted product architecture for milestones B and C. The Android implementation is complete, independently reviewed with a conditional pass, and conditionally accepted for MatePad personal daily trial. The project is now in daily use and maintenance with development frozen.

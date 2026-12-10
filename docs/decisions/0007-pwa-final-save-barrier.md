# ADR 0007: Final Save Barrier Before PWA Activation

Status: Accepted for the 0.5.3-dev B.1 candidate; independent re-review pending.

## Context And Problem

The milestone-B update gate checked dirty UI state and active Dexie writes, but delayed settings/progress timers and batched strokes could remain after a user clicked update. An asynchronous `pagehide` save cannot guarantee persistence before `controllerchange` reloads the page. Milestone A and B used the same Service Worker cache name, allowing a waiting worker to share the active Shell cache.

## Options

- Keep the boolean update gate and rely on `pagehide`: insufficient for delayed work.
- Rewrite storage around a global transaction scheduler: too broad for the review finding.
- Add a narrow explicit flush-and-lock barrier using current queues: selected.

## Decision And Evidence

After user confirmation, flush delayed settings, request the latest runtime progress, stop new body/note strokes, drain progress and stroke/database writes, then lock new writes before sending `SKIP_WAITING`. An active stroke or failed save cancels activation, unlocks input, and reports an error. B.1 changes the Shell cache to `studyhtml-shell-v0.5.3-dev-2`; the waiting worker therefore has a separate cache until activation. Focused unit tests and desktop/tablet Playwright update tests cover pending strokes, last scroll progress, failed settings saves, and both old/new cache presence. Implementation commit: `ed5b8a4`.

## Costs And Limits

Preparation may delay an update while writes settle. The active user input is rejected during the final locked interval. Desktop and tablet Chromium automation does not establish Huawei MatePad PWA behavior. The app still depends on the browser's Service Worker activation and `controllerchange` lifecycle.

## Revisit When

Reconsider if physical-device evidence shows activation hangs, uncaught write paths, or a different platform lifecycle. Android APK updates will have a separate platform path and are not specified by this ADR.

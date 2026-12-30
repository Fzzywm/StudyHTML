# Changelog

## 0.8.1-alpha

### Fixed

- Fixed fast-scrolling body stroke bleed-through over fixed/sticky headers by computing a safe CSS `z-index` for the SVG stroke layer strictly below higher-stacking occluders and above writable content, so the browser compositor clips/blends strokes with zero JS scroll lag. Ambiguous or conflicting stacking orders continue to use the vector SVG fallback.
- Fixed overlapping opaque occluders (ChatGPT review finding #1) by decomposing opaque rectangles into pairwise-disjoint rectangles via coordinate-compression vertical-strip sweep before emitting `clipPath` holes, eliminating `evenodd` parity inversions.
- Fixed opaque + semi-transparent mixed occluders (ChatGPT review finding #2) by switching `<mask>` to `color-interpolation="sRGB"` with pure black (`#000000`) rectangles using `fill-opacity`, guaranteeing order-independent multiplicative attenuation where opaque occlusion cannot be undone by later semi-transparent layers.
- Fixed the straight-line toggle button appearing stuck active on touch devices after toggling off (caused by sticky `:hover` sharing the same styling as `.active` and higher specificity `:hover:not(:disabled)` overriding `.active`). Scoped hover styles to `@media (hover: hover) and (pointer: fine)` with `:not(.active)` and added distinct `.icon-button.straight-line-toggle.active` and `data-straight-line` states.

### Changed

- Compacted the reader header and handwriting toolbar (desktop `115px → 75px`, `-34.8%`; coarse-pointer `128px → 94px`, `-26.6%` while preserving all `44×44px` touch targets; fixed-mode document scroll padding `12px → 4px` top/bottom). Inlined the trust badge icon with the single-line title and hid secondary button labels on narrow viewports (`<= 900px`).
- Migrated the low-frequency `允许手指书写` (`touchDraw`) toggle from the reading toolbar to the global Reader Settings dialog, defaulting to `false` for new users while preserving existing saved preferences and JSON v1/v2 backup compatibility. Changes apply immediately without restarting.
- Officially adopted the MIT License (`LICENSE`, `Copyright (c) 2026 Fzzywm`) for StudyHTML's own source code and documentation; third-party dependencies retain their original licenses and private/non-relicenseable assets are excluded.

### Improved

- Optimized left/right sidebar toggle responsiveness: memoized `HandwritingToolbar` and the TOC list JSX, memoized `unmatchedCount`, added `contain: layout style paint` on workspace panels, shortened mobile drawer transform transition (`180ms → 140ms`), guarded `updateOverlayViewBox()` against self-triggered `ResizeObserver` loops and routine stroke-commit `display: none` double-reflows, coalesced `window.resize` with `ResizeObserver`, and batched SVG stroke DOM appends via `DocumentFragment` (`overlayMut`: `23 → 4` per toggle on 20 strokes).
- Added lightweight default-off diagnostics markers for sidebar toggles (`sidebar-toggle-toc`, `sidebar-toggle-notes`, `sidebar-toggle-to-layout`, `sidebar-toggle-to-stable`).

### Tests

- Replaced weak screenshot `byteLength > 0` checks with real PNG pixel decoding assertions (`tests/e2e/png-pixels.ts`) covering visible red strokes, zero bleed-through on opaque fixed/sticky headers, overlapping opaque cutouts, opaque + semi-transparent mixed masks, active draft strokes, rapid scroll sequences, and routed-mode occlusion.
- Added `src/components/HandwritingToolbar.test.tsx`, global `touchDraw` tests in `src/components/LibraryPage.test.tsx`, occlusion/stacking unit tests in `src/runtime/reader-runtime.test.ts`, and `tests/e2e/maintenance-081.spec.ts`.
- Conditionally skipped the two private-textbook E2E tests when `local-test-data/medical-textbook.html` is absent, with explicit skip reasons.

### Compatibility

- Kept Dexie v4 and all nine tables, backup v2 (with v1 reading), application ID `com.studyhtml.app`, fixed local origin, sandbox/CSP, offline policy, and long-term signing certificate. Version code increases from `4` to `5`.

## 0.8.0-alpha

### Fixed

- Added cached vector occlusion clipping (`clipPath` for opaque occluders, `mask` for semi-transparent occluders) for fixed/sticky headers and explicit `[data-studyhtml-occluder]` elements so scrolled body strokes no longer bleed over top headers while remaining intact and fully visible when scrolled back.
- Hardened body anchor resolution for SVG primitives, MathJax containers, and routed textbooks with non-ASCII or invalid inner element IDs by walking up to the nearest visible valid host anchor.
- Enforced `[data-studyhtml-no-annotation]` in both continuous and routed modes, protected active opaque occluders from accidental invisible strokes, and avoided leaking `handwriting-start` events on rejected pointer downs.

### Added

- Added lightweight, bounded handwriting diagnostics counters (`hw-pointerdown`, `hw-accepted`, `hw-rejected`, `hw-reject-*`, `hw-pointercancel`, `hw-lost-capture`, `hw-draft-created`, `hw-commit`, `hw-save-ok`, `hw-save-fail`) and navigation phase timings (`nav-click-to-send`, `nav-scroll`, `nav-route-render`, `nav-layout-restore`, `nav-stroke-load`, `nav-total`, `nav-deduped`).
- Added independent straight-line drawing mode for both pen and highlighter in the handwriting toolbar and shared geometry helpers reused by body runtime and `NoteCanvas`. Both default to freehand, produce exact 2-point straight lines with uniform pressure, and remain compatible with eraser, undo/redo, clear, backups, and routed isolation.
- Added global reader sidebar default settings (`defaultShowToc` and `defaultShowNotes`, both defaulting to `false`) in the Library settings dialog. Manual session toggles do not mutate global defaults, chapter/route switches do not reset open state, and narrow viewports keep drawers closed on entry.
- Added synthetic fixtures (`tests/fixtures/occlusion-writing.html`, `tests/fixtures/large-continuous.html`), `docs/experience-0.8.0-matepad-checklist.md`, and updated maintenance rules in `AGENTS.md` for default GitHub syncing after tests and privacy audits.

### Improved

- Optimized TOC navigation performance by using instant scroll (`behavior: 'auto'`) for large continuous-document jumps (> max(1.5× viewport height, 1200px)), deduplicating same-target continuous jumps and same-route parent TOC clicks, indexing outline lookups by ID, and skipping empty overlay clears on `LOAD_STROKES`.

### Compatibility

- Kept Dexie v4 and all nine tables, backup v2 (with v1 reading), application ID `com.studyhtml.app`, fixed local origin, sandbox/CSP, offline policy, and long-term signing certificate. Version code increases from `3` to `4`.

## 0.7.0-alpha

### Added

- Added `RoutedHTMLAdapter` for explicitly declared lazy HTML textbooks. Static route manifests provide the complete outline without executing textbook code or mounting every chapter.
- Added controlled bidirectional navigation between the StudyHTML directory and the textbook directory, including request/epoch validation, cancellation, save barriers, readiness checks, and ten-second timeouts.
- Added route-scoped body annotations, progress, eraser, undo/redo, and clearing. Strokes keep their original route identity across asynchronous saves, and missing or unsafe anchors fail closed.
- Added current-route restoration after restart, stable learning-unit note-page association, and safe-mode limitations for dynamic textbooks.
- Added a three-chapter synthetic routed textbook, protocol documentation, an adaptation guide, compatibility notes, and a MatePad acceptance checklist.

### Compatibility

- Kept Dexie v4 and all nine tables. Added optional `Stroke.routeId` and `ReadingProgress.routeId` fields without migrating existing documents.
- Upgraded new backups to `studyhtml-backup` version 2 so old builds reject routed data explicitly instead of silently dropping route fields. Version 1 backups remain readable.
- Kept application ID `com.studyhtml.app`, the long-term signing certificate, offline policy, iframe sandbox, CSP, native bridge, and network permissions. Version code increases from `2` to `3`.

### Verification

- Final automated counts, signed APK metadata, emulator smoke results, and remaining MatePad acceptance items are recorded in `docs/test-report.md` and the final delivery report.

## 0.6.1-alpha

### Fixed

- Replaced all business `window.confirm` calls with a trusted React confirmation dialog so destructive actions work in Android WebView without enabling native JavaScript popups.
- Added confirmation, cancellation, busy locking, visible errors, retry, and target snapshot revalidation for document deletion, non-current revision deletion, body annotation clearing, and independent-note page clearing.
- Preserved current-version deletion protection, database transactions, cascade semantics, and annotation undo. Clearing now cancels active input and drains pending writes before deletion; body clearing persists deletion before clearing runtime history.
- Fixed the runtime message whitelist so active-input cancellation is accepted, added an explicit cancellation receipt, and changed persisted body clearing to remove only the confirmed stroke IDs. Concurrent strokes and drafts are preserved, and malformed clear payloads are rejected.
- Added Android back handling through `OnBackPressedDispatcher` and a cancelable `studyhtml:back` event. Back cancels an idle confirmation, is consumed while busy, and otherwise exits the APP.
- Kept application ID `com.studyhtml.app`, the original local HTTPS origin, Dexie v4/nine tables, offline policy, sandbox/CSP, and the long-term signing certificate. Version code increases from delivered `1` to `2`.

### Verification

- Added focused unit and Playwright coverage for confirmation/cancellation, current-version protection, failure retry, duplicate submission, target isolation, clearing undo, and deletion persistence after reload.
- Final automated counts, signed APK metadata, emulator covering-update evidence, and remaining MatePad acceptance items are recorded in `docs/test-report.md`, `docs/android-acceptance.md`, and the final delivery report.

## 0.6.0-alpha

### Android

- Added a Kotlin WebView shell around the shared React/TypeScript/Vite reader, with all assets packaged for offline first launch.
- Added the fixed local HTTPS origin `https://appassets.androidplatform.net/assets/www/index.html`, package `com.studyhtml.app`, and final version code `1`.
- Added AndroidX WebKit origin-restricted safe messages and bounded Storage Access Framework import/export without `addJavascriptInterface` or broad storage permissions.
- Preserved sandboxed imported HTML, Dexie v4/nine tables, vector handwriting, notes, review state, progress, revisions, and JSON backup compatibility.
- Added shared final-save lifecycle handling with non-blocking Android pause/stop, deferred WebView destruction, input unlock after success or failure, and lifecycle acknowledgement only after transfers settle and final save completes.
- Added SAF export protection that refuses non-empty destinations instead of truncating existing files, plus bounded import/export copy reductions.
- Added a unified Android transfer lifecycle guard, picker startup failure cleanup, incremental SHA-256, bounded UTF-8 export, Android backup Blob removal, and strict id-less security-error handling.
- Added repeatable signed APK build/verification tooling, certificate and package checks, and Android review-package rules.

### Diagnostics And Verification

- Added read-only Android WebView provider/version and app identity to existing default-off diagnostics.
- Recorded clean MuMu Android 12/API 32 uninstall/reinstall evidence for offline launch, synthetic v1 restore, and a persisted five-point stylus stroke on the final candidate, plus earlier force-stop/cold-start, SAF export, same-key covering-update, lifecycle, medical-textbook, seven-interaction, and MathJax evidence.
- Verification on hardening commit `10c32f5`: TypeScript passed; Vitest 237/237 passed in 27 files; review-script tests 10/10 passed; Playwright 137 passed with 1 skip; Kotlin native tests 23/23 passed after `--rerun-tasks`; production build passed with the existing chunk warning; `git diff --check` passed.
- Verification after whole-branch review fixes: TypeScript passed; Vitest 245/245 passed in 28 files; review-script tests 10/10 passed; Playwright 137 passed with 1 skip; Kotlin native tests 25/25 passed after `--rerun-tasks`; production build passed with the existing chunk warning; `git diff --check` passed.
- Final signed emulator QA on `991bf0c` repeated clean installation, offline cold launch, synthetic v1 restore (17 records, 0 conflicts), SAF export (2 strokes with stable IDs), Home-to-`STOPPED` timing (434 ms), and force-stop/cold-start stroke visibility. No application crash or native-bridge error was observed. A scoped re-review closed the previous three Important and four Minor findings.
- The final APK and milestone-C review ZIP were generated from accepted source `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`; exact APK hash and source HEAD are recorded in the ignored artifact sidecar.

### Final Archive (2026-12-10)

- ChatGPT's independent milestone-C source/APK security review returned a conditional pass.
- Milestone D MatePad / HarmonyOS 4.2.0 / Huawei Stylus acceptance returned a conditional pass for personal daily trial: 16/17 items complete, with occasional slight initial-loading and body-handwriting lag accepted by the user.
- ChatGPT reviewed the milestone-D diagnostic report and agreed to personal daily use. The report's sampling limits remain recorded.
- Accepted APK source: `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`; build identity: `d2b6a99-43da4d445027`. The documentation archive commit is separate and does not modify the APK, certificate, sidecar, or review package.
- The project enters daily use and maintenance with development frozen. No new milestone is authorized automatically.

Milestone C implementation, controller hardening, and whole-branch review fixes are complete. Emulator QA used version codes `1` through `5`; delivered code remains `1`. The earlier medical import timeout was not reproduced and is not claimed fixed. The five-second Activity-destruction timeout is a bounded safety fallback and may truncate an unusually slow transfer or save. MatePad covering installation, long-term use, and the other recorded maintenance items remain unverified or open.

## 0.5.3-dev

### Fixed

- Added `100vh` fallbacks before dynamic viewport units for the reader and dialogs.
- Prevented the body SVG annotation overlay from preserving stale content height.
- Restricted Service Worker shell replacement to root and `/index.html` navigation.
- Made iframe handshake one-time and revoked communication after unexpected navigation.
- Avoided loading full revision HTML during stroke and progress ownership validation.

### Diagnostics

- Added CSS/API capability evidence and reserved WebView provider/version fields.
- Added visual-viewport bottom and signed reader-bottom gap measurements.
- Added bounded scene markers for layout, scrolling, body handwriting, and independent notes.

### Project

- Added durable agent rules, architecture decisions, status, roadmap, known issues, and handoff documentation.
- Added a repeatable lean review-package generator.

Automated checks, independent review, and MatePad acceptance remain separate states.

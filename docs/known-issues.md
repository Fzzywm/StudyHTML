# StudyHTML Known Issues

Last updated: 2026-12-13

## KI-001: Old Chrome 81 Lag And Lower-Viewport Blank

- Priority: Historical.
- Module: Browser/runtime compatibility.
- Symptom: Previously reported severe import/scroll/body-writing lag and a large lower-half blank area on Chrome 81.0.4044.117.
- Evidence: Historical diagnostic report, screenshots, source review, and user feedback after updating Chrome.
- Reproduced currently: No. User explicitly reports both symptoms disappeared after the browser update.
- Current judgment: Old browser kernel compatibility/performance was the main influencing factor; do not treat all slowdown as a phase-5 regression.
- Status: Resolved by environment update; retain as historical evidence.
- Planned version: None unless reproduced on the target APP WebView.
- Related records: `docs/decisions/0005-old-chrome-diagnosis.md`, `docs/regression-baseline.md`.

## KI-002: Missing `dvh` Fallback

- Priority: P1 for milestone B.
- Module: Reader layout.
- Symptom: `.reader-page` declares only `100dvh`; browsers that ignore the unit can collapse the flex height.
- Evidence: Source audit and prior independent experiment simulating an ignored `dvh` declaration.
- Reproduced currently: Yes, in a regression that simulates an unsupported `dvh` unit before the fix.
- Current judgment: Add the standard `100vh` fallback before `100dvh`; avoid layout rewrite.
- Status: Fixed in the `0.5.3-dev` candidate; automated regression passes. Web/PWA physical validation remains separate from milestone-D Android acceptance.
- Planned version: `0.5.3-dev`.

## KI-003: SVG Overlay Can Preserve Stale Content Height

- Priority: P1 for milestone B.
- Module: `src/runtime/reader-runtime.js`.
- Symptom: Prior device evidence reported content shrinking while the absolute SVG overlay retained its old height.
- Evidence: Historical geometry report and independent overflow experiment.
- Reproduced currently: Yes, with stale overlay heights in focused browser regressions before the fix.
- Current judgment: Measure real content geometry without overlay self-overflow and cache unchanged geometry.
- Status: Fixed in the `0.5.3-dev` candidate; automated regression passes. Web/PWA physical validation remains separate from milestone-D Android acceptance.
- Planned version: `0.5.3-dev`.

## KI-004: Same-Origin Navigation Can Overwrite Shell Cache

- Priority: P1 security/reliability for milestone B.
- Module: `public/sw.js`.
- Symptom: Every successful same-origin navigation response is cached as `index.html`.
- Evidence: Source audit and milestone A recorded finding 74.
- Reproduced currently: Yes, `/offline.html` replaced the cached shell before the fix.
- Current judgment: Only root and `/index.html` application entries may replace the shell cache.
- Status: Fixed in the `0.5.3-dev` candidate; browser regression passes, independent review pending.
- Planned version: `0.5.3-dev`.

## KI-005: Unexpected Iframe Navigation Can Reestablish Communication

- Priority: P1 security for milestone B.
- Module: `ReaderPage` / runtime handshake.
- Symptom: The parent created a new channel and sent session/nonce on every iframe `load`.
- Evidence: Source audit of `handleFrameLoad` and runtime initialization.
- Reproduced currently: Yes, unit and browser regressions covered channel re issuance and navigation revocation.
- Current judgment: Allow one bounded post-load hello and channel; parent confirms later `load` events through the existing port and revokes on missing confirmation. `DOCUMENT_UNLOAD` is not the sole lifecycle signal. Same-frame scripts are not independently isolated by session/nonce.
- Status: B.1 fallback implemented and browser regressions pass; conditional independent re-review passed. Web/PWA physical validation remains separate from milestone-D Android acceptance.
- Planned version: `0.5.3-dev`.

## KI-006: Ownership Validation Reads Full Revision HTML

- Priority: P2 potential performance issue.
- Module: `src/storage/index.ts`.
- Symptom: `requireCurrentRevision` loads the full revision record although callers only need ownership/current-version validation.
- Evidence: Source audit; not confirmed as a current major lag root cause.
- Reproduced currently: Yes, the focused test disabled full revision reads before the fix.
- Current judgment: Use the existing `documentId` index primary keys inside the transaction; keep the data model unchanged.
- Status: Optimized in the `0.5.3-dev` candidate without a data-model change; no new performance claim is made.
- Planned version: `0.5.3-dev`.

## KI-007: Milestone B Candidate Awaits MatePad Validation

- Priority: P1 release gate.
- Module: Web/PWA candidate.
- Symptom: No physical MatePad run exists for the milestone-B build.
- Evidence: Current project state.
- Reproduced currently: Not applicable.
- Current judgment: Automated Chromium results cannot establish physical-device acceptance.
- Status: Milestone-B independent review completed with B.1 findings; B.1 conditional re-review passed, user physical test pending.
- Planned version: `0.5.3-dev`.

## KI-008: Android Technical Route Was Not Selected

- Priority: P1 for milestone C.
- Module: Future platform adapter.
- Symptom: Kotlin/Java WebView plus AndroidX WebKit and Capacitor have not been compared against the actual SDK/device environment.
- Evidence: User task book; no Android investigation performed in milestone B.
- Reproduced currently: Not applicable.
- Current judgment: Keep the shared Web core; decide in a new authorized session and record an ADR with evidence.
- Status: Resolved as a decision and implemented in milestone C. Kotlin/WebView + AndroidX WebKit + WebViewAssetLoader + SAF is implemented with native policy/protocol tests, signed-candidate verification, clean-emulator evidence, and covering-update evidence. Independent review returned a conditional pass, and milestone-D MatePad personal-trial acceptance returned a conditional pass.
- Planned version: `0.6.0-alpha`.

## KI-009: PWA Final Save Barrier Was Incomplete

- Priority: P1 data safety.
- Module: `src/pwa.ts`, `src/App.tsx`, `ReaderPage`, stroke batcher, Service Worker.
- Symptom: Delayed settings/progress and queued strokes could outlive the old update gate; milestone A/B reused one Shell cache name.
- Evidence: ChatGPT milestone-B independent review and source inspection.
- Reproduced currently: Focused unit and browser tests exercise pending saves and failed final save.
- Current judgment: Explicitly flush and lock before `SKIP_WAITING`; use a distinct B.1 cache.
- Status: Implemented in `ed5b8a4`; B.1 conditional re-review passed, physical test pending.
- Planned version: `0.5.3-dev` B.1.
- Related tests or commit: `src/pwa.test.ts`, `src/components/ReaderPage.test.tsx`, `tests/e2e/pwa.spec.ts`, `ed5b8a4`.

## KI-010: Iframe Unload Message Could Be Lost

- Priority: P1 security.
- Module: `ReaderPage` and iframe runtime.
- Symptom: Later load events were ignored; parent revocation relied primarily on runtime `DOCUMENT_UNLOAD`.
- Evidence: ChatGPT review and browser navigation test suppressing unload notification.
- Reproduced currently: Yes, new regression failed before the B.1 fallback.
- Current judgment: Confirm later loads through the original port or fail closed; never reissue credentials.
- Status: Implemented in `ed5b8a4`; B.1 conditional re-review passed.
- Planned version: `0.5.3-dev` B.1.
- Related tests or commit: `src/components/ReaderPage.test.tsx`, `tests/e2e/reader.spec.ts`, `ed5b8a4`.

## KI-011: Review ZIP Omitted Database Source

- Priority: P1 review integrity.
- Module: `scripts/create-review-package.mjs`.
- Symptom: Filename-fragment filtering excluded `db.ts` and `db.test.ts`; 149 checksums only covered included files.
- Evidence: Independent review reconstructed the omitted files and matched source fingerprint `7af8274f1e94`.
- Reproduced currently: Yes, old package filter matched `.db.` inside TypeScript filenames.
- Current judgment: Filter real sensitive extensions, require Git-tracked source/test inventory, and verify extracted hashes, assets, HEAD and fingerprint.
- Status: Implemented in `ed5b8a4`; B.1 package validation and conditional independent re-review passed.
- Planned version: `0.5.3-dev` B.1.
- Related tests or commit: `scripts/review-package.test.mjs`, `ed5b8a4`.

## KI-012: PWA Navigation Can Cache A New Shell Before Its Assets

- Priority: Web release blocker, not a milestone-C APK blocker.
- Module: `public/sw.js`.
- Symptom: Network-first navigation can store a new `index.html` before the corresponding hashed JS/CSS resources are cached.
- Evidence: B.1 independent review.
- Current judgment: Before Web release, isolate each version's shell and assets and validate mixed-version cache behavior. Do not open a B.2 task or deploy Netlify under milestone C.
- Status: Open and recorded for a later Web release task.

## KI-013: PWA Update Activation Timing And Timeout Remain Open

- Priority: Web release blocker, not a milestone-C APK blocker.
- Module: `src/pwa.ts`, `public/sw.js`.
- Symptom: The update-request flag is set before final save completes, multi-tab `controllerchange` timing needs further validation, and activation has no complete timeout recovery path.
- Evidence: B.1 independent review.
- Current judgment: Keep the B.1 final-save barrier, then add explicit activation timing/timeout regressions before Web release.
- Status: Open and recorded for a later Web release task.

## KI-014: Android Alpha Review And MatePad Acceptance Gates Closed With Conditions

- Priority: P1 release/acceptance gate for milestone C.
- Module: Independent source/APK review and MatePad acceptance.
- Symptom: Historical gate; no independent milestone-C source/APK review or physical MatePad result existed before the final review and acceptance work.
- Evidence: The signed `versionCode=1` candidate passed automated and APK verification, clean MuMu offline uninstall/reinstall, synthetic v1 restore, SAF export of 2 strokes with stable IDs, 434 ms Home-to-`STOPPED` on `991bf0c`, and force-stop/cold-launch stroke visibility. Hardening commit `10c32f5` passed Vitest 237/237 and Kotlin native tests 23/23; review fixes reached Vitest 245/245 and Kotlin 25/25. A scoped re-review closed the previous three Important and four Minor findings. ChatGPT's independent milestone-C source/APK review later returned a conditional pass. Milestone D on 2026-12-10 conditionally passed personal daily trial on MatePad with 16/17 items complete and one accepted experience limitation. The accepted APK source is `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`, build identity `d2b6a99-43da4d445027`.
- Reproduced currently: Not applicable; this is an incomplete review/acceptance gate, not a reproduced defect.
- Current judgment: Keep automated tests, emulator evidence, independent review, and physical acceptance separate. Emulator QA used version codes `1` through `5`; delivered code remains `1`.
- Status: Closed for this development cycle with conditional independent review and conditional personal daily-trial acceptance. This is not public stable-release approval, covering-install acceptance, or long-term-use validation.
- Planned version: `0.6.0-alpha`.

## KI-015: Medical Import Timeout Was Not Reproduced

- Priority: P2 investigation; not a confirmed current defect.
- Module: Android SAF import and WebView bridge timing.
- Symptom: An earlier MuMu attempt to import the unchanged 2.60 MB medical textbook failed with `原生文件操作超时。`; existing synthetic data remained intact.
- Evidence: The timeout did not reproduce in the diagnostic package. Temporary content-free timing logs showed native reads completing in hundreds of milliseconds. Temporary logs and release WebView debugging were removed.
- Reproduced currently: No.
- Current judgment: Root cause remains unconfirmed. Do not claim a fix and do not change timeout or bridge behavior without a reproduced failure and evidence.
- Status: Not reproduced during final clean-emulator or milestone-D MatePad acceptance. Root cause remains unconfirmed and no fix is claimed.
- Planned version: None assigned.

## KI-016: Android Lifecycle Failure Confirmation And Destruction Timeout Retain Loss Risk

- Priority: P2 reliability risk for milestone C alpha.
- Module: `MainActivity.onDestroy()` / `NativeBridge.closeWhenLifecycleIdle()`.
- Symptom: Lifecycle save-failure confirmation remains incomplete, and if an Activity is destroyed while a SAF transfer or final save exceeds five seconds, the shell destroys the WebView when the safety timeout expires. Work still running in the page may be truncated.
- Evidence: Lifecycle review and source inspection; normal pause/stop no longer blocks the UI thread, and ACK waits for transfer idle plus final-save completion. Milestone-D diagnostics ended with zero pending database writes and zero pending strokes, but did not exhaustively exercise failure paths.
- Current judgment: Keep the bounded timeout to avoid leaking a destroyed Activity/WebView. Do not describe it as lossless. Change failure confirmation or the timeout only after a user-reported problem and explicit maintenance authorization.
- Status: Open, documented, and accepted as an alpha reliability risk after conditional independent review and conditional personal-trial acceptance.
- Planned version: None assigned under milestone C.

## KI-017: Occasional Loading And Body-Handwriting Lag

- Priority: P2 accepted experience limitation.
- Module: Reader startup, scrolling, and body handwriting on MatePad.
- Symptom: The user reports slight occasional lag during initial loading and body handwriting, while judging the overall experience ideal for daily use.
- Evidence: Milestone-D acceptance on 2026-12-10 and ChatGPT's review of the user-provided diagnostic JSON. The report recorded 27 long tasks, a maximum 769 ms; database writes peaked at about 1421.3 ms, which is not equivalent to continuous main-thread blocking. Handwriting render averages were about 2.02 ms for body strokes and 3.83 ms for independent notes.
- Current judgment: Accept for personal daily use without claiming the lag is fixed. Sampling limits include bounded frame/layout records, insufficient handwriting samples, no scroll-specific frame series, and incomplete initial-load timing.
- Status: Open and accepted for alpha; no performance work is authorized.
- Planned version: None assigned.

## KI-018: Native Subframe Illegal-Navigation Handling Is Overly Broad

- Priority: P2 maintenance risk.
- Module: Android native bridge navigation policy.
- Symptom: Native handling of illegal navigation in subframes has an overly broad scope.
- Evidence: Recorded in the final archive task handoff; no new reproduction or source change was performed.
- Current judgment: Preserve the current fail-closed behavior until a scoped maintenance task has evidence and explicit authorization.
- Status: Open and deferred under the development freeze.
- Planned version: None assigned.

## KI-019: Native File I/O May Block The UI Thread

- Priority: P2 maintenance risk.
- Module: Android SAF/native file reads and writes.
- Symptom: Native file reads or writes may block the UI thread.
- Evidence: Recorded in the final archive task handoff. The milestone-D diagnostic write maximum of about 1421.3 ms is not proof of continuous UI-thread blocking.
- Current judgment: Do not claim a UI-thread stall root cause or start an I/O rewrite without a reproduced user-facing problem and explicit authorization.
- Status: Open and deferred under the development freeze.
- Planned version: None assigned.

## KI-020: Picker/Parse Coverage And Extreme Large Files Remain Unverified

- Priority: P2 coverage gap.
- Module: Android picker, parse, import, and export paths.
- Symptom: Picker/parse-specific failure coverage and extreme large-file behavior have not been fully verified.
- Evidence: Existing automated and emulator evidence does not constitute exhaustive physical-device picker/parse or maximum-size coverage.
- Current judgment: Keep current size limits and transfer guards. Start a dedicated maintenance task only after an actual usage problem or explicit test request.
- Status: Open and deferred under the development freeze.
- Planned version: None assigned.

## KI-021: MatePad Covering Installation And Long-Term Use Remain Unverified

- Priority: P2 acceptance gap.
- Module: Delivered Android APK update and daily-use behavior.
- Symptom: Long-term daily-use validation remains incomplete. The user reported on 2026-12-13 that `0.6.1-alpha` MatePad physical verification completed normally, but did not provide an itemized long-soak report.
- Evidence: Earlier same-key covering-update evidence is emulator evidence with test version codes; milestone D verified clean installation and scoped daily-use flows. The `0.6.1-alpha` code `2` emulator covering installation returned `Success`, launched normally, and preserved identical synthetic backup counts and stable identities. The later user feedback accepts the physical `0.6.1-alpha` verification without fabricating unreported itemized results.
- Current judgment: Record the user's summary physical acceptance without inventing itemized long-soak results. Any future update must preserve the package and signing identity and use a higher version code.
- Status: Open and deferred under the development freeze.
- Planned version: None assigned.

## KI-022: Android WebView Suppressed JavaScript Confirmation Dialogs

- Priority: P1 maintenance defect fixed in `0.6.1-alpha`.
- Module: `LibraryPage`, `ReaderPage`, `ConfirmDialog`, Android back coordinator.
- Symptom: Tapping delete or clear actions appeared to do nothing because Android WebView suppresses JavaScript `confirm` when no `WebChromeClient` is configured.
- Evidence: Source inspection found three business `window.confirm` calls and no `WebChromeClient`; Android documentation states that `confirm` is suppressed and immediately returns false in that configuration.
- Current judgment: Use a trusted React dialog with explicit target/scope, cancellation paths, busy locking, snapshot revalidation, visible errors, and retry. Do not auto-accept dialogs or enable popups for imported HTML.
- Status: Implemented and signed in the revised `0.6.1-alpha` candidate `9fadf2a` with focused protocol/runtime/unit/browser coverage and final APK verification. The runtime review fix accepts active-input cancellation, waits for its receipt, and clears only persisted target stroke IDs. Previous `595ac8e` emulator evidence is retained separately. The user reported normal MatePad physical verification on 2026-12-13; ChatGPT incremental review remains a separate state.
- Planned version: `0.6.1-alpha`, version code `2`.

## KI-023: Routed HTML MVP Supports Only The Declared Stable-Root Protocol

- Priority: P2 accepted scope limit for `0.7.0-alpha`.
- Module: `RoutedHTMLAdapter`, reader runtime, and textbook-side adaptation.
- Symptom: Arbitrary SPA routing cannot be inferred safely. Shadow DOM, root-container destruction/movement, complex nested scrolling, browser history synchronization, and temporary views without stable anchors are outside the first version.
- Evidence: Protocol and adapter validation tests; synthetic three-chapter desktop/tablet E2E.
- Current judgment: Require an explicit static manifest, one stable root, stable learning-unit/route/target IDs, and textbook registration. Fail closed when the route cannot be confirmed; do not guess annotation ownership.
- Status: Implemented within the authorized MVP scope. Real medical-textbook adaptation and MatePad experience remain separate follow-up work.
- Planned version: `0.7.0-alpha`, version code `3`.

## KI-024: Backup V2 Is Readable By 0.7.0 But Not Safely Downgradable

- Priority: P2 compatibility boundary.
- Module: Backup validation and restore.
- Symptom: 0.7.0-alpha exports backup v2 to preserve `routeId` and routed metadata. 0.6.1-alpha and earlier only understand v1 and will reject v2.
- Evidence: Automated v1 restore, v2 round-trip, routed non-current revision, malformed scope, unsupported-version rejection, and a scripted execution of the `9fadf2a` v1-only parser confirming rejection of v2.
- Current judgment: Preserve new fields and reject unsupported backups explicitly. Do not silently strip route ownership or claim bidirectional backup compatibility.
- Status: Expected and documented behavior; no data migration is performed.
- Planned version: `0.7.0-alpha`, version code `3`.

## KI-025: Routed MVP Review And Physical Acceptance Remain Pending

- Priority: P1 release/acceptance gate for `0.7.0-alpha`.
- Module: Delivery review and MatePad validation.
- Symptom: Automated tests and emulator smoke cannot establish independent source/APK approval or real-textbook stylus/layout/performance acceptance.
- Evidence: Current automated results are recorded in `docs/test-report.md`; no ChatGPT independent review or user MatePad result exists yet for this candidate.
- Current judgment: Deliver the signed candidate, protocol, synthetic sample, adaptation guide, compatibility notes, and checklist, then stop. Do not push, publish, deploy, or start another milestone.
- Status: Open pending external review and user physical acceptance.
- Planned version: `0.7.0-alpha`, version code `3`.

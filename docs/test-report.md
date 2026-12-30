# StudyHTML Test Report

## Maintenance And Compact UI 0.8.1-alpha (2026-12-30)

- Scope: fast-scrolling stroke bleed-through mitigation via compositor-synced stacking order (`z-index`), ChatGPT independent-review occlusion algorithm fixes (disjoint vertical-strip union for overlapping opaque `clipPath` holes + order-independent sRGB black `fill-opacity` `<mask>`), straight-line toggle sticky-hover/specificity fix, compact reader header and handwriting toolbar, `允许手指书写` (`touchDraw`) migration to global settings, sidebar toggle performance optimization, MIT License adoption (`LICENSE`, `Copyright (c) 2026 Fzzywm`), and real PNG pixel-level E2E occlusion assertions. Dexie remains v4 with nine tables, backup remains v2 (reading v1), package `com.studyhtml.app`, origin, sandbox, CSP, native bridge, permissions, and long-term signing certificate are unchanged; version code increases from `4` to `5`.

| Suite | Result |
| --- | --- |
| TypeScript | `npm.cmd run typecheck` passed |
| Vitest | 341/341 passed in 30 files |
| Review-script tests | 10/10 passed |
| Production build | Passed (`dist/assets/index-D5VeOu0a.js` 673.05 kB; existing chunk warning retained) |
| Playwright E2E (final full run) | 167 passed, 5 skipped (1 intentional desktop coarse-pointer skip + 4 conditional skips for excluded private `local-test-data/medical-textbook.html`), 0 failed across desktop Chromium and tablet portrait |
| Android Kotlin unit tests | 29/29 passed in 8 files (`testDebugUnitTest` BUILD SUCCESSFUL, 24 Gradle tasks) |
| Diff check | `git diff --check` passed |

- Compact reader chrome measurement (`tests/fixtures/occlusion-writing.html`, no notice banner):
  - Desktop `1280×800`: APP chrome `115px` (`60 + 55`) → `75px` (`38 + 37`), `-40px` (`-34.8%`); `frameH` `661px` → `717px` (`+56px`); effective reading area `693,061` → `768,259 px²` (`+10.9%`).
  - MatePad landscape `1180×760` (`pointer: coarse`, 44×44px touch targets preserved): APP chrome `128px` (`61 + 67`) → `94px` (`45 + 49`), `-34px` (`-26.6%`); `frameH` `608px` → `658px` (`+50px`).
  - Narrow `640×900` / portrait `820×1180`: `75px` desktop (`-34.2%`–`-34.8%`), zero horizontal overflow.
- Sidebar toggle measurement (`tests/fixtures/large-continuous.html`, 20 body strokes):
  - Desktop `1280×800`: `overlayMut` `23` → `4` per toggle (`-82.6%`); `toc-open` `lastChangeMs` `63.0 ms` → `42.6 ms`; `maxFrameMs` `16.8 ms`, `longTasks` `0`.
  - Tablet portrait `820×1180` drawers: `widthSteps` `0`, `overlayMut` `0`, `maxFrameMs` `16.8 ms`.
- Real MatePad physical verification of `0.8.1-alpha` has NOT been executed yet (see `docs/maintenance-0.8.1-matepad-checklist.md`). Chromium pixel/scroll tests do NOT replace HarmonyOS WebView inertial-fling acceptance.
- Final signed APK was built from clean source `43dacc9e79167879cfd983c823b3ff165e9fec71` (`43dacc9`) with build identity `43dacc9-3a0a1a43fdfa`. Package `com.studyhtml.app`, version `0.8.1-alpha`, version code `5`, certificate `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380`, zipalign, permissions (`1`, no `INTERNET`), and assets (`2`) passed `verify-apk.ps1`. APK SHA-256: `afdaf2f627fd064e53f8695a748bd2aea0b5759f27fbf74afa2da4243131e963`.
- Review ZIP `StudyHTML-0.8.1-alpha-maintenance-0.8.1-review.zip` has SHA-256 `26a7a64cbbb9387e9a9ddb31149f6c29ac9f2a234be820db3e15800453cce50f`. Extracted verification passed `209` files and `208` SHA-256 entries with build identity `43dacc9-3a0a1a43fdfa`.
- ADB emulator smoke was not executed because `adb devices -l` reported no connected emulator or physical device.

## Experience Optimization 0.8.0-alpha (2026-12-30)

- Scope: fixed/sticky header occlusion clipping (`clipPath` / `mask`), special-region body handwriting & anchor resolution hardening, lightweight handwriting rejection diagnostics, continuous & routed TOC navigation optimization, independent straight-line mode for pen & highlighter (body + `NoteCanvas`), global reader sidebar defaults (`defaultShowToc` / `defaultShowNotes`, both default `false`), and `AGENTS.md` default GitHub maintenance rules. Dexie remains v4 with nine tables, backup remains v2 (reading v1), package `com.studyhtml.app`, origin, sandbox, CSP, native bridge, permissions, and long-term signing certificate are unchanged; version code increases from `3` to `4`.

| Suite | Result |
| --- | --- |
| TypeScript | `npm.cmd run typecheck` passed |
| Vitest | 333/333 passed in 29 files (after review fixes) |
| Review-script tests | 10/10 passed |
| Production build | Passed (`dist/assets/index-BV28_HNZ.js` 661.05 kB; existing chunk warning retained) |
| Playwright E2E (initial full run) | 148 passed, 1 intentional skip, 11 failed (4 missing private `local-test-data/medical-textbook.html`; 6 old sidebar-default-open assertions; 1 tablet touch-target assertion hidden by closed sidebar) |
| Playwright E2E (post-fix targeted rerun) | `experience-080` + `routed` 14/14 passed; `diagnostics` collapsed geometry 2/2 passed; `phase2` resizer 2/2 passed; `pwa` 44px touch targets (incl. `toggle-straight-line`) 1 passed / 1 intentional desktop skip; `reader` note pages & manual selection 4/4 passed |
| Android Kotlin unit tests | `testDebugUnitTest` BUILD SUCCESSFUL (24 Gradle tasks executed) |
| Diff check | Checked prior to commit |

- Synthetic far-jump TOC navigation benchmark (`tests/fixtures/large-continuous.html`, 80 sections, `scrollHeight = 17,180px`, `maxScroll = 16,380px`, 1280×800 Chromium):
  - `behavior: 'smooth'` (0.7.0 baseline): `1480.1 ms` settle time, `89` scroll events, `90` frames.
  - `behavior: 'auto'` (0.8.0 far-jump threshold `> max(1.5× viewport height, 1200px)`): `0.4 ms` settle time, `1` scroll event, `1` frame.
- Note: the two medical-textbook E2E tests (`diagnostics.spec.ts:34`, `reader.spec.ts:49`) could not run in this clean repository snapshot because the private textbook `local-test-data/medical-textbook.html` is excluded by design. They are NOT claimed as passed.
- Independent read-only code review returned **CONDITIONAL PASS** with 0 Critical, 3 Important, and 9 Minor findings. All 3 Important findings (`z-index < 0` background exclusion in occluder check, `1024px` outer margin around `<clipPath>`/`<mask>`, and strict assertion in `hw-reject-no-annotation` runtime test) and 5 Minor findings (`navStartedAtRef` reset on error, `useCallback` deps, duplicate `updateOverlayOcclusion()` removal, dead `outlineById` removal, and `Escape` close on Settings dialog) were fixed and reverified before packaging.
- Physical MatePad verification of `0.8.0-alpha` has NOT been executed yet and awaits user testing (see `docs/experience-0.8.0-matepad-checklist.md`).
- Final signed APK was built from clean source `fb84ef4299253fa2b60eceecf20784d6435d5f11` (`fb84ef4`, feature commit `ce4dd16`) with build identity `fb84ef4-48938bce7bd6`. Package `com.studyhtml.app`, version `0.8.0-alpha`, version code `4`, certificate `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380`, zipalign, permissions (`1`, no `INTERNET`), and assets (`2`) passed `verify-apk.ps1`. APK SHA-256: `3e9fb0f3c74e8741835f19536996136172b9a4355dfb5325463bdf0a9e476d80`.
- Review ZIP `StudyHTML-0.8.0-alpha-experience-0.8.0-review.zip` has SHA-256 `c133084c3e6f789934514bcf8d398fc7945f8374bd8f9bfc1f4498f135380da7`. Extracted verification passed `205` files and `204` SHA-256 entries with build identity `fb84ef4-48938bce7bd6`.
- ADB emulator smoke was not executed because no emulator or physical device was connected.

## Routed HTML 0.7.0 MVP (2026-12-13)

- Scope: declarative routed-HTML adapter, controlled bidirectional navigation, route-scoped body annotations and progress, backup v2 with v1 reading, synthetic three-chapter coverage, and Android `0.7.0-alpha` code `3` metadata. Dexie remains v4 with nine tables; package, origin, sandbox, CSP, native bridge, permissions, and signing certificate are unchanged.
- Coverage includes valid/invalid manifests, initialization order, native/textbook navigation, rapid switches, late receipts, navigation failure and timeout, same-route rerendering, route stroke isolation, asynchronous save ownership, route-scoped erase/clear/undo/redo, restart restoration, note-page association, v1/v2 backup compatibility, non-current routed revisions, safe mode, and static-document regression.

| Suite | Result |
| --- | --- |
| TypeScript | `npm.cmd run typecheck` passed |
| Vitest | 325/325 passed in 29 files |
| Review-script tests | 10/10 passed |
| Playwright | 149 passed, 1 intentional skip, 0 failed across desktop Chromium and tablet portrait |
| Kotlin native tests | 29/29 passed in 8 files |
| Android debug build | `testDebugUnitTest assembleDebug` passed |
| Production build | Passed; existing 632.48 kB chunk warning retained |
| Diff check | `git diff --check` passed |

- The full Playwright run took about 3.1 minutes. The routed fixture passed on both desktop and tablet, including bidirectional navigation, rapid switching, same-route rerendering, stroke isolation, local interaction, safe mode, note-page selection, and last-route/scroll restoration.
- The private medical sample was used only for the two existing medical E2E cases through the ignored `local-test-data/medical-textbook.html` path. It was not added to Git, fixtures, diagnostics, or review material. The routed feature itself is validated with the fully synthetic `tests/fixtures/routed.html`.
- Integration rework: the first full E2E run had four failures. Dynamic writing initially inspected the transparent input layer instead of the underlying textbook target; the runtime now resolves the real target with `elementsFromPoint`. The PWA scroll test used a fixed 500 px threshold and now waits for actual scrolling. The anchor-reflow test mixed viewport and content coordinates and now subtracts the content-root offset. Focused reruns and the final full suite passed.
- Final source review found that the parent sent `routeId` on routed `CLEAR`, while the runtime whitelist rejected that field. A new runtime regression failed before the fix; the runtime now accepts only the active route's clear message, and routed E2E covers clear, undo, and redo.
- Final subagent review added regressions for four data-safety edges: legacy non-routed READY outlines retain permissive ID/level validation; collapsed routed anchors stay in history; old-route commits, deletes, and progress arriving during the navigation barrier are accepted only for the captured source route/epoch; protocol, storage, backup, and ReaderPage now share strict routed anchor validation.
- Backup compatibility includes v1 restore, v2 round-trip, routed data on non-current revisions, malformed scope rejection, unsupported-version rejection, and a scripted execution of the `9fadf2a` v1-only parser confirming that it rejects backup v2.
- An initial Vitest invocation inside the restricted sandbox failed to write Vite's temporary config with `EPERM`; the same command passed after approved unsandboxed execution. The first Gradle attempt used Java 8, and the second lacked `ANDROID_HOME`; the final run used the installed JDK 17 and Android SDK and passed.
- Final signed APK was built from clean source `5f3e51c853c63ac389fbfb78d0b34cf9e6eea63b` with build identity `5f3e51c-37ab0a8e547f`. Package `com.studyhtml.app`, version `0.7.0-alpha`, version code `3`, certificate, alignment, permissions, and packaged assets passed verification. APK SHA-256: `9b123c1ca79e4c0841d0f934342c9c5cfb151c3d70074663fec9bcad4276d49c`.
- Review ZIP `StudyHTML-0.7.0-alpha-routed-html-0.7.0-review.zip` has SHA-256 `e2342b81db6ae5d3ef6bdf984ed296aee61995fcff4fc7b0973a62ed43335278`. Extraction verification passed 201 files and 200 SHA-256 entries with build identity `5f3e51c-37ab0a8e547f`.
- ADB smoke was not executed: no emulator was running, and a headless MuMu start attempt failed because the registered `ota.vdi` UUID did not match the VM configuration. The temporary VM registration was removed afterward. No install, launch, or logcat result is claimed.
- Execution record: main agent plus three completed native subagents for protocol/sample, runtime/UI, and data/backup work. Work started from baseline `c42dfeb` at `2026-12-13T19:27:13+08:00` and reached documentation closeout at `2026-12-13T22:09:18+08:00`, about 2 hours 42 minutes. Main rework reasons were final-review findings around legacy READY validation, collapsed-anchor history, navigation-barrier commit/delete/progress handling, and consistent routed anchor validation.
- Independent ChatGPT review and MatePad acceptance remain pending and are not inferred from automated results.

## Maintenance 0.6.1 Runtime Review Fix (2026-12-12)

- Scope: close the single Important finding from ChatGPT's incremental review by accepting `CANCEL_ACTIVE_INPUT` in the actual runtime whitelist and making persisted body clearing target-only. No database schema, Android permission, iframe sandbox, CSP, native bridge, or unrelated maintenance code changed.
- Test-first evidence: the new protocol, actual-runtime, and ReaderPage regressions failed before implementation. The runtime tests execute `runtimeSource` directly and observed rejected cancellation, malformed clear acceptance, full-history clearing, and loss of a concurrent draft.
- Final focused verification on the revised source: TypeScript passed; Vitest 65/65 in 4 files; Playwright 2/2 for the body/note clearing test across desktop Chromium and tablet portrait; production build passed with the existing large-chunk warning. The browser test now also verifies cleared body strokes stay absent after reload and that undo/redo still works.
- The full Vitest, full Playwright, review-script, and Kotlin suites were not rerun because the change is confined to the reader protocol/runtime and its focused tests. Earlier `595ac8e` results remain historical evidence for the previous candidate and are not presented as results for this revision.
- The previous `595ac8e` APK and full review ZIP are retained separately. The revised `0.6.1-alpha` code `2` APK was finally built from `9fadf2a20398137c423a538864e8f8d36811b55b` with build identity `9fadf2a-bad0eb181172`; independent `scripts/verify-apk.ps1` verification passed package/version, non-debuggable status, permissions, long-term certificate, zipalign, and packaged assets. The exact APK SHA-256 is recorded only in the ignored sidecar and final report.
- The revised delivery uses a small incremental review package for `595ac8e..9fadf2a`, including the focused `9fadf2a^..9fadf2a` diff and related source/tests. The full historical ZIP was not regenerated. No emulator UI traversal or additional emulator installation was performed for the revised APK.
- Execution record: single agent; started `2026-12-11T23:59:41+08:00`. Work included one protocol-barrier design correction before the explicit cancellation receipt, focused test stabilization, one final signed build, APK verification, documentation closeout, and incremental packaging. No full-suite repetition was performed. Approximate total wall-clock time was 55 minutes.

## Maintenance 0.6.1 Confirmation Dialog Fix (2026-12-11)

- Scope: replace suppressed JavaScript confirmations for document deletion, non-current revision deletion, body annotation clearing, and independent-note page clearing; add Android back handling; preserve transactions, cascade behavior, current-version protection, and undo.
- Final sequential automated verification: TypeScript passed; Vitest 256/256 in 28 files; review-script tests 10/10; Playwright 145 passed with 1 intentional skip across desktop Chromium and tablet portrait; Kotlin native tests 29/29 in 8 files; production build passed with the existing large-chunk warning; `git diff --check` passed.
- Focused development tests observed the new Android back coordinator failing before implementation, then passing. Library/reader unit tests cover confirmation, cancellation, duplicate submission, target revalidation, current-version protection, failure retry, active-input cancellation, pending persistence, and undo.
- Playwright tests now operate the actual React dialog instead of `dialog.accept`. They cover document/revision deletion, cancellation, retry, isolation, reload persistence, body/note clearing, cancellation, and undo.
- E2E stabilization rework: the new tablet note test initially sampled the drawer before its animation completed and then attempted to close a desktop sidebar through a drawer-only button. The helper now waits for animation and selects the real close path; four focused desktop/tablet repeats passed before the final full run.
- An earlier Gradle/Vitest parallel run produced two transient `window is not defined` teardown errors in `NoteCanvas`; isolated and final sequential Vitest runs were clean. No production change was made for that timing fluctuation.
- The private medical sample was supplied through `STUDYHTML_TEST_TEXTBOOK`; it was not copied into Git or the review package. No test result from another commit or build is substituted for this candidate.
- Signed APK: source commit `595ac8eb594977d9544d0fd80da4a4fd02502a0a`, build identity `595ac8e-03d4e6a6e35d`, package `com.studyhtml.app`, version `0.6.1-alpha`, version code `2`. `scripts/verify-apk.ps1` passed package/version, non-debuggable, permission, certificate, zipalign, and asset checks. The old and new APK certificates both match `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380`; the accepted `0.6.0-alpha` APK remains unchanged.
- Review package: `review-artifacts/StudyHTML-0.6.1-alpha-maintenance-0.6.1-review.zip`, generated from `595ac8e` against base `f44bfde`. Extraction verification passed 191 files and 190 SHA-256 entries with build identity `595ac8e-03d4e6a6e35d`.
- Emulator smoke: covering installation returned `Success`, code `2` launched, and the crash buffer had no `com.studyhtml.app` entry. Pre/post-update synthetic backups retained identical counts and stable identities. Retained manual observations and the exact pending MatePad items are recorded in `docs/android-acceptance.md`.
- The user changed the acceptance strategy during the task: remaining manual UI flows were transferred to MatePad rather than pursued through further emulator screenshot/click loops. No uncompleted emulator flow is reported as passed.
- Execution record: single agent; start `2026-12-11T18:28:43+08:00`. Implementation and automated verification ran until the source commit at `19:55`; signed build and covering-update backup comparison ran until about `20:32`; retained emulator observations continued until the user stopped manual UI traversal at about `23:15`; delivery packaging and documentation ran from about `23:15` to `23:38`. Total wall-clock time was approximately 5 hours 10 minutes. Rework was limited to E2E stabilization and the documented transient test teardown errors; no production rework or duplicate final build was performed.

## Final Archive And Milestone D Acceptance (2026-12-10)

- Accepted APK source commit: `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`.
- Accepted build identity: `d2b6a99-43da4d445027`; package `com.studyhtml.app`; version `0.6.0-alpha`; version code `1`.
- ChatGPT's independent milestone-C source/APK security review returned a conditional pass.
- Milestone D MatePad acceptance returned a conditional pass for personal daily trial on 2026-12-10. The 17-item checklist had 16 completed items and one accepted experience limitation: occasional slight lag during initial loading and body handwriting.
- Category results: installation/offline 3/3; textbook/writing 5/6; data safety 5/5; diagnostics 3/3.
- Verified physical flows include first offline launch, medical import, seven interactions, formulas, sidebar layout, independent notes, rotation, stroke persistence, force-stop recovery, JSON import/export, and original PWA-backup migration.
- ChatGPT reviewed the user-provided diagnostic JSON and agreed to personal daily use. Measurements and sampling limits are archived in `docs/android-acceptance.md`.
- This archive changes documentation only. It does not modify the APK, certificate, ignored sidecar, or review package, and it does not rerun tests, builds, signing, installation, or review-package generation.
- Archive verification passed: only documentation files changed; the pre-archive HEAD and ignored sidecar matched the accepted source/build identity; the delivered APK hash was not copied into tracked documentation; no stale current pending-review/acceptance statements remained; and `git diff --check` passed. Earlier automated counts remain historical evidence tied to their stated source commits; they are not presented as fresh runs from this archive commit.
- Execution record: single-agent archive with parallel read-only inspection; no subagents were started. Elapsed time was not separately measured. Rework was limited to documentation wording consistency; no code, build, or artifact rework occurred.

## Milestone C Whole-Branch Review Fixes (2026-12-09)

The whole-branch review found no Critical issue and three Important issues: native transfer lifecycle coverage, picker startup failure cleanup, and avoidable large-file copies. Focused regressions were observed failing before implementation and passing afterward.

Final delivery verification on review-fix source `a14f2b8`:

- TypeScript passed; Vitest 245/245 in 28 files; review-script tests 10/10; Kotlin native tests 25/25 after `--rerun-tasks`; production build passed with the existing large-chunk warning; `git diff --check` passed.
- Playwright was rerun on the final review-fix source: 137 passed, 1 intentional skip, 0 failed.
- The signed APK passed package/version, non-debuggable, permission, certificate, zipalign, and packaged-asset verification.
- Clean MuMu QA on `991bf0c` used airplane mode `1` and active default network `none`, restored 17 records with 0 conflicts, exported 2 strokes with stable IDs through SAF, reached `STOPPED` 434 ms after Home, and reopened after force-stop with the persisted stroke visible.
- No application crash or native-bridge error was observed. At that point, independent milestone-C review and MatePad physical acceptance remained open; the 2026-12-10 archive section records their later conditional results.
- A scoped re-review closed the previous three Important and four Minor findings. The `991bf0c` review ZIP verified after extraction with 208 files and 207 SHA-256 entries, build identity `991bf0c-43da4d445027`; the accepted package was subsequently generated from `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`.

| Suite | Result On Review-Fix Source |
| --- | --- |
| TypeScript | `npm.cmd run typecheck` passed |
| Vitest | 245/245 passed in 28 files |
| Review-script tests | 10/10 passed |
| Playwright | 137 passed, 1 intentional skip, 0 failed |
| Kotlin native tests | 25/25 passed after `--rerun-tasks` |
| Production build | Passed; existing large-chunk warning retained |
| Diff check | `git diff --check` passed |
| Medical HTML SHA-256 | Private local sample; identifying hash retained only in the original repository |

- HTML, backup, legacy JSON, revision, and diagnostics exports now share one Android transfer guard covering selection, chunk transfer, parsing, and failure cleanup. Lifecycle acknowledgement waits for that guard to become idle.
- Picker launch failures clear `pendingImport`/`pendingExport` for every startup exception, preventing permanent `bridge_busy`; successful launches retain pending state.
- Import SHA-256 is incremental over received chunks. Export UTF-8 byte counting, chunk encoding, and SHA-256 are incremental; no whole-file `TextEncoder` result or whole-file reread is created.
- Android backup checks UTF-8 byte length directly and does not allocate a duplicate Blob. Web backup keeps its existing Blob download path.
- Bridge integrity verification no longer depends on `crypto.subtle`; the incremental SHA-256 implementation is checked against Node SHA-256 for empty, block-boundary, and multi-chunk inputs.
- Id-less native failures are accepted only for explicit `forbidden`/`stale_view` security responses. Unrelated id-less failures cannot reject the active request.
- Review-package notes now correctly state that generated Web `dist/` assets are included and checksummed.
- No independent milestone-C review or MatePad physical acceptance was claimed by this 2026-12-09 verification section.

## Milestone C Lifecycle And SAF Hardening (2026-12-09)

Hardening source commit: `10c32f593313c2b63f60e4104950943d057573ae`. The final documentation commit changes no runtime source; final APK and review ZIP are rebuilt from the delivered HEAD and identified by the ignored artifact sidecar.

| Suite | Result On `10c32f5` |
| --- | --- |
| TypeScript | `npm.cmd run typecheck` passed |
| Vitest | 237/237 passed in 27 files |
| Review-script tests | 10/10 passed |
| Playwright | 137 passed, 1 intentional skip, 0 failed |
| Kotlin native tests | 23/23 passed after `--rerun-tasks` |
| Production build | Passed; existing large-chunk warning retained |
| Diff check | `git diff --check` passed |
| Medical HTML SHA-256 | Private local sample; identifying hash retained only in the original repository |

- Android `onStop()` no longer waits on the UI thread. `onDestroy()` defers WebView destruction until lifecycle requests settle or the five-second safety timeout expires.
- Lifecycle ACK is sent only after active transfers settle and the final-save attempt completes, including failure paths. Successful lifecycle saves release ReaderPage, NoteCanvas, and runtime input locks.
- Native close completion is idempotent, replies before tracker completion, survives close-action exceptions, and cleans up transfer/listener state even when one revocation step fails.
- Fatal navigation closes and clears the native bridge before destroying the WebView; pause/stop always call their superclass methods.
- Diagnostics use `WebView.getCurrentWebViewPackage()` for the actual provider/version, with guarded legacy fallback.
- The TypeScript bridge has a `randomUUID` fallback. Later review fixes replaced whole-file digest rereads and whole-string export encoding with incremental hashing and bounded UTF-8 chunks.
- SAF export rejects a non-empty destination before opening it with `"wt"`, preventing truncation of existing user files.
- The five-second destruction timeout remains a potentially lossy fallback for abnormally slow transfers or saves; no lossless claim is made.
- No MatePad physical acceptance or independent milestone-C source/APK security review was claimed by this 2026-12-09 hardening section.

Current-source debug emulator QA on MuMu Android 12 / API 32 with WebView `110.0.5481.154.1`:

- Confirmed airplane mode `1` and active default network `none` before offline launch.
- Restored the synthetic v1 backup with 17 records, 0 conflicts, and 1 local document.
- Confirmed the persisted five-point stylus stroke was visible after reopen.
- Observed `CANCEL_UPDATE_PREPARATION` after both pause and stop final-save preparation.
- Measured Home to `STOPPED` at 543 ms.
- Created and saved a new Android stylus stroke after returning from the background.
- Force-stopped, cold-launched, reopened, and confirmed both strokes remained visible.
- Restored `scrollY=200` exactly after force-stop, cold launch, and reopen.

## Milestone C.5 Final-Candidate Verification (2026-12-09)

Final-candidate source commit: `5ce09bec435526bb62f3e7ccb32a4982719d3e20`; build identity `5ce09be-8497d63a26f6`. This historical candidate was superseded by `10c32f5` and the later review fixes; delivered artifacts embed the final HEAD.

| Suite | Result On `5ce09be` |
| --- | --- |
| TypeScript | `npm.cmd run typecheck` passed |
| Vitest | 235/235 passed in 26 files |
| Review-script tests | 10/10 passed |
| Playwright | 137 passed, 1 intentional skip, 0 failed |
| Kotlin native tests | 9/9 passed after `--rerun-tasks` |
| Production build | Passed; existing large-chunk warning retained |
| Diff check | `git diff --check` passed |

- Branch: `codex/phase5-regression-0.5.3`; B.1 final HEAD: `b81b0bbac92b64dcc1a54612388470a68783f795`.
- Package `com.studyhtml.app`, version name `0.6.0-alpha`, final version code `1`, fixed origin `https://appassets.androidplatform.net/assets/www/index.html`.
- Signing certificate SHA-256: `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380`.
- The signed `versionCode=1` candidate built from `5ce09be` passed signature, zipalign, package/version, non-debuggable, permission, and required-asset verification. It has no INTERNET permission and only the app-local dynamic-receiver permission.
- Emulator QA used version codes `1` through `5`; delivered code remains `1`.
- The milestone-C review ZIP generated from `5ce09be` verified after extraction with 196 files and 195 SHA-256 entries; its manifest records build identity `5ce09be-8497d63a26f6`.
- The exact delivered APK SHA-256 and final source HEAD are recorded only in the ignored `artifacts/android/StudyHTML-0.6.0-alpha.json` sidecar. No APK hash is recorded in this tracked report.

## Milestone C.5 Earlier Signed-Candidate Emulator Evidence (2026-12-09)

- Environment: MuMu Android 12 / API 32, ADB endpoint `127.0.0.1:16448`, WebView provider `com.android.webview`, version `110.0.5481.154.1`.
- Clean reinstall: the signed `versionCode=1` candidate from `5ce09be` was cleanly uninstalled and reinstalled on MuMu. Airplane mode was `1` and the active default network was `none`; the APP launched offline into the library.
- Restore and persisted stylus evidence: the candidate restored the synthetic v1 backup, which reported 16 records and 0 conflicts and left 1 local document. Reopening the document showed the persisted five-point stylus body stroke.
- Earlier emulator evidence separately recorded a newly created five-point stroke surviving library return, reopen, force-stop, cold launch, and reopen. That earlier flow is not presented as a new `5ce09be` observation.
- Earlier covering-update evidence: the pre-update SAF v1 backup contained 1 document, 1 revision, 5 anchors, 2 strokes, 6 note pages, 1 progress record, and 1 settings record.
- Earlier covering-update evidence: `versionCode=2` was built from the same source and signing identity and installed with `adb install -r`. The document and stroke remained visible. The post-update SAF backup had the same counts as v1.
- Earlier update identity comparison: document IDs, revision IDs, stroke IDs, progress document IDs, anchor ID, `scrollY`, and `ratio` were identical before and after the update.
- Additional emulator flows previously recorded include corrupt-backup rejection, conflict preservation, lifecycle saving, and SAF picker behavior.
- The unchanged medical HTML and its identifying SHA-256 remain only in the original development repository.
- Earlier diagnostic medical evidence: 7 interactions, 86 headings, 3 Canvas elements, 493 SVG elements; all seven course demos produced observable changes; MathJax `3.2.2` reported 449 containers and 0 errors.
- One 33-point Android stylus body stroke survived returning to the library and reopening the medical document.
- A SAF-exported backup contained the medical document, revision, anchors, stroke, 59 medical note pages, reading progress, and settings.
- The earlier medical import timeout did not reproduce in the diagnostic package. Native reads completed in hundreds of milliseconds; root cause remains unconfirmed, no timeout or bridge behavior was changed, and no fix is claimed. Temporary diagnostic logs and release WebView debugging were removed.

## Milestone C.5 Controller Closeout And Remaining Gates

The earlier `5ce09be` controller closeout was superseded by the `10c32f5` lifecycle/SAF hardening and the subsequent whole-branch review fixes. `versionCode=1`, the clean Web output, and the milestone-C review ZIP were subsequently generated from accepted source `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`; the clean-install/offline smoke check is complete; the review ZIP is extract-verified; and the exact APK SHA-256 and accepted source HEAD are recorded only in the ignored artifact sidecar.

At that controller closeout, the remaining milestone-C gates were independent source/APK security review and later user-authorized MatePad physical acceptance. Both subsequently reached conditional results recorded in the 2026-12-10 archive section.

No MatePad physical acceptance, independent milestone-C review, remote push, main merge, or Netlify deployment had occurred at that controller closeout. Automated tests, emulator evidence, independent review, and physical acceptance remain separate states.

## Milestone C.1 Environment Evidence (2026-12-08)

- B.1 final HEAD: `b81b0bbac92b64dcc1a54612388470a68783f795`; clean build identity: `b81b0bb-3881febd0501`.
- ChatGPT B.1 independent re-review: conditional pass allowing C; Web/PWA release remained pending at that time, while later Android milestone-D acceptance is recorded in the 2026-12-10 archive section.
- Windows 11 / PowerShell. Initial environment had Java 8 only and no Android SDK/Gradle on PATH.
- Installed outside the repository: Temurin JDK 17.0.21.1+2, Gradle 8.9, Android SDK platform 35, build-tools 35.0.0, platform-tools 37.0.3, command-line tools 12.0.
- `java -version`, `gradle --version`, and `sdkmanager --list_installed` completed successfully.
- MuMu Android 12/15 installations and adb were found in the installed emulator directory; no device was running at inspection time.
- No Android build, emulator installation, signing, independent C review, or physical MatePad result is claimed by this environment record.

## Milestone B.1 Verification (2026-12-08)

- Branch: `codex/phase5-regression-0.5.3`. B.1 base: `363c679`; implementation source later committed as `ed5b8a4`. The verification build was made from the same source tree before documentation commit, so its embedded identity was a dirty-tree identity. A clean final-HEAD build is generated after documentation commit and its identity is recorded in the B.1 manifest.
- Environment: Windows / PowerShell, Node.js 24.21.0, Vitest/jsdom/fake-indexeddb, Playwright Chromium desktop and tablet-touch viewport. No MatePad hardware test was run.
- `npm.cmd run typecheck`: passed, 0 TypeScript errors.
- `npm.cmd run test`: 205 passed in 23 files, 0 failed, 0 skipped.
- `npm.cmd run test:review`: 5 passed, 0 failed, 0 skipped.
- `npm.cmd run build`: passed; Vite retained its existing chunk-size warning (main JS approximately 577.33 kB). This pre-documentation build was used by Playwright.
- `npm.cmd run test:e2e -- --reporter=line`: 137 passed, 0 failed, 1 intentional skip across two projects.
- `git diff --check`: passed. `Get-FileHash -Algorithm SHA256` on the supplied medical HTML matched the identifying hash retained only in the original repository.
- New regressions cover update-save ordering/failure, latest progress and pending strokes, active input, cache-version isolation, lost iframe unload, duplicate load confirmation, and review-package source inventory/build identity. Script tests observed the missing policy module before implementation, then passed. PWA and iframe focused browser tests were also run during development; the full Playwright result above supersedes those partial counts.
- A final race check after the first clean package found that a late `PROGRESS` message could schedule a save after update preparation. A focused unit test failed with the unwanted write, then passed when the parent began ignoring late progress during the locked interval. Full typecheck, 205 unit tests, 5 review-script tests, production build, and 137-pass/1-skip Playwright suite were rerun against this source. The earlier B.1 ZIP/build identity was invalidated and must be replaced after committing this fix.
- Remaining: extracted B.1 ZIP inventory/hash verification after final commit, independent ChatGPT re-review, and Web/PWA MatePad physical acceptance. The latter is not required for this B.1 handoff and is not marked passed.

The milestone-B ZIP had 149 matching checksums but omitted two tracked source files. Its hash check is historical evidence only; B.1 adds a complete tracked-file inventory and extracted-package verification.

## Date And Environment

- Date: 2026-12-08
- OS: Windows
- Shell: PowerShell
- Node.js: 24.21.0
- Unit tests: Vitest + jsdom + fake-indexeddb
- Browser tests: Playwright Chromium
- Viewports: desktop Chromium and tablet portrait

## Automated Results

Historical milestone-B candidate evidence follows. ChatGPT has since completed the B review and requested B.1 follow-ups; the B.1 record above is current. This is not a formal release.

Final verification commands:

```powershell
npm.cmd run typecheck
npm.cmd run test
npm.cmd run build
npm.cmd run test:e2e -- --reporter=line
```

| Suite | Result |
| --- | --- |
| Vitest | 192 passed across 23 files |
| TypeScript + Vite build | Passed; `dist/` generated |
| Playwright | 131 passed, 1 intentionally skipped across desktop Chromium and tablet touch viewport |

The production build passes. Vite reports the existing single-chunk size warning because the minified JavaScript bundle is approximately 571.22 kB; this is a warning, not a build failure. The pre-change v0.5.2 baseline was 161 Vitest tests and 115 Playwright passes with the same single skip; details and hashes are in `docs/regression-baseline.md`.

### Milestone B Regression Additions

- Dynamic viewport fallback keeps the reader at the visual viewport height when `dvh` declarations are ignored, across four sidebar combinations and portrait/landscape layouts.
- Body SVG overlay geometry follows content shrinkage with and without strokes, without preserving stale `scrollHeight`.
- Stroke and progress ownership validation succeeds without reading full revision HTML records.
- Navigation to `/offline.html` cannot replace the cached application shell.
- Unexpected iframe navigation revokes the only communication channel and does not reissue session/nonce credentials.
- Diagnostics report CSS/API capabilities, visual-viewport bottom gap, reserved WebView identity, and multiple bounded scene markers in one export.

The final post-commit build identity and archive hashes are recorded in `review-artifacts/milestone-b/manifest.json` and the delivery report. Automated results do not imply independent review or physical-device acceptance.

Review-package validation: the ZIP opened successfully, contained 150 entries, and all 149 files listed in `SHA256SUMS.txt` matched after extraction. No `.git`, dependency/cache directories, private database, signing material, or duplicate medical textbook was present.

## Browser Coverage

The Playwright suite verifies:

- The supplied medical notebook imports without external-resource false positives.
- MathJax produces rendered output.
- All seven course demos respond to input.
- Safe mode blocks scripts, frames, refresh, event handlers and non-fragment link navigation.
- Trusted Canvas and SVG fixtures execute their original scripts.
- Body and note strokes persist after reload.
- Strokes remain isolated between two documents.
- Portrait drawers and landscape side panels switch correctly.
- Landscape TOC and notes panels collapse independently and expand the document.
- Collapsing both side panels leaves the document stage at full workspace width; fixed layout uses `min(1180px, stage width)` instead of a centered 980 px frame.
- When both side panels are collapsed, the fixed iframe uses `width: 100%` and fills the stage instead of retaining the 1180 px cap.
- Reader readiness is published before delayed MathJax startup completes, while MathJax and font completion still schedule a later render.
- A large inline MathJax bundle remains inert until after `READY`, then executes in source order without blocking the initial reader shell.
- Read mode creates no annotation SVG/input layer; write mode creates them on demand, and refresh restores only runtime anchors referenced by saved strokes.
- Existing revisions open without a second full HTML analysis parse, and prepared templates are reused with fresh session/nonce values.
- Scroll progress reuses cached heading offsets; a 300-heading regression stays below 20 layout reads after warm-up instead of scanning 301 headings.
- Progress-ratio changes update the progress bar directly without rerendering the reader while the active anchor is unchanged.
- Note draft pointer bursts schedule one animation-frame render, and committed note strokes remain memoized.
- New body strokes append to the existing SVG overlay without rebuilding committed stroke nodes.
- Rapid body strokes share IndexedDB transactions through the 50 ms commit batcher.
- Medical documents without legacy strokes do not create empty legacy SVG layers.
- Finger touch remains scroll-only when touch drawing is off in write and smart modes.
- Body pen strokes render before pointerup.
- Body `pointercancel` discards the active stroke without persisting it.
- Body strokes remain attached to their anchor while scrolling.
- New body strokes keep their anchor-relative offset when anchor width and font size change.
- Body strokes hide when their anchored content is collapsed and return to the same offset when expanded.
- Strokes written on nested blocks inside collapsible content do not fall back to a visible ancestor anchor.
- Existing ancestor-anchored strokes hide when their original writing position is collapsed.
- Panels toggled through the native `hidden` attribute stay isolated even without `aria-controls`.
- Strokes written outside a collapsed panel keep their offset when it expands, including after refresh.
- Existing section-anchored strokes outside a collapsed panel do not stretch when it expands.
- Active body drawing reuses committed stroke nodes.
- The body stroke layer is absolutely positioned inside the document content.
- Body strokes keep following the paragraph when animation-frame rerendering is suspended.
- Eraser size is adjustable and its document cursor is visible.
- Body eraser hit testing remains accurate after the document scrolls.
- A failed body deletion restores the stroke and preserves earlier undo history.
- Note pages follow outline selection and remain isolated after reload.
- Manual note-page selection is restored after refresh.
- Note-page reconciliation stays scoped to the active document, revision and page.
- Committed note strokes are not rerendered while a new draft is sampled.
- Stroke write failures roll back only affected IDs, preserve unrelated undo/redo history, and block unsaved navigation.
- A note write failure before iframe `READY` remains visible as a save failure.
- Concurrent progress flushes cannot requeue an older reading position after a newer position saves.
- LAN HTTP import works when `crypto.subtle` is unavailable.
- The library page displays candidate version `0.5.3-dev`.
- Standard, generic and legacy adapters select the expected structure and outline.
- Complex unstructured HTML uses fixed-region body annotation and keeps independent notes available.
- Library course, search, favorite and review filters combine correctly, and metadata management works.
- Reader document switching preserves per-document progress and isolation.
- Immediate document switching does not overwrite restored progress with an initial zero.
- `pagehide` flushes the latest reading position before reload.
- TOC folding hides only the selected branch and keeps later siblings visible.
- Fixed/adaptive layout toggles and notes-width calculations work.
- The tablet header keeps the document switch, save status and actions inside the viewport.
- Standalone legacy JSON accepts matching identities, rejects unknown or repeated imports, never writes to another document, and namespaces migrated stroke IDs by document.
- Migrated legacy strokes render and can be erased through their original anchor layers.
- Duplicate source IDs are normalized and generic/legacy roots follow explicit priority.
- Management dialogs wait for persistence and remain open with an error on failure.
- Document-level favorite/review overrides can clear aggregate knowledge-point flags.
- Search normalizes multiple terms and combines them with course, favorite and review filters, announces result counts and renders an empty state.
- Review states persist after reload, move between due/learning/mastered filters and navigate to the selected knowledge point.
- JSON backup round-trips documents, revisions, anchors, strokes, note pages, text notes, study states, progress and settings.
- Invalid backup validation leaves local documents and strokes untouched, and a failed restore transaction rolls back every table.
- Backup export uses one consistent read transaction, rejects newer database versions and enforces the 100 MB limit.
- Restore reports conflicts, supports keep-local and keep-backup strategies, preserves unmatched local rows and resolves progress conflicts by document/revision.
- Progress IDs that collide with unrelated local rows are remapped instead of overwriting local data.
- Duplicate semantic study states are rejected in backups, merged during legacy import and reconciled during v4 migration and restore.
- Revision import, switching, isolation and confirmed deletion preserve old annotations and restore version-specific trust/runtime metadata.
- Dexie v2 data upgrades to v3 without losing documents, strokes, note pages or progress.
- Dexie v3 data upgrades to v4 without dropping unmatched rows, backfills revision metadata, merges duplicate study states and allows per-revision progress.
- Orphan note-page warnings wait for runtime `READY`.
- The Web App Manifest is served as `application/manifest+json` and declares root scope, standalone mode and required icon purposes.
- Netlify deployment headers declare the manifest MIME type, keep the Service Worker updateable and make hashed assets immutable.
- The production Service Worker registers at root scope, activates and precaches the shell, offline page, icons and hashed assets.
- Offline refresh restores the application from cached `index.html` and hashed JS/CSS while preserving imported documents and strokes in IndexedDB.
- Cache Storage contains no user HTML marker, JSON or blob entries.
- Navigation without a cached shell displays the explicit offline error page instead of a blank page.
- A new cache version waits for confirmation, disables updates during a settings write, reloads only after confirmation and preserves IndexedDB.
- LAN HTTP remains non-secure, does not register a Service Worker and still imports and reads local HTML.
- Tablet touch controls, including the note-page selector and landscape notes resizer, meet the 44 px target check; the desktop-only touch-target case is intentionally skipped.
- Diagnostics stay hidden and inactive until the user opens the panel and presses Start.
- Diagnostic reports capture build/runtime identity, loaded asset hashes, Service Worker/cache state, import/READY/MathJax timing, inner and outer geometry, node/render counters, frame/long-task statistics, pointer aggregates and database queue timings.
- Diagnostic exports exclude textbook text, file names, stroke IDs, stroke coordinates and note contents.
- Starting diagnostics in an already open reader does not reload the iframe.
- Both-collapsed diagnostic geometry checks the workspace, stage, scroll container and iframe bottom coordinates instead of checking width alone.

## Performance Findings

The following historical local Chromium diagnostics with 4x CPU throttling were collected before and after the v0.5.2 reader optimization. Milestone A did not change the layout or handwriting algorithms and does not claim a new performance improvement:

- 500 synthetic body strokes improved from approximately 5.9 s to 2.2 s.
- A 20-frame scroll after 500 strokes completed in approximately 80 ms.
- Lazy legacy layers reduced the medical document DOM from 20,708 to 20,657 nodes by avoiding 51 empty SVG layers.
- The improvements come from incremental stroke DOM updates, 50 ms transactional write batching, early reader readiness and lazy legacy-layer creation.

The `0.5.2` medical-document profile used the same local Chromium 4x CPU throttle:

- Reader-ready time improved from approximately 3.8 s to 3.2 s.
- Reopening an existing document improved from approximately 3.4 s to 1.75 s.
- Ten scripted pen strokes completed in approximately 1.34 s; twenty panel/button clicks completed in approximately 0.86 s.
- A three-second native scroll produced 23 progress messages without scroll-time long tasks in the captured profile.
- The both-collapsed 1440 px layout produced a 1416 px iframe inside the 1440 px stage, with no centered blank margin.
- The medical document contained 20,655 nodes after lazy runtime setup and MathJax rendering.

These numbers are local diagnostics, not Huawei MatePad hardware results. MathJax still performs one initial layout task after reader readiness on this document; the checklist keeps real-device formula startup and long-reading performance open.

## 0.5.3-dev Milestone A

This section preserves the milestone A state and evidence at that time. Milestone B results above supersede its temporary remaining-work list.

### Baseline

- The complete v0.4.0 source and build baseline is missing. Before preservation, Git contained only `beb6cb3`, `f0dbd62` and `ca3d317`, with no tags or alternate worktrees; `beb6cb3` is titled `chore: release 0.2.1`.
- The pre-change v0.5.2 working tree, uncommitted patch and `dist/` were preserved under the ignored `.baselines/v0.5.2-20261208-pre-regression/` directory.
- The pre-change working tree was reconstructed as standalone baseline commit `cdba316`; Milestone A changes remain a separate diff from that commit.
- The medical HTML and its identifying hash remain only in the original development repository.
- Fresh v0.5.2 results: 161 Vitest passes, production build passed, 115 Playwright passes and 1 intentional skip.

### Diagnostic Implementation Findings

71. **MathJax completion could be missed when recording started in the library**
    - Root cause: runtime diagnostics were enabled only by a React effect after `READY`; MathJax could finish before that effect ran.
    - Evidence: the first diagnostic browser run recorded `runtime-ready` but not `runtime:mathjax-complete`.
    - Fix: send the validated diagnostics toggle on the transferred channel immediately after iframe load, before runtime initialization, while retaining the post-ready effect for later start/stop changes.
    - Files: `src/components/ReaderPage.tsx`, `src/runtime/reader-runtime.js`, `src/core/protocol.ts`.
    - Regression: `tests/e2e/diagnostics.spec.ts` starts in the library, imports the medical HTML and requires the MathJax completion event plus inner/outer geometry.

72. **Quick sidebar changes could fall between one-second layout samples**
    - Root cause: outer geometry was captured on record start, resize/orientation and a one-second interval, but not on React sidebar/layout state changes.
    - Evidence: the first reader-local diagnostic run collapsed both panels and stopped before the next interval, producing no collapsed outer snapshot.
    - Fix: recapture outer geometry when TOC, notes or fixed/adaptive layout state changes.
    - Files: `src/components/ReaderPage.tsx`, `src/diagnostics/layout.ts`.
    - Regression: the reader-local diagnostic test collapses both panels and requires a matching outer snapshot without reloading the iframe.

73. **A dirty Git marker alone could not distinguish candidate builds**
    - Root cause: `beb6cb3-dirty` remains unchanged across different uncommitted source states.
    - Fix: append a deterministic SHA-256 fingerprint of source, public assets and build configuration to the Git identifier.
    - Files: `vite.config.ts`, `src/build-info.ts`, `src/diagnostics/environment.ts`.
    - Regression: build-info and diagnostic environment tests require a non-empty version/build identity; browser reports require a non-`dev` build ID.

74. **Same-origin navigation could overwrite the cached application entry**
    - Root cause: `public/sw.js` caches every successful same-origin navigation response as `index.html`.
    - Status: recorded only. Milestone A does not mix an unverified Service Worker behavior change into diagnostic work.
    - Follow-up: restrict Shell replacement to the confirmed application entry and add a separate regression before changing it.

### Geometry Evidence

At 1284×834 with fixed layout and both sidebars collapsed, the iframe bottom was 822 and the workspace bottom was 834 in both desktop Chromium and the tablet touch viewport. The 12 px difference is the designed `.document-scroll` padding. This did not reproduce the reported lower-half blank area, so the physical-device root cause remains open.

Screenshots:

- `docs/evidence/phase5-regression/both-collapsed-desktop.png`
- `docs/evidence/phase5-regression/both-collapsed-tablet-viewport.png`

### Historical Remaining Work At Milestone A

- Milestone B: use MatePad reports to classify the vertical blank as external iframe, internal document geometry or compositing, then apply and test the smallest verified fix.
- Milestone C: profile import, scrolling, body drafting, note drafting, erasing and database queues on the same device and data before optimizing.
- Milestone D: rerun all accepted PWA, offline, persistence, interaction and handwriting checks after each fix.
- Milestone E: physical MatePad acceptance and diagnostic JSON review were still pending at that historical point; Android milestone D later reached a conditional personal-trial result recorded above.

## Failures Found And Fixed

1. **JavaScript serialization corruption**
   - `XMLSerializer` escaped `&&` to `&amp;&amp;`, breaking MathJax and the reader runtime.
   - Fixed by using HTML serialization and adding a regression test.

2. **Opaque-origin initialization delivery**
   - Sending the initial `postMessage` to the parent origin did not reach the opaque-origin sandbox frame.
   - Fixed by delivering with `*` while retaining source, origin, session and nonce validation in the receiver.

3. **Chromium nonce hiding**
   - Chromium omitted the runtime nonce from `outerHTML`, so static-mode CSP blocked the trusted runtime.
   - Fixed by inserting the runtime script after serialization with its nonce intact.

4. **Drawer stacking covered the first usable control**
   - The portrait drawer rendered below fixed header, toolbar and notice layers, covering the first TOC button and the top of the note canvas.
   - Drawers and their scrim now share the top modal layer. The first control and note canvas are usable, and tapping the scrim closes the drawer.

5. **External-resource false positives**
   - CSS `url()` scanning included JavaScript strings and reported MathJax internals as resources.
   - Fixed by scanning only `<style>` and `style` attributes, with a regression test.

6. **Landscape panel toggles did not collapse the grid**
   - Toggle state only changed button classes; the CSS grid kept fixed side tracks.
   - Added explicit collapsed grid tracks and column placement so the document expands without moving into a zero-width column.

7. **M-Pencil input could be rejected as touch**
   - Touch input was only accepted when the finger-drawing toggle was enabled.
   - Write mode applies `touch-action: none` and uses a transparent input layer. The iframe anchor lookup now receives explicit pointer coordinates. Touch input remains gated by the finger-drawing toggle because pressure cannot reliably distinguish fingers from styluses.

8. **Eraser radius and cursor were missing**
   - The hit radius was hardcoded to 12 and there was no visible erase position.
   - Added an 8–80 size setting, protocol message, circular cursors, and radius-based hit testing in both body and note surfaces.

9. **Independent notes were not associated with outline items**
   - Import created only one note page and strokes had no page identity.
   - Added per-outline note pages, `notePageId` on note strokes, legacy migration, lazy page creation for existing documents, and automatic page selection.

10. **LAN HTTP import failed because `crypto.subtle` was unavailable**
    - Non-secure HTTP origins do not expose Web Crypto `subtle`, but import always called `crypto.subtle.digest`.
    - Added a pure TypeScript SHA-256 fallback and regression coverage for empty, single-block and multi-block inputs, plus a browser test with `crypto.subtle` disabled.

11. **Finger touch was treated as a stylus**
    - Touch pointers commonly report pressure `0.5`, so pressure alone cannot distinguish a finger from a stylus.
    - Touch input is now accepted only when “手指书写” is explicitly enabled; pen input remains accepted in write and smart modes.

12. **Body strokes were saved but not visible during writing**
    - The runtime rendered only committed strokes and omitted the active draft.
    - Active pen strokes are now included in the SVG overlay on every sampled move.

13. **Anchored body strokes drifted while scrolling**
    - Anchor mapping subtracted the content top and then treated the result as a viewport coordinate.
    - Mapping now uses `anchorRect.top + anchorY`, keeping the stroke attached to its paragraph or section.

14. **Body strokes still drifted during real-device touch scrolling**
    - The SVG overlay was fixed to the viewport and relied on per-scroll `requestAnimationFrame` rerendering.
    - Huawei touch scrolling could advance the document before the rerender, making strokes appear detached.
    - The overlay is now absolutely positioned inside the content container and scrolls natively with the document. `ResizeObserver` updates its size after layout or MathJax changes.
    - Regression tests verify the overlay parent and positioning, and verify native scrolling while animation-frame rerendering is suspended.

15. **No visible deployment version indicator**
    - Added release version `0.1.1` to the library header with a component test.

16. **Body eraser stopped matching strokes after native scrolling was introduced**
    - Stroke rendering moved to content document coordinates, but eraser hit testing still used viewport coordinates.
    - Eraser input is now converted with the same content-relative coordinates as stored stroke points.
    - Added a regression test that scrolls the document, uses an 8 px eraser, and verifies the visible body stroke is removed.

17. **Standard chapter outline included the whole body**
    - Marked chapters used `textContent`, so directory entries repeated all body text.
    - Standard outline labels now prefer `data-study-label` or the first nested heading, with unit and browser regression coverage.

18. **TOC folding misclassified later sibling branches**
    - Child detection scanned the entire remaining outline instead of stopping at the next sibling or ancestor.
    - Folding now stops at the first item at the same or a higher level; a leaf chapter before a later branch remains visible.

19. **Fast navigation could lose the latest reading position**
    - The runtime debounced scroll reports, and back/switch did not request the latest position or await pending IndexedDB writes.
    - Added `REQUEST_PROGRESS`; navigation now waits for the runtime response and all pending writes before leaving.

20. **Notes resizer automation did not receive moves across the iframe boundary**
    - Playwright mouse routing from the parent separator into the iframe did not reliably deliver pointer moves.
    - The separator prevents default drag/selection behavior, and the automated width test dispatches pointer events directly. Physical cross-iframe dragging remains a MatePad acceptance item.

21. **Safe mode still allowed ordinary link navigation**
    - External and relative `href` values survived static sanitization.
    - Safe mode now removes all non-fragment link targets while preserving in-page anchors.

22. **Legacy stroke IDs could collide across documents**
    - Embedded and standalone migrations reused raw legacy IDs.
    - Migrated IDs now include the target document, and standalone imports also include the JSON hash.

23. **Standalone JSON duplicate detection was incomplete and not atomic**
    - Progress-only or active-only JSON could be imported repeatedly, and note-page creation happened outside the write transaction.
    - A `settings` marker now participates in the same transaction as collision checks, note-page sync, strokes, states, progress and the marker write.

24. **Migrated legacy strokes rendered but could not be erased**
    - Body eraser hit testing skipped `legacy-anchor-normalized-v1`.
    - The eraser now maps input through the matching `.kp-b` layer and legacy `aN` anchors using the same coordinates as rendering.

25. **Management dialogs closed before asynchronous persistence finished**
    - Callbacks were typed as `void`, so failures escaped and the dialog could not stay open reliably.
    - Metadata and deletion callbacks now return promises; the dialog waits, catches failures and displays the parent error.

26. **Duplicate IDs and root selector ordering could break structure recognition**
    - Duplicate source IDs were reused, and comma selector document order could choose the wrong root.
    - Adapters now normalize duplicate IDs and choose generic/legacy roots by explicit priority.

27. **Reader-level document errors were not rendered**
    - Failed opens or switches updated App state but the active reader did not display it.
    - Reader notices now render the current App error.

28. **Exit progress and initial-zero progress race**
    - Pending progress was only flushed on back/switch, and initialization reported zero before restoration.
    - `pagehide` and hidden visibility now flush progress; initialization no longer reports zero, preventing immediate switches from overwriting saved positions.
    - The reader still initializes its active note-page anchor from the saved position or first outline item without persisting an initial zero.

29. **Document flags could not clear aggregate knowledge-point flags**
    - A false document-level state was masked by any true knowledge-point state.
    - Optional per-flag override markers now let explicit document settings clear only the selected aggregate flag.

30. **Collapsed content left its strokes visible at the top of the document**
    - Hidden anchors returned zero-sized rectangles, so the runtime mapped their strokes to the content origin.
    - Rendering and eraser hit testing now skip strokes whose anchor has no visible layout box; expanding the content restores the original anchor-relative position.
    - Added a collapsible HTML fixture and desktop/tablet regression coverage. The supplied `第十七届非数学A类初赛真题解析.html` was also checked in interactive mode: the stroke anchor was inside the answer, collapse produced zero visible strokes, and expansion restored one.

31. **New body strokes did not follow anchor width or font changes**
    - Added `body-anchor-relative-v2` with `anchorX` and `anchorOffsetY`, while retaining v1, legacy and fixed-region rendering.
    - Added geometry and browser regressions for width/font reflow and anchor-relative invariants.

32. **Body and note handwriting behavior had drifted**
    - Extracted shared sampling, pressure, pointer acceptance, coordinate mapping, hit testing and `StrokeHistory` into `handwriting-core`.
    - Both surfaces now reject a second active pointer and discard cancelled drafts.

33. **Active drawing and large note pages caused unnecessary full redraws**
    - Body drafts update only the draft SVG group and reuse committed nodes.
    - Note stroke components are memoized and the draft renders separately.

34. **Storage callers could cross document, revision, surface or note-page boundaries**
    - Added transactional ownership validation, atomic stroke batches, scoped note deletion and cached batch lookups.
    - Legacy JSON import and note-page synchronization now include document/revision tables and revalidate ownership inside their write transactions.

35. **Failed writes could corrupt visible history or concurrent results**
    - Rollback now reconciles only affected IDs and preserves unrelated undo/redo commands.
    - History rollback context includes command and history-instance IDs, is released after successful writes, and abandoned commands are pruned.

36. **Manual note pages and orphan data were not restored safely**
    - Manual selection is stored per document/revision and restored after refresh.
    - Orphan pages are labeled unmatched; strokes with missing page records are preserved and reported.

37. **Progress and save-status races remained**
    - Progress flushes are serialized, only the latest failed progress is requeued, and newer progress supersedes stale failures.
    - `READY` no longer overwrites an existing save failure, and orphan warnings wait for readiness.

38. **Windows Playwright shutdown could hang**
    - Added global Vite setup/teardown so the full suite exits cleanly on Windows.

39. **Iframe reload could hide a late body-write result**
    - A reload during a pending body write loaded only the persisted snapshot, so a later successful commit or deletion could leave the new runtime visually stale.
    - `READY` now loads the optimistic body-stroke source of truth; failed current mutations still synchronize a scoped rollback.
    - Added unit regressions for pending commit and deletion settlement across iframe reload.

40. **Nested collapsible blocks could flatten strokes into an outer section**
    - Formula and block elements without their own adapter anchor fell back to an outer `section`; collapsing a child reduced that section's height and compressed the normalized stroke offset toward the top.
    - The runtime now marks `aria-controls`, `hidden` and `details` panels and prefers the nearest internal paragraph or collapsible container as the stroke anchor.
    - Existing outer-anchor strokes are hidden when a collapsible descendant is hidden and their original pixel offset lies below the shrunken anchor; eraser hit testing uses the same rule.
    - Added desktop and tablet regressions for nested blocks, existing ancestor-anchored strokes and native `hidden` panels without `aria-controls`. The supplied CMC HTML was also checked in interactive mode on both viewports.

41. **Strokes outside collapsed panels could stretch when a panel expanded**
    - Generic block elements such as `.problem` could fall back to an outer `section`; normalizing against that section's changing height moved the stroke after expansion.
    - New strokes now prefer the nearest stable non-collapsible `div`, with deterministic runtime IDs for refresh recovery.
    - Existing outer-anchor strokes preserve their original pixel Y offset during rendering and eraser hit testing when the anchor contains collapsible content.
    - Added desktop and tablet regressions for new and existing outer-anchor strokes; the supplied CMC HTML was also checked in interactive mode on both viewports.

## Phase 4 Failures Found And Fixed

42. **Search result updates were not accessible**
    - Added a normalized multi-term search, combined filters, an `aria-live` result count and an explicit empty state without replacing the existing library list.

43. **Review flags existed without a usable workflow**
    - Added local review scheduling, due/learning/mastered filters, progress statistics, persistent state transitions and knowledge-point navigation.

44. **Backup snapshots could mix concurrent writes**
    - Backup export now reads all nine tables in one read-only transaction; a regression test holds the snapshot open while a concurrent write waits.

45. **Backup validation and restore needed stronger boundaries**
    - Added strict shape/reference validation, forward database-version rejection, a shared 100 MB limit, explicit conflict strategies, transactional rollback and preservation of unmatched local rows.

46. **Progress restore could overwrite an unrelated local row on ID collision**
    - Progress conflicts are now keyed by document and revision. Cross-key ID collisions are reported and remapped before writing, preserving both rows.

47. **Duplicate semantic study states could be imported or restored**
    - Added a semantic knowledge-point key and normalization rules. Legacy JSON updates reuse existing states, backups reject duplicate semantics, and migration/restore reconcile local duplicates without losing review history or explicit overrides.
    - Mastery and review flags now follow the newest `updatedAt` state, so an older mastered record cannot silently undo a newer “again” action; timestamp ties retain conservative merged values.

48. **Revision switching could reuse the current version's runtime metadata**
    - Revisions now persist trust mode, adapter, annotation mode, external resources, statistics, file name, size and hash. Switching restores those values instead of carrying metadata from another version.

49. **Non-initial revisions could collide with initial note-page IDs**
    - Non-initial revisions now use revision-scoped note-page IDs, including when missing pages are recreated later.

50. **Backup and restore controls could be used concurrently**
    - Transfer-busy state now disables conflicting import, backup and restore actions, and restore conflict actions remain disabled until the transaction completes.

51. **Legacy review updates could create a second state**
    - `legacy:<anchorId>` and normal anchor IDs now resolve to one semantic state during review updates and standalone JSON import.

## Phase 5 Failures Found And Fixed

52. **Offline module and stylesheet requests missed cached assets**
    - Vite preview responses include `Vary: Origin`; offline module requests carried different CORS headers, so `cache.match(request)` returned no match.
    - Cache-first lookup now uses `ignoreVary: true` for immutable app files, manifest, offline page, icons and hashed assets. Offline refresh executes the cached module and renders the library.

53. **Narrow layouts discarded safe-area padding**
    - The `max-width: 760px` rules replaced the safe-area-aware padding with fixed values.
    - Narrow library padding now retains `env(safe-area-inset-*)`; modal height and drawer offsets also respect safe areas.

54. **The tablet project silently used desktop defaults**
    - The configured `iPad Pro 11 portrait` descriptor does not exist in the installed Playwright version, so spreading it produced an empty configuration.
    - The project now uses the supported `iPad Pro 11` touch descriptor with Chromium, and the coarse-pointer test runs instead of skipping both projects.

55. **Some local writes were outside the PWA update gate**
    - JSON import, review updates, revision changes, document mutations, note-page selection, progress and stroke writes now share pending-write tracking.
    - The update action remains disabled until all tracked writes resolve.

56. **Tablet drawers were below fixed application chrome**
    - The first TOC fold button and the top of the note canvas could be covered by the header, toolbar or notices.
    - Raised the drawer and scrim layer above application chrome, and updated drawer tests to close through the scrim instead of the covered header toggle.

57. **Two coarse-pointer targets remained below 44 px**
    - The note-page selector was 30 px high and the landscape notes resizer was 24 px wide.
    - Both now provide at least 44 px in the touch-enabled production-preview test.

58. **Netlify served the Web App Manifest as `application/octet-stream`**
    - The deployed manifest was reachable, but its MIME type could cause browsers to ignore install metadata.
    - Added `public/_headers`, which Vite copies to `dist/_headers`, with the manifest MIME type and recommended cache headers.
    - Added regression tests for the Netlify header contract and rebuilt the production output.

## Reader Layout And Performance Fixes

59. **Collapsed side panels left a large blank area**
    - Fixed layout forced the iframe to 980 px and centered it inside the expanded stage.
    - The frame now uses `min(1180px, 100%)`, preserving the medical HTML embedded-navigation breakpoint while filling the available stage.

60. **Reader startup waited for MathJax before becoming usable**
    - `READY` was posted only after MathJax startup and font completion.
    - Runtime readiness is now posted immediately after setup; MathJax and fonts schedule a later render without blocking the reader shell.

61. **Every body stroke triggered a full SVG rebuild and an individual database transaction**
    - New committed strokes now append incrementally, while undo, delete, sync and resize still reconcile the full scene.
    - Consecutive commits are combined for 50 ms before the existing transactional `saveStrokes` validation. Pending commits flush before deletes, `pagehide` and hidden visibility.

62. **Medical HTML created dozens of empty legacy SVG layers**
    - Legacy layers are now created only when a legacy stroke exists and cleared after the last legacy stroke is removed.

63. **Patch release version was not bumped after the reader fixes**
    - Package manifest, lockfile, library header and documentation reported `0.5.1` at that patch.
    - The Service Worker shell cache was versioned as `studyhtml-shell-v0.5.1-1` so installed PWAs could receive that update.

## 0.5.2 Reader Responsiveness Fixes

64. **Both collapsed side panels still left a wide blank margin**
    - The previous `min(1180px, 100%)` rule preserved the medical navigation breakpoint but also preserved the cap when no panel was open.
    - The both-collapsed state now uses `width: 100%`; either open panel still keeps the 1180 px cap.

65. **Progress persistence and scrolling caused unnecessary React updates**
    - Routine progress writes no longer toggle save/unsaved state.
    - Progress ratio updates now write directly to the progress bar, and unchanged anchors do not schedule a reader render.
    - Outline offsets are cached until document height, viewport, MathJax or fonts change.

66. **Read mode initialized annotation layers and thousands of unused anchors**
    - Stroke SVG/input layers are created lazily outside read mode.
    - Runtime anchor IDs are assigned on demand and restored only for saved stroke references, with old runtime and sequential formats preserved.
    - Generic block `div` elements fall back to a stable nearest-div anchor only when no semantic anchor matches.

67. **Opening an existing revision parsed the same HTML twice**
    - App now loads existing note pages directly and lets runtime `READY` reconcile the outline.
    - A four-entry in-memory prepared-template cache reuses sanitized/adapter-prepared DOM while materializing fresh session and nonce values every time.

68. **Large inline MathJax blocked iframe parsing and reader readiness**
    - Interactive copies defer only large inline classic MathJax scripts.
    - Runtime publishes `READY`, crosses a frame boundary, activates deferred scripts in order, then waits for MathJax/fonts and refreshes geometry.

69. **Note drafting and empty resize renders repeated avoidable work**
    - Note draft state updates are batched to one `requestAnimationFrame`; point arrays are no longer copied on every pointer move.
    - Committed note strokes use a memoized layer, and empty body overlays skip full stroke reconciliation on resize.

70. **Release metadata needed another patch bump**
    - Package manifest, lockfile, library header and documentation now report `0.5.2`.
    - The Service Worker shell cache is versioned as `studyhtml-shell-v0.5.2-1`; Dexie remains at version 4 with no schema change.

## Not Verified

- Public stable-release approval for the Android alpha.
- MatePad covering installation of the delivered APK and long-term daily-use behavior.
- Picker/parse-specific failure coverage, extreme large-file behavior, and physical storage-quota pressure.
- Exhaustive pressure-curve, palm-rejection, hover, latency, and cancellation coverage beyond the accepted 17-item checklist.
- Multi-page note write-failure rollback, transient progress-write recovery, and restore-conflict failure paths on the physical device.
- Broader library, review, revision, legacy JSON, collapsible-content, and cross-iframe dragging coverage outside milestone D.
- Web/PWA installation, standalone launch, offline cold start, update preservation, and Huawei browser v3-to-v4 migration.
- Safari and Firefox.
- PDF, portable HTML and ZIP export; multi-resource ZIP import.
- HarmonyOS ArkTS/ArkWeb native wrapper.

These items are explicitly deferred and must not be inferred from desktop simulation or from the scoped milestone-D Android acceptance.

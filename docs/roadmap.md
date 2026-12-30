# StudyHTML Roadmap

Last updated: 2026-12-30

| Milestone | Scope | State | Exit Condition |
| --- | --- | --- | --- |
| A | Preserve v0.5.2 baseline and add default-off diagnostics | Completed; automated evidence recorded | Commit `e311144`; independent review remains separate |
| B | Minimal Web fixes, safety checks, diagnostics improvements, project knowledge system | Independent source review completed; B.1 follow-ups identified | `3269e37`, `363c679`; review verified source fingerprint and found three follow-ups |
| B.1 | Final-save PWA barrier, iframe navigation fallback, review ZIP completeness | Conditional independent pass; C authorized | Final HEAD `b81b0bb`, build `b81b0bb-3881febd0501`; Web/PWA release remains pending, while later Android milestone-D acceptance is recorded below |
| C | Independent Android APK and platform adapter | Complete; ChatGPT independent source/APK review returned a conditional pass | Accepted source `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`, build `d2b6a99-43da4d445027` |
| D | MatePad installation, offline, migration, export, and update acceptance | Conditional pass for personal daily trial on 2026-12-10; 16/17 items complete, one accepted experience limitation | Physical results and diagnostic review recorded; not public stable-release acceptance |
| Maintenance 0.6.1 | Replace suppressed JavaScript confirmations and close the runtime cancellation/targeted-clear finding | Local delivery complete; user reported normal MatePad physical verification on 2026-12-13; incremental independent review remains separate | Signed `0.6.1-alpha` code `2` from `9fadf2a`, focused regression, final APK verification, small incremental review material |
| Routed HTML 0.7.0 | Declarative dynamic-routing adapter, bidirectional navigation, route-scoped annotations, progress and backup compatibility | Delivered locally at `5f3e51c` / docs `62b2fec`, code `3` | `0.7.0-alpha` code `3`, synthetic three-chapter fixture, full regression, signed APK, protocol and adaptation docs |
| Experience 0.8.0 | Header occlusion clipping, special-region handwriting & diagnostics, nav perf optimization, straight-line mode, default-closed sidebar settings, GitHub public sync | Delivered at `fb84ef4` / docs `4cdf55c`, code `4`; user MatePad feedback fed into `0.8.1-alpha` | `0.8.0-alpha` code `4`, signed APK, review ZIP, GitHub pre-release |
| Maintenance 0.8.1 | Compositor-synced fast-scroll occlusion, disjoint/order-independent occlusion fixes, straight-line button sync, compact reader chrome, global `touchDraw` migration, sidebar perf optimization, pixel-level E2E, MIT License | Automated verification complete on `codex/maintenance-0.8.1`; building signed APK and syncing GitHub | `0.8.1-alpha` code `5`, signed APK, review ZIP, privacy audit, GitHub public pre-release; MatePad acceptance pending |
| Current | StudyHTML `0.8.1-alpha` release | Delivering signed candidate and syncing GitHub | Wait for ChatGPT independent review and user MatePad acceptance after delivery |
| Later | Evidence-driven optimization or native expansion | Deferred | New task book based on real APP diagnostics and explicit authorization |

## Milestone B Acceptance

- Dynamic viewport fallback works when `dvh` is unsupported.
- Four sidebar combinations and both orientations retain the intended reader height without outer scroll or large blank areas.
- SVG overlay follows real content shrinkage and does not preserve stale height.
- Ownership validation remains strict without repeatedly loading full revision HTML.
- Non-application navigation cannot overwrite the cached app shell.
- Unexpected iframe navigation revokes communication and does not reissue credentials.
- Diagnostics support capability evidence, bottom-gap measurement, reserved WebView identity, and multiple scene markers in one recording.
- Typecheck, unit tests, production build, Playwright, diff check, and medical HTML hash verification pass.
- Review package and handoff accurately list unverified MatePad work.

Milestone B independent source review completed with three follow-ups, handled in B.1 implementation commit `ed5b8a4`. B.1 independent re-review returned a conditional pass allowing C. Web/PWA release remains separate and has not passed; Android milestone-D acceptance is recorded below.

## Milestone C Alpha State

- Kotlin WebView + AndroidX WebKit + WebViewAssetLoader + SAF is implemented around the unchanged React/TypeScript/Vite and Dexie v4 core.
- Fixed identity: `com.studyhtml.app`, `0.6.0-alpha`, final version code `1`, origin `https://appassets.androidplatform.net/assets/www/index.html`.
- Verification on the review-fix source passed: TypeScript; Vitest 245/245 in 28 files; review-script tests 10/10; Playwright 137 passed with 1 skip; Kotlin native tests 25/25 after `--rerun-tasks`; production build with the existing chunk warning; `git diff --check`.
- Final signed emulator QA on `991bf0c` repeated clean offline installation, 17-record/0-conflict restore, SAF export of 2 strokes with stable IDs, 434 ms Home-to-`STOPPED`, and force-stop/cold-start stroke visibility. No application crash or native-bridge error was observed. A scoped re-review closed the previous three Important and four Minor findings. ChatGPT's later independent milestone-C source/APK review returned a conditional pass.
- The signed `versionCode=1` candidate from `5ce09be` passed APK verification and a clean MuMu Android 12/API 32 offline install, synthetic restore, stylus persistence, force-stop/cold-launch recovery, SAF export, and same-key `versionCode=2` covering-update check.
- The `991bf0c` review ZIP verified after extraction with 208 files and 207 SHA-256 entries, build identity `991bf0c-43da4d445027`; the accepted package was subsequently generated from `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`.
- Medical emulator evidence continues to cover all seven interactions, MathJax 449 containers with 0 errors, one persisted 33-point stylus stroke, and 59 medical note pages in the exported backup. It is not MatePad evidence.
- Emulator QA used version codes `1` through `5`; delivered code remains `1`. Final APK/review-ZIP regeneration is complete and the whole-branch review findings are fixed. The accepted APK source is `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635` with build identity `d2b6a99-43da4d445027`.
- Android lifecycle ACK now waits for transfer idle and final save, `onStop()` does not block the UI thread, and `onDestroy()` defers WebView destruction within a documented five-second safety timeout. SAF export refuses non-empty destinations rather than truncating them.
- All Android picker, import/export, parsing, and diagnostics-transfer paths share one lifecycle guard. Picker startup failures clear pending state, imports hash chunks incrementally, exports use bounded UTF-8 chunks, and Android backup avoids a duplicate Blob.
- Current-source debug QA on MuMu confirmed offline restore, cancellation after pause/stop, a 543 ms Home-to-`STOPPED` transition, new stylus input after resume, cold-start stroke persistence, and exact `scrollY=200` restoration.

## Milestone D MatePad Acceptance

- Date: 2026-12-10.
- Device: Huawei MatePad, HarmonyOS 4.2.0, Huawei Stylus.
- Result: conditional pass for personal daily trial; 16 of 17 checklist items completed.
- Installation/offline: 3/3. Textbook/writing: 5/6. Data safety: 5/5. Diagnostics: 3/3.
- Verified: first offline launch, medical textbook import, seven interactive demos, formulas, sidebar layout, independent notes, rotation, stroke persistence, force-stop recovery, JSON import/export, and original PWA-backup migration.
- Accepted limitation: occasional slight lag during initial loading and body handwriting. The user accepts the current experience for daily use.
- ChatGPT reviewed the diagnostic report and agreed to personal daily use. Sampling limits remain recorded in `docs/android-acceptance.md`.
- This result does not grant public stable-release approval, MatePad covering-install acceptance, or long-term-use validation.

## Routed HTML 0.7.0 State

- Static `RoutedHTMLAdapter` and protocol v1 are implemented; invalid declarations fail closed.
- Native and textbook navigation share cancellation, save, epoch, timeout, and readiness barriers.
- Body strokes and progress are route-scoped; Dexie remains v4/nine tables and backup v2 reads v1.
- Synthetic desktop/tablet E2E and full unit/browser regression pass; no private medical content is included.
- Final signed APK, limited emulator smoke, review package, ChatGPT independent review, and MatePad acceptance are separate delivery gates.

## Frozen Work

The following remain in the long-term plan but are not authorized without a new explicit user request:

- Chrome 81 extreme performance optimization.
- SVG engine rewrite or Canvas/WebGL migration.
- Large MathJax strategy rewrite.
- Database migration or model replacement.
- Full-text search, cloud sync, PDF export.
- Textbook-version stroke migration.
- Full UI redesign.
- Complete HarmonyOS NEXT native development.

These items may be reconsidered only when actual usage evidence and explicit authorization exist. PWA cache isolation and activation timing/timeout remain Web release blockers, not blockers for the accepted independent APK. The current development freeze also covers the accepted Android maintenance items recorded in `docs/known-issues.md`.

# StudyHTML Project Status

Last updated: 2026-12-30

## Current Facts

| Item | Value |
| --- | --- |
| Product | StudyHTML local-first HTML notebook reader |
| Web/PWA candidate | `0.5.3-dev`, unreleased |
| Android alpha | `0.8.1-alpha` maintenance & compact-UI candidate (version code `5`); `0.8.0-alpha` remains code `4`; `0.7.0-alpha` remains code `3`; user-accepted `0.6.1-alpha` remains code `2` |
| Current branch | `codex/maintenance-0.8.1`, created from `0.8.0-alpha` docs HEAD `4cdf55c` (source `fb84ef4`); `0.8.1-alpha` APK source `43dacc9e79167879cfd983c823b3ff165e9fec71` (`43dacc9-3a0a1a43fdfa`) |
| Maintenance APK source | `9fadf2a20398137c423a538864e8f8d36811b55b` |
| Maintenance build identity | `9fadf2a-bad0eb181172` |
| v0.5.2 baseline | `cdba316` |
| Milestone A commit | `e311144` |
| Current phase | Authorized `0.7.0-alpha` dynamic-routing MVP; stop after delivery for ChatGPT independent review and user MatePad acceptance |
| Milestone C independent review | ChatGPT conditional pass for source and APK |
| Milestone D acceptance | Conditional pass for personal daily trial on 2026-12-10; 16/17 items complete, one accepted experience limitation |
| Accepted APK source commit | `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635` |
| Accepted build identity | `d2b6a99-43da4d445027` |
| Database | Dexie v4, nine tables, no schema change |
| Private test sample | Excluded; provide locally under ignored `local-test-data/` |
| Remote actions | None; no push, merge, PR, or deployment |
| Milestone-B implementation commit | `3269e37` |
| Milestone B final commit | `363c679` |
| Milestone B.1 implementation commit | `ed5b8a4` |
| B.1 final commit | `b81b0bbac92b64dcc1a54612388470a68783f795` |
| B.1 clean build ID | `b81b0bb-3881febd0501` |
| B.1 independent re-review | Conditional pass; milestone C authorized |
| Android package / version | `com.studyhtml.app` / `0.6.0-alpha`, final version code `1` |
| Android local origin | `https://appassets.androidplatform.net/assets/www/index.html` |
| Android signing certificate SHA-256 | `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380` |
| GitHub repository | `https://github.com/Fzzywm/StudyHTML` (default sync enabled under `AGENTS.md` Section 14) |

## Completed And Verified

- Isolation, adapters, handwriting, notes, search, review, backup/restore, revisions, and PWA capabilities from prior milestones remain implemented.
- Milestone A added default-off bounded diagnostics and preserved the v0.5.2 baseline.
- Added `100vh` fallbacks before dynamic viewport units and regression coverage for unsupported `dvh`.
- Prevented the body SVG overlay from preserving stale content height while avoiding redundant geometry writes.
- Kept transactional ownership validation while replacing full revision reads with indexed primary-key lookup.
- Restricted Service Worker shell replacement to root and `/index.html`.
- Made iframe handshake one-time and revoked communication after unexpected navigation.
- Added diagnostic capabilities, bottom-gap measurements, reserved WebView identity, and bounded scene markers.
- Added durable project rules, ADRs, status, roadmap, known issues, test evidence, and review-package automation.
- ChatGPT independently reviewed milestone B, verified its source fingerprint and review hashes, and identified three B.1 follow-ups.
- ChatGPT independently re-reviewed B.1 with a conditional pass: package hashes, 158 files, 157 checksums, five script tests, reverse-apply checks, and 133 overlapping files were verified. Milestone C is authorized; Web/PWA release remains pending, while later Android milestone-D acceptance is recorded below.
- B.1 adds a PWA final-save barrier, parent-side iframe load confirmation, and complete review-package inventory/hash/build-identity verification. Implementation commit: `ed5b8a4`.
- B.1 final-HEAD evidence remains the basis for Web verification: typecheck passed; Vitest 205 passed across 23 files; review-script tests 5 passed; production build passed; Playwright 137 passed with 1 intentional skip; medical HTML hash matched.
- Milestone C toolchain inspection found JDK 17.0.21.1, Gradle 8.9, Android SDK platform 35, build-tools 35.0.0, and platform-tools 37.0.3. MuMu Android 12/15 instances and adb are installed; no physical MatePad evidence existed at that inspection time.
- C.2 added the Kotlin WebView shell, fixed HTTPS asset origin, Android platform detection, and fail-closed AndroidX WebKit support check. C.3 added origin-restricted safe messages and bounded SAF file transfer. C.4 unified final-save lifecycle handling; the transfer-idle lifecycle fix is committed as `49f0c98`.
- C.5 added repeatable signed APK build/verification tooling, local signing boundaries, Android review-package policy, and emulator acceptance evidence. Temporary diagnostic logging and release WebView debugging were removed.
- Lifecycle/SAF hardening source commit: `10c32f593313c2b63f60e4104950943d057573ae`. Verification on that commit passed: TypeScript; Vitest 237/237 in 27 files; review-script tests 10/10; Playwright 137 passed with 1 intentional skip; production build with the existing large-chunk warning; Kotlin native tests 23/23 after `--rerun-tasks`; `git diff --check`.
- Hardening removed UI-thread lifecycle waiting, deferred WebView destruction until save settlement, released reader input after successful lifecycle saves, made failure ACK wait for transfer idle, reported the actual WebView provider/version, added `randomUUID` fallback, and refused non-empty SAF export destinations.
- Whole-branch review fixes added one native-transfer guard for HTML, backup, legacy JSON, revision, and diagnostics operations; picker launch failures now clear pending state for every exception; import/export use incremental SHA-256 and bounded UTF-8 chunks; Android backup no longer creates a duplicate Blob; unrelated id-less bridge errors no longer reject active requests.
- Review-fix verification passed TypeScript, Vitest 245/245 in 28 files, review-script tests 10/10, Playwright 137 passed with 1 intentional skip, Kotlin native tests 25/25 after `--rerun-tasks`, production build with the existing large-chunk warning, and `git diff --check`.
- Final signed emulator QA on `991bf0c` repeated clean installation and offline cold launch, restored the synthetic v1 backup with 17 records and 0 conflicts, exported 2 strokes with stable IDs through SAF, reached `STOPPED` 434 ms after Home, and reopened after force-stop with the persisted stroke visible. No application crash or native-bridge error was observed. A scoped re-review closed the previous three Important and four Minor findings.
- The delivered APK and review package retain source commit `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635` and build identity `d2b6a99-43da4d445027`. ChatGPT's independent milestone-C source/APK security review returned a conditional pass.
- Milestone D MatePad acceptance on 2026-12-10 conditionally passed personal daily trial on Huawei MatePad / HarmonyOS 4.2.0 / Huawei Stylus. The user completed 16 of 17 items and accepted occasional slight initial-loading and body-handwriting lag. Installation/offline passed 3/3, textbook/writing 5/6, data safety 5/5, and diagnostics 3/3.
- ChatGPT reviewed the milestone-D diagnostic report and agreed that the project may enter personal daily use. The alpha label remains; public stable-release acceptance is not claimed.
- The signed `versionCode=1` candidate built from `5ce09be` passed signature, zipalign, package/version, non-debuggable, permission, and asset checks. A clean MuMu uninstall/reinstall launched offline, restored the synthetic v1 backup, and reopened the document with the persisted five-point stylus stroke visible.
- A rebuilt `10c32f5` debug APK repeated the offline restore with 17 records and 0 conflicts. Lifecycle resume sent cancellation to the runtime, Home reached `STOPPED` in 543 ms, a new stylus stroke saved after resume, cold launch preserved both strokes, and `scrollY=200` restored exactly.
- A same-source, same-key `versionCode=2` covering update installed with `adb install -r`; document, revision, stroke, progress, anchor, `scrollY`, and `ratio` identities remained unchanged, and the post-update SAF backup counts matched the pre-update backup.
- MuMu Android 12/API 32 with WebView `110.0.5481.154.1` exercised the unchanged medical textbook: all seven interactions ran, MathJax reported 449 containers and 0 errors, one 33-point stylus body stroke survived library return and reopen, and a SAF backup contained the document, revision, anchors, stroke, 59 note pages, progress, and settings.
- The `991bf0c` milestone-C review ZIP verified after extraction with 208 files and 207 SHA-256 entries, build identity `991bf0c-43da4d445027`. The accepted package was subsequently generated from `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`; its manifest records the accepted HEAD and build identity.
- The previous `595ac8e` candidate passed package/version, certificate, permission, alignment, and asset verification. Its MuMu covering installation returned `Success`, code `2` launched, and pre/post-update synthetic backups retained identical counts and stable identities. Its 191-file review ZIP verified after extraction with 190 SHA-256 entries. These remain historical candidate evidence.
- The revised `9fadf2a` candidate closed the runtime cancellation/clear finding and passed focused TypeScript, Vitest 65/65 in 4 files, Playwright 2/2, production build, final signed build, and independent APK verification. The new APK keeps package `com.studyhtml.app`, version `0.6.1-alpha`, version code `2`, and the long-term certificate; the accepted code `1` APK and previous `595ac8e` artifacts were not overwritten.
- The revised delivery uses a small incremental review package rather than regenerating the full ZIP. No push, remote-main merge, public release, or Release publication occurred.
- On 2026-12-13 the user reported that `0.6.1-alpha` MatePad physical verification completed normally. The repository records that user feedback as acceptance evidence; it does not invent item-by-item fault-injection results that the user did not report.

## Completed But Not Physically Verified

- Web/PWA installation, offline cold start, update preservation, file handling, and long-session behavior on MatePad remain separate from Android acceptance.
- The user reported normal MatePad physical verification of `0.6.1-alpha`; itemized fault-injection and long-term daily-use details beyond that report remain unverified.
- Picker/parse-specific failure coverage, extreme large-file behavior, and storage-quota pressure on the physical device remain unverified.
- Broader pressure-curve, palm-rejection, failure-rollback, review-workflow, revision, and long-document stress cases outside the 17-item milestone-D checklist remain unverified.
- Emulator QA used version codes `1` through `5`; delivered code remains `1`.

## Maintenance 0.6.1 Automated Verification

- Replaced all business `window.confirm` calls with a trusted React `ConfirmDialog`; no `WebChromeClient` or global JavaScript popup permission was added.
- Added snapshot revalidation, busy locks, visible retryable errors, current-version protection, pending-write draining, active-input cancellation, and persisted-first body clearing.
- The original `595ac8e` candidate passed TypeScript, Vitest 256/256 in 28 files, review-script tests 10/10, Playwright 145 passed with 1 intentional skip, Kotlin native tests 29/29 in 8 files, production build, and `git diff --check`. These results remain historical evidence for that candidate.
- The revised `9fadf2a` runtime fix passed TypeScript, focused Vitest 65/65 in 4 files, Playwright 2/2 across desktop and tablet, production build, final signed build, and APK verification. Full Vitest, full Playwright, review-script, and Kotlin suites were not repeated because the change was confined to the reader protocol/runtime and focused coverage.
- During E2E stabilization, the new note-clearing test initially read tablet drawer coordinates before animation completion and later used the wrong close control for desktop. The test now waits for drawer animation and uses the actual drawer-close or sidebar-toggle path; four focused desktop/tablet repeats passed before the final full run.
- An earlier parallel Gradle/Vitest run produced two transient `window is not defined` teardown errors in `NoteCanvas`; isolated and final sequential Vitest runs were clean. No application change was made for that timing fluctuation.
- The revised signed APK build and certificate comparison are complete. Emulator covering-update and retained manual observations belong to the previous `595ac8e` candidate and were not repeated for `9fadf2a`; the user subsequently reported normal MatePad physical verification of `0.6.1-alpha` on 2026-12-13.

## Routed HTML 0.7.0 Automated Verification

- Added `RoutedHTMLAdapter` with a static, declarative `#studyhtml-route-manifest`; invalid routed declarations fail explicitly instead of falling back to ordinary reading.
- Added controlled bidirectional navigation with `requestId`, `epoch`, `source`, cancellation, save barriers, root/target validation, and 10-second timeout handling.
- Added optional `Stroke.routeId` and `ReadingProgress.routeId`; routed body strokes require stable anchor-relative coordinates, and storage deletion rejects cross-route batches.
- Kept Dexie v4 and all nine tables unchanged. Backup export is now v2 while v1 remains readable; v1 routed data and old-version v2 imports are rejected rather than silently losing scope.
- Added a synthetic three-chapter routed fixture covering lazy rendering, native and textbook navigation, same-route rerendering, local interaction, safe mode, stroke isolation, note-page association, and restart restoration.
- Final automated checks so far: TypeScript passed; Vitest 325/325 in 29 files; review-script tests 10/10; Playwright 149 passed with 1 intentional skip across desktop and tablet; production build passed with the existing 632 kB chunk warning; `git diff --check` passed.
- E2E stabilization corrected three test assumptions: dynamic writing now resolves the real pointer target through the transparent input layer, the PWA scroll test waits for actual scrolling, and the reflow test subtracts the content-root viewport offset. The private textbook existed only in the ignored local E2E copy and was not added to Git or review material.
- Kotlin native tests passed 29/29 in 8 files. The final signed APK from source `5f3e51c853c63ac389fbfb78d0b34cf9e6eea63b` uses build identity `5f3e51c-37ab0a8e547f` and has SHA-256 `9b123c1ca79e4c0841d0f934342c9c5cfb151c3d70074663fec9bcad4276d49c`; package, version code `3`, certificate, alignment, permissions, and assets passed verification.
- The review ZIP has SHA-256 `e2342b81db6ae5d3ef6bdf984ed296aee61995fcff4fc7b0973a62ed43335278`; extraction verification passed 201 files and 200 SHA-256 entries. ADB smoke was not executed because no emulator was running and the existing MuMu VM failed headless startup due to an `ota.vdi` UUID mismatch. Independent ChatGPT review and MatePad acceptance remain pending.

## Archive And Freeze

Milestones C and D are closed for this development cycle with conditional independent review and conditional personal-device acceptance. The 2026-12-10 documentation archive did not modify the accepted APK, signing certificate, ignored sidecar, or review package. The separately authorized `0.6.1-alpha` maintenance task does not rewrite that history or overwrite the accepted artifacts.

## Not Yet Completed Or Verified

- Public stable-release approval has not been granted.
- The user reported normal MatePad physical verification of `0.6.1-alpha`; long-term use and unreported itemized checks have not been independently verified.
- `0.6.1-alpha` MatePad physical verification is accepted based on the user's 2026-12-13 feedback; no unreported itemized fault-injection result is claimed.
- The accepted occasional loading/body-handwriting lag and the other recorded maintenance risks remain unresolved by design.
- `0.7.0-alpha` has not yet received ChatGPT independent review or user MatePad acceptance; the private medical textbook has not been rewritten or declared compatible by this MVP.
- Real-textbook protocol adaptation, physical covering installation, long-term use, and comparable performance measurements remain user/AI-agent follow-up work, not automated-test claims.
- Full-text search, cloud sync, PDF export, multi-resource ZIP import/export, and HarmonyOS NEXT app.

## Current Build And Test State

- The accepted runtime source is `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`; the delivered APK, `dist/`, and review ZIP retain build identity `d2b6a99-43da4d445027`. The later documentation archive commit does not change that identity.
- B.1 verification results are recorded in `docs/test-report.md`. The prior B review ZIP omitted `src/storage/db.ts` and `db.test.ts`; it is historical evidence, not a complete current package.
- The C ZIP was generated with `--base b81b0bb --cumulative-base e311144 --name milestone-c` and verified after extraction. It includes `dist/`; the APK stays separate from the ZIP.
- The exact delivered APK SHA-256 and accepted source HEAD remain recorded in the ignored `artifacts/android/StudyHTML-0.6.0-alpha.json` sidecar, not in tracked documentation or build-identity inputs.
- The `0.6.1-alpha` candidate records its exact APK SHA-256, source HEAD, and build identity only in the ignored `artifacts/android/StudyHTML-0.6.1-alpha.json` sidecar.
- The `0.7.0-alpha` source is on `codex/routed-html-0.7.0` at `5f3e51c853c63ac389fbfb78d0b34cf9e6eea63b`; build identity is `5f3e51c-37ab0a8e547f`, APK SHA-256 is `9b123c1ca79e4c0841d0f934342c9c5cfb151c3d70074663fec9bcad4276d49c`, and the ignored sidecar retains the same metadata.

## Known Limits And Blockers

- Old Chrome 81 lag and lower-half blank issue are historical; the user reports both disappeared after updating Chrome.
- Desktop Chromium and tablet viewport tests do not replace physical items that remain outside the scoped MatePad / HarmonyOS 4.2.0 / Stylus acceptance.
- Kotlin/WebView plus AndroidX WebKit is selected over Capacitor; see ADR 0006 and `docs/native-app-architecture.md`.
- The earlier medical import timeout did not reproduce in the diagnostic package; native reads completed in hundreds of milliseconds. Root cause remains unconfirmed, no timeout or bridge behavior was changed, and no fix is claimed.
- Milestone D found occasional slight lag during initial loading and body handwriting. The user accepts this limitation for personal daily use; it remains an open maintenance item and no performance fix is claimed.
- Native subframe illegal-navigation handling is broader than necessary, native file reads/writes may block the UI thread, lifecycle save-failure confirmation and the five-second destruction fallback retain loss risk, and picker/parse-specific and extreme large-file coverage remains incomplete.
- The user reported normal MatePad physical verification of `0.6.1-alpha`; long-term use and unreported itemized checks remain unverified.
- PWA navigation cache isolation and update activation timing/timeout remain Web release blockers, not milestone-C APK blockers.

## Allowed Next Task

The user authorized the `0.7.0-alpha` dynamic-routing MVP on branch `codex/routed-html-0.7.0`. Implement the declared routed protocol, runtime navigation, route-scoped annotations, progress/notes compatibility, synthetic fixture, documentation, focused tests, one final full regression, signed APK, and minimal review material. Stop after delivery for ChatGPT independent review and user MatePad acceptance. Do not push, merge, publish, deploy, or start another milestone.

## Latest User Product Direction

- Final product must be independently installable, fully offline, and not depend on Netlify or another external site.
- Do not rewrite currently working modules because of historical Chrome 81 failures.
- Preserve Web/PWA and Android as one shared core with a narrow platform adapter.
- Keep the accepted `0.6.0-alpha` and user-accepted `0.6.1-alpha` APKs and evidence unchanged; deliver `0.7.0-alpha` as a separate version code `3` candidate.
- Use Chinese for all subsequent communication and delivery reports.

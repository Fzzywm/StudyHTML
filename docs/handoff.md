# StudyHTML Handoff

Last updated: 2026-12-30

## 1. Current Task And State

`0.8.1-alpha` (version code `5`, branch `codex/maintenance-0.8.1`, APK source `43dacc9e79167879cfd983c823b3ff165e9fec71`, build identity `43dacc9-3a0a1a43fdfa`) fixes fast-scrolling header bleed-through with compositor-synced overlay `z-index`, closes ChatGPT's two occlusion algorithm findings (disjoint opaque `clipPath` decomposition and order-independent sRGB black `fill-opacity` `<mask>`), fixes straight-line button sticky-hover/specificity desync, compacts reader chrome while preserving 44px coarse-pointer touch targets, migrates `允许手指书写` (`touchDraw`) to global settings, optimizes sidebar toggle responsiveness, adopts the MIT License (`LICENSE`, `Copyright (c) 2026 Fzzywm`), and adds real PNG pixel-level E2E assertions. Physical MatePad acceptance of `0.8.1-alpha` remains pending user testing (see `docs/maintenance-0.8.1-matepad-checklist.md`).

`0.8.0-alpha` (version code `4`, branch `codex/experience-0.8.0`, APK source `fb84ef4299253fa2b60eceecf20784d6435d5f11`, build identity `fb84ef4-48938bce7bd6`) delivers fixed/sticky header occlusion clipping, special-region handwriting hardening and rejection diagnostics, continuous & routed TOC navigation optimization, independent straight-line mode for pen and highlighter, global default-closed sidebar settings, and updated long-term GitHub maintenance rules in `AGENTS.md`.

The user reported on 2026-12-13 that `0.6.1-alpha` MatePad physical verification completed normally. This is recorded as user acceptance feedback without inventing itemized fault-injection or long-soak results.

The user authorized the `0.7.0-alpha` dynamic-routing MVP on 2026-12-13. Work stays on `codex/routed-html-0.7.0`, created from documentation HEAD `c938479`; the accepted `0.6.1-alpha` APK source remains `9fadf2a20398137c423a538864e8f8d36811b55b`. The MVP adds a declarative RoutedHTMLAdapter, bidirectional route navigation, route-scoped body annotations, current-route progress, synthetic coverage, and backward-compatible backup handling. No push, remote-main merge, public release, deployment, or additional milestone is authorized. Stop after delivery for ChatGPT independent review and user MatePad acceptance.

Implementation and automated browser/unit verification are complete. The remaining delivery steps are native tests, a clean signed `0.7.0-alpha` code `3` build, APK verification, limited ADB smoke, review-package extraction verification, and the documentation closeout commit. The final APK source identity and the later documentation archive identity must remain distinct.

Milestone B.1 is complete at `b81b0bbac92b64dcc1a54612388470a68783f795` with build identity `b81b0bb-3881febd0501`. ChatGPT's independent re-review returned a conditional pass and authorized milestone C.

Milestone C.1 through C.5 implementation, automated verification, signed candidate build, clean-emulator installation, covering-update test, review-package generation/extraction verification, lifecycle/SAF hardening, and whole-branch review fixes are complete. ChatGPT's independent milestone-C source/APK security review returned a conditional pass. Milestone D MatePad acceptance on 2026-12-10 returned a conditional pass for personal daily trial: 16 of 17 items were completed, with occasional slight initial-loading and body-handwriting lag accepted as a limitation.

The accepted APK source commit is `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`, build identity `d2b6a99-43da4d445027`, application ID `com.studyhtml.app`, version name `0.6.0-alpha`, and version code `1`. That accepted APK and its evidence remain unchanged. The current `0.6.1-alpha` maintenance candidate is separate and does not alter the historical acceptance result. The alpha label remains; public stable-release approval is not claimed.

## 2. Branch And Git State

- Feature branch: `codex/routed-html-0.7.0`; documentation baseline `c938479`; hosted `main` remains at `f44bfdea504036f9be4fa7b0102acf1f78b4f0d7`.
- v0.5.2 baseline: `cdba316`; milestone A: `e311144`; milestone B implementation: `3269e37`; milestone B final: `363c679`.
- B.1 implementation: `ed5b8a4`; final commit: `b81b0bb`; clean build ID: `b81b0bb-3881febd0501`.
- Milestone C starts from B.1 final HEAD and remains on the current branch. C.4 lifecycle implementation is `a354728`; the final transfer-idle lifecycle fix is `49f0c98`. C.5 build/review tooling is committed through `bfc27b4`.
- Lifecycle/SAF hardening source commit: `10c32f593313c2b63f60e4104950943d057573ae`; final artifact source HEAD and APK hash are recorded in the ignored sidecar.
- Accepted APK source commit: `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`; accepted build identity: `d2b6a99-43da4d445027`. The documentation archive commit is intentionally distinct.
- Whole-branch review fixes cover native transfer lifecycle guarding, picker startup failure cleanup, incremental SHA-256, bounded UTF-8 export, Android backup Blob removal, and id-less security-error filtering.
- Revised `0.6.1-alpha` APK source commit: `9fadf2a20398137c423a538864e8f8d36811b55b`; build identity: `9fadf2a-bad0eb181172`. Later documentation closeout commits do not change the APK source or build identity. The previous `595ac8e` candidate and its evidence remain retained separately.
- The final delivery report must confirm the observed worktree status. No push, merge, PR, deployment, destructive reset, or baseline deletion is authorized.

## 3. Main Changes

- The documentation baseline records the user's `0.6.1-alpha` MatePad acceptance and establishes the authorized `0.7.0-alpha` routed-HTML task. Historical accepted APK source `d2b6a99` and its delivered artifacts remain unchanged.
- `android/`: Kotlin WebView shell, exact-origin `WebViewAssetLoader`, AndroidX WebKit safe messages, restricted SAF transfer, lifecycle acknowledgement, native policy/protocol tests, Manifest, and Gradle configuration.
- `src/platform/`: Web/Android detection, narrow file adapter, bounded bridge client, and protocol/security tests. Web retains file input/Blob behavior; Android uses SAF and never registers the Web Service Worker.
- `src/core/final-save.ts`, App, ReaderPage, NoteCanvas, and Android lifecycle: shared `idle`, `preparing`, `freezing`, `draining`, `saved`, and `failed` phases across ordinary writes, imports, restore, note-page initialization, and lifecycle saves.
- Android pause/stop is non-blocking. Lifecycle ACK waits for active transfers to settle and final save to complete, including failure paths. Failed saves unlock and show an error. `onDestroy()` defers WebView destruction until save settlement or the documented five-second safety timeout. See `10c32f5`.
- SAF export checks the destination before opening it for writing and refuses a non-empty file rather than truncating existing data.
- All Android picker, import/export, parsing, and diagnostics paths share one transfer guard. Import digests are computed while chunks arrive; export encoding and digests are incremental; Android backup does not allocate a duplicate Blob.
- `scripts/build-android.ps1` and `scripts/verify-apk.ps1`: repeatable signed release build, source identity checks, package/version/permission/certificate/zipalign/asset verification, and ignored artifact metadata.
- Review packaging now includes Android source/configuration/native tests while excluding SDKs, caches, build output, local properties, private data, and signing material.
- B.1 final-save, iframe navigation fallback, and review-package completeness checks remain intact.
- Status, roadmap, architecture, ADR, known issues, test report, Android build/acceptance docs, README, changelog, and this handoff record the final-candidate evidence, conditional independent review, conditional MatePad acceptance, and development freeze.
- `0.6.1-alpha` adds `ConfirmDialog`, target snapshot revalidation, pending-write draining and active-input cancellation for clears, persisted-first body clearing, and Android back coordination. It replaces all business `window.confirm` calls without enabling WebChromeClient popups or changing iframe/native permissions. The runtime review fix accepts `CANCEL_ACTIVE_INPUT`, waits for its receipt, strictly validates target-only `CLEAR` payloads, and removes only persisted stroke IDs.
- `0.7.0-alpha` adds `RoutedHTMLAdapter`, the declarative route manifest, controlled route navigation, route-scoped body strokes/progress, backup v2 with v1 reading, a three-chapter synthetic fixture, protocol/adaptation/compatibility documents, and a MatePad checklist. Dexie remains v4 with nine tables; Android identity, sandbox, CSP, native bridge, permissions, and signing certificate are unchanged.

## 4. Decisions And Safety Boundaries

- Keep the shared Web core, Dexie v4/nine tables, current SVG engine, CSP, and `sandbox="allow-scripts"` without `allow-same-origin`.
- User HTML must not receive an Android/native bridge. Android safe messages are restricted to the exact trusted main-frame URL.
- Selected route: Kotlin WebView + AndroidX WebKit + WebViewAssetLoader + SAF; Capacitor is not selected.
- Fixed package `com.studyhtml.app`, version name `0.6.0-alpha`, final version code `1`, and local URL `https://appassets.androidplatform.net/assets/www/index.html`.
- The `0.6.1-alpha` maintenance candidate keeps that package, origin, database, and certificate, with version name `0.6.1-alpha` and version code `2`.
- Signing certificate SHA-256 is `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380`; private keys and passwords stay in ignored local files.
- APK and PWA remain separate installations and separate IndexedDB stores. `studyhtml-backup` JSON is the migration path; 0.7.0-alpha exports version 2 and continues to read version 1, while older builds reject version 2 rather than dropping route scope.
- A runtime session/nonce is not a separate isolation boundary among scripts already executing inside one imported iframe.
- Old Chrome 81 lag/blank area is historical; the user reports the symptoms disappeared after updating Chrome.
- The old milestone-B ZIP passed hashes for included files but omitted two tracked database source files. B.1 corrected the package; use the milestone-C ZIP for the current review.

## 5. Actual Verification

- Windows/PowerShell, Node.js 24.21.0, Vitest/jsdom/fake-indexeddb, Playwright desktop and tablet-touch Chromium.
- Verification on the review-fix source: `npm.cmd run typecheck` passed; `npm.cmd run test` 245/245 in 28 files; `npm.cmd run test:review` 10/10; `npm.cmd run test:e2e -- --reporter=line` 137 passed with 1 intentional skip; Kotlin native tests 25/25 after `--rerun-tasks`; `npm.cmd run build` passed with the existing large-chunk warning; `git diff --check` passed.
- The previous `595ac8e` candidate passed TypeScript, Vitest 256/256 in 28 files, review-script tests 10/10, Playwright 145 passed with 1 intentional skip, Kotlin native tests 29/29 in 8 files, production build, and `git diff --check`. Its MuMu covering installation returned `Success`, code `2` launched, no `com.studyhtml.app` crash entry was present, and pre/post-update synthetic backups had identical counts and stable identities. These are historical results for that candidate.
- The revised `9fadf2a` source passed TypeScript, focused Vitest 65/65 in 4 files, Playwright 2/2 across desktop and tablet, and production build. Its final signed `0.6.1-alpha` code `2` APK passed package/version, non-debuggable, permission, certificate, zipalign, and asset verification. The full Vitest, full Playwright, review-script, and Kotlin suites were not repeated for this scoped runtime fix.
- The user then limited emulator work to smoke checks. Retained manual observations are recorded in `docs/android-acceptance.md`; the user subsequently reported normal `0.6.1-alpha` MatePad physical verification on 2026-12-13.
- `0.7.0-alpha` automated verification passed TypeScript, Vitest 325/325 in 29 files, review-script tests 10/10, Playwright 149 passed with 1 intentional skip, production build with the existing large-chunk warning, and `git diff --check`. The private local sample was used only through the ignored `local-test-data/medical-textbook.html` E2E copy and was not added to Git or review material.
- Final source commit is `5f3e51c853c63ac389fbfb78d0b34cf9e6eea63b`, build identity `5f3e51c-37ab0a8e547f`. The signed `0.7.0-alpha` code `3` APK passed verification with SHA-256 `9b123c1ca79e4c0841d0f934342c9c5cfb151c3d70074663fec9bcad4276d49c`.
- Review ZIP SHA-256 is `e2342b81db6ae5d3ef6bdf984ed296aee61995fcff4fc7b0973a62ed43335278`; extracted verification passed 201 files and 200 SHA-256 entries. ADB smoke was not run because no emulator was active and the existing MuMu VM could not start headlessly due to an `ota.vdi` UUID mismatch. Independent ChatGPT review and MatePad acceptance remain pending.
- Final signed emulator QA on `991bf0c` repeated clean installation and offline cold launch, restored 17 records with 0 conflicts, exported 2 strokes with stable IDs through SAF, reached `STOPPED` 434 ms after Home, and reopened after force-stop with the persisted stroke visible. No application crash or native-bridge error was observed. A scoped re-review closed the previous three Important and four Minor findings.
- ChatGPT's independent milestone-C source/APK security review later returned a conditional pass. The original APK, certificate, sidecar, and review package remain the evidence for accepted source `d2b6a99`.
- Milestone D physical acceptance on 2026-12-10 used Huawei MatePad, HarmonyOS 4.2.0, and Huawei Stylus. Installation/offline passed 3/3, textbook/writing 5/6, data safety 5/5, and diagnostics 3/3. Verified flows include first offline launch, medical import, seven interactions, formulas, sidebar layout, independent notes, rotation, stroke persistence, force-stop recovery, JSON import/export, and PWA-backup migration.
- The accepted limitation is occasional slight lag during initial loading and body handwriting. ChatGPT reviewed the user-provided diagnostic JSON; the MatePad WebView was `com.huawei.webview` `114.0.5.302` with Chromium UA `114.0.5735.196`. See `docs/android-acceptance.md` for the archived measurements and sampling limits.
- The signed `versionCode=1` candidate from `5ce09be` passed signature, zipalign, package/version, non-debuggable, permission, and asset verification.
- Clean MuMu uninstall/reinstall on `127.0.0.1:16448` used Android 12/API 32 and WebView `110.0.5481.154.1`. With airplane mode set to `1` and the active default network set to `none`, the candidate launched offline into the library.
- The `5ce09be` candidate was cleanly uninstalled and reinstalled on MuMu, then restored the synthetic v1 backup: 16 records, 0 conflicts, and 1 local document. Reopening the document showed the persisted five-point stylus body stroke. Earlier emulator evidence separately recorded creating a five-point stroke and preserving it through library return, reopen, force-stop, cold launch, and reopen; that earlier flow is not presented as a new `5ce09be` observation.
- A rebuilt debug APK from the `10c32f5` hardening source repeated the offline restore with 17 records and 0 conflicts. Pause and stop each sent `CANCEL_UPDATE_PREPARATION`; Home reached `STOPPED` in 543 ms; a new stylus stroke was accepted and saved after resume; force-stop/cold-launch preserved both strokes; and `scrollY=200` was restored exactly.
- Earlier covering-update evidence: the pre-update SAF v1 backup contained 1 document, 1 revision, 5 anchors, 2 strokes, 6 note pages, 1 progress record, and 1 settings record. A same-source, same-key `versionCode=2` update installed with `adb install -r`; the post-update backup had identical counts, and document/revision/stroke/progress identities plus anchor ID, `scrollY`, and `ratio` were unchanged.
- Earlier diagnostic medical evidence on MuMu Android 12/API 32, WebView `110.0.5481.154.1`: seven medical interactions exercised; MathJax 449 containers and 0 errors; one 33-point stylus body stroke survived return/reopen; SAF backup contained the medical document, revision, anchors, stroke, 59 note pages, progress, and settings.
- The private textbook and its identifying hash remain only in the original development repository.
- Emulator QA used version codes `1` through `5`; delivered code remains `1`.
- The `991bf0c` review ZIP verified after extraction with 208 files and 207 SHA-256 entries, build identity `991bf0c-43da4d445027`; the accepted package was subsequently generated from `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`.

## 6. Open Items And User Acceptance

- ChatGPT B.1 independent re-review is complete with a conditional pass allowing C.
- The Web/PWA candidate remains unreleased and has not received separate PWA physical acceptance. The milestone-D result applies to the Android APK.
- ChatGPT's independent milestone-C source/APK security review is complete with a conditional pass.
- Milestone D personal daily-trial acceptance is complete with one accepted experience limitation.
- Occasional loading/body-handwriting lag remains accepted but unresolved.
- Native subframe illegal-navigation handling is overly broad, and native file reads/writes may block the UI thread.
- Lifecycle save-failure confirmation and the five-second destruction fallback retain loss risk.
- Picker/parse-specific coverage and extreme large-file behavior remain unverified.
- The user reported normal MatePad physical verification of `0.6.1-alpha`; itemized fault-injection and long-term daily-use details beyond that report remain unverified.
- The medical import timeout did not reproduce in the diagnostic package; native reads completed in hundreds of milliseconds. Root cause remains unconfirmed and no fix is claimed.
- PWA cache isolation and activation timing/timeout remain Web release blockers, not milestone-C blockers.
- ChatGPT incremental review of the revised `0.6.1-alpha` runtime fix remains a separate state. The user reported normal `0.6.1-alpha` MatePad physical verification on 2026-12-13; no unreported itemized result is claimed.
- ChatGPT independent review and user MatePad acceptance of `0.7.0-alpha` remain pending. The medical textbook still needs a separate protocol adaptation; this MVP does not claim it is already compatible.

## 7. Read First In A New Session

`AGENTS.md`, `docs/project-status.md`, this file, `docs/roadmap.md`, `docs/architecture.md`, `docs/known-issues.md`, `docs/test-report.md`, `docs/android-acceptance.md`, `docs/maintenance-0.6.1-matepad-checklist.md`, and relevant ADRs in `docs/decisions/`. Then inspect actual source and Git state.

## 8. Next Milestone Boundary

The current task is the authorized `0.7.0-alpha` routed-HTML MVP. It ends after focused development tests, one necessary full regression, final signed APK, protocol/adaptation documentation, synthetic fixture, compatibility notes, and minimal review material. Wait for ChatGPT independent review and user MatePad acceptance; do not automatically start another milestone or repeat completed work.

## 9. Do Not Repeat

- Do not use old Chrome 81 reports as evidence of a current-browser performance regression.
- Do not restart broad SVG, Canvas/WebGL, MathJax, or database rewrites without new evidence.
- Do not claim the old 149-file hash check proved complete source packaging.
- Do not add `allow-same-origin`, resend iframe credentials after navigation, or expose high-privilege APIs to imported HTML.

## 10. User Confirmations Needed

- None for the authorized `0.7.0-alpha` MVP. Any scope expansion, destructive migration, native security change, push, merge, publication, or deployment requires a new explicit user request.

## 11. Review Artifacts

The existing review ZIP was generated and extract-verified from the accepted HEAD with:

```powershell
npm.cmd run review:package -- --base b81b0bb --cumulative-base e311144 --name milestone-c
```

Expected ZIP: `review-artifacts/StudyHTML-0.6.0-alpha-milestone-c-review.zip`. The package includes Android source/build configuration/security tests, `milestone.diff`, `cumulative.diff`, manifest, checksums, complete tracked source/tests, and `dist`; the APK is delivered separately. The exact final APK SHA-256 and final source HEAD are recorded only in the ignored `artifacts/android/StudyHTML-0.6.0-alpha.json` sidecar.

Do not regenerate the review ZIP or rebuild the APK during documentation archival or freeze work.

The previous full `0.6.1-alpha` package remains retained:

```powershell
npm.cmd run review:package -- --base f44bfdea504036f9be4fa7b0102acf1f78b4f0d7 --name maintenance-0.6.1
npm.cmd run review:verify -- review-artifacts\extracted\maintenance-0.6.1
```

Expected ZIP: `review-artifacts/StudyHTML-0.6.1-alpha-maintenance-0.6.1-review.zip`. The APK and sanitized emulator evidence are delivered separately; signing material, private textbooks, private data, and diagnostic raw files are excluded.

The previous package was generated from `595ac8e` and extract-verified with 191 files and 190 SHA-256 entries; build identity `595ac8e-03d4e6a6e35d`. It must not be regenerated or overwritten.

The revised runtime fix uses a small incremental package containing the `595ac8e..9fadf2a` diff, the focused `9fadf2a^..9fadf2a` diff, changed runtime/protocol/reader source and tests, focused verification notes, and final APK metadata. It is generated only after the documentation closeout commit and does not replace the full historical ZIP.

The `0.7.0-alpha` review package is generated from the committed source/build identity with:

```powershell
npm.cmd run review:package -- --base c42dfeb --name routed-html-0.7.0
npm.cmd run review:verify -- review-artifacts\extracted\routed-html-0.7.0
```

Expected ZIP: `review-artifacts/StudyHTML-0.7.0-alpha-routed-html-0.7.0-review.zip`. The APK is delivered separately. A later documentation closeout commit records the final APK hash and evidence without rebuilding or changing the APK source identity.

## 12. Suggested Next Session Prompt

```text
请先读取 AGENTS.md、docs/project-status.md、docs/handoff.md、docs/roadmap.md、docs/architecture.md、docs/known-issues.md、docs/test-report.md、docs/android-acceptance.md、docs/maintenance-0.6.1-matepad-checklist.md 及相关 ADR，并检查 Git 状态。StudyHTML 0.6.0-alpha 的历史验收和 0.6.1-alpha 的用户真机验收保持有效；当前在 codex/routed-html-0.7.0 实施 0.7.0-alpha 动态路由 MVP，version code 为 3。完成交付后停止，等待 ChatGPT 独立审查和用户 MatePad 验收。不要推送 GitHub、合并远程 main、公开仓库、发布 Release、部署或修改历史验收产物；所有沟通和交付报告使用中文。
```

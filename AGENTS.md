# StudyHTML Agent Rules

This repository is a privacy-clean source snapshot. The original development repository, private textbooks, local notes, signing material, APK artifacts, and review packages remain outside it.

## 1. Project Purpose

StudyHTML is a local-first interactive HTML notebook reader. The long-term product goal is a safe, independent, offline-installable app that preserves imported textbooks, body annotations, independent notes, review state, and reading progress across agent sessions and app updates.

The project is in daily use and maintenance. Milestone C.1 through C.5 implementation, automated verification, signed candidate build, clean-emulator evidence, covering-update evidence, review-package generation/extraction verification, lifecycle/SAF hardening, and whole-branch review fixes are complete. ChatGPT's independent milestone-C source/APK security review returned a conditional pass. Milestone D MatePad acceptance on 2026-12-10 returned a conditional pass for personal daily trial: 16 of 17 items were completed, and occasional loading/body-handwriting lag was accepted as a limitation. The user subsequently reported normal MatePad verification of `0.6.1-alpha` on 2026-12-13. The current authorized task is the scoped `0.7.0-alpha` routed-HTML MVP; it does not authorize unrelated milestones or optimizations.

The accepted APK source commit is `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`, with build identity `d2b6a99-43da4d445027`, application ID `com.studyhtml.app`, version name `0.6.0-alpha`, and version code `1`. The original APK, signing certificate, ignored build sidecar, and review package remain the delivery evidence. A later documentation archive commit must remain distinct from that accepted APK source commit and must not rebuild or overwrite the artifacts.

The alpha label remains in place; no public stable-release approval is claimed. The Web/PWA candidate remains unreleased, and PWA physical acceptance is separate from the accepted Android trial. Do not automatically open a new milestone.

## 2. Current Stack And Modules

- React 19, TypeScript, Vite, Vitest, Playwright Chromium.
- Dexie 4 / IndexedDB with nine tables and no pending schema migration.
- Sandboxed iframe document runtime with CSP, session/nonce validation, and MessageChannel.
- Shared SVG handwriting engine for body annotations and fixed-canvas independent notes.
- PWA shell, Cache Storage, offline fallback, and user-confirmed updates.
- Diagnostics are default-off, bounded, privacy-filtered, and not a performance claim.
- Kotlin Android shell with Android WebView, AndroidX WebKit safe messages, WebViewAssetLoader, and Storage Access Framework file transfer.

Main source boundaries:

- `src/core`: document analysis, adapters, protocol, backup validation, review logic.
- `src/storage`: Dexie schema, repositories, ownership validation, backup/restore.
- `src/runtime`: iframe runtime, geometry, handwriting core, stroke history.
- `src/components`: library, reader, toolbar, notes, review and PWA UI.
- `src/diagnostics`: environment, layout, recorder, panel.
- `public`: Service Worker, manifest, offline page, icons.

## 3. Development Discipline

- Read this file, Git state, `docs/project-status.md`, `docs/handoff.md`, and `docs/roadmap.md` before changing code.
- Inspect actual source and tests before trusting historical summaries.
- Prefer the smallest verified change; do not rewrite working modules.
- Use test-driven development for behavior changes and observe the new test fail before implementing the fix.
- For B.1, preserve the final-save update barrier, parent-side iframe lifecycle fallback, and review-package completeness checks; do not broaden the work into a PWA or runtime rewrite.
- For C, keep one shared reader core, a fixed safe local origin, no APK Service Worker registration, and no high-privilege interface exposed to imported HTML.
- After two failed attempts at the same fault, stop guessing and re-check reproduction, measurements, and root-cause assumptions.
- Keep each milestone on the current authorized branch and stop at its handoff boundary.

## 4. Data Safety And Compatibility

- Never use real user notes or textbooks as destructive test data.
- Keep private textbooks and learning data outside this repository. Local regression samples belong under ignored `local-test-data/` or an explicit `STUDYHTML_TEST_TEXTBOOK` path.
- Keep Dexie v4 and all nine tables unless a separately authorized migration is designed and tested.
- Preserve document/revision/surface/note-page ownership checks and atomic rollback behavior.
- Do not claim a build is tested using results from another commit or build.

## 5. HTML Runtime Isolation

- Imported HTML runs in `sandbox="allow-scripts"`; never add `allow-same-origin`.
- Keep strict CSP and safe-mode sanitization.
- Never expose high-privilege native APIs, arbitrary file access, or generic command execution to imported HTML.
- Validate message source, session, nonce, operation, payload shape, and size limits.
- Revoke communication on unexpected iframe navigation or document destruction.

## 6. Shared Web And Android Architecture

- Keep one shared React/TypeScript/Vite reader core.
- Platform capabilities must sit behind a narrow adapter boundary: file picker, import/export, lifecycle, updates, diagnostics, and storage.
- The Android route is Kotlin/Java WebView plus AndroidX WebKit. The fixed package is `com.studyhtml.app`; the accepted `0.6.0-alpha` remains version code `1`; the fixed local page is `https://appassets.androidplatform.net/assets/www/index.html`; signing material remains local and untracked.
- The user-accepted `0.6.1-alpha` remains version code `2`. The `0.7.0-alpha` routed-HTML candidate remains version code `3`. The authorized `0.8.0-alpha` experience-optimization candidate targets version code `4` and keeps the same package, origin, Dexie v4/nine tables, offline policy, and long-term signing certificate.
- The release certificate SHA-256 is `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380`. The exact delivered APK SHA-256 and final source HEAD are recorded only in the ignored `artifacts/android/StudyHTML-0.6.0-alpha.json` sidecar.
- The APP build must not register the Web deployment Service Worker.
- Do not migrate IndexedDB to SQLite without new evidence and explicit authorization.

## 7. Git, Commits, And Tests

- Current feature branch: `codex/experience-0.8.0`, created from `0.7.0-alpha` documentation HEAD `62b2fec` (source `5f3e51c`). Accepted `0.6.1-alpha` APK source remains `9fadf2a20398137c423a538864e8f8d36811b55b`.
- v0.5.2 baseline: `cdba316`; milestone A: `e311144`.
- B.1 final HEAD: `b81b0bb`; B.1 build identity: `b81b0bb-3881febd0501`.
- Do not reset destructively, delete baselines, or overwrite unrelated user changes. Normal authorized development commits are synced to GitHub under Section 14 after passing required tests and privacy/security audits.
- Commit related source, tests, and documentation together with a clear milestone message.
- Required verification for authorized development completion:

```powershell
npm.cmd run typecheck
npm.cmd run test
npm.cmd run build
npm.cmd run test:e2e -- --reporter=line
npm.cmd run test:review
git diff --check
.\gradlew.bat -p android testDebugUnitTest assembleDebug
.\scripts\build-android.ps1 -VersionCode 4
.\scripts\verify-apk.ps1 -ApkPath .\artifacts\android\StudyHTML-0.8.0-alpha.apk -ExpectedCertificateSha256 bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380
```

- Record exact counts, build identity, skipped tests, and unverified physical-device items in `docs/test-report.md`.
- Documentation-only archival tasks run only necessary document consistency checks and `git diff --check`; do not rerun the full suite, rebuild, sign, install, or regenerate review packages unless separately authorized.

## 8. Forbidden High-Risk Operations

- No destructive Git reset/clean or force-pushing over valid remote history.
- No deletion of user data, databases, baselines, or signing files.
- No remote deployment without explicit user authorization. GitHub sync and pre-release publishing follow Section 14 after required tests and privacy/security audits.
- No signing keys, passwords, API keys, private notes, real diagnostic files, screenshots, or real databases in Git, public Releases, or review packages.
- No frozen performance rewrite, Canvas/WebGL migration, MathJax overhaul, full search, cloud sync, PDF export, or HarmonyOS NEXT implementation under the current authorization.

## 9. Build And Test Commands

```powershell
npm.cmd install
npm.cmd run dev
npm.cmd run typecheck
npm.cmd run test
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run test:e2e -- --reporter=line
```

Playwright uses the production `dist/` preview. Build before browser tests.

## 10. Documentation Order

1. `AGENTS.md`
2. `docs/project-status.md`
3. `docs/handoff.md`
4. `docs/roadmap.md`
5. `docs/architecture.md`
6. Relevant ADRs in `docs/decisions/`
7. `docs/known-issues.md`
8. `docs/test-report.md`
9. Task-specific docs such as `docs/diagnostics.md`

## 11. Milestone, Review, And Acceptance Record

- Automated tests, production build, independent ChatGPT review, and MatePad acceptance are separate states.
- At an authorized development milestone end: verify, inspect diff, update docs, commit, build artifacts, generate review material, report facts, and stop. Documentation-only archives do not rebuild artifacts.
- A new session is started by the user; do not create or continue the next milestone automatically.
- Old Chrome 81 failures are historical. The user updated Chrome and reports the severe lag and lower-half blank issue disappeared.
- Milestone B.1 independent re-review is complete with a conditional pass allowing milestone C. That B.1 result is not itself Web/PWA release approval or MatePad acceptance; the later Android review and acceptance results are recorded below.
- Milestone C alpha has automated, signed-APK, clean-MuMu uninstall/reinstall, offline, synthetic-v1 restore, SAF export, cold-start persistence, and earlier covering-update evidence. The review-fix source passed TypeScript, Vitest 245/245 in 28 files, review-script tests 10/10, Playwright 137 passed with 1 intentional skip, and Kotlin native tests 25/25. Final signed emulator QA restored 17 records with 0 conflicts, exported 2 strokes with stable IDs, reached `STOPPED` in 434 ms on `991bf0c`, and reopened with the persisted stroke visible; no application crash or native-bridge error was observed. A scoped re-review closed the previous three Important and four Minor findings. ChatGPT's later independent milestone-C source/APK review returned a conditional pass.
- Milestone D was accepted on 2026-12-10 for personal daily trial on Huawei MatePad, HarmonyOS 4.2.0, with Huawei Stylus. The 17-item checklist had 16 completed items and one accepted experience limitation: occasional slight lag during initial loading and body handwriting. Installation/offline passed 3/3, textbook/writing 5/6, data safety 5/5, and diagnostics 3/3. This is not public stable-release acceptance.
- The accepted Android artifact remains `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635` / `d2b6a99-43da4d445027`; the documentation archive commit is separate. Emulator QA used version codes `1` through `5`; delivered code remains `1`.
- Android lifecycle ACK is sent only after all native selection, transfer, parsing, and diagnostics-export work settles and final save completes, including failure paths. Import/export digests are incremental, export UTF-8 is bounded, and Android backup no longer allocates a duplicate Blob. `onStop()` is non-blocking; `onDestroy()` defers WebView destruction until lifecycle saves settle or the documented five-second safety timeout. SAF export refuses a non-empty destination instead of truncating it.
- Accepted but unresolved maintenance items include occasional loading/body-writing lag, overly broad native subframe illegal-navigation handling, possible UI-thread blocking during native file I/O, lifecycle save-failure confirmation and five-second destruction fallback risk, picker/parse-specific coverage and extreme large-file behavior, long-term use beyond the user's summary acceptance, and the existing Web/PWA cache/update blockers. Do not start unrelated fixes without a new explicit user request.
- The medical import timeout did not reproduce in the diagnostic package; root cause remains unconfirmed and no fix is claimed.
- PWA navigation cache isolation and update activation timing/timeout remain Web release blockers, not milestone-C APK blockers.
- The `0.6.1-alpha` maintenance change replaces all business `window.confirm` calls with a trusted React confirmation dialog, adds Android back-event handling for that dialog, revalidates deletion/clear snapshots, drains pending writes before clearing, and preserves undo for annotation clearing. The runtime review fix also accepts `CANCEL_ACTIVE_INPUT`, requires an explicit cancellation receipt, and clears only stroke IDs whose deletion has already persisted. On 2026-12-13 the user reported that MatePad physical verification of `0.6.1-alpha` completed normally. This records the user's actual acceptance feedback without inventing itemized fault-injection results.
- The revised `0.6.1-alpha` APK source is `9fadf2a20398137c423a538864e8f8d36811b55b`, build identity `9fadf2a-bad0eb181172`, version code `2`. Final signed verification passed. The previous `595ac8e` candidate, its 191-file review package, and its emulator evidence remain historical and are retained separately; they are not presented as revised-candidate results.

## 12. Review Package Rules

- Use the repeatable review-package script rather than manually selecting files.
- For B.1, use `--base 363c679 --cumulative-base e311144 --name milestone-b1`; extract the ZIP and run `npm.cmd run review:verify -- <extracted-directory>`.
- For C, use `--base b81b0bb --cumulative-base e311144 --name milestone-c`; extract the ZIP and run `npm.cmd run review:verify -- <extracted-directory>`.
- For the `0.6.1-alpha` maintenance diff, use `--base f44bfdea504036f9be4fa7b0102acf1f78b4f0d7 --name maintenance-0.6.1`; extract the ZIP and run `npm.cmd run review:verify -- <extracted-directory>`.
- Include current source, public assets, docs, tests, configs, lockfile, `dist/`, stage diff, and necessary hashes/evidence.
- Exclude `.git`, `node_modules`, browser/Gradle/npm caches, temporary output, duplicate large baselines, private data, and secrets.
- Keep the APK separate when milestone C produces one.
- Include Android source, Manifest, Gradle configuration, wrapper, dependency versions, platform adapter, and native security tests. Exclude SDKs, Gradle caches/build outputs, local properties, signing keys/passwords, and private data.
- The review ZIP is evidence for independent review, not proof that review or physical acceptance passed.

## 13. Daily Use And Maintenance Rules

- The current phase is daily use and maintenance. Development is frozen until the user reports an actual usage problem and explicitly authorizes a scoped maintenance task.
- Do not automatically start a new milestone, feature, optimization, or broad review.
- Use a single agent for simple fixes. For complex independent tasks, prefer Codex native subagents with at most three subagents by default; the main agent owns integration.
- Assign explicit file ownership before parallel writes. Use separate Git worktrees when concurrent writes could conflict.
- Use targeted tests during development, then run full acceptance after integration when the authorized task requires it.
- Avoid duplicate builds, dependency installation, cache cleaning, and repetitive reviews without a new reason.
- Prefer automated tests and structured assertions over AI-driven step-by-step UI operation.
- Use emulators primarily for low-cost ADB, logcat, installation, launch, and batch-script smoke checks.
- Use screenshots only for necessary visual evidence or a specific defect investigation.
- Do not start screenshot, analysis, or click loops without an explicit exit condition.
- When a real device is available and the user is willing, assign subjective experience and manual interaction acceptance to the user.
- Keep automated tests, emulator smoke checks, and user physical-device acceptance distinct; do not repeat the same manual flow across all three.
- Efficiency improvements must never fabricate results or ignore explicit data-safety issues.
- Record available actual elapsed time, parallel execution, and reasons for rework in the task report.
- Internal review cannot replace ChatGPT external independent review.
- All subsequent communication and delivery reports must use Chinese.

## 14. Default GitHub Sync And Public Maintenance Rules

1. `D:\StudyHTML-github` is the single official development workspace.
2. The original workspace is kept solely as a historical archive; do not edit it for active development or perform bidirectional sync.
3. Commit source, tests, and documentation to Git after normal authorized development completes.
4. After completing required tests and the privacy/security audit, sync the completed version to GitHub (`https://github.com/Fzzywm/StudyHTML`) by default without re-asking the user each time.
5. When a new version satisfies release conditions (verified tests, signed APK, checksum, and privacy audit), create a corresponding pre-release GitHub Release (e.g., `alpha`/`beta`).
6. Never claim a version passed user physical-device acceptance before actual user verification.
7. Private textbooks, learning data, real notes/backups, diagnostic recordings, personal screenshots, signing keys, and credentials must never enter the public repository, Git history, or Release assets.
8. Do not force-push, delete remote history, or overwrite valid existing commits without explicit authorization.
9. When encountering security, permission, or data-protection issues, stop only the risky operation and continue all other safely executable work.
10. Explicit new user instructions in future tasks take precedence over these default rules.

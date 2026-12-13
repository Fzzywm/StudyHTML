# StudyHTML Android Acceptance

Last updated: 2026-12-13

## Scope

This document records milestone-C Android evidence and milestone-D Huawei MatePad / HarmonyOS 4.2.0 / Huawei Stylus acceptance. ChatGPT's independent milestone-C source/APK security review returned a conditional pass. Milestone D returned a conditional pass for personal daily trial on 2026-12-10; it is not public stable-release approval.

## Maintenance 0.6.1 Candidate Gate

The `0.6.1-alpha` candidate uses version code `2`, package `com.studyhtml.app`, the original local HTTPS origin, and the same long-term certificate. It replaces suppressed JavaScript confirmations with trusted React dialogs and adds Android back handling. The accepted `0.6.0-alpha` code `1` APK remains unchanged.

The previous `595ac8e` candidate passed TypeScript, Vitest 256/256 in 28 files, review-script tests 10/10, Playwright 145 passed with 1 intentional skip, Kotlin native tests 29/29 in 8 files, production build, and `git diff --check`. Those results remain historical evidence for that candidate.

The revised `9fadf2a` candidate closes the runtime cancellation/targeted-clear finding. It passed TypeScript, focused Vitest 65/65 in 4 files, Playwright 2/2 across desktop and tablet, production build, final signed build, and `scripts/verify-apk.ps1`. Its source commit is `9fadf2a20398137c423a538864e8f8d36811b55b` with build identity `9fadf2a-bad0eb181172`; package, version code, certificate, permissions, alignment, and packaged assets passed. The exact APK SHA-256 remains in the ignored sidecar. Full Vitest, full Playwright, review-script, and Kotlin suites were not repeated for this scoped fix.

The user then narrowed emulator acceptance to low-cost smoke checks and assigned the remaining manual interaction flows to MatePad. No further screenshot or step-by-step UI loop was performed after that instruction.

### Previous-Candidate Emulator Smoke And Retained Evidence

The following evidence belongs to `595ac8e` and is retained as historical candidate evidence. It was not repeated for the revised `9fadf2a` APK.

- `adb install -r` installed `0.6.1-alpha` code `2` over the existing code `1` APP and returned `Success`.
- The APP launched normally. The crash buffer contained no `com.studyhtml.app` crash entry; the only recorded fatal exception was an unrelated `UiAutomation` error.
- Pre-update and post-update synthetic backups had identical stable data: 1 document, 1 revision, 5 anchors, 2 body strokes, 6 note pages, 1 reading-progress record, and 1 settings record.
- Retained manual observations before the strategy change: Android back cancelled document deletion; the cancel button cancelled deletion; the current-version delete control remained disabled; old-revision deletion passed cancel and confirm; document deletion confirmed and refreshed the library; body clearing passed cancel, confirm, and undo; force-stop/cold launch kept the deleted document absent.
- A post-delete backup still contained the untouched document, revision, 5 anchors, 2 body strokes, 6 note pages, progress, and settings. The deleted synthetic document and its revision were absent.
- Local evidence is under ignored `artifacts/android/maintenance-0.6.1/`; it contains synthetic data only and is excluded from Git and the review ZIP.

### MatePad Acceptance

On 2026-12-13 the user reported that `0.6.1-alpha` MatePad physical verification completed normally. This records the user's actual acceptance feedback. The user did not provide itemized fault-injection or long-soak results, so this document does not mark those unreported checks as executed.

The original checklist remains below as a reference for future regression review:

- Physical covering installation from `0.6.0-alpha` code `1` to `0.6.1-alpha` code `2` without uninstalling.
- Preservation of existing documents, body strokes, independent notes, review state, and reading progress.
- Document and non-current revision deletion, including confirmation, cancel, close, and Android back behavior.
- Body and independent-note current-page clearing, including cancel, undo, and redo.
- Visible deletion-failure feedback and retry, duplicate-click protection, and busy-state behavior.
- Deletion persistence after force-stop/restart on the physical device.
- Overall UI presentation and interaction experience on Huawei WebView.

Emulator and desktop tests do not replace the user's physical-device feedback. No additional itemized physical result is inferred from the summary acceptance.

## Milestone D MatePad Acceptance

| Item | Value |
| --- | --- |
| Acceptance date | 2026-12-10 |
| Device | Huawei MatePad |
| OS | HarmonyOS 4.2.0 |
| Stylus | Huawei Stylus |
| Accepted APK source | `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635` |
| Build identity | `d2b6a99-43da4d445027` |
| Package / version | `com.studyhtml.app` / `0.6.0-alpha`, version code `1` |
| Result | Conditional pass for personal daily trial |

The user completed 16 of 17 acceptance items and accepted one experience limitation. The alpha label remains in place.

| Category | Result |
| --- | --- |
| Installation and offline | 3/3 |
| Textbook and handwriting | 5/6 |
| Data safety | 5/5 |
| Diagnostics | 3/3 |

Verified flows: first offline launch, medical textbook import, all seven interactive demonstrations, formulas, sidebar layout, independent notes, portrait/landscape switching, stroke persistence, recovery after force-stop, JSON import/export, and migration from the original PWA backup.

The only incomplete item was body scrolling and handwriting smoothness. The user reported slight occasional lag during initial loading and body handwriting, judged the overall experience ideal, and accepted the current limitation for daily use. No performance fix is claimed.

### Diagnostic Archive

Diagnostic evidence: user-provided JSON retained only in the original development repository. This section archives the acceptance result and ChatGPT's completed analysis; the file was not reacquired and no additional performance investigation was performed.

| Measurement | Archived Result |
| --- | --- |
| WebView provider | `com.huawei.webview` |
| WebView version | `114.0.5.302` |
| UA Chromium identifier | `114.0.5735.196` |
| Required capabilities | CSS, IndexedDB, MessageChannel, Pointer Events, ResizeObserver, and coalesced events available |
| Service Worker | Not controlled by the PWA Service Worker |
| Outer layout samples | 72; reader height normal |
| Both-sidebars-collapsed samples | 27; no bottom blank area |
| Textbook inner-layout samples | 76; SVG annotation height matched content scroll height |
| Recent frame intervals | 1200 samples; median 8.32 ms, P95 24.95 ms, maximum 108.18 ms |
| Body live-stroke rendering | Average about 2.02 ms, maximum 7 ms |
| Independent-note live rendering | Average about 3.83 ms, maximum 14.6 ms |
| Long tasks | 27; maximum 769 ms |
| Database asynchronous writes | Maximum about 1421.3 ms; not equivalent to continuous main-thread blocking |
| End-of-report queues | Zero pending database writes and zero pending strokes |

Recorded limits: bounded sample caps, insufficient handwriting samples, no scroll-specific frame series, and incomplete initial-load timing. The report supports the accepted personal-trial decision but does not establish a general performance superiority claim or prove that the occasional lag is fixed.

## Emulator Environment

| Item | Value |
| --- | --- |
| Primary emulator | MuMu Android 12 / API 32 |
| ADB endpoint | `127.0.0.1:16448` |
| WebView provider | `com.android.webview` |
| WebView version | `110.0.5481.154.1` |
| Network state | Airplane mode during offline checks |
| Package | `com.studyhtml.app` |
| Emulator QA version codes | `1` through `5`; delivered code remains `1` |
| Final version code | `1` |
| Signing certificate SHA-256 | `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380` |

The emulator WebView is not assumed to match a newer desktop Chrome or the MatePad WebView. No performance superiority is claimed.

The earlier signed `versionCode=1` candidate was cleanly uninstalled and reinstalled on MuMu. It launched offline, restored the synthetic v1 backup, and reopened the document with the persisted five-point stylus stroke visible. A new debug build from the `10c32f5` hardening source then repeated the offline restore and lifecycle checks below. The accepted signed APK retains the completed clean-install/offline smoke evidence; exact observations stay in the ignored QA sidecar.

Final signed QA on `991bf0c` repeated the clean install with airplane mode `1` and active default network `none`, restored 17 records with 0 conflicts, exported a v1 backup through SAF containing 2 strokes with stable IDs, reached `STOPPED` 434 ms after Home, and force-stopped/cold-launched with the persisted stroke visible. No application crash or native-bridge error was observed. This is emulator evidence only.

## Verified Emulator Flows

### Offline Launch And Persistence

- Earlier signed-candidate evidence: cleanly uninstalled and reinstalled the `versionCode=1` candidate from `5ce09be` on MuMu.
- Confirmed airplane mode was `1` and the active default network was `none`.
- Launched offline into the library.
- Earlier candidate restore reported 16 records, 0 conflicts, and 1 local document.
- Reopened the document and confirmed the persisted five-point stylus body stroke was visible.
- Earlier emulator evidence separately recorded creating a five-point stroke, returning to the library, reopening, force-stopping, cold-launching, and reopening with the stroke preserved; that flow is not presented as a new `5ce09be` observation.
- Earlier emulator evidence also recorded a v1 JSON backup exported through SAF and inspected locally.

Current-source debug evidence from `10c32f5`:

- Installed the rebuilt debug APK with the same package name and confirmed its bundle contained the successful-save `CANCEL_UPDATE_PREPARATION` path.
- With airplane mode still `1` and no active default network, restored the same synthetic v1 backup: 17 records, 0 conflicts, and 1 local document.
- Reopened the document and confirmed the persisted five-point stylus body stroke remained visible.
- Observed one `CANCEL_UPDATE_PREPARATION` message after each pause/stop final-save preparation.
- Measured Home to `STOPPED` at 543 ms; the previous approximately five-second UI-thread block did not reproduce.
- Returned to the reader, created a new Android stylus stroke, and confirmed it was accepted and saved.
- Force-stopped and cold-launched the APP, reopened the document, and confirmed both the original and new strokes remained visible.
- Set the reader scroll position to `scrollY=200`, force-stopped, cold-launched, reopened, and observed `scrollY=200` restored.

### Covering Update

- Built `versionCode=2` from the same source and signing identity as the `versionCode=1` candidate.
- Installed v2 with `adb install -r`; the document and stroke remained visible.
- The pre-update SAF v1 backup contained 1 document, 1 revision, 5 anchors, 2 strokes, 6 note pages, 1 progress record, and 1 settings record.
- The post-update SAF backup had the same counts: 1 document, 1 revision, 5 anchors, 2 strokes, 6 note pages, 1 progress record, and 1 settings record.
- Document IDs, revision IDs, stroke IDs, progress document IDs, anchor ID, `scrollY`, and `ratio` were identical before and after the update.

This covering-update flow is earlier emulator evidence. The `5ce09be` final-candidate check used a clean uninstall/reinstall and did not rely on the update path. The accepted source `d2b6a99` uses the same clean-install/offline smoke flow; the same-key covering-update evidence remains separate.

### SAF And Lifecycle

- Kept the SAF export picker open for more than six seconds and then saved successfully.
- Confirmed the UI reported “Android 生命周期最终保存已完成” after the transfer became idle.
- Confirmed the lifecycle fix keeps pause/stop non-blocking, waits for active transfers to settle, performs one coalesced final save, and acknowledges only after the save attempt and transfer idle.
- Added regression coverage for successful-save input unlock, failed-save transfer-idle acknowledgement, deferred WebView destruction, actual WebView identity, and non-empty SAF destination rejection.
- Confirmed a corrupt backup is rejected without changing local documents.
- Confirmed a conflicting backup reports one conflict; “保留本地数据” preserves the local conflict and reports `保留本地冲突 1 项`.

### Medical Textbook

The unchanged private local HTML sample was used. Its identifying filename and hash remain only in the original development repository and are not included in this snapshot.

Evidence from the diagnostic emulator build:

- The 2.60 MB HTML imported and opened in interactive mode.
- The body, outline, and library statistics were present: 7 interactions, 86 headings, 3 Canvas elements, and 493 SVG elements.
- MathJax `3.2.2` completed startup; 449 formula containers rendered with 0 MathJax errors and no unprocessed delimiters.
- All seven course demos were triggered and produced observable changes:

| Demo | Observed Change |
| --- | --- |
| `attenuation` | Material width and transmission calculation changed after slider input. |
| `pixelsize` | Canvas pixel hash and pixel-size/resolution values changed. |
| `ctwindow` | Bone-window preset changed tissue grayscale and window output. |
| `backprojection` | 45-angle button changed canvas pixels, angle count, and angular interval. |
| `filtercore` | Hann kernel changed canvas pixels and reconstruction description. |
| `fdkvoxel` | Beta/x changes moved the projected voxel and updated mapping output. |
| `mriweight` | Long TR/TE changed tissue signal fills and classified the result as T2-weighted. |

- An Android `stylus` swipe created one 33-point body stroke in the medical document.
- Returning to the library and reopening preserved the stroke.
- A SAF-exported backup contained the medical document, its revision and anchors, the 33-point stroke, 59 medical note pages, reading progress, and reader settings.

The earlier medical import timeout did not reproduce in the diagnostic build. Temporary content-free timing logs showed native import reads completing in hundreds of milliseconds rather than near the 20-second bridge timeout. Because the original timeout was not reproduced, no timeout or bridge behavior was changed without a confirmed root cause. Temporary logs and release WebView debugging were removed afterward.

## Final Artifact Gate

The `10c32f5` current-source debug build passed the offline restore, lifecycle-resume, new-stylus-input, cold-start persistence, and progress-restoration checks above. Whole-branch review fixes then added the unified native-transfer guard, picker-failure cleanup, incremental digests, bounded UTF-8 export, and Android backup Blob removal. Final signed APK/review-ZIP regeneration and the clean-install/offline smoke check are complete. The accepted APK source is `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`, build identity `d2b6a99-43da4d445027`; the exact APK SHA-256 remains only in the ignored `artifacts/android/StudyHTML-0.6.0-alpha.json` sidecar. The later documentation archive commit is separate and does not rebuild or overwrite the accepted artifacts.

## Not Verified

- MatePad covering installation of the delivered APK.
- Itemized `0.6.1-alpha` fault-injection and long-soak details beyond the user's summary acceptance.
- Long-term daily-use and storage-quota pressure behavior.
- Exhaustive Huawei Stylus Gen 3 pressure-curve, hover, and palm-rejection coverage beyond the accepted checklist.
- Picker/parse-specific failure coverage and extreme large-file behavior.
- Lifecycle save-failure confirmation and behavior when an abnormally slow transfer exceeds the five-second destruction timeout.
- Web/PWA release approval.
- Public stable-release approval.

## Evidence Files

Emulator evidence is kept under ignored `artifacts/android/`, including:

- `emu-medical-stylus.png`
- `emu-medical-backup-v5.json`
- `emu-medical-export-picker-ui.xml`
- `emu-medical-native-timing.log`
- `emu-backup.json`, `emu-backup-after-update.json`, and `emu-backup-v3.json`
- conflict, corrupt-backup, update, and lifecycle UI XML captures

Milestone-D physical evidence supplied by the user includes a diagnostic JSON retained only in the original development repository. Its analyzed summary is archived above; no private textbook or note content is copied into this document.

These files are local QA evidence, not private user notes, and are excluded from Git and the review ZIP unless explicitly selected as sanitized evidence.

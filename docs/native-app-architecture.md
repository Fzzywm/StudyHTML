# StudyHTML Native App Architecture

Last updated: 2026-12-11

## Decision

Milestone C uses a Kotlin Android shell around the existing React/TypeScript/Vite reader. The shell uses Android WebView, AndroidX WebKit safe messages, `WebViewAssetLoader`, and Storage Access Framework. Capacitor was evaluated but not selected because it adds a plugin runtime and bridge layer without removing the required security checks.

The `0.6.0-alpha` implementation, automated verification, signed candidate build, clean-emulator installation, covering-update test, review-package generation/extraction verification, lifecycle/SAF hardening, and whole-branch review fixes are complete. The hardening source commit is `10c32f593313c2b63f60e4104950943d057573ae`. ChatGPT's independent source/APK review returned a conditional pass, and milestone-D MatePad acceptance returned a conditional pass for personal daily trial on 2026-12-10. The accepted APK source is `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`, build identity `d2b6a99-43da4d445027`. The scoped `0.6.1-alpha` maintenance candidate keeps the same shell and trust boundaries while replacing suppressed JavaScript confirmations with trusted React dialogs.

## Fixed Identity

| Item | Value |
| --- | --- |
| Application ID | `com.studyhtml.app` |
| Version name | `0.6.1-alpha` maintenance candidate; accepted `0.6.0-alpha` retained |
| Final version code | `2`; user-installed accepted version remains `1` |
| Accepted source commit | `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635` |
| Accepted build identity | `d2b6a99-43da4d445027` |
| Local URL | `https://appassets.androidplatform.net/assets/www/index.html` |
| Asset path | `assets/www/` |
| Minimum SDK | 26 |
| Target/compile SDK | 35 |
| Database | Dexie v4, nine tables |
| Signing certificate SHA-256 | `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380` |

## Trust Boundaries

The Android WebView loads only the trusted application page from the fixed local HTTPS origin. Imported textbooks remain sandboxed iframes with `sandbox="allow-scripts"` and strict CSP; they never receive `allow-same-origin`.

`WebMessageListenerCompat` is used instead of `addJavascriptInterface`. The native bridge accepts a request only when:

1. `isMainFrame` is true.
2. The source URL exactly matches the trusted application URL.
3. The JSON message has the expected version, request ID, operation, and payload shape.
4. The operation is one of the allowlisted file/lifecycle operations.
5. Payload, chunk, file, token, and rate limits are satisfied.

Child frames, opaque origins, unexpected navigations, malformed messages, unknown operations, and oversized messages are rejected. If AndroidX WebKit safe messaging is unavailable, the activity shows a fatal compatibility message and does not load the reader.

Android back is handled by `OnBackPressedDispatcher` and `AndroidBackCoordinator`. The shell evaluates a cancelable `studyhtml:back` event only in the trusted top-level page. A visible React confirmation dialog prevents the event and consumes back; a busy dialog keeps the APP open; otherwise back finishes the Activity. Repeated back requests are ignored while evaluation is pending, and evaluation failure falls back to finishing. No `WebChromeClient` is installed, so imported or business JavaScript cannot enable native `alert`/`confirm` popups.

## Offline And Network Policy

All HTML, JavaScript, CSS, icons, and runtime assets are packaged in the APK and served locally. The Manifest declares no INTERNET permission, cleartext traffic is disabled, file/content access is disabled, and non-local WebView requests are blocked. The Android build does not register the Web deployment Service Worker.

## File Transfer

The TypeScript platform adapter is a narrow set of functions rather than a class interface. Web keeps the existing file input and Blob download implementation. Android uses SAF `OpenDocument` and `CreateDocument`.

The native request envelope is `{ v: 1, id, op, payload }`. Responses use the same version and request ID. The allowlisted operations are `ping`, `pickHtml`, `pickBackup`, `pickLegacy`, `pickRevision`, `exportStart`, `exportWrite`, `exportEnd`, `exportAbort`, `importRead`, `importFinish`, `importAbort`, and `lifecycleAck`. No operation accepts a path or URI from JavaScript; the only file identity accepted from the trusted page is an opaque, expiring transfer token issued by the native shell.

- HTML selection: maximum 50 MB.
- StudyHTML backup and diagnostic transfer: maximum 100 MB.
- Export: bounded 256 KiB Base64 chunks streamed to an already selected SAF destination.
- One active transfer, expiring tokens, cancellation, and partial-file cleanup prevent unbounded or stale operations.
- HTML, backup, legacy JSON, revision, and diagnostics operations share one Android transfer guard that covers selection, chunk transfer, parsing, and failure cleanup before lifecycle acknowledgement.
- Import digest verification hashes received chunks incrementally. Export counts and encodes UTF-8 incrementally in bounded chunks, and Android backup does not allocate a duplicate Blob.
- Before opening a SAF destination for writing, the shell reads its first byte. A non-empty destination is rejected with `export_exists`; the existing file is not truncated or deleted.

Import replies are pulled one chunk at a time by the trusted page, so the bridge does not enqueue an entire 50 MB or 100 MB file as WebView messages. Native and TypeScript both enforce chunk, total-size, token, response-shape, and SHA-256 checks. Export writes are acknowledged per chunk and a failed or incomplete transfer is aborted and cleaned up.

The `studyhtml-backup` JSON format remains the PWA-to-APK migration path. 0.7.0-alpha exports version 2 to preserve routed metadata and continues to read version 1; older builds reject version 2 explicitly. No database file is copied between Web and APP.

## Lifecycle And Saving

The shared final-save coordinator owns the `idle`, `preparing`, `freezing`, `draining`, `saved`, and `failed` phases. Android pause/stop events and PWA update preparation use the same entry point. Android unlocks after a successful lifecycle save; PWA activation retains its lock until activation or cancellation. A failed save unlocks immediately and surfaces an error instead of leaving the reader unusable.

All database writes, including strokes, undo/redo/delete, progress, settings, imports, restore, legacy JSON, note-page initialization, and note-page selection, pass through the coordinator.

Android pause/stop never waits on the UI thread. When any native selection, transfer, parsing, or diagnostics export is active, the page defers one coalesced final save until all work becomes idle. Lifecycle acknowledgement is sent only after the save attempt completes and no transfer remains active, including failure paths. `onDestroy()` defers WebView destruction until all lifecycle requests settle or the five-second safety timeout expires. That timeout is a bounded, potentially lossy fallback for abnormally slow transfers or saves; a process killed during the deferred interval remains a platform limitation. Incomplete transfers are aborted when native communication is revoked.

## Diagnostics

The native shell injects read-only WebView provider/version and Android app identity before trusted page scripts run. Existing diagnostics continue to report CSS/API support, IndexedDB, MessageChannel, Pointer Events, pressure, ResizeObserver, coalesced events, geometry, scenes, frames, and database queues. Diagnostics remain default-off and privacy-filtered.

MuMu Android 12/API 32 with WebView `110.0.5481.154.1` exercised the final candidate's clean offline reinstall, synthetic v1 restore with 17 records and 0 conflicts, SAF export of 2 strokes with stable IDs, 434 ms Home-to-`STOPPED` on `991bf0c`, and force-stop/cold-launch stroke visibility. Earlier emulator evidence covers a same-key covering update, the unchanged medical textbook, all seven interactions, MathJax, a persisted 33-point stylus body stroke, and SAF backup contents. This is emulator evidence only.

Milestone-D physical diagnostics on 2026-12-10 reported `com.huawei.webview` `114.0.5.302` with Chromium UA `114.0.5735.196`, no PWA Service Worker control, normal reader geometry, matching annotation/content heights, 27 long tasks with a 769 ms maximum, and zero pending writes or strokes at the end. The user accepted occasional slight initial-loading and body-handwriting lag for personal daily use. See `docs/android-acceptance.md` for measurements and sampling limits.

## Limits

- The alpha APK is accepted for personal daily trial, not released as a public stable version.
- Exhaustive Huawei stylus pressure, palm-rejection, hover, and latency coverage remains outside the accepted 17-item checklist.
- Occasional initial-loading and body-handwriting lag remains accepted but unresolved.
- Native subframe illegal-navigation handling is overly broad, and native file reads/writes may block the UI thread.
- Lifecycle save-failure confirmation and the five-second destruction fallback retain loss risk.
- Picker/parse-specific coverage, extreme large-file behavior, MatePad covering installation, and long-term use remain unverified.
- The earlier medical import timeout did not reproduce in the diagnostic package; native reads completed in hundreds of milliseconds. Root cause remains unconfirmed, and no timeout or bridge behavior was changed.
- The exact delivered APK SHA-256 and final source HEAD are recorded only in the ignored `artifacts/android/StudyHTML-0.6.0-alpha.json` sidecar, never in tracked documentation or build-identity inputs.

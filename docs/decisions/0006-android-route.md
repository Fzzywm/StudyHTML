# ADR 0006: Android Technical Route

Status: Accepted and implemented; independent source/APK review returned a conditional pass; milestone-D MatePad personal daily-trial acceptance returned a conditional pass

## Context

The final product must be an independently installed, offline APK with safe local file import/export, persistent notes, fixed update identity, and no dependency on Netlify or another website.

## Candidates

- Kotlin/Java with Android WebView and AndroidX WebKit.
- Capacitor hybrid APP.

## Evaluation Criteria

- Reuse of the existing React/TypeScript/Vite and reader runtime.
- All required assets packaged in the APK and offline first launch.
- Reliable Storage Access Framework file picker and export.
- IndexedDB persistence and backup migration.
- Safe, origin-restricted native messaging.
- Fixed local origin, application ID, signing identity, and update compatibility.
- Actual SDK/JDK/Gradle availability and MatePad installability.

## Decision And Evidence

Select Kotlin with Android WebView, AndroidX WebKit `WebMessageListenerCompat`, `WebViewAssetLoader`, and Storage Access Framework. Do not use Capacitor for this milestone.

Actual environment inspection on 2026-12-08 found only Java 8 initially and no Android SDK or Gradle. The authorized toolchain was installed outside the repository:

- Temurin JDK 17.0.21.1+2.
- Gradle 8.9.
- Android SDK platform 35, build-tools 35.0.0, platform-tools 37.0.3.
- MuMu Android 12 and Android 15 instances with adb installed; no physical MatePad was available.

The direct shell has fewer moving parts than Capacitor while preserving the existing React/TypeScript/Vite core. AndroidX WebKit provides origin-restricted safe messages without `addJavascriptInterface`; `WebViewAssetLoader` provides a fixed HTTPS origin; SAF provides scoped file access without broad storage permissions.

Milestone C implementation added native policy/protocol tests, a TypeScript platform adapter, bounded SAF transfer, a shared final-save coordinator, repeatable signed APK tooling, and Android review-package rules. Hardening commit `10c32f5` recorded 237/237 Vitest passes, 10/10 review-script passes, 137 Playwright passes with 1 skip, 23/23 Kotlin native-test passes after `--rerun-tasks`, a passing production build, and a passing diff check. Subsequent whole-branch review fixes added a unified native-transfer lifecycle guard, picker-failure cleanup, incremental SHA-256, bounded UTF-8 export, Android backup Blob removal, and id-less security-error filtering; verification reached 245/245 Vitest and 25/25 Kotlin tests. The signed `versionCode=1` candidate passed APK verification, clean MuMu offline uninstall/reinstall, synthetic v1 restore, SAF export of 2 strokes with stable IDs, 434 ms Home-to-`STOPPED` on `991bf0c`, and force-stop/cold-launch stroke visibility. A scoped re-review closed the previous three Important and four Minor findings. ChatGPT's later independent source/APK review returned a conditional pass. The emulator evidence remains separate from the later MatePad result.

## Fixed Identity And Security Principles

- Fixed application ID `com.studyhtml.app`, version name `0.6.0-alpha`, final version code `1`, and a locally retained signing identity.
- Signing certificate SHA-256 `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380`; private keys and passwords remain local and untracked.
- Monotonically increasing `versionCode` for later updates; never reuse or decrease a delivered code.
- Fixed safe local resource origin `https://appassets.androidplatform.net/assets/www/index.html` through `WebViewAssetLoader`.
- APP build does not register the Web deployment Service Worker.
- PWA and APP storage remain separate; JSON backup is the migration path.
- APK contains no INTERNET permission. Imported HTML remains in an opaque-origin sandboxed iframe.
- Native bridge requests must pass exact main-frame URL, schema, operation, size, token, and rate checks. Unsupported safe messaging fails closed.

## Revisit When

Revisit if the actual MatePad WebView cannot run the unchanged medical textbook, preserve IndexedDB data, support the required safe-message feature, or provide acceptable interaction latency after evidence-driven fixes.

## Related Milestone And State

The route is implemented and the hardening/review-fix evidence is complete. Final APK/review-ZIP regeneration is complete so both artifacts embed accepted source `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`, build identity `d2b6a99-43da4d445027`. Emulator QA used version codes `1` through `5`; delivered code remains `1`.

Independent source/APK security review returned a conditional pass. Milestone D on 2026-12-10 returned a conditional pass for personal daily trial on MatePad, with 16/17 items complete and occasional initial-loading/body-handwriting lag accepted. The exact delivered APK SHA-256 and accepted source HEAD are recorded only in the ignored `artifacts/android/StudyHTML-0.6.0-alpha.json` sidecar. Web/PWA release remains pending; its cache/update issues are not blockers for the accepted independent APK. Development is frozen until a new explicit maintenance request.

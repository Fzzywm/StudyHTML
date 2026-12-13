# StudyHTML Android Build

Last updated: 2026-12-13

## Status

Milestone C produced an independently installable `0.6.0-alpha` APK around the shared React/TypeScript/Vite reader. ChatGPT's independent source/APK review returned a conditional pass, and milestone-D MatePad acceptance returned a conditional pass for personal daily trial on 2026-12-10. Automated tests, emulator evidence, independent review, and physical acceptance remain separate states. The alpha label remains; public stable-release approval is not claimed.

No push, merge, remote PR, Netlify deployment, or Web/PWA release is part of this build.

Final-candidate state: implementation, automated verification, signed `versionCode=1` candidate build, clean-emulator installation, covering-update evidence, review-package generation/extraction verification, lifecycle/SAF hardening, and whole-branch review fixes are complete. The hardening source commit is `10c32f593313c2b63f60e4104950943d057573ae`. The accepted APK source is `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`, build identity `d2b6a99-43da4d445027`; the clean-install/offline smoke check and sidecar metadata are complete. Final signed QA on `991bf0c` restored 17 records with 0 conflicts, exported 2 strokes with stable IDs, reached `STOPPED` in 434 ms after Home, and preserved the visible stroke through force-stop/cold launch.

The project is in daily use and maintenance. The user explicitly authorized the scoped `0.6.1-alpha` confirmation-dialog fix on 2026-12-11. This candidate uses version code `2`, preserves the accepted `0.6.0-alpha` code `1` APK, and must not be pushed, merged, publicly released, or used to start another milestone.

The previous `595ac8e` candidate was built and verified with build identity `595ac8e-03d4e6a6e35d`; its full minimal review ZIP verified with 191 files and 190 SHA-256 entries, and its MuMu covering-install/launch smoke checks passed. That APK and evidence are retained separately.

The revised `0.6.1-alpha` APK is built and verified from source commit `9fadf2a20398137c423a538864e8f8d36811b55b`, build identity `9fadf2a-bad0eb181172`. It closes the runtime cancellation/targeted-clear review finding. Final verification passed package/version, non-debuggable status, permissions, long-term certificate, zipalign, and packaged assets. The revised APK was not put through another emulator UI flow; remaining manual interaction acceptance is assigned to MatePad.

The authorized `0.7.0-alpha` routed-HTML MVP uses version code `3`. It preserves the package, origin, Dexie v4/nine tables, Android bridge, permissions, and long-term certificate. The final signed candidate is built only after the source and documentation commit is clean; exact APK metadata remains in the ignored `artifacts/android/StudyHTML-0.7.0-alpha.json` sidecar. Automated tests, emulator smoke, independent review, and MatePad acceptance remain separate states.

## Fixed Identity

| Item | Value |
| --- | --- |
| Application ID | `com.studyhtml.app` |
| Version name | `0.7.0-alpha` routed-HTML candidate |
| Final version code | `3` |
| Accepted previous versions | `0.6.0-alpha` code `1`; user-accepted `0.6.1-alpha` code `2` |
| Accepted source commit | `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635` |
| Accepted build identity | `d2b6a99-43da4d445027` |
| Local origin | `https://appassets.androidplatform.net/assets/www/index.html` |
| Asset path | `assets/www/` |
| Minimum SDK | `26` |
| Target/compile SDK | `35` |
| Database | Dexie v4, nine tables |
| Release certificate SHA-256 | `bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380` |

The certificate fingerprint is public build metadata. The private key and passwords are not.

The exact `0.7.0-alpha` APK SHA-256 and source HEAD are recorded only in the ignored `artifacts/android/StudyHTML-0.7.0-alpha.json` sidecar. The `0.6.0-alpha` and `0.6.1-alpha` sidecars and APKs remain unchanged. Do not copy private signing data or APK hashes into tracked documentation, source comments, the review manifest, or any input to the build identity.

## Toolchain

The verified Windows toolchain is installed outside the repository:

- Temurin JDK `17.0.21.1+2`.
- Gradle `8.9`.
- Android SDK platform `35`.
- Android build-tools `35.0.0`.
- Android platform-tools `37.0.3`.
- MuMu Android 12/API 32 and Android 15 instances with adb for emulator QA.

The repository path contains non-ASCII characters. `scripts/build-android.ps1` therefore creates a temporary `subst` drive mapping for Gradle and removes it in a `finally` block. This avoids Gradle path decoding failures without moving or rewriting the project.

## Local Signing

Signing material lives only in ignored `.local-signing/`:

- `.local-signing/studyhtml-release.jks`
- `.local-signing/signing.properties`

The build script refuses to overwrite existing signing material. If both files are absent, the user can create a long-term local identity with:

```powershell
.\scripts\build-android.ps1 -CreateSigning
```

The script generates a random local password, creates a 4096-bit RSA keystore, and writes the local properties file. Back up both files together to a secure offline location. Do not commit them, place them in a review ZIP, send them to another person, or paste passwords into chat.

If either file is lost, restore the pair from the secure backup. Generating a replacement identity produces a different certificate and Android will reject it as an in-place update.

## Repeatable Build

From the repository root, with a clean worktree:

```powershell
npm.cmd install
npm.cmd run typecheck
npm.cmd run test
npm.cmd run build
npm.cmd run test:e2e -- --reporter=line
npm.cmd run test:review
.\scripts\build-android.ps1 -VersionCode 3
```

The build script:

1. Refuses a dirty source worktree.
2. Records the source HEAD and deterministic source fingerprint.
3. Builds Android Web assets with relative URLs.
4. Verifies that the embedded build identity matches the source HEAD and fingerprint.
5. Runs a clean Gradle `assembleRelease` with the requested version code.
6. Copies the signed APK to `artifacts/android/StudyHTML-0.7.0-alpha.apk`.
7. Verifies package/version metadata, non-debuggable status, permissions, certificate, zipalign, required assets, and index-referenced assets.
8. Writes `artifacts/android/StudyHTML-0.7.0-alpha.json` with the APK SHA-256, package, version code, certificate fingerprint, permissions, asset count, source HEAD, and build identity.

For a later signed candidate, increase `-VersionCode`; never reuse or decrease a delivered version code. Historical emulator QA used version codes `1` through `5`; delivered `0.6.0-alpha` remains code `1`, user-accepted `0.6.1-alpha` is code `2`, and this routed candidate is code `3`.

The accepted build was run from committed source `d2b6a9935b4a6c63b7d54e99801c37c6a69c5635`. A dirty worktree is rejected so the embedded HEAD and source fingerprint identify the actual APK. Do not rerun the build during the current freeze.

To verify an existing APK without rebuilding:

```powershell
.\scripts\verify-apk.ps1 `
  -ApkPath .\artifacts\android\StudyHTML-0.7.0-alpha.apk `
  -ExpectedCertificateSha256 bc807ada26994bf731179f1867fb3d6ea11aded224e0e4271be0bea52d28a380
```

## Offline And Security Checks

The release verification script requires:

- No `android.permission.INTERNET`.
- No unexpected permissions.
- No application-debuggable flag.
- The expected signing certificate.
- Valid zipalign output.
- Packaged `assets/www/index.html` and referenced JS/CSS assets.
- No signing material inside the APK.

The Android shell fails closed if AndroidX WebKit safe messages are unavailable. It does not fall back to `addJavascriptInterface`. Imported HTML remains in `sandbox="allow-scripts"` without `allow-same-origin`.

## Installation And Update

Install on a device or emulator:

```powershell
adb install -r .\artifacts\android\StudyHTML-0.7.0-alpha.apk
```

For future updates, keep the same application ID and signing key, increase `versionCode`, export a JSON backup first, and install with `-r`. Do not uninstall the old APP unless the user explicitly intends to erase its local data.

The `versionCode=1` candidate was cleanly uninstalled and reinstalled on MuMu, launched with airplane mode `1` and active default network `none`, restored the synthetic v1 backup, and reopened the document with its persisted five-point stylus stroke visible. The accepted signed APK retains the completed clean-install/offline smoke evidence; exact observations stay in the ignored QA sidecar. Milestone-D MatePad acceptance is recorded in `docs/android-acceptance.md`.

Web/PWA and Android IndexedDB stores are separate. Migrate with the JSON backup format: export from Web/PWA, then use “恢复备份” in the APK. The backup preserves documents, revisions, original HTML, anchors, vector strokes, note pages, text notes, study states, reading progress, and supported settings. 0.7.0-alpha exports backup v2 and reads v1; older versions reject v2 rather than dropping `routeId`.

## Review Package

After the final source commit and clean Web build:

```powershell
npm.cmd run review:package -- --base c42dfeb --name routed-html-0.7.0
npm.cmd run review:verify -- review-artifacts\extracted\routed-html-0.7.0
```

The review ZIP includes Android source, Manifest, Gradle configuration, wrapper, dependency versions, platform adapter, native security tests, shared Web source, docs, tests, `dist/`, stage diff, cumulative diff, inventory, and hashes. It excludes SDKs, caches, native build output, local properties, private data, and signing material. The APK is delivered separately and is not duplicated inside the review ZIP. The generated Web `dist/` assets are included and checksummed; `SHA256SUMS.txt` intentionally does not list itself.

The milestone-C review ZIP remains historical evidence for `0.6.0-alpha`. The previous full `0.6.1-alpha` package uses `--base f44bfdea504036f9be4fa7b0102acf1f78b4f0d7 --name maintenance-0.6.1` and remains tied to `595ac8e`. The revised `9fadf2a` delivery uses a small incremental package for `595ac8e..9fadf2a`; it does not regenerate or overwrite the full historical ZIP.

The `0.7.0-alpha` package uses `--base c42dfeb --name routed-html-0.7.0` and is generated from the committed source/build identity. A later documentation closeout commit may record the final APK hash and review evidence without rebuilding or changing that APK source identity.

## Troubleshooting

- `Plugin ... was not found` in the restricted sandbox can indicate blocked dependency resolution. Run Gradle outside the sandbox with user approval; do not change repository URLs or disable signature verification.
- The Gradle wrapper may try to download Gradle when its distribution is absent. The verified build uses the installed Gradle `8.9` distribution.
- A non-ASCII project path in Gradle errors indicates the documented path issue; use the provided build script or the same temporary-drive approach.
- `INSTALL_FAILED_VERSION_DOWNGRADE` means the target already has a higher test `versionCode`. Use a clean emulator or a higher test code; do not uninstall user data to work around it.
- WebView remote debugging is enabled only for debug builds. Release APKs must not enable it.

## Related Documents

- `docs/native-app-architecture.md`
- `docs/android-acceptance.md`
- `docs/decisions/0006-android-route.md`
- `docs/test-report.md`

Final-candidate verification on `10c32f5` and MuMu evidence are recorded in `docs/test-report.md` and `docs/android-acceptance.md`.

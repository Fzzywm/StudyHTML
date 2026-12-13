import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, rm, mkdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as buildIdentity from './build-identity.mjs';
import {
  REQUIRED_ANDROID_REVIEW_FILES,
  requiredReviewFiles,
  shouldExcludeReviewFile,
  verifyReviewInventory,
  verifyExtractedReviewPackage,
} from './review-package-policy.mjs';

test('database source and test are required while real databases and secrets are excluded', () => {
  const tracked = [
    'src/storage/db.ts',
    'src/storage/db.test.ts',
    'src/storage/private-notes.db',
    'src/storage/private-notes.sqlite3',
    'docs/.env.local',
    'docs/signing.keystore',
    'src/core/document.ts',
  ];
  assert.equal(shouldExcludeReviewFile('src/storage/db.ts'), false);
  assert.equal(shouldExcludeReviewFile('src/storage/db.test.ts'), false);
  for (const path of tracked.slice(2, 6)) assert.equal(shouldExcludeReviewFile(path), true, path);
  assert.deepEqual(requiredReviewFiles(tracked), [
    'src/core/document.ts',
    'src/storage/db.test.ts',
    'src/storage/db.ts',
  ]);
});

test('Android source and native tests are required while build output and signing files are excluded', () => {
  const tracked = [
    'android/app/src/main/java/com/studyhtml/app/MainActivity.kt',
    'android/app/src/test/java/com/studyhtml/app/BridgePolicyTest.kt',
    'android/gradle/wrapper/gradle-wrapper.jar',
    'android/app/build/outputs/apk/debug/app-debug.apk',
    'android/.gradle/8.9/fileHashes/fileHashes.lock',
    'android/.kotlin/sessions/kotlin-compiler-...',
    'android/app/src/main/assets/www/index.html',
    'android/local.properties',
    '.local-signing/studyhtml-release.jks',
    '.local-signing/signing.properties',
    'docs/signing.properties',
    'artifacts/android/StudyHTML-0.7.0-alpha.apk',
  ];
  assert.deepEqual(requiredReviewFiles(tracked), [
    'android/app/src/main/java/com/studyhtml/app/MainActivity.kt',
    'android/app/src/test/java/com/studyhtml/app/BridgePolicyTest.kt',
    'android/gradle/wrapper/gradle-wrapper.jar',
  ]);
});

test('Android source fingerprint ignores generated files but changes with native source', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studyhtml-android-fingerprint-test-'));
  try {
    const files = [
      'android/app/src/main/java/com/studyhtml/app/MainActivity.kt',
      'android/app/build/outputs/apk/release/app-release.apk',
      'android/app/src/main/assets/www/index.html',
      'android/local.properties',
    ];
    for (const name of files) {
      await mkdir(path.dirname(path.join(root, name)), { recursive: true });
      await writeFile(path.join(root, name), name);
    }
    const initial = buildIdentity.androidSourceFingerprint(root);
    await writeFile(path.join(root, files[1]), 'generated output changed');
    await writeFile(path.join(root, files[2]), 'generated assets changed');
    await writeFile(path.join(root, files[3]), 'sdk.dir=changed');
    assert.equal(buildIdentity.androidSourceFingerprint(root), initial);
    await writeFile(path.join(root, files[0]), 'native source changed');
    assert.notEqual(buildIdentity.androidSourceFingerprint(root), initial);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('review inventory rejects missing tracked source and tests', () => {
  const required = ['src/storage/db.ts', 'src/storage/db.test.ts', 'package.json', 'vite.config.ts'];
  assert.throws(
    () => verifyReviewInventory(required, ['src/storage/db.ts', 'package.json', 'vite.config.ts']),
    /src\/storage\/db\.test\.ts/,
  );
  assert.doesNotThrow(() => verifyReviewInventory(required, required));
});

test('review inventory rejects unexpected files that may contain private material', () => {
  assert.throws(
    () => verifyReviewInventory(['src/storage/db.ts'], ['src/storage/db.ts', 'notes/private.json']),
    /notes\/private\.json/,
  );
});

test('extracted package rejects a missing required source file', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studyhtml-review-test-'));
  try {
    await writeFile(path.join(root, 'manifest.json'), JSON.stringify({
      milestone: 'milestone-b1',
      includedFiles: ['manifest.json', 'SHA256SUMS.txt', 'src/storage/db.ts'],
      requiredSourceFiles: ['src/storage/db.ts'],
    }));
    await writeFile(path.join(root, 'SHA256SUMS.txt'), '');
    await assert.rejects(verifyExtractedReviewPackage(root), /src\/storage\/db\.ts/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('extracted package rejects a mismatched source fingerprint', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studyhtml-review-test-'));
  const files = [
    'src/storage/db.ts', 'public/sw.js', 'index.html', 'vite.config.ts', 'package.json',
    'dist/index.html', 'dist/assets/main.js',
  ];
  try {
    for (const name of files) {
      await mkdir(path.dirname(path.join(root, name)), { recursive: true });
      await writeFile(path.join(root, name), name === 'dist/index.html'
        ? '<script src="/assets/main.js"></script>' : name);
    }
    const fingerprint = buildIdentity.sourceFingerprint(root);
    await writeFile(path.join(root, 'dist/assets/main.js'), `build=${`1234567-${fingerprint}`}`);
    const manifest = {
      milestone: 'milestone-b1', includedFiles: [...files, 'manifest.json', 'SHA256SUMS.txt'],
      requiredSourceFiles: files.filter((name) => !name.startsWith('dist/')),
      sourceFingerprint: '000000000000', headShort: '1234567',
      buildId: `1234567-${fingerprint}`,
    };
    await writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest));
    const sums = await Promise.all([...files, 'manifest.json'].map(async (name) =>
      `${createHash('sha256').update(await readFile(path.join(root, name))).digest('hex')}  milestone-b1/${name}`));
    await writeFile(path.join(root, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`);
    await assert.rejects(verifyExtractedReviewPackage(root), /fingerprint/i);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('extracted package rejects a mismatched Android source fingerprint', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studyhtml-review-android-test-'));
  const files = [
    'src/storage/db.ts', 'public/sw.js', 'index.html', 'vite.config.ts', 'package.json',
    'dist/index.html', 'dist/assets/main.js',
    ...REQUIRED_ANDROID_REVIEW_FILES,
  ];
  try {
    for (const name of files) {
      await mkdir(path.dirname(path.join(root, name)), { recursive: true });
      await writeFile(path.join(root, name), name === 'dist/index.html'
        ? '<script src="/assets/main.js"></script>' : name);
    }
    const fingerprint = buildIdentity.sourceFingerprint(root);
    await writeFile(path.join(root, 'dist/assets/main.js'), `build=${`1234567-${fingerprint}`}`);
    const manifest = {
      milestone: 'milestone-c', includedFiles: [...files, 'manifest.json', 'SHA256SUMS.txt'],
      requiredSourceFiles: files.filter((name) => !name.startsWith('dist/')),
      sourceFingerprint: fingerprint, headShort: '1234567',
      buildId: `1234567-${fingerprint}`,
      androidSourceFingerprint: '000000000000',
    };
    await writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest));
    const sums = await Promise.all([...files, 'manifest.json'].map(async (name) =>
      `${createHash('sha256').update(await readFile(path.join(root, name))).digest('hex')}  milestone-c/${name}`));
    await writeFile(path.join(root, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`);
    await assert.rejects(verifyExtractedReviewPackage(root), /Android source fingerprint/i);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('schemaVersion 3 milestone-c packages cannot omit Android inventory and fingerprint', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studyhtml-review-android-required-test-'));
  const files = [
    'src/storage/db.ts', 'public/sw.js', 'index.html', 'vite.config.ts', 'package.json',
    'dist/index.html', 'dist/assets/main.js',
  ];
  try {
    for (const name of files) {
      await mkdir(path.dirname(path.join(root, name)), { recursive: true });
      await writeFile(path.join(root, name), name === 'dist/index.html'
        ? '<script src="/assets/main.js"></script>' : name);
    }
    const fingerprint = buildIdentity.sourceFingerprint(root);
    await writeFile(path.join(root, 'dist/assets/main.js'), `build=${`1234567-${fingerprint}`}`);
    const manifest = {
      schemaVersion: 3,
      milestone: 'milestone-c', includedFiles: [...files, 'manifest.json', 'SHA256SUMS.txt'],
      requiredSourceFiles: files.filter((name) => !name.startsWith('dist/')),
      sourceFingerprint: fingerprint, headShort: '1234567',
      buildId: `1234567-${fingerprint}`,
    };
    await writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest));
    const sums = await Promise.all([...files, 'manifest.json'].map(async (name) =>
      `${createHash('sha256').update(await readFile(path.join(root, name))).digest('hex')}  milestone-c/${name}`));
    await writeFile(path.join(root, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`);
    await assert.rejects(verifyExtractedReviewPackage(root), /Android/i);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('Android PowerShell tooling policy regressions pass', () => {
  const result = spawnSync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', path.join(process.cwd(), 'scripts', 'android-tooling.test.ps1'),
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

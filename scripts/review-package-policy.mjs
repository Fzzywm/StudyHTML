import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { androidSourceFingerprint, sourceFingerprint } from './build-identity.mjs';

const EXCLUDED_DIRECTORIES = new Set([
  '.git', '.gradle', '.npm-cache', '.playwright-browsers', '.baselines',
  '.kotlin', '.local-signing', 'coverage', 'node_modules', 'playwright-report',
  'review-artifacts', 'test-results',
]);
const SENSITIVE_EXTENSIONS = new Set([
  '.pem', '.key', '.keystore', '.jks', '.p12', '.pfx', '.db', '.sqlite', '.sqlite3',
]);

export const REQUIRED_ANDROID_REVIEW_FILES = [
  'android/build.gradle.kts',
  'android/settings.gradle.kts',
  'android/gradle.properties',
  'android/gradlew',
  'android/gradlew.bat',
  'android/gradle/wrapper/gradle-wrapper.jar',
  'android/gradle/wrapper/gradle-wrapper.properties',
  'android/app/build.gradle.kts',
  'android/app/proguard-rules.pro',
  'android/app/src/main/AndroidManifest.xml',
  'android/app/src/main/java/com/studyhtml/app/BridgeConstants.kt',
  'android/app/src/main/java/com/studyhtml/app/AndroidBackCoordinator.kt',
  'android/app/src/main/java/com/studyhtml/app/BridgePolicy.kt',
  'android/app/src/main/java/com/studyhtml/app/MainActivity.kt',
  'android/app/src/main/java/com/studyhtml/app/NativeBridge.kt',
  'android/app/src/main/res/drawable-nodpi/ic_launcher.png',
  'android/app/src/main/res/values/strings.xml',
  'android/app/src/main/res/values/themes.xml',
  'android/app/src/main/res/xml/data_extraction_rules.xml',
  'android/app/src/main/res/xml/network_security_config.xml',
  'android/app/src/test/java/com/studyhtml/app/BridgePolicyTest.kt',
  'android/app/src/test/java/com/studyhtml/app/AndroidBackCoordinatorTest.kt',
];

export function shouldExcludeReviewFile(relativePath) {
  const normalized = relativePath.replaceAll('\\', '/');
  const parts = normalized.split('/');
  if (parts.some((part) => EXCLUDED_DIRECTORIES.has(part))) return true;
  if (normalized.startsWith('artifacts/android/')) return true;
  if (normalized === 'android/local.properties') return true;
  if (normalized.startsWith('android/') && parts.includes('build')) return true;
  if (normalized === 'android/app/src/main/assets/www' || normalized.startsWith('android/app/src/main/assets/www/')) return true;
  const name = parts.at(-1) || '';
  if (name === '.env' || name.startsWith('.env.')) return true;
  if (name === 'signing.properties') return true;
  if (name.endsWith('.tsbuildinfo')) return true;
  if (SENSITIVE_EXTENSIONS.has(path.extname(name).toLowerCase())) return true;
  return /(?:^|[._-])(?:private|secret|password|credentials)(?:[._-]|$)/i.test(name);
}

export function requiredReviewFiles(trackedPaths) {
  return [...new Set(trackedPaths.map((name) => name.replaceAll('\\', '/')))]
    .filter((name) => !shouldExcludeReviewFile(name))
    .sort((left, right) => left.localeCompare(right));
}

export function assertRequiredAndroidReviewFiles(actualPaths) {
  const actual = new Set(actualPaths);
  const missing = REQUIRED_ANDROID_REVIEW_FILES.filter((name) => !actual.has(name));
  if (missing.length) {
    throw new Error(`Android review inventory is incomplete: missing ${missing.join(', ')}`);
  }
}

export function verifyReviewInventory(requiredPaths, actualPaths) {
  const required = new Set(requiredPaths);
  const actual = new Set(actualPaths);
  const missing = [...required].filter((name) => !actual.has(name));
  const unexpected = [...actual].filter((name) => !required.has(name));
  if (missing.length || unexpected.length) {
    throw new Error(`Review inventory mismatch: missing ${missing.join(', ') || 'none'}; unexpected ${unexpected.join(', ') || 'none'}`);
  }
}

async function listFiles(root, directory = '') {
  const result = [];
  for (const entry of await readdir(path.join(root, directory), { withFileTypes: true })) {
    const name = path.posix.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await listFiles(root, name));
    else if (entry.isFile()) result.push(name);
  }
  return result;
}

export async function verifyExtractedReviewPackage(root) {
  const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
  const actualFiles = await listFiles(root);
  verifyReviewInventory(manifest.includedFiles, actualFiles);
  verifyReviewInventory(manifest.requiredSourceFiles, actualFiles.filter((name) => manifest.requiredSourceFiles.includes(name)));
  const requiresAndroid = Number(manifest.schemaVersion) >= 3 || manifest.milestone === 'milestone-c';
  if (requiresAndroid) {
    assertRequiredAndroidReviewFiles(manifest.requiredSourceFiles);
    assertRequiredAndroidReviewFiles(actualFiles);
    if (!/^[0-9a-f]{12}$/.test(manifest.androidSourceFingerprint || '')) {
      throw new Error('Android source fingerprint is missing or invalid in manifest.');
    }
  }

  const lines = (await readFile(path.join(root, 'SHA256SUMS.txt'), 'utf8')).trimEnd().split('\n');
  const checksums = new Map();
  for (const line of lines) {
    const match = /^([0-9a-f]{64})  (.+)$/.exec(line);
    const name = match?.[2].startsWith(`${manifest.milestone}/`)
      ? match[2].slice(manifest.milestone.length + 1)
      : null;
    if (!match || !name || checksums.has(name)) throw new Error(`Invalid or duplicate checksum: ${line}`);
    checksums.set(name, match[1]);
  }
  verifyReviewInventory(actualFiles.filter((name) => name !== 'SHA256SUMS.txt'), [...checksums.keys()]);
  for (const [name, expected] of checksums) {
    const actual = createHash('sha256').update(await readFile(path.join(root, name))).digest('hex');
    if (actual !== expected) throw new Error(`SHA-256 mismatch: ${name}`);
  }

  const fingerprint = sourceFingerprint(root);
  if (fingerprint !== manifest.sourceFingerprint) throw new Error('Source fingerprint does not match manifest.');
  const expectedBuildId = `${manifest.headShort}-${fingerprint}`;
  if (manifest.buildId !== expectedBuildId) throw new Error('Build identity does not match HEAD and source fingerprint.');
  const hasAndroidSources = manifest.requiredSourceFiles.some((name) => name.startsWith('android/'));
  if (requiresAndroid || hasAndroidSources || manifest.androidSourceFingerprint !== undefined) {
    if (!manifest.androidSourceFingerprint) throw new Error('Android source fingerprint is missing from manifest.');
    const androidFingerprint = androidSourceFingerprint(root);
    if (androidFingerprint !== manifest.androidSourceFingerprint) {
      throw new Error('Android source fingerprint does not match manifest.');
    }
  }
  const assetDirectory = path.join(root, 'dist', 'assets');
  const assets = await readdir(assetDirectory);
  const scripts = await Promise.all(assets.filter((name) => name.endsWith('.js'))
    .map((name) => readFile(path.join(assetDirectory, name), 'utf8')));
  if (!scripts.some((source) => source.includes(expectedBuildId))) throw new Error('Build identity missing from dist assets.');
  const html = await readFile(path.join(root, 'dist', 'index.html'), 'utf8');
  for (const match of html.matchAll(/\/(assets\/[^"'<>\s]+)/g)) {
    if (!actualFiles.includes(`dist/${match[1]}`)) throw new Error(`Missing dist asset: ${match[1]}`);
  }
  return { manifest, fileCount: actualFiles.length, checksumCount: checksums.size };
}

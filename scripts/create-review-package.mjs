import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdir,
  readFile,
  readdir,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { androidSourceFingerprint, sourceFingerprint } from './build-identity.mjs';
import { assertRequiredAndroidReviewFiles, requiredReviewFiles, shouldExcludeReviewFile, verifyExtractedReviewPackage, verifyReviewInventory } from './review-package-policy.mjs';

const ROOT_FILES = [
  '.gitignore',
  'AGENTS.md',
  'CHANGELOG.md',
  'README.md',
  'index.html',
  'package.json',
  'package-lock.json',
  'playwright.config.ts',
  'tsconfig.json',
  'vite.config.ts',
];
const CONTENT_DIRECTORIES = ['src', 'public', 'docs', 'tests', 'scripts', 'android', 'dist'];

function fail(message) {
  throw new Error(message);
}

function parseArguments(argv) {
  const options = { base: 'e311144', cumulativeBase: null, name: 'milestone-b', verify: null };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--base') options.base = argv[++index];
    else if (argument === '--cumulative-base') options.cumulativeBase = argv[++index];
    else if (argument === '--name') options.name = argv[++index];
    else if (argument === '--verify') options.verify = argv[++index];
    else fail(`Unknown argument: ${argument}`);
  }
  if (!options.base) fail('--base requires a Git commit.');
  if (options.verify && !argv.every((value) => value === '--verify' || value === options.verify)) fail('--verify must be used on its own.');
  if (argv.includes('--verify') && !options.verify) fail('--verify requires an extracted package directory.');
  if (argv.includes('--cumulative-base') && !options.cumulativeBase) fail('--cumulative-base requires a Git commit.');
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(options.name || '')) {
    fail('--name must contain only letters, numbers, dots, underscores, or hyphens.');
  }
  return options;
}

function git(root, args, encoding = 'utf8') {
  return execFileSync('git', args, {
    cwd: root,
    encoding,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function collectFiles(root, directory = '') {
  const absoluteDirectory = path.join(root, directory);
  const entries = await readdir(absoluteDirectory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relativePath = path.posix.join(directory.split('\\').join('/'), entry.name);
    if (entry.isDirectory()) {
      if (shouldExcludeReviewFile(relativePath)) continue;
      files.push(...await collectFiles(root, relativePath));
    } else if (entry.isFile() && !shouldExcludeReviewFile(relativePath)) {
      files.push(relativePath);
    }
  }
  return files;
}

async function collectReviewFiles(root) {
  const files = [];
  for (const relativePath of ROOT_FILES) {
    try {
      if ((await stat(path.join(root, relativePath))).isFile()) files.push(relativePath);
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
  for (const directory of CONTENT_DIRECTORIES) {
    try {
      if ((await stat(path.join(root, directory))).isDirectory()) {
        files.push(...await collectFiles(root, directory));
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
  return [...new Set(files)].sort((left, right) => left.localeCompare(right));
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

function createZip(entries) {
  if (entries.length > 0xffff) fail('Review package contains too many files for ZIP format.');
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  let centralSize = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    if (name.length > 0xffff) fail(`ZIP file name is too long: ${entry.name}`);
    const data = entry.data;
    const checksum = crc32(data);
    const { time, day } = dosDateTime(entry.modifiedAt);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(day, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    centralSize += central.length + name.length;
    offset += local.length + name.length + data.length;
  }

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

async function readBuildId(root) {
  const assetsDirectory = path.join(root, 'dist', 'assets');
  const entries = await readdir(assetsDirectory, { withFileTypes: true });
  for (const entry of entries.filter((item) => item.isFile() && item.name.endsWith('.js'))) {
    const source = await readFile(path.join(assetsDirectory, entry.name), 'utf8');
    const match = source.match(/[0-9a-f]{7,12}(?:-dirty)?-[0-9a-f]{12}/);
    if (match) return match[0];
  }
  fail('Could not find the StudyHTML build identity in dist/assets. Run npm run build first.');
}

async function main() {
  const root = process.cwd();
  const options = parseArguments(process.argv.slice(2));
  if (options.verify) {
    const result = await verifyExtractedReviewPackage(path.resolve(options.verify));
    console.log(`Verified ${result.fileCount} files and ${result.checksumCount} SHA-256 entries; build ${result.manifest.buildId}`);
    return;
  }
  const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  if (packageJson.name !== 'studyhtml') fail('Run this script from the StudyHTML repository root.');

  const base = git(root, ['rev-parse', '--verify', `${options.base}^{commit}`]).trim();
  const cumulativeBase = options.cumulativeBase
    ? git(root, ['rev-parse', '--verify', `${options.cumulativeBase}^{commit}`]).trim()
    : null;
  const head = git(root, ['rev-parse', 'HEAD']).trim();
  const headShort = git(root, ['rev-parse', '--short', 'HEAD']).trim();
  const branch = git(root, ['branch', '--show-current']).trim();
  const trackedStatus = git(root, ['status', '--porcelain', '--untracked-files=no']).trim();
  if (trackedStatus) fail('Tracked files are dirty. Commit milestone changes before creating a review package.');
  if (base === head) fail('The review base and HEAD are identical; there is no milestone diff.');

  const buildId = await readBuildId(root);
  if (buildId.includes('-dirty-')) fail('dist/ was built from a dirty worktree. Rebuild after committing.');
  const fingerprint = sourceFingerprint(root);
  if (buildId !== `${headShort}-${fingerprint}`) fail('dist build identity does not match HEAD and current source fingerprint. Rebuild after committing.');
  const version = packageJson.version;
  const outputDirectory = path.join(root, 'review-artifacts', options.name);
  await mkdir(outputDirectory, { recursive: true });

  const diff = git(root, ['diff', '--binary', '--full-index', `${base}...${head}`], 'buffer');
  const diffPath = path.join(outputDirectory, 'milestone.diff');
  await writeFile(diffPath, diff);
  const cumulativeDiff = cumulativeBase
    ? git(root, ['diff', '--binary', '--full-index', `${cumulativeBase}...${head}`], 'buffer')
    : null;
  if (cumulativeDiff) await writeFile(path.join(outputDirectory, 'cumulative.diff'), cumulativeDiff);

  const trackedPaths = git(root, ['ls-files', '-z']).split('\0').filter(Boolean);
  const selectedTracked = trackedPaths.filter((name) => ROOT_FILES.includes(name)
    || CONTENT_DIRECTORIES.some((directory) => directory !== 'dist' && name.startsWith(`${directory}/`)));
  const requiredSourceFiles = requiredReviewFiles(selectedTracked);
  for (const rootFile of ROOT_FILES) if (!requiredSourceFiles.includes(rootFile)) fail(`Missing required root file: ${rootFile}`);
  assertRequiredAndroidReviewFiles(requiredSourceFiles);
  const candidateFiles = await collectReviewFiles(root);
  verifyReviewInventory(requiredSourceFiles, candidateFiles.filter((name) => !name.startsWith('dist/')));
  const files = [];
  const excluded = [];
  for (const relativePath of candidateFiles) {
    const absolutePath = path.join(root, relativePath);
    const data = await readFile(absolutePath);
    files.push({ relativePath, data, modifiedAt: (await stat(absolutePath)).mtime });
  }

  const generatedFiles = [
    {
      name: 'milestone.diff',
      data: diff,
      modifiedAt: new Date(),
    },
    {
      name: 'REVIEW-NOTES.txt',
      data: Buffer.from(
        [
          'StudyHTML independent review package',
          '',
          `Version: ${version}`,
          `Base: ${base}`,
          `HEAD: ${head}`,
          `Build ID: ${buildId}`,
          `Android source fingerprint: ${androidSourceFingerprint(root)}`,
          '',
          'Android source, Gradle configuration, wrapper, and native tests are included.',
          'SDKs, caches, native build outputs, local properties, and signing material are excluded.',
          'The generated Web dist/ assets are included and covered by SHA256SUMS.txt.',
          'Private textbooks, notes, backups, and diagnostics are excluded from this package.',
          'Browser tests require a user-supplied local sample under ignored local-test-data/ or STUDYHTML_TEST_TEXTBOOK.',
          'Automated tests, independent review, and MatePad acceptance are separate states.',
          '',
        ].join('\n'),
        'utf8',
      ),
      modifiedAt: new Date(),
    },
  ];
  if (cumulativeDiff) generatedFiles.push({ name: 'cumulative.diff', data: cumulativeDiff, modifiedAt: new Date() });

  const manifest = {
    schemaVersion: 3,
    project: 'StudyHTML',
    version,
    milestone: options.name,
    base,
    cumulativeBase,
    head,
    headShort,
    sourceFingerprint: fingerprint,
    androidSourceFingerprint: androidSourceFingerprint(root),
    requiredSourceFiles,
    branch,
    buildId,
    generatedAt: new Date().toISOString(),
    privateTestData: {
      included: false,
      localPath: 'local-test-data/',
    },
    includedFiles: [
      ...files.map((file) => file.relativePath),
      ...generatedFiles.map((file) => file.name),
      'manifest.json',
      'SHA256SUMS.txt',
    ].sort(),
    excluded,
    verification: {
      automatedTests: 'See docs/test-report.md; this manifest does not assert independent review or physical acceptance.',
      independentReview: 'Pending',
      matePadAcceptance: 'Pending',
    },
  };
  generatedFiles.push({
    name: 'manifest.json',
    data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8'),
    modifiedAt: new Date(),
  });

  const archivePrefix = `${options.name}/`;
  const archiveFiles = [
    ...files.map((file) => ({
      name: `${archivePrefix}${file.relativePath.split('\\').join('/')}`,
      data: file.data,
      modifiedAt: file.modifiedAt,
    })),
    ...generatedFiles.map((file) => ({ ...file, name: `${archivePrefix}${file.name}` })),
  ].sort((left, right) => left.name.localeCompare(right.name));

  const checksumLines = archiveFiles.map((file) => `${sha256(file.data)}  ${file.name}`);
  const checksums = Buffer.from(`${checksumLines.join('\n')}\n`, 'utf8');
  archiveFiles.push({
    name: `${archivePrefix}SHA256SUMS.txt`,
    data: checksums,
    modifiedAt: new Date(),
  });
  await writeFile(path.join(outputDirectory, 'SHA256SUMS.txt'), checksums);
  await writeFile(path.join(outputDirectory, 'manifest.json'), generatedFiles.find((file) => file.name === 'manifest.json').data);

  const zip = createZip(archiveFiles);
  const zipName = `StudyHTML-${version}-${options.name}-review.zip`;
  const zipPath = path.join(root, 'review-artifacts', zipName);
  await writeFile(zipPath, zip);
  const zipHash = sha256(zip);
  await writeFile(`${zipPath}.sha256`, `${zipHash}  ${zipName}\n`, 'utf8');

  console.log(`Review package: ${path.relative(root, zipPath)}`);
  console.log(`SHA-256: ${zipHash}`);
  console.log(`Files: ${archiveFiles.length}`);
  console.log(`Base: ${base}`);
  if (cumulativeBase) console.log(`Cumulative base: ${cumulativeBase}`);
  console.log(`HEAD: ${head}`);
  console.log(`Build ID: ${buildId}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

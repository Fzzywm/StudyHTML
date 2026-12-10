import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export function sourceFingerprint(root) {
  const hash = createHash('sha256');
  const visit = (directory) => {
    const entries = readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolute);
      else if (entry.isFile()) {
        hash.update(path.relative(root, absolute).replaceAll('\\', '/'));
        hash.update('\0');
        hash.update(readFileSync(absolute));
        hash.update('\0');
      }
    }
  };
  visit(path.join(root, 'src'));
  visit(path.join(root, 'public'));
  hash.update(readFileSync(path.join(root, 'index.html')));
  hash.update(readFileSync(path.join(root, 'vite.config.ts')));
  hash.update(readFileSync(path.join(root, 'package.json')));
  return hash.digest('hex').slice(0, 12);
}

export function androidSourceFingerprint(root) {
  const hash = createHash('sha256');
  const excludedDirectories = new Set(['.gradle', '.kotlin', 'build']);
  const visit = (directory) => {
    const entries = readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).replaceAll('\\', '/');
      if (entry.isDirectory()) {
        if (excludedDirectories.has(entry.name)) continue;
        if (relative === 'android/app/src/main/assets/www') continue;
        visit(absolute);
      } else if (entry.isFile() && relative !== 'android/local.properties') {
        hash.update(relative);
        hash.update('\0');
        hash.update(readFileSync(absolute));
        hash.update('\0');
      }
    }
  };
  visit(path.join(root, 'android'));
  return hash.digest('hex').slice(0, 12);
}

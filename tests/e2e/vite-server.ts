import { access } from 'node:fs/promises';
import path from 'node:path';
import { preview, type PreviewServer } from 'vite';

const testGlobals = globalThis as typeof globalThis & {
  __studyhtmlPreviewServer?: PreviewServer;
};

export async function startViteServer() {
  await access(path.join(process.cwd(), 'dist', 'index.html')).catch(() => {
    throw new Error('Production build not found. Run npm.cmd run build before Playwright.');
  });
  const server = await preview({
    logLevel: 'warn',
    preview: {
      host: '0.0.0.0',
      port: 4173,
      strictPort: true,
    },
  });
  testGlobals.__studyhtmlPreviewServer = server;
}

export async function stopViteServer() {
  const server = testGlobals.__studyhtmlPreviewServer;
  if (!server) return;
  await server.close();
  delete testGlobals.__studyhtmlPreviewServer;
}

const CACHE_PREFIX = 'studyhtml-shell-';
const CACHE_NAME = 'studyhtml-shell-v0.6.0-alpha-1';
const SCOPE = new URL(self.registration.scope).pathname;

function scopedUrl(path) {
  return new URL(path, self.registration.scope).href;
}

function isHashedAsset(url) {
  return url.origin === self.location.origin &&
    url.pathname.startsWith(`${SCOPE}assets/`) &&
    /\/[^/]*[.-][A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(url.pathname);
}

function isCacheableAppFile(url) {
  if (url.origin !== self.location.origin) return false;
  const pathname = url.pathname;
  return pathname === new URL('manifest.webmanifest', self.registration.scope).pathname ||
    pathname === new URL('offline.html', self.registration.scope).pathname ||
    pathname.startsWith(new URL('icons/', self.registration.scope).pathname);
}

function isApplicationEntry(url) {
  const scope = new URL(self.registration.scope);
  return url.origin === scope.origin && (
    url.pathname === scope.pathname ||
    url.pathname === new URL('index.html', scope).pathname
  );
}

async function cacheApplicationShell() {
  const cache = await caches.open(CACHE_NAME);
  const indexUrl = scopedUrl('index.html');
  const response = await fetch(indexUrl, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Application shell request failed: ${response.status}`);
  await cache.put(indexUrl, response.clone());
  const html = await response.text();
  const assetUrls = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
    .map((match) => new URL(match[1], self.registration.scope))
    .filter((url) => isHashedAsset(url))
    .map((url) => url.href);
  const shellFiles = [
    'manifest.webmanifest',
    'offline.html',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/icon-maskable-512.png',
  ].map(scopedUrl);
  await cache.addAll([...new Set([...shellFiles, ...assetUrls])]);
}

async function navigationResponse(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (!response.ok) throw new Error(`Navigation failed: ${response.status}`);
    const contentType = response.headers.get('content-type') || '';
    if (isApplicationEntry(new URL(request.url)) && response.type === 'basic' && contentType.includes('text/html')) {
      await cache.put(scopedUrl('index.html'), response.clone());
    }
    return response;
  } catch {
    return await cache.match(scopedUrl('index.html')) ||
      await cache.match(scopedUrl('offline.html')) ||
      new Response('StudyHTML is offline and the application shell is not cached.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
  }
}

async function cachedAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  // Hashed asset URLs are immutable, so request-header variation is irrelevant.
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
  return response;
}

self.addEventListener('install', (event) => {
  event.waitUntil(cacheApplicationShell());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname === new URL('sw.js', self.registration.scope).pathname) return;

  if (request.mode === 'navigate') {
    event.respondWith(navigationResponse(request));
    return;
  }
  if (isHashedAsset(url) || isCacheableAppFile(url)) {
    event.respondWith(cachedAsset(request));
  }
});

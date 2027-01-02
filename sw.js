// Carbox & CarboxMol PWA Universal Service Worker
// Version: v1.0.0 · Integrated Crystallography Workbench (GEMMI · PROPKA3 · Servalcat · Coot)
'use strict';

const PWA_VERSION = 'v1.0.0';
const CACHE_NAME = 'carboxmol-pwa-' + PWA_VERSION;
const RUNTIME_CACHE = 'carboxmol-runtime-' + PWA_VERSION;

// Lean core App Shell pre-cached on install (heavy data.json & large icons cached on-demand in RUNTIME_CACHE)
const CORE_ASSETS = [
  './',
  './index.html',
  './dashboard.html',
  './studio.html',
  './downloads.html',
  './docs.html',
  './manifest.json',
  './favicon.ico',
  './favicon.png',
  './pwa-sync.js',
  './css/tokens.css',
  './css/site-shell.css',
  './styles.css',
  './studio.css',
  './libs/3Dmol-min.js',
  './libs/chart.min.js',
  './structures.js',
  './js/core/config.js',
  './js/core/dom.js',
  './js/studio/ccp4-binary.js',
  './js/studio/chicken-wire.js',
  './js/studio/crystal-nav.js',
  './js/studio/symmetry-mates.js',
  './js/studio/density-histogram.js',
  './js/studio/diffraction-parser.js',
  './js/studio/crystallography-engine.js',
  './js/studio/carbox-engine.js',
  './js/studio/refinement-workbench.js',
  './js/studio/md-engine.js',
  './js/studio/gromacs-controller.js',
  './js/studio/docking-engine.js',
  './js/studio/docking-controller.js',
  './js/studio/sequence-align.js',
  './js/studio/ligand-pocket.js',
  './js/studio/main.js',
  './js/dashboard/app.js',
  './assets/carboxmol_favicon32.png',
  './assets/carboxmol_favicon64.png',
  './assets/carboxmol_pwa_icon_192.png',
  './assets/carboxmol_apple_touch_icon.png'
];

// ─── Install Lifecycle: Rapid Lean App-Shell Pre-cache ───────────────────────
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        CORE_ASSETS.map((asset) =>
          cache.add(asset).catch((err) => {
            console.warn('[Carbox PWA SW] Pre-cache skipped:', asset, err);
          })
        )
      );
    })
  );
});

// ─── Activate Lifecycle: Evict Legacy Caches & Claim Clients ─────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys
        .filter((key) => key !== CACHE_NAME && key !== RUNTIME_CACHE)
        .map((key) => caches.delete(key))
    )).then(async () => {
      await self.clients.claim();
      const clients = await self.clients.matchAll({ type: 'window' });
      for (const client of clients) {
        client.postMessage({ type: 'PWA_ACTIVATED', version: PWA_VERSION });
      }
    })
  );
});

// ─── Fetch Lifecycle: Network-First for App Code, SWR for Media & Data ───────
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (self.location.hostname === 'localhost' || self.location.hostname === '127.0.0.1') return;
  if (url.pathname.startsWith('/api/')) return;

  // 1. HTML Navigation: Network-First with Offline Fallback
  // NOTE: Safari/WebKit rejects fetch(event.request, RequestInit) when mode === 'navigate'.
  // Always pass event.request unmodified or construct a clean same-origin URL request.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request.url, { cache: 'reload', credentials: 'same-origin' })
        .catch(() => fetch(event.request))
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone).catch(() => {}));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(event.request);
          if (cached) return cached;
          if (url.pathname.includes('studio')) return (await caches.match('./studio.html')) || (await caches.match('/studio.html'));
          if (url.pathname.includes('downloads')) return (await caches.match('./downloads.html')) || (await caches.match('/downloads.html'));
          if (url.pathname.includes('docs')) return (await caches.match('./docs.html')) || (await caches.match('/docs.html'));
          return (await caches.match('./dashboard.html')) || (await caches.match('./index.html')) || (await caches.match('./'));
        })
    );
    return;
  }

  // 2. JS & CSS App Code: Network-First so updates activate immediately without stale bundles
  if (url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) {
    event.respondWith(
      fetch(event.request.url, { cache: 'reload', credentials: 'same-origin' })
        .catch(() => fetch(event.request))
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone).catch(() => {}));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(event.request);
          if (cached) return cached;
          return new Response('Asset unavailable offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
        })
    );
    return;
  }

  // 3. Images, JSON Data & Fonts: Stale-While-Revalidate in RUNTIME_CACHE only
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const fetchPromise = fetch(event.request)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(RUNTIME_CACHE).then((cache) => cache.put(event.request, clone).catch(() => {}));
          }
          return res;
        })
        .catch(() => null);

      return cachedResponse || fetchPromise.then((res) => res || new Response('Asset unavailable offline', {
        status: 503,
        headers: { 'Content-Type': 'text/plain' }
      }));
    })
  );
});

// ─── Messaging Bridge ────────────────────────────────────────────────────────
self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data.type === 'CHECK_VERSION' && event.source) {
    event.source.postMessage({ type: 'VERSION_INFO', version: PWA_VERSION });
  } else if (event.data.type === 'TRIGGER_SYNC') {
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        CORE_ASSETS.map(async (asset) => {
          try {
            const res = await fetch(asset, { cache: 'reload' });
            if (res && res.status === 200) await cache.put(asset, res);
          } catch (_) {}
        })
      );
      const clients = await self.clients.matchAll({ type: 'window' });
      for (const client of clients) {
        client.postMessage({ type: 'PWA_SYNC_COMPLETE', version: PWA_VERSION });
      }
    });
  }
});

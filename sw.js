// Версию CACHE_NAME обновляет build-pwa.js.
const CACHE_NAME = 'dmcrm-mobile-v3.34';
const CACHE_PREFIX = 'dmcrm-mobile-';
const BACKUP_CACHE = CACHE_PREFIX + 'fallback';
const APP_SHELL = ['./', './index.html', './manifest.json', './icon-180.png', './icon-192.png', './icon-512.png'];
const APP_PAGE = new URL('./index.html', self.registration.scope).href;
const ROOT_PAGE = new URL('./', self.registration.scope).href;
const SHELL_URLS = new Set(APP_SHELL.map(function (path) { return new URL(path, self.registration.scope).href; }));

self.addEventListener('install', function (event) {
  const requests = APP_SHELL.map(function (path) {
    return new Request(new URL(path, self.registration.scope), { cache: 'reload' });
  });
  event.waitUntil(caches.open(CACHE_NAME).then(function (cache) {
    return cache.addAll(requests);
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const oldKeys = (await caches.keys()).filter(function (key) {
      return key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME && key !== BACKUP_CACHE;
    });
    // Резервируем только HTML: весь интерфейс встроен, данные хранятся отдельно в приложении.
    for (const key of oldKeys.slice().reverse()) {
      const previous = await caches.open(key);
      const shell = await previous.match(APP_PAGE) || await previous.match(ROOT_PAGE);
      if (shell) {
        try {
          const backup = await caches.open(BACKUP_CACHE);
          await backup.put(APP_PAGE, shell);
        } catch (err) {
          console.warn('CRM: резерв оболочки не сохранён', err);
        }
        break;
      }
    }
    await Promise.all(oldKeys.map(function (key) { return caches.delete(key); }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  url.search = '';
  const navigation = request.mode === 'navigate';
  if (!SHELL_URLS.has(url.href)) return;
  const key = navigation ? APP_PAGE : url.href;
  let repair;
  const response = (async function () {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(key);
    if (cached) return cached;
    const fetchShell = async function () {
      const fresh = await fetch(key, { cache: 'no-cache' });
      if (fresh.ok) {
        try { await cache.put(key, fresh.clone()); } catch (err) { console.warn('CRM: оболочка не сохранена', err); }
      }
      return fresh;
    };
    if (navigation) {
      const backup = await caches.match(APP_PAGE, { cacheName: BACKUP_CACHE });
      if (backup) {
        repair = fetchShell().catch(function () {});
        return backup;
      }
    }
    return fetchShell();
  })();
  event.respondWith(response);
  event.waitUntil(response.then(function () { return repair; }).catch(function () {}));
});

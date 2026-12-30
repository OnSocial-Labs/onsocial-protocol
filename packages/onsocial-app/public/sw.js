/* OnSocial app shell — installable PWA + Collectibles offline chrome + Web Push. */
const CACHE_NAME = 'onsocial-app-shell-v6';
const HTML_NAV_MAX = 8;
const HTML_NAV_CLEAR = 'onsocial-clear-html-navigations';
const PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/onsocial_icon_192.png',
  '/onsocial_icon_512.png',
  '/onsocial_icon_maskable_192.png',
  '/onsocial_icon_maskable_512.png',
  '/onsocial_badge_96.png',
  '/apple-touch-icon.png',
  '/collectibles',
  '/collectibles/play',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isApiPath(pathname) {
  return (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/graph') ||
    pathname.startsWith('/developer/') ||
    pathname.includes('/onapi/')
  );
}

/** App pages have no file extension. */
function isAppPagePath(pathname) {
  if (pathname.startsWith('/_next/')) return false;
  if (/\.[a-z0-9]+$/i.test(pathname)) return false;
  return true;
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
  }
  return response;
}

/** Collectibles chrome only — may cache for offline listen. */
async function networkFirstCollectibles(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    const fallback = await caches.match('/collectibles');
    if (fallback) return fallback;
    throw new Error('offline');
  }
}

function offlineAppResponse() {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>Home • OnSocial</title>
  <style>
    html,body{margin:0;min-height:100%;background:#0b0b0c;color:#f4f4f5;font:16px/1.4 system-ui,sans-serif}
    main{max-width:36rem;margin:0 auto;padding:1.25rem 0.75rem 5rem}
    h1{font-size:1.05rem;font-weight:600;margin:0 0 1rem}
    p{margin:0 0 1rem}
    button{appearance:none;border:0;border-radius:999px;padding:0.7rem 1.1rem;background:#f4f4f5;color:#0b0b0c;font:inherit}
  </style>
</head>
<body>
  <main>
    <h1>Home</h1>
    <p>You're offline.</p>
    <button type="button" onclick="location.reload()">Try again</button>
  </main>
</body>
</html>`;
  return new Response(html, {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

/**
 * App navigations stay network-only while online so deploys are not sticky.
 * Offline shows the Home shell with Try again. A cached Next page still
 * boots the app, and that boot is what fails when the network is gone.
 * The marketing gate is not the offline Home fallback.
 */
function isHtmlResponse(response) {
  return (response.headers.get('content-type') || '').includes('text/html');
}

function isPrecacheRequest(request) {
  return PRECACHE.includes(new URL(request.url).pathname);
}

async function htmlNavigationKeys(cache) {
  const keys = await cache.keys();
  const html = [];
  for (const key of keys) {
    if (isPrecacheRequest(key)) continue;
    const cached = await cache.match(key);
    if (cached && isHtmlResponse(cached)) html.push(key);
  }
  return html;
}

async function rememberHtmlNavigation(request, response) {
  const cache = await caches.open(CACHE_NAME);
  await cache.put(request, response.clone());
  const html = await htmlNavigationKeys(cache);
  const extra = html.length - HTML_NAV_MAX;
  for (let i = 0; i < extra; i += 1) {
    await cache.delete(html[i]);
  }
}

async function clearHtmlNavigations() {
  const cache = await caches.open(CACHE_NAME);
  const html = await htmlNavigationKeys(cache);
  await Promise.all(html.map((key) => cache.delete(key)));
}

function navigationFetch(request) {
  // WebKit can leave an offline navigation fetch pending instead of rejecting.
  // A rejected fetch must not escape respondWith, or the page sees Load failed.
  return Promise.race([
    fetch(request).catch(() => {
      throw new Error('offline');
    }),
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error('offline')), 8000);
    }),
  ]);
}

async function networkOnlyNavigate(request) {
  if (self.navigator && self.navigator.onLine === false) {
    return offlineAppResponse();
  }
  try {
    const response = await navigationFetch(request);
    if (response.ok) {
      await rememberHtmlNavigation(request, response);
    }
    return response;
  } catch {
    return offlineAppResponse();
  }
}

function offlineNavigationResponse(request) {
  return networkOnlyNavigate(request).catch(() => offlineAppResponse());
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isApiPath(url.pathname)) return;

  if (
    url.pathname === '/manifest.webmanifest' ||
    url.pathname.startsWith('/fonts/') ||
    url.pathname.startsWith('/_next/static/') ||
    /\.(?:woff2?|png|svg|ico|webp)$/i.test(url.pathname)
  ) {
    event.respondWith(cacheFirst(request));
    return;
  }

  const collectiblesPath =
    url.pathname === '/collectibles' ||
    url.pathname.startsWith('/collectibles/');

  // WebKit can mark a same-tab navigation with destination "document"
  // and a mode other than "navigate". A page fetch() also has an empty
  // destination, and browsers ignore a forged Accept header. Answer app
  // pages either way, or offline Home never reaches the offline shell.
  const wantsHtml = (request.headers.get('accept') || '').includes('text/html');
  const documentNavigation =
    request.mode === 'navigate' ||
    request.destination === 'document' ||
    wantsHtml ||
    isAppPagePath(url.pathname);

  if (documentNavigation) {
    if (collectiblesPath) {
      event.respondWith(networkFirstCollectibles(request));
      return;
    }
    event.respondWith(offlineNavigationResponse(request));
    return;
  }

  if (collectiblesPath) {
    event.respondWith(networkFirstCollectibles(request));
  }
});

const OFFLINE_SHELL = 'onsocial-offline-shell';

self.addEventListener('message', (event) => {
  if (event.data === HTML_NAV_CLEAR || event.data?.type === HTML_NAV_CLEAR) {
    event.waitUntil(clearHtmlNavigations());
  }
  if (event.data === OFFLINE_SHELL || event.data?.type === OFFLINE_SHELL) {
    const port = event.ports && event.ports[0];
    event.waitUntil(
      offlineAppResponse()
        .text()
        .then((html) => {
          if (port) port.postMessage(html);
        })
    );
  }
});

/** Safari (macOS, and every iPhone or iPad Home Screen app) needs a banner per push. */
function mustShowEveryPush() {
  const ua = self.navigator.userAgent;
  return (
    /iPhone|iPad|iPod/.test(ua) ||
    (/Safari\//.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox/.test(ua))
  );
}

/** The gateway sends the Activity unread count. DMs leave the badge alone. */
function writeAppBadge(count) {
  if (typeof count !== 'number' || !Number.isFinite(count)) {
    return Promise.resolve();
  }
  const nav = self.navigator;
  const write = count > 0 ? nav.setAppBadge?.(count) : nav.clearAppBadge?.();
  return Promise.resolve(write).catch(() => undefined);
}

/** Absolute https only. Relative app icons stay on the fallback path. */
function safePushHttpsUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function openPushTarget(rawUrl) {
  const targetUrl = new URL(rawUrl, self.location.origin).href;
  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clientList) => {
      const client = clientList.find((entry) => 'focus' in entry);
      if (client) {
        return client.focus().then((focused) =>
          (focused ?? client).postMessage({
            type: 'onsocial:push-open',
            url: targetUrl,
          })
        );
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    });
}

/** Activity Web Push — payload from gateway `deliverWebPushForNotificationId`. */
self.addEventListener('push', (event) => {
  let data = {
    title: 'OnSocial',
    body: 'New activity',
    url: '/notifications',
    tag: 'onsocial-activity',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        data = { ...data, ...parsed };
      }
    }
  } catch {
    try {
      const text = event.data?.text?.();
      if (text) data.body = text;
    } catch {
      /* ignore */
    }
  }

  const title =
    typeof data.title === 'string' && data.title.trim()
      ? data.title.trim()
      : 'OnSocial';
  const body =
    typeof data.body === 'string' && data.body.trim()
      ? data.body.trim()
      : 'New activity';
  const url =
    typeof data.url === 'string' && data.url.trim()
      ? data.url.trim()
      : '/notifications';
  const tag =
    typeof data.tag === 'string' && data.tag.trim()
      ? data.tag.trim()
      : 'onsocial-activity';
  const notificationId =
    typeof data.notificationId === 'string' && data.notificationId.trim()
      ? data.notificationId.trim()
      : '';

  event.waitUntil(
    Promise.all([
      writeAppBadge(data.badge),
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }),
    ]).then(([, clientList]) => {
      // App already open and focused — dock unread covers awareness; skip OS banner.
      // Safari revokes a subscription whose pushes show nothing, so it always shows.
      const hasFocused = clientList.some(
        (client) => 'focused' in client && client.focused
      );
      if (hasFocused && !mustShowEveryPush()) return undefined;
      const options = {
        body,
        tag,
        icon: safePushHttpsUrl(data.icon) || '/onsocial_icon_192.png',
        badge: '/onsocial_badge_96.png',
        data: { url, notificationId },
      };
      const image = safePushHttpsUrl(data.image);
      if (image) options.image = image;
      if (Array.isArray(data.actions) && data.actions.length > 0) {
        options.actions = data.actions
          .filter(
            (entry) =>
              entry &&
              typeof entry.action === 'string' &&
              typeof entry.title === 'string'
          )
          .slice(0, 2);
      }
      // Activity replaces the same tag quietly. A new DM on that thread alerts.
      if (data.renotify === true) options.renotify = true;
      return self.registration.showNotification(title, options);
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl =
    event.notification?.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/notifications';
  const notificationId =
    event.notification?.data &&
    typeof event.notification.data.notificationId === 'string'
      ? event.notification.data.notificationId
      : '';

  // Mark read needs the signed-in page: the service worker has no Bearer JWT.
  // An open client marks the row. With no client, open Activity instead.
  if (event.action === 'mark-read') {
    event.waitUntil(
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((clientList) => {
          const client = clientList.find((entry) => 'focus' in entry);
          if (client && notificationId) {
            return Promise.resolve(
              client.postMessage({
                type: 'onsocial:push-mark-read',
                notificationId,
              })
            );
          }
          return openPushTarget(rawUrl);
        })
    );
    return;
  }

  // An open app routes in place (`web-push-provider`) instead of reloading.
  event.waitUntil(openPushTarget(rawUrl));
});

/**
 * The browser replaced this device's subscription. Move the gateway row to the
 * new endpoint so alerts keep coming without the app being open.
 */
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const previous = event.oldSubscription;
      if (!previous?.endpoint) return;
      const next =
        event.newSubscription ??
        (previous.options?.applicationServerKey
          ? await self.registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: previous.options.applicationServerKey,
            })
          : null);
      const json = next?.toJSON();
      if (!json?.endpoint || !json.keys) return;
      await fetch('/api/onapi/developer/notifications/push/rotate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          oldEndpoint: previous.endpoint,
          endpoint: json.endpoint,
          keys: json.keys,
        }),
      });
    })().catch(() => undefined)
  );
});

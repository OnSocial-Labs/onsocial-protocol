import 'server-only';

import { isNearRpcBffAuthorized } from '@onsocial/rpc';

let cachedOrigins: ReadonlySet<string> | null = null;

function addOrigin(
  origins: Set<string>,
  value: string | undefined | null
): void {
  if (!value?.trim()) {
    return;
  }
  try {
    const normalized = new URL(value.trim()).origin;
    origins.add(normalized);
  } catch {
    const trimmed = value.trim().replace(/\/$/, '');
    if (trimmed) {
      origins.add(trimmed);
    }
  }
}

export function getAppNearRpcAllowedOrigins(): ReadonlySet<string> {
  if (cachedOrigins) {
    return cachedOrigins;
  }

  const origins = new Set<string>();
  addOrigin(origins, process.env.NEXT_PUBLIC_APP_URL);
  addOrigin(origins, process.env.INTERNAL_RPC_ORIGIN);

  if (process.env.VERCEL_URL) {
    const vercel = process.env.VERCEL_URL.trim();
    addOrigin(
      origins,
      vercel.startsWith('http') ? vercel : `https://${vercel}`
    );
  }

  for (const host of [
    'http://localhost:3060',
    'http://127.0.0.1:3060',
    'https://app.onsocial.id',
    'https://testnet.app.onsocial.id',
  ]) {
    origins.add(host);
  }

  cachedOrigins = origins;
  return cachedOrigins;
}

function isLoopbackHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]'
  );
}

function isAnyBindHostname(hostname: string): boolean {
  return hostname === '0.0.0.0' || hostname === '[::]';
}

export function isAppNearRpcRequestAuthorized(request: Request): boolean {
  const allowedOrigins = new Set(getAppNearRpcAllowedOrigins());
  try {
    const url = new URL(request.url);
    const hostHeader = request.headers.get('host');
    const served = hostHeader ? new URL(`${url.protocol}//${hostHeader}`) : url;
    if (process.env.NODE_ENV === 'development') {
      // Local / WSL: allow the host the browser actually used (LAN IP, [::1]).
      allowedOrigins.add(served.origin);
    } else if (
      !process.env.VERCEL &&
      (isLoopbackHostname(url.hostname) || isAnyBindHostname(url.hostname)) &&
      isLoopbackHostname(served.hostname) &&
      served.port === url.port
    ) {
      // Local `next start` preview: Next may report request.url as localhost
      // or 0.0.0.0 while the browser used 127.0.0.1. Allow only that address.
      allowedOrigins.add(served.origin);
    }
  } catch {
    /* ignore */
  }
  return isNearRpcBffAuthorized(request.headers, {
    allowedOrigins,
    internalSecret: process.env.INTERNAL_RPC_SECRET,
  });
}

/** CDN cache for public read-only responses. Browsers revalidate immediately. */
export function publicReadCacheControl(sMaxAge: number, swr: number): string {
  return `public, max-age=0, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`;
}

export const NO_STORE_CACHE_CONTROL = 'no-store';

const AUTH_COOKIE_NAME =
  /(?:^|[._-])(?:session(?:id)?|auth|token|jwt)(?:$|[._-])|(?:session(?:id)?|auth|token|jwt)$/i;

type HeaderLookup = { get(name: string): string | null };

/** True when the caller sent a bearer/basic credential or an auth cookie. */
export function requestCarriesAuthCredential(headers: HeaderLookup): boolean {
  const authorization = headers.get('authorization');
  if (authorization && authorization.trim().length > 0) return true;
  const cookie = headers.get('cookie');
  if (!cookie) return false;
  for (const part of cookie.split(';')) {
    const eq = part.indexOf('=');
    const name = (eq === -1 ? part : part.slice(0, eq)).trim();
    if (name && AUTH_COOKIE_NAME.test(name)) return true;
  }
  return false;
}

/**
 * Public OnAPI GETs that do not vary by viewer.
 * Account balances, permissions, live counters, and job polls stay out.
 */
const ON_API_PUBLIC_GET: Record<string, { sMaxAge: number; swr: number }> = {
  'data/scarces-token': { sMaxAge: 30, swr: 60 },
  'data/ft-metadata': { sMaxAge: 60, swr: 120 },
  'data/get-one': { sMaxAge: 15, swr: 45 },
  'data/get': { sMaxAge: 15, swr: 45 },
  'data/group-config': { sMaxAge: 30, swr: 60 },
  'data/group-stats': { sMaxAge: 30, swr: 60 },
  'intents/tokens': { sMaxAge: 60, swr: 120 },
  'intents/near-usd': { sMaxAge: 15, swr: 45 },
  'developer/apps/catalog': { sMaxAge: 60, swr: 120 },
};

export function onApiPublicGetCacheControl(
  method: string,
  path: string
): string | null {
  if (method !== 'GET') return null;
  const policy = ON_API_PUBLIC_GET[path];
  if (!policy) return null;
  return publicReadCacheControl(policy.sMaxAge, policy.swr);
}

/**
 * `no-store` forces the response header.
 * `null` leaves an upstream Cache-Control in place.
 */
export function resolveOnApiProxyCacheControl(input: {
  method: string;
  path: string;
  status: number;
  headers: HeaderLookup;
  forwardAuthorization: boolean;
  pinNoStore: boolean;
}): string | null {
  if (
    input.pinNoStore ||
    input.forwardAuthorization ||
    requestCarriesAuthCredential(input.headers)
  ) {
    return NO_STORE_CACHE_CONTROL;
  }
  const cached = onApiPublicGetCacheControl(input.method, input.path);
  if (!cached) return null;
  if (input.status < 200 || input.status >= 300) return NO_STORE_CACHE_CONTROL;
  return cached;
}

export function seasonsPublicReadCacheControl(
  path: readonly string[]
): string | null {
  if (path.length === 1 && path[0] === 'registry') {
    return publicReadCacheControl(60, 120);
  }
  if (path.length === 2 && path[1] === 'status') {
    return publicReadCacheControl(30, 60);
  }
  if (path.length === 2 && path[1] === 'standings') {
    return publicReadCacheControl(15, 45);
  }
  return null;
}

/** `live=true` is the post-vote read and stays uncached. */
export function governanceProposalPublicCacheControl(searchParams: {
  get(name: string): string | null;
}): string | null {
  if (searchParams.get('live') === 'true') return null;
  return publicReadCacheControl(15, 45);
}

export function resolveAnonymousReadCacheControl(input: {
  headers: HeaderLookup;
  status: number;
  cacheControl: string | null;
}): string {
  if (requestCarriesAuthCredential(input.headers))
    return NO_STORE_CACHE_CONTROL;
  if (!input.cacheControl) return NO_STORE_CACHE_CONTROL;
  if (input.status < 200 || input.status >= 300) return NO_STORE_CACHE_CONTROL;
  return input.cacheControl;
}

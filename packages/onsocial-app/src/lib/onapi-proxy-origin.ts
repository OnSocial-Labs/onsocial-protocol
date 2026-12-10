/**
 * Same-site gate for `/api/onapi`.
 *
 * A missing Origin used to pass, so any script could spend the server API key.
 * Browsers often omit Origin on same-origin GET, so the check is:
 * 1. `Sec-Fetch-Site` when present — only `same-origin` (browsers cannot forge it).
 *    `none` is a user navigation; no proxy route is a navigation target.
 * 2. Otherwise Origin, when present, must be this app (including preview hosts).
 * 3. Otherwise the Referer origin must match.
 * 4. Otherwise reject.
 */

export type OnApiSameOriginInput = {
  origin: string | null;
  referer?: string | null;
  secFetchSite?: string | null;
  nextOrigin: string;
  host: string | null;
  forwardedHost?: string | null;
  forwardedProto?: string | null;
  protocol: string;
  /** Deployment hosts such as `VERCEL_URL`, already normalized to origins. */
  extraOrigins?: readonly string[] | null;
};

function headerFirst(value: string | null | undefined): string {
  return value?.split(',')[0]?.trim() ?? '';
}

function readDeploymentOrigin(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    return new URL(withProto).origin;
  } catch {
    return null;
  }
}

/** Preview / branch hosts for this deployment. Empty outside Vercel. */
export function onApiDeploymentOrigins(
  env: {
    vercelUrl?: string | null;
    vercelBranchUrl?: string | null;
  } = {
    vercelUrl: process.env.VERCEL_URL,
    vercelBranchUrl: process.env.VERCEL_BRANCH_URL,
  }
): string[] {
  const origins = [
    readDeploymentOrigin(env.vercelUrl ?? undefined),
    readDeploymentOrigin(env.vercelBranchUrl ?? undefined),
  ];
  return origins.filter((origin): origin is string => Boolean(origin));
}

function publicRequestOrigin(input: OnApiSameOriginInput): string | null {
  const host = headerFirst(input.forwardedHost) || headerFirst(input.host);
  if (!host) return null;
  const proto = (
    headerFirst(input.forwardedProto) ||
    input.protocol.replace(/:$/, '') ||
    'http'
  ).replace(/:$/, '');
  return `${proto}://${host}`;
}

function originAllowed(origin: string, input: OnApiSameOriginInput): boolean {
  if (origin === input.nextOrigin) return true;
  const fromHost = publicRequestOrigin(input);
  if (fromHost && origin === fromHost) return true;
  return (input.extraOrigins ?? []).some((extra) => extra === origin);
}

function refererOrigin(referer: string): string | null {
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

export function isOnApiSameOriginRequest(input: OnApiSameOriginInput): boolean {
  const secFetchSite = input.secFetchSite?.trim().toLowerCase() ?? '';
  if (secFetchSite) {
    return secFetchSite === 'same-origin';
  }

  const origin = input.origin?.trim() ?? '';
  if (origin) return originAllowed(origin, input);

  const referer = input.referer?.trim() ?? '';
  if (!referer) return false;
  const fromReferer = refererOrigin(referer);
  return fromReferer != null && originAllowed(fromReferer, input);
}

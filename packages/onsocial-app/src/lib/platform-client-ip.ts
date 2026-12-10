import { isIP } from 'node:net';

/** Must match the gateway `SUMMARY_CLIENT_IP_HEADER`. */
export const SUMMARY_CLIENT_IP_HEADER = 'x-onsocial-client-ip';

function firstIp(value: string | null): string | null {
  if (!value) return null;
  const first = value.split(',')[0]?.trim() ?? '';
  return isIP(first) ? first : null;
}

/**
 * Visitor address from headers Vercel sets on the deployment.
 *
 * `x-forwarded-for` is overwritten by the edge so a client-supplied value
 * cannot spoof it. `x-real-ip` is that same address. `x-vercel-forwarded-for`
 * stays correct when a proxy in front of Vercel rewrites `x-forwarded-for`.
 * https://vercel.com/docs/headers/request-headers
 *
 * Never reads `x-onsocial-client-ip`. The proxy sets that itself.
 */
export function platformClientIp(headers: {
  get(name: string): string | null;
}): string | null {
  return (
    firstIp(headers.get('x-vercel-forwarded-for')) ??
    firstIp(headers.get('x-real-ip')) ??
    firstIp(headers.get('x-forwarded-for'))
  );
}

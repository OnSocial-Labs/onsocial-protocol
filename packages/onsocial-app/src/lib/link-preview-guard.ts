import { NextRequest, NextResponse } from 'next/server';
import {
  isOnApiSameOriginRequest,
  onApiDeploymentOrigins,
} from '@/lib/onapi-proxy-origin';
import { platformClientIp } from '@/lib/platform-client-ip';

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 30;
const hits = new Map<string, { count: number; resetAt: number }>();

export function isLinkPreviewSameOrigin(request: NextRequest): boolean {
  return isOnApiSameOriginRequest({
    origin: request.headers.get('origin'),
    referer: request.headers.get('referer'),
    secFetchSite: request.headers.get('sec-fetch-site'),
    nextOrigin: request.nextUrl.origin,
    host: request.headers.get('host'),
    forwardedHost: request.headers.get('x-forwarded-host'),
    forwardedProto: request.headers.get('x-forwarded-proto'),
    protocol: request.nextUrl.protocol,
    extraOrigins: onApiDeploymentOrigins(),
  });
}

export function linkPreviewRateLimited(request: NextRequest): boolean {
  const ip = platformClientIp(request.headers) ?? 'unknown';
  const now = Date.now();
  const current = hits.get(ip);
  if (!current || current.resetAt <= now) {
    hits.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  current.count += 1;
  return current.count > MAX_PER_WINDOW;
}

export function rejectLinkPreviewRequest(
  request: NextRequest
): NextResponse | null {
  if (!isLinkPreviewSameOrigin(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (linkPreviewRateLimited(request)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }
  return null;
}

export function resetLinkPreviewGuardForTests(): void {
  hits.clear();
}

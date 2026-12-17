import { NextRequest, NextResponse } from 'next/server';
import { ACTIVE_BACKEND_URL } from '@/lib/app-config';
import {
  resolveAnonymousReadCacheControl,
  seasonsPublicReadCacheControl,
} from '@/lib/public-read-cache';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FORWARDED_RESPONSE_HEADERS = ['content-type'] as const;

function buildTargetUrl(pathSegments: string[], search: string): string {
  const trimmedBase = ACTIVE_BACKEND_URL.replace(/\/$/, '');
  const encodedPath = pathSegments.map(encodeURIComponent).join('/');
  return `${trimmedBase}/v1/seasons/${encodedPath}${search}`;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const targetUrl = buildTargetUrl(path, request.nextUrl.search);

  try {
    const res = await fetch(targetUrl, { cache: 'no-store' });
    const body = await res.text();
    const headers = new Headers();
    for (const headerName of FORWARDED_RESPONSE_HEADERS) {
      const value = res.headers.get(headerName);
      if (value) headers.set(headerName, value);
    }
    headers.set(
      'cache-control',
      resolveAnonymousReadCacheControl({
        headers: request.headers,
        status: res.status,
        cacheControl: seasonsPublicReadCacheControl(path),
      })
    );
    return new NextResponse(body, { status: res.status, headers });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown upstream error';
    return NextResponse.json(
      {
        success: false,
        error: 'Backend unreachable',
        detail: message,
      },
      { status: 502 }
    );
  }
}

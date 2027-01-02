import { NextRequest, NextResponse } from 'next/server';
import { loadDiscoverTrendingSeedResult } from '@/lib/discover-trending-server';
import {
  PRIVATE_NO_STORE_HEADER,
  cachePolicyHeaders,
} from '@/lib/public-edge-cache';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const fresh =
    request.nextUrl.searchParams.get('fresh') === '1' ||
    process.env.E2E_GRAPH_STUBS === '1';
  const { seed, degraded } = await loadDiscoverTrendingSeedResult({ fresh });

  if (seed == null) {
    return NextResponse.json(
      { error: 'Discover trending failed' },
      {
        status: 502,
        headers: { 'Cache-Control': PRIVATE_NO_STORE_HEADER },
      }
    );
  }

  return NextResponse.json(seed, {
    headers: cachePolicyHeaders({
      known: true,
      failed: degraded,
      fresh,
    }),
  });
}

import { NextRequest, NextResponse } from 'next/server';
import { displayName } from '@/lib/profile-display';
import { loadPortfolioFaceBatch } from '@/lib/load-portfolio-face-batch';
import { loadPortfolioFaceOffers } from '@/lib/portfolio-face-facts';
import { loadProfileShell } from '@/lib/profile-shell';
import { fetchProfileSignals } from '@/lib/profile-signals';
import { publicEdgeCacheHeaders } from '@/lib/public-edge-cache';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ACCOUNT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;

function readAccountId(request: NextRequest): string | null {
  const accountId = request.nextUrl.searchParams.get('accountId')?.trim();
  if (!accountId || !ACCOUNT_ID_PATTERN.test(accountId)) {
    return null;
  }
  return accountId;
}

export async function GET(request: NextRequest) {
  const accountId = readAccountId(request);
  if (!accountId) {
    return NextResponse.json(
      { error: 'Valid accountId query parameter is required' },
      { status: 400 }
    );
  }

  try {
    const face = request.nextUrl.searchParams.get('face') === '1';
    const fresh =
      request.nextUrl.searchParams.get('fresh') === '1' ||
      process.env.E2E_GRAPH_STUBS === '1';

    if (!face) {
      const batch = fresh
        ? await loadPortfolioFaceBatch(accountId, { fresh: true })
        : null;
      const shell = batch ? batch.shell : await loadProfileShell(accountId);
      return NextResponse.json(
        {
          accountId,
          displayName: displayName(accountId, shell?.name ?? undefined),
          avatarUrl: shell?.avatarUrl ?? null,
          kind: shell?.kind ?? null,
        },
        { headers: publicEdgeCacheHeaders({ bypass: fresh }) }
      );
    }

    const [batch, offersResult] = await Promise.all([
      loadPortfolioFaceBatch(accountId, { fresh }),
      loadPortfolioFaceOffers(accountId),
    ]);
    const faceKnown = batch != null;
    const [shell, signals] = await Promise.all([
      batch ? Promise.resolve(batch.shell) : loadProfileShell(accountId),
      fetchProfileSignals(accountId, fresh),
    ]);

    return NextResponse.json(
      {
        accountId,
        displayName: displayName(accountId, shell?.name ?? undefined),
        avatarUrl: shell?.avatarUrl ?? null,
        kind: shell?.kind ?? null,
        bio: shell?.bio ?? null,
        bannerUrl: shell?.bannerUrl ?? null,
        bannerMedia: shell?.bannerMedia ?? null,
        avatarMedia: shell?.avatarMedia ?? null,
        links: shell?.links ?? null,
        location: shell?.location ?? null,
        industry: shell?.industry ?? null,
        about: shell?.about ?? null,
        lead: shell?.lead ?? null,
        aboutAlign: shell?.aboutAlign ?? null,
        tags: shell?.tags ?? null,
        photoCount: shell?.photos.length ?? 0,
        photos: shell?.photos ?? [],
        signals,
        // A failed batch is unknown. Omitting pageConfig keeps the client
        // from treating null as a finished default layout.
        ...(faceKnown
          ? {
              pageConfig: batch.pageConfig,
              articlePresence: batch.articlePresence,
            }
          : {}),
        offers: offersResult.offers,
        offersKnown: offersResult.known,
      },
      {
        headers: publicEdgeCacheHeaders({
          bypass: fresh || !faceKnown || !offersResult.known,
        }),
      }
    );
  } catch {
    return NextResponse.json(
      { error: 'Profile shell lookup failed' },
      { status: 502 }
    );
  }
}

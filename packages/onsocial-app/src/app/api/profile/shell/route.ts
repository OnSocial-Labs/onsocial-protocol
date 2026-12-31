import { NextRequest, NextResponse } from 'next/server';
import { displayName } from '@/lib/profile-display';
import { loadProfileShell } from '@/lib/profile-shell';
import { fetchProfileSignals } from '@/lib/profile-signals';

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
    const [shell, signals] = await Promise.all([
      loadProfileShell(accountId),
      face ? fetchProfileSignals(accountId) : Promise.resolve(null),
    ]);
    return NextResponse.json({
      accountId,
      displayName: displayName(accountId, shell?.name ?? undefined),
      avatarUrl: shell?.avatarUrl ?? null,
      kind: shell?.kind ?? null,
      ...(face
        ? {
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
          }
        : {}),
    });
  } catch {
    return NextResponse.json(
      { error: 'Profile shell lookup failed' },
      { status: 502 }
    );
  }
}

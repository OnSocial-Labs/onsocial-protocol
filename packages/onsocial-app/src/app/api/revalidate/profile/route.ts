import { revalidateTag } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import {
  PRIVATE_NO_STORE_HEADER,
  profileFaceCacheTag,
} from '@/lib/public-edge-cache';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ACCOUNT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const MIN_REVALIDATE_INTERVAL_MS = 2_000;
const MAX_TRACKED_ACCOUNTS = 1_024;
const lastRevalidatedAt = new Map<string, number>();

function recordRevalidateAttempt(accountId: string, now: number): boolean {
  const prev = lastRevalidatedAt.get(accountId);
  if (prev != null && now - prev < MIN_REVALIDATE_INTERVAL_MS) {
    return false;
  }
  if (lastRevalidatedAt.size >= MAX_TRACKED_ACCOUNTS) {
    const oldestKey = lastRevalidatedAt.keys().next().value;
    if (oldestKey) lastRevalidatedAt.delete(oldestKey);
  }
  lastRevalidatedAt.set(accountId, now);
  return true;
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    accountId?: unknown;
  } | null;
  const accountId =
    typeof body?.accountId === 'string'
      ? body.accountId.trim().toLowerCase()
      : '';

  if (!accountId || !ACCOUNT_ID_PATTERN.test(accountId)) {
    return NextResponse.json(
      { error: 'Valid accountId is required' },
      { status: 400, headers: { 'Cache-Control': PRIVATE_NO_STORE_HEADER } }
    );
  }

  const allowed = recordRevalidateAttempt(accountId, Date.now());
  if (allowed) {
    revalidateTag(profileFaceCacheTag(accountId), { expire: 0 });
  }

  return NextResponse.json(
    { revalidated: allowed, accountId },
    { headers: { 'Cache-Control': PRIVATE_NO_STORE_HEADER } }
  );
}

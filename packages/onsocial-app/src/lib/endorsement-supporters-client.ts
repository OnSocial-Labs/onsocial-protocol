import { createAppCache } from '@/lib/app-cache';
import type { AppEndorsementSupporter } from '@/lib/app-endorsement-supporters';

/** Bound memory across browsed vouches — oldest keys drop first. */
const SUPPORTERS_CACHE_MAX = 24;

/**
 * Shared in-flight/cache for one vouch's supporters. The focus-sheet facepile
 * warms it; the supporters sheet reads the same request on open. Write flows
 * (support tx) must invalidate so the next read refetches. A failure is not
 * stored, so the next read retries.
 */
const supportersCache = createAppCache<AppEndorsementSupporter[]>({
  name: 'endorsement-supporters',
  max: SUPPORTERS_CACHE_MAX,
});

async function requestEndorsementSupporters(
  endorsementId: string
): Promise<AppEndorsementSupporter[]> {
  const params = new URLSearchParams({ endorsementId });
  const response = await fetch(`/api/endorsement/supporters?${params}`, {
    cache: 'no-store',
  });
  const body = (await response.json().catch(() => null)) as {
    supporters?: AppEndorsementSupporter[];
    error?: string;
    detail?: string;
  } | null;
  if (!response.ok) {
    throw new Error(
      body?.detail ?? body?.error ?? 'Could not load supporters.'
    );
  }
  return body?.supporters ?? [];
}

export function fetchEndorsementSupporters(
  endorsementId: string
): Promise<AppEndorsementSupporter[]> {
  const cached = supportersCache.get(endorsementId);
  if (cached) return Promise.resolve(cached);
  return supportersCache.load(endorsementId, () =>
    requestEndorsementSupporters(endorsementId)
  );
}

export function invalidateEndorsementSupporters(endorsementId: string): void {
  supportersCache.delete(endorsementId);
}

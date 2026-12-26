import { createAppCache } from '@/lib/app-cache';
import type { AppEndorsementSupporter } from '@/lib/app-endorsement-supporters';
import {
  seedProfileEntityFaces,
  withProfileEntityFace,
  withProfileEntityRows,
} from '@/lib/profile-row-entity';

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
  const supporters = body?.supporters ?? [];
  seedProfileEntityFaces(supporters);
  return supporters;
}

/** Faces carry the shared profile entity, so an edit saved since still shows. */
export async function fetchEndorsementSupporters(
  endorsementId: string
): Promise<AppEndorsementSupporter[]> {
  const supporters =
    supportersCache.get(endorsementId) ??
    (await supportersCache.load(endorsementId, () =>
      requestEndorsementSupporters(endorsementId)
    ));
  return withProfileEntityRows(supporters, withProfileEntityFace);
}

export function invalidateEndorsementSupporters(endorsementId: string): void {
  supportersCache.delete(endorsementId);
}

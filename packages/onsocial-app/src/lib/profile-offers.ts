import type { OfferRecord } from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';
import { revalidateProfileEdgeCache } from '@/lib/public-edge-cache';

export const OFFERS_CHANGED_EVENT = 'onsocial:offers-changed';

const offersCache = createAppCache<OfferRecord[]>({
  name: 'account-offers',
  max: 128,
  ttlMs: 30_000,
});

export function notifyOffersChanged(accountId: string): void {
  const key = accountId.trim().toLowerCase();
  if (key) {
    offersCache.delete(key);
    revalidateProfileEdgeCache(key);
  }
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(OFFERS_CHANGED_EVENT, { detail: { accountId } })
  );
}

export async function fetchAccountOffers(
  accountId: string,
  signal?: AbortSignal,
  options?: { force?: boolean }
): Promise<OfferRecord[]> {
  const key = accountId.trim().toLowerCase();
  if (!key) return [];
  if (options?.force) offersCache.delete(key);
  const hit = offersCache.get(key);
  if (hit) return hit;
  return offersCache.load(
    key,
    async (loadSignal) => {
      const params = new URLSearchParams({ accountId });
      if (options?.force) params.set('fresh', '1');
      const response = await fetch(`/api/offers?${params.toString()}`, {
        signal: loadSignal,
        cache: 'no-store',
      });
      if (!response.ok) return [];
      const body = (await response.json().catch(() => null)) as {
        offers?: OfferRecord[];
      } | null;
      return Array.isArray(body?.offers) ? body.offers : [];
    },
    { signal, finish: true }
  );
}

export async function fetchOfferCounts(
  accountIds: string[],
  signal?: AbortSignal
): Promise<Record<string, number>> {
  const ids = accountIds
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, 40);
  if (ids.length === 0) return {};
  const params = new URLSearchParams({ accountIds: ids.join(',') });
  const response = await fetch(`/api/offers?${params.toString()}`, {
    signal,
    cache: 'no-store',
  });
  if (!response.ok) return {};
  const body = (await response.json().catch(() => null)) as {
    counts?: Record<string, number>;
  } | null;
  return body?.counts && typeof body.counts === 'object' ? body.counts : {};
}

/**
 * In-memory DAO workspace prefetch — feed (proposals + policy/members) and
 * treasury. Filled after portfolio face paint; sheets hydrate instantly.
 */

import { fetchProtocolDaoTransferAssets } from '@/features/protocol/protocol-dao-context-client';
import { fetchProtocolFeed } from '@/features/protocol/protocol-feed-client';
import type { ProtocolFeedResponse } from '@/features/protocol/types';
import { createAppCache } from '@/lib/app-cache';
import type { ProtocolDaoTransferAsset } from '@/lib/protocol-dao-transfer-assets';
import { fetchProfileSupportBalanceYocto } from '@/lib/social-spend-profile';

const ACCOUNT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;

/** Fresh enough to paint sheets without a cold spinner. */
export const DAO_WORKSPACE_FEED_TTL_MS = 60_000;
export const DAO_WORKSPACE_TREASURY_TTL_MS = 45_000;
/**
 * One feed snapshot and one treasury snapshot per DAO. TTLs stay 60s / 45s.
 * The values are heavy (proposals + assets), and a fast face-hop inside that
 * window is about two dozen DAOs. Reads do not refresh recency.
 */
export const DAO_WORKSPACE_CACHE_MAX = 24;

export type DaoWorkspaceTreasurySnapshot = {
  assets: ProtocolDaoTransferAsset[];
  supportYocto: string;
};

const feedCache = createAppCache<ProtocolFeedResponse>({
  name: 'dao-workspace-feed',
  max: DAO_WORKSPACE_CACHE_MAX,
  ttlMs: DAO_WORKSPACE_FEED_TTL_MS,
});
const treasuryCache = createAppCache<DaoWorkspaceTreasurySnapshot>({
  name: 'dao-workspace-treasury',
  max: DAO_WORKSPACE_CACHE_MAX,
  ttlMs: DAO_WORKSPACE_TREASURY_TTL_MS,
});

function normalizeDaoId(daoAccountId: string): string | null {
  const id = daoAccountId.trim().toLowerCase();
  if (!ACCOUNT_ID_PATTERN.test(id)) return null;
  return id;
}

export function writeDaoFeedCache(
  daoAccountId: string,
  feed: ProtocolFeedResponse
): void {
  const id = normalizeDaoId(daoAccountId);
  if (!id) return;
  feedCache.set(id, feed);
}

export function readDaoFeedCache(
  daoAccountId: string
): ProtocolFeedResponse | null {
  const id = normalizeDaoId(daoAccountId);
  if (!id) return null;
  return feedCache.peek(id) ?? null;
}

export function writeDaoTreasuryCache(
  daoAccountId: string,
  snapshot: DaoWorkspaceTreasurySnapshot
): void {
  const id = normalizeDaoId(daoAccountId);
  if (!id) return;
  treasuryCache.set(id, snapshot);
}

export function readDaoTreasuryCache(
  daoAccountId: string
): DaoWorkspaceTreasurySnapshot | null {
  const id = normalizeDaoId(daoAccountId);
  if (!id) return null;
  return treasuryCache.peek(id) ?? null;
}

export function invalidateDaoWorkspaceCache(daoAccountId: string): void {
  const id = normalizeDaoId(daoAccountId);
  if (!id) return;
  feedCache.delete(id);
  treasuryCache.delete(id);
}

/** Test helper — drop all entries. */
export function clearDaoWorkspacePrefetchCaches(): void {
  feedCache.clear();
  treasuryCache.clear();
}

/**
 * Fire-and-forget after portfolio face paint. Does not block open.
 * Dedupes concurrent calls per DAO. Failures are best-effort and not stored.
 */
export function prefetchDaoWorkspace(daoAccountId: string): void {
  const id = normalizeDaoId(daoAccountId);
  if (!id) return;

  if (!feedCache.has(id)) {
    feedCache
      .load(id, () => fetchProtocolFeed(id, 'protocol'))
      .catch(() => undefined);
  }

  if (!treasuryCache.has(id)) {
    treasuryCache
      .load(id, async () => {
        const [assets, supportYocto] = await Promise.all([
          fetchProtocolDaoTransferAssets(id),
          fetchProfileSupportBalanceYocto(id, { fresh: true }).catch(() => 0n),
        ]);
        return { assets, supportYocto: supportYocto.toString() };
      })
      .catch(() => undefined);
  }
}

/** Schedule prefetch after paint / idle — never blocks first paint. */
export function scheduleDaoWorkspacePrefetch(daoAccountId: string): () => void {
  const id = normalizeDaoId(daoAccountId);
  if (!id) return () => {};

  let cancelled = false;
  const kick = () => {
    if (!cancelled) prefetchDaoWorkspace(id);
  };

  if (typeof window === 'undefined') {
    kick();
    return () => {
      cancelled = true;
    };
  }

  const win = window;
  let idleId: number | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  if (typeof win.requestIdleCallback === 'function') {
    idleId = win.requestIdleCallback(kick, { timeout: 1200 });
  } else {
    timeoutId = setTimeout(kick, 0);
  }

  return () => {
    cancelled = true;
    if (idleId != null) win.cancelIdleCallback?.(idleId);
    if (timeoutId != null) clearTimeout(timeoutId);
  };
}

/**
 * After a successful DAO mutation (propose / vote / claim / boost / config):
 * drop stale snapshots so the next sheet open cannot flash pre-tx data, then
 * soft-refill in the background for the next open.
 */
export function bumpDaoWorkspacePrefetch(daoAccountId: string): () => void {
  invalidateDaoWorkspaceCache(daoAccountId);
  return scheduleDaoWorkspacePrefetch(daoAccountId);
}

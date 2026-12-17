import { logger } from '../logger.js';
import { fleetApiKeyPresent } from './governance-dao-proposal-fleet-queue.js';
import {
  listDaoAccountsNeedingMembershipSync,
  listDaoMembershipSyncAges,
} from './governance-dao-membership-store.js';
import { syncDaoMemberships } from './governance-dao-membership-sync.js';

/** One tick: never-synced + stale catalog policies. */
export const DAO_MEMBERSHIP_BACKFILL_BATCH = 12;
/** Pause between get_policy calls inside a pass. */
export const DAO_MEMBERSHIP_BACKFILL_PAUSE_MS = 150;
/** Re-pull membership when policy_sync is older than this. */
export const DAO_MEMBERSHIP_STALE_MS = 24 * 60 * 60 * 1000;
/** Background catalog walk interval. */
export const DAO_MEMBERSHIP_BACKFILL_INTERVAL_MS = 2 * 60_000;
/** Soft-refresh a viewer's already-listed DAOs on /my-daos. */
export const DAO_MEMBERSHIP_MY_DAOS_REFRESH_MS = 15 * 60 * 1000;
export const DAO_MEMBERSHIP_MY_DAOS_REFRESH_LIMIT = 8;

let backfillTimer: ReturnType<typeof setInterval> | null = null;
let backfillInFlight: Promise<{ synced: number; skipped: boolean }> | null =
  null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runDaoMembershipCatalogBackfillPass(
  opts: {
    limit?: number;
    pauseMs?: number;
    staleMs?: number;
    sleep?: (ms: number) => Promise<void>;
    now?: number;
  } = {}
): Promise<{ synced: number; skipped: boolean; reason?: string }> {
  if (!fleetApiKeyPresent()) {
    logger.warn(
      'DAO membership catalog backfill skipped: set NEAR_RPC_URL and/or FASTNEAR_API_KEY'
    );
    return { synced: 0, skipped: true, reason: 'missing_api_key' };
  }

  const limit = opts.limit ?? DAO_MEMBERSHIP_BACKFILL_BATCH;
  const pauseMs = opts.pauseMs ?? DAO_MEMBERSHIP_BACKFILL_PAUSE_MS;
  const staleMs = opts.staleMs ?? DAO_MEMBERSHIP_STALE_MS;
  const wait = opts.sleep ?? sleep;
  const now = opts.now ?? Date.now();
  const staleBefore = new Date(now - staleMs);

  const daoAccountIds = await listDaoAccountsNeedingMembershipSync({
    limit,
    staleBefore,
  });
  if (daoAccountIds.length === 0) {
    return { synced: 0, skipped: false };
  }

  let synced = 0;
  for (const daoAccountId of daoAccountIds) {
    await syncDaoMemberships(daoAccountId, { force: true });
    synced += 1;
    if (pauseMs > 0) await wait(pauseMs);
  }

  if (synced > 0) {
    logger.info(
      { synced, sample: daoAccountIds.slice(0, 3) },
      'DAO membership catalog backfill pass'
    );
  }
  return { synced, skipped: false };
}

/**
 * After /my-daos paints, refresh a few stale memberships for that viewer so
 * role lists catch up without waiting on the catalog walk.
 */
export function scheduleMyDaoMembershipRefresh(
  daoAccountIds: string[],
  opts: {
    staleMs?: number;
    limit?: number;
    now?: number;
  } = {}
): void {
  const staleMs = opts.staleMs ?? DAO_MEMBERSHIP_MY_DAOS_REFRESH_MS;
  const limit = opts.limit ?? DAO_MEMBERSHIP_MY_DAOS_REFRESH_LIMIT;
  const now = opts.now ?? Date.now();
  const ids = Array.from(
    new Set(daoAccountIds.map((id) => id.trim().toLowerCase()).filter(Boolean))
  );
  if (ids.length === 0) return;

  void (async () => {
    if (!fleetApiKeyPresent()) return;
    const ages = await listDaoMembershipSyncAges(ids);
    const stale = ids
      .filter((id) => {
        const syncedAt = ages.get(id);
        if (!syncedAt) return true;
        const at = Date.parse(syncedAt);
        if (!Number.isFinite(at)) return true;
        return now - at >= staleMs;
      })
      .slice(0, limit);

    for (const daoAccountId of stale) {
      await syncDaoMemberships(daoAccountId, { force: true });
    }
  })().catch((error) => {
    logger.warn({ err: error }, 'DAO membership my-daos refresh failed');
  });
}

export async function runDaoMembershipBackfillTick(): Promise<
  'skipped' | 'ran'
> {
  if (backfillInFlight) return 'skipped';
  backfillInFlight = runDaoMembershipCatalogBackfillPass().finally(() => {
    backfillInFlight = null;
  });
  await backfillInFlight;
  return 'ran';
}

export function startDaoMembershipBackfillInBackground(): void {
  void runDaoMembershipBackfillTick().catch((error) => {
    logger.warn({ err: error }, 'DAO membership backfill startup pass failed');
  });
  if (backfillTimer) return;
  backfillTimer = setInterval(() => {
    void runDaoMembershipBackfillTick().catch((error) => {
      logger.warn({ err: error }, 'DAO membership backfill tick failed');
    });
  }, DAO_MEMBERSHIP_BACKFILL_INTERVAL_MS);
  backfillTimer.unref?.();
}

export function stopDaoMembershipBackfillInBackground(): void {
  if (backfillTimer) {
    clearInterval(backfillTimer);
    backfillTimer = null;
  }
  backfillInFlight = null;
}

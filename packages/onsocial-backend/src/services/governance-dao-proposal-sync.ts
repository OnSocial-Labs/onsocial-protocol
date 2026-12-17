import { query } from '../db/index.js';
import { logger } from '../logger.js';
import { viewContractAt } from './near.js';
import {
  isDaoPolicyCaptureStatus,
  isTerminalDaoProposalStatus,
  mergeProposalLastActionsLog,
  readProposalFinalizeSnapshotBlock,
  readProposalLastActionBlockHeight,
  readProposalSubmissionBlockHeight,
  resolveProposalPolicySnapshotsForRecords,
  type GovernanceDaoPolicySnapshot,
} from './governance-proposal-policy-snapshot.js';
import { resolveProposalResolvedAt } from './governance-proposal-resolved-at.js';
import {
  getMaxPersistedProposalId,
  persistDaoProposalSnapshot,
  type PersistedDaoProposalSnapshot,
} from './governance-dao-proposal-store.js';
import { publishDaoProposalUpdated } from './governance-proposal-events.js';
import { scheduleDaoMembershipSyncAfterProposal } from './governance-dao-membership-sync.js';
import { scheduleProtocolDaoCatalogSyncAfterProposal } from './governance-dao-catalog-sync.js';
import { emitDaoProposalNotifications } from './governance-dao-notification-emit.js';
import { reconstructDaoProposalVotesFromTxHistory } from './governance-dao-proposal-tx-history.js';

const SYNC_BATCH_SIZE = 50;
const BACKFILL_BATCH_PAUSE_MS = 250;
const OPEN_PROPOSAL_FEED_REFRESH_TTL_MS = 30_000;
const OPEN_PROPOSAL_BACKGROUND_REFRESH_MS = 60_000;
const DAO_PROPOSAL_SYNC_SLOW_WARN_MS = 30_000;
/** Feed first paint: wait this long for sync, then return DB state + syncing. */
export const DAO_FEED_SYNC_BUDGET_MS = 750;

const liveSyncInFlight = new Map<
  string,
  Promise<PersistedDaoProposalSnapshot | null>
>();
const lastLiveSyncAt = new Map<string, number>();
const incrementalSyncInFlight = new Map<string, Promise<void>>();

type GovernanceDaoProposalRecord = {
  id?: number;
  proposer?: string;
  description?: string;
  kind?: Record<string, unknown>;
  status?: string;
  submission_time?: string;
  vote_counts?: Record<string, [string, string, string]>;
  votes?: Record<string, string>;
  last_actions_log?: Array<{ block_height: string }>;
};

const openProposalRefreshTimers = new Map<
  string,
  ReturnType<typeof setInterval>
>();
const openProposalRefreshInFlight = new Map<string, Promise<void>>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function proposalSyncKey(daoAccountId: string, proposalId: number): string {
  return `${daoAccountId}:${proposalId}`;
}

async function loadPersistedProposalSnapshot(
  daoAccountId: string,
  proposalId: number
): Promise<PersistedDaoProposalSnapshot | null> {
  const { loadDaoProposalSnapshot } = await import(
    './governance-dao-proposal-store.js'
  );
  const cached = await loadDaoProposalSnapshot(daoAccountId, proposalId);
  return cached?.proposalSnapshot ?? null;
}

export function isMissingDaoProposalError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return msg.includes('ERR_NO_PROPOSAL');
}

function mergeDaoProposalVoteMaps(
  current: Record<string, string> | null | undefined,
  incoming: Record<string, string> | null | undefined
): Record<string, string> {
  return { ...(current ?? {}), ...(incoming ?? {}) };
}

function mergeDaoProposalVoteCounts(
  current: Record<string, [string, string, string]> | null | undefined,
  incoming: Record<string, [string, string, string]> | null | undefined
): Record<string, [string, string, string]> {
  const roles = new Set([
    ...Object.keys(current ?? {}),
    ...Object.keys(incoming ?? {}),
  ]);
  const merged: Record<string, [string, string, string]> = {};
  for (const role of roles) {
    const left = current?.[role] ?? (['0', '0', '0'] as const);
    const right = incoming?.[role] ?? (['0', '0', '0'] as const);
    merged[role] = [
      String(
        Math.max(
          Number.parseInt(left[0], 10) || 0,
          Number.parseInt(right[0], 10) || 0
        )
      ),
      String(
        Math.max(
          Number.parseInt(left[1], 10) || 0,
          Number.parseInt(right[1], 10) || 0
        )
      ),
      String(
        Math.max(
          Number.parseInt(left[2], 10) || 0,
          Number.parseInt(right[2], 10) || 0
        )
      ),
    ];
  }
  return merged;
}

/**
 * Sputnik deletes Removed proposals. Rebuild ballots from receiver tx history
 * (FastNear transactions API + same RPC stack) and freeze a Removed snapshot.
 */
async function recoverPrunedDaoProposalFromChain(
  daoAccountId: string,
  proposalId: number,
  opts: { publishUpdate?: boolean; emitNotifications?: boolean } = {}
): Promise<PersistedDaoProposalSnapshot | null> {
  const previous = await loadPersistedProposalSnapshot(
    daoAccountId,
    proposalId
  );
  const reconstructed = await reconstructDaoProposalVotesFromTxHistory(
    daoAccountId,
    proposalId
  );
  if (!previous && !reconstructed) {
    return null;
  }

  const votes = mergeDaoProposalVoteMaps(previous?.votes, reconstructed?.votes);
  const vote_counts = mergeDaoProposalVoteCounts(
    previous?.vote_counts,
    reconstructed?.vote_counts
  );

  const proposal: GovernanceDaoProposalRecord = {
    id: proposalId,
    proposer: previous?.proposer ?? '',
    description: previous?.description ?? '',
    kind: previous?.kind ?? { Removed: null },
    status: 'Removed',
    vote_counts,
    votes,
    submission_time: previous?.submission_time ?? '',
    last_actions_log: previous?.last_actions_log,
  };

  const persisted = await enrichAndPersistProposal(daoAccountId, proposal, {
    emitNotifications: opts.emitNotifications ?? false,
  });

  if (persisted && opts.publishUpdate) {
    publishDaoProposalUpdated({ daoAccountId, proposalId });
  }

  return persisted;
}

async function fetchAndPersistDaoProposalFromChain(
  daoAccountId: string,
  proposalId: number,
  opts: { publishUpdate?: boolean; emitNotifications?: boolean } = {}
): Promise<PersistedDaoProposalSnapshot | null> {
  let proposal: GovernanceDaoProposalRecord | null;
  try {
    proposal = await viewContractAt<GovernanceDaoProposalRecord>(
      daoAccountId,
      'get_proposal',
      { id: proposalId }
    );
  } catch (error) {
    // Removed proposals are pruned from Sputnik storage.
    if (isMissingDaoProposalError(error)) {
      return recoverPrunedDaoProposalFromChain(daoAccountId, proposalId, opts);
    }
    throw error;
  }

  if (!proposal) {
    return null;
  }

  const persisted = await enrichAndPersistProposal(
    daoAccountId,
    {
      ...proposal,
      id: proposal.id ?? proposalId,
    },
    { emitNotifications: opts.emitNotifications ?? true }
  );

  if (persisted && opts.publishUpdate) {
    publishDaoProposalUpdated({ daoAccountId, proposalId });
  }

  return persisted;
}

function normalizeDaoProposalStatus(
  status: string | null | undefined
): string | null {
  if (!status) {
    return null;
  }

  const normalized = status
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  switch (normalized) {
    case 'approved':
    case 'executed':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'removed':
    case 'cancelled':
    case 'canceled':
      return 'Removed';
    case 'expired':
      return 'Expired';
    case 'failed':
    case 'executed_skipped':
      return 'Failed';
    case 'moved':
      return 'Moved';
    case 'inprogress':
    case 'in_progress':
    case 'active':
    case 'submitted':
    case 'draft':
      return 'InProgress';
    default:
      break;
  }

  if (
    status === 'Approved' ||
    status === 'Rejected' ||
    status === 'Removed' ||
    status === 'Failed' ||
    status === 'Expired' ||
    status === 'Moved' ||
    status === 'InProgress'
  ) {
    return status;
  }

  return status;
}

function toPersistedProposal(
  proposal: GovernanceDaoProposalRecord,
  proposalId: number,
  policySnapshot: GovernanceDaoPolicySnapshot | null,
  resolvedAt: string | null
): PersistedDaoProposalSnapshot {
  const status = normalizeDaoProposalStatus(proposal.status) ?? 'Unknown';

  return {
    id: proposalId,
    proposer: proposal.proposer ?? '',
    description: proposal.description ?? '',
    kind: proposal.kind ?? {},
    status,
    vote_counts: proposal.vote_counts ?? {},
    votes: proposal.votes ?? {},
    submission_time: proposal.submission_time ?? '',
    last_actions_log: proposal.last_actions_log,
    policy_snapshot: policySnapshot,
    resolved_at: resolvedAt,
  };
}

async function fetchDaoProposalsBatch(
  daoAccountId: string,
  fromIndex: number,
  limit: number
): Promise<GovernanceDaoProposalRecord[]> {
  const proposals = await viewContractAt<GovernanceDaoProposalRecord[]>(
    daoAccountId,
    'get_proposals',
    { from_index: fromIndex, limit }
  );

  if (!Array.isArray(proposals)) {
    return [];
  }

  return proposals.map((proposal, index) => ({
    ...proposal,
    id: proposal.id ?? fromIndex + index,
  }));
}

async function enrichAndPersistProposal(
  daoAccountId: string,
  proposal: GovernanceDaoProposalRecord,
  opts: { emitNotifications?: boolean; historical?: boolean } = {}
): Promise<PersistedDaoProposalSnapshot | null> {
  const proposalId =
    typeof proposal.id === 'number' && proposal.id >= 0 ? proposal.id : null;
  if (proposalId === null) {
    return null;
  }

  const previous = await loadPersistedProposalSnapshot(
    daoAccountId,
    proposalId
  );

  const normalizedStatus = normalizeDaoProposalStatus(proposal.status);
  // Preserve the action log when chain returns null after finalize — needed to
  // resolve get_policy at finalize−1 for the live council snapshot.
  const mergedActionsLog = mergeProposalLastActionsLog(
    proposal.last_actions_log,
    previous?.last_actions_log
  );
  const normalizedProposal: GovernanceDaoProposalRecord = {
    ...proposal,
    id: proposalId,
    status: normalizedStatus ?? proposal.status,
    last_actions_log: mergedActionsLog,
  };

  // Live and historical terminal rows capture council at the finalize block.
  // resolved_at stays on the live path. Removed stays unknown.
  const policyByProposalId =
    !opts.historical || isDaoPolicyCaptureStatus(normalizedStatus)
      ? await resolveProposalPolicySnapshotsForRecords(daoAccountId, [
          normalizedProposal,
        ])
      : new Map();
  // Prefer a freshly resolved/captured policy. Falling back to the prior row
  // must not invent a new snapshot_block_height lock — SQL COALESCE keeps any
  // height already stored when we pass null.
  const resolvedPolicy = policyByProposalId.get(proposalId) ?? null;
  const policySnapshot =
    resolvedPolicy ?? previous?.policy_snapshot ?? null;
  const snapshotBlockHeight =
    resolvedPolicy != null
      ? readProposalFinalizeSnapshotBlock(normalizedProposal)
      : null;

  const resolvedAt =
    !opts.historical && isTerminalDaoProposalStatus(normalizedStatus)
      ? await resolveProposalResolvedAt(normalizedProposal)
      : null;

  const persisted = toPersistedProposal(
    normalizedProposal,
    proposalId,
    policySnapshot,
    resolvedAt
  );

  const submissionBlockHeight =
    readProposalSubmissionBlockHeight(normalizedProposal);
  const resolvedBlockHeight = resolvedAt
    ? readProposalLastActionBlockHeight(normalizedProposal)
    : null;

  await persistDaoProposalSnapshot({
    daoAccountId,
    proposal: persisted,
    policySnapshot,
    submissionBlockHeight,
    resolvedBlockHeight,
    resolvedAt,
    snapshotBlockHeight,
  });

  if (!opts.historical) {
    scheduleDaoMembershipSyncAfterProposal(daoAccountId, persisted);
    scheduleProtocolDaoCatalogSyncAfterProposal(
      daoAccountId,
      persisted,
      previous
    );
  }

  if (!opts.historical && opts.emitNotifications) {
    await emitDaoProposalNotifications({
      daoAccountId,
      previous,
      next: persisted,
      blockHeight: resolvedBlockHeight ?? submissionBlockHeight,
    });
  }

  return persisted;
}

export async function syncDaoProposalById(
  daoAccountId: string,
  proposalId: number,
  opts: { live?: boolean } = {}
): Promise<PersistedDaoProposalSnapshot | null> {
  if (!Number.isInteger(proposalId) || proposalId < 0) {
    return null;
  }

  if (!opts.live) {
    const cached = await loadPersistedProposalSnapshot(
      daoAccountId,
      proposalId
    );
    if (cached) {
      return cached;
    }
  } else {
    const syncKey = proposalSyncKey(daoAccountId, proposalId);
    // Coalesce in-flight only — never return a stale DB row for live=true.
    // Removed proposals are pruned on-chain; a cached InProgress would resurrect them.
    const inFlight = liveSyncInFlight.get(syncKey);
    if (inFlight) {
      return inFlight;
    }

    const syncPromise = fetchAndPersistDaoProposalFromChain(
      daoAccountId,
      proposalId,
      { publishUpdate: true }
    ).finally(() => {
      liveSyncInFlight.delete(syncKey);
      lastLiveSyncAt.set(syncKey, Date.now());
    });

    liveSyncInFlight.set(syncKey, syncPromise);
    return syncPromise;
  }

  return fetchAndPersistDaoProposalFromChain(daoAccountId, proposalId);
}

async function syncProposalRange(
  daoAccountId: string,
  fromIndex: number,
  toProposalId: number,
  opts: { emitNotifications?: boolean } = {}
): Promise<number> {
  let synced = 0;
  const emitNotifications = opts.emitNotifications ?? false;

  for (let start = fromIndex; start <= toProposalId; start += SYNC_BATCH_SIZE) {
    const limit = Math.min(SYNC_BATCH_SIZE, toProposalId - start + 1);
    const proposals = await fetchDaoProposalsBatch(daoAccountId, start, limit);

    await Promise.all(
      proposals.map((proposal) =>
        enrichAndPersistProposal(daoAccountId, proposal, {
          emitNotifications,
        }).catch((error: unknown) => {
          logger.warn(
            { err: error, daoAccountId, proposalId: proposal.id },
            'DAO proposal persist failed'
          );
          throw error;
        })
      )
    );

    synced += proposals.length;

    if (start + limit <= toProposalId) {
      await sleep(BACKFILL_BATCH_PAUSE_MS);
    }
  }

  return synced;
}

const TERMINAL_RESOLVED_AT_REFRESH_LIMIT = 10;

async function refreshTerminalProposalsMissingResolvedAt(
  daoAccountId: string
): Promise<void> {
  const result = await query<{ proposal_id: string | number }>(
    `SELECT proposal_id
       FROM governance_dao_proposal_snapshots
      WHERE dao_account_id = $1
        AND status IN ('Approved', 'Rejected', 'Removed', 'Failed', 'Expired', 'Moved')
        AND (resolved_at IS NULL OR resolved_at = '')
      ORDER BY proposal_id ASC
      LIMIT $2`,
    [daoAccountId, TERMINAL_RESOLVED_AT_REFRESH_LIMIT]
  );

  await Promise.all(
    result.rows.map(async (row) => {
      const proposalId = Number(row.proposal_id);
      if (!Number.isInteger(proposalId) || proposalId < 0) {
        return;
      }

      await syncDaoProposalById(daoAccountId, proposalId, { live: true });
    })
  );
}

async function refreshOpenDaoProposals(daoAccountId: string): Promise<void> {
  const result = await query<{ proposal_id: string | number }>(
    `SELECT proposal_id
       FROM governance_dao_proposal_snapshots
      WHERE dao_account_id = $1
        AND status = 'InProgress'
      ORDER BY proposal_id ASC`,
    [daoAccountId]
  );

  const now = Date.now();

  await Promise.all(
    result.rows.map(async (row) => {
      const proposalId = Number(row.proposal_id);
      if (!Number.isInteger(proposalId) || proposalId < 0) {
        return;
      }

      const syncKey = proposalSyncKey(daoAccountId, proposalId);
      const lastSyncedAt = lastLiveSyncAt.get(syncKey) ?? 0;
      if (now - lastSyncedAt < OPEN_PROPOSAL_FEED_REFRESH_TTL_MS) {
        return;
      }

      await syncDaoProposalById(daoAccountId, proposalId, { live: true });
    })
  );
}

export async function syncDaoProposalsIncremental(
  daoAccountId: string
): Promise<{ synced: number; lastProposalId: number | null }> {
  const lastProposalId = await viewContractAt<number>(
    daoAccountId,
    'get_last_proposal_id',
    {}
  );

  // Sputnik's get_last_proposal_id returns the next proposal id (exclusive count).
  // Valid on-chain proposal ids are 0 .. lastProposalId - 1.
  if (typeof lastProposalId !== 'number' || lastProposalId <= 0) {
    return {
      synced: 0,
      lastProposalId: lastProposalId === 0 ? 0 : null,
    };
  }

  const highestProposalId = lastProposalId - 1;
  const maxPersistedId = await getMaxPersistedProposalId(daoAccountId);
  const fromIndex = maxPersistedId === null ? 0 : maxPersistedId + 1;

  if (fromIndex > highestProposalId) {
    await refreshOpenDaoProposals(daoAccountId);
    await refreshTerminalProposalsMissingResolvedAt(daoAccountId);
    return { synced: 0, lastProposalId };
  }

  // Initial catch-up (empty DB) must not spam Activity; only notify for
  // proposals discovered after we already had a watermark.
  const emitNotifications = maxPersistedId !== null;

  const synced = await syncProposalRange(
    daoAccountId,
    fromIndex,
    highestProposalId,
    { emitNotifications }
  );
  await refreshOpenDaoProposals(daoAccountId);
  await refreshTerminalProposalsMissingResolvedAt(daoAccountId);
  return { synced, lastProposalId };
}

/**
 * Start incremental proposal sync for a DAO (coalesced). Does not await.
 */
export function kickDaoProposalsSync(daoAccountId: string): Promise<void> {
  const key = daoAccountId.trim().toLowerCase();
  let inFlight = incrementalSyncInFlight.get(key);
  if (!inFlight) {
    const startedAt = Date.now();
    logger.info({ daoAccountId: key }, 'DAO proposal incremental sync started');
    // Observability only: flags a pass that never settles, which otherwise
    // looks identical to "still syncing" from the outside.
    const slowTimer = setTimeout(() => {
      logger.warn(
        { daoAccountId: key, elapsedMs: Date.now() - startedAt },
        'DAO proposal incremental sync still running'
      );
    }, DAO_PROPOSAL_SYNC_SLOW_WARN_MS);
    slowTimer.unref();
    inFlight = syncDaoProposalsIncremental(key)
      .then(({ synced, lastProposalId }) => {
        logger.info(
          {
            daoAccountId: key,
            synced,
            lastProposalId,
            ms: Date.now() - startedAt,
          },
          'DAO proposal incremental sync finished'
        );
        if (synced > 0) {
          logger.info(
            { daoAccountId: key, synced, lastProposalId },
            'Synced new DAO proposals'
          );
        }
      })
      .catch((error) => {
        logger.warn(
          { err: error, daoAccountId: key, ms: Date.now() - startedAt },
          'DAO proposal incremental sync failed'
        );
      })
      .finally(() => {
        clearTimeout(slowTimer);
        incrementalSyncInFlight.delete(key);
      });
    incrementalSyncInFlight.set(key, inFlight);
  }
  return inFlight;
}

export function isDaoProposalsSyncInFlight(daoAccountId: string): boolean {
  return incrementalSyncInFlight.has(daoAccountId.trim().toLowerCase());
}

/**
 * Ensure proposals are syncing. With `budgetMs`, returns after the budget so
 * feeds can paint from DB while sync continues in the background.
 */
export async function ensureDaoProposalsSynced(
  daoAccountId: string,
  opts: { budgetMs?: number } = {}
): Promise<{ completed: boolean }> {
  const syncPromise = kickDaoProposalsSync(daoAccountId);
  if (opts.budgetMs == null) {
    await syncPromise;
    return { completed: true };
  }

  let completed = false;
  await Promise.race([
    syncPromise.then(() => {
      completed = true;
    }),
    sleep(Math.max(0, opts.budgetMs)),
  ]);
  return { completed };
}

export function startOpenDaoProposalRefreshInBackground(
  daoAccountId: string
): void {
  if (openProposalRefreshTimers.has(daoAccountId)) {
    return;
  }

  const tick = () => {
    if (openProposalRefreshInFlight.has(daoAccountId)) {
      return;
    }

    const refresh = refreshOpenDaoProposals(daoAccountId)
      .catch((error) => {
        logger.warn(
          { err: error, daoAccountId },
          'Open DAO proposal background refresh failed'
        );
      })
      .finally(() => {
        openProposalRefreshInFlight.delete(daoAccountId);
      });
    openProposalRefreshInFlight.set(daoAccountId, refresh);
  };

  const timer = setInterval(tick, OPEN_PROPOSAL_BACKGROUND_REFRESH_MS);
  timer.unref();
  openProposalRefreshTimers.set(daoAccountId, timer);

  void tick();
}

export function stopOpenDaoProposalRefreshInBackground(): void {
  for (const timer of openProposalRefreshTimers.values()) {
    clearInterval(timer);
  }
  openProposalRefreshTimers.clear();
}

const REMOVED_PROPOSAL_DESCRIPTION =
  'This proposal ID was used on-chain, but the DAO no longer keeps its details.';

/**
 * Write one id window. Does not move the cursor. Missing ids are confirmed
 * with get_proposal; only ERR_NO_PROPOSAL becomes a Removed row.
 */
export async function commitDaoProposalWindow(
  daoAccountId: string,
  fromIndex: number,
  limit: number,
  opts: { historical?: boolean; emitNotifications?: boolean } = {}
): Promise<{ synced: number; confirmedMissing: number }> {
  if (!Number.isInteger(fromIndex) || fromIndex < 0 || limit < 1) {
    return { synced: 0, confirmedMissing: 0 };
  }

  const proposals = await fetchDaoProposalsBatch(
    daoAccountId,
    fromIndex,
    limit
  );
  const historical = opts.historical === true;
  const emitNotifications = historical
    ? false
    : (opts.emitNotifications ?? false);

  for (const proposal of proposals) {
    await enrichAndPersistProposal(daoAccountId, proposal, {
      historical,
      emitNotifications,
    });
  }

  const present = new Set<number>();
  for (const proposal of proposals) {
    if (typeof proposal.id === 'number' && proposal.id >= 0) {
      present.add(proposal.id);
    }
  }

  const end = fromIndex + limit;
  let confirmedMissing = 0;
  for (let proposalId = fromIndex; proposalId < end; proposalId += 1) {
    if (present.has(proposalId)) continue;

    let live: GovernanceDaoProposalRecord | null;
    try {
      live = await viewContractAt<GovernanceDaoProposalRecord>(
        daoAccountId,
        'get_proposal',
        { id: proposalId }
      );
    } catch (error) {
      if (!isMissingDaoProposalError(error)) throw error;
      const previous = await loadPersistedProposalSnapshot(
        daoAccountId,
        proposalId
      );
      await enrichAndPersistProposal(
        daoAccountId,
        previous
          ? {
              ...previous,
              id: proposalId,
              status: 'Removed',
            }
          : {
              id: proposalId,
              proposer: '',
              description: REMOVED_PROPOSAL_DESCRIPTION,
              kind: { Removed: null },
              status: 'Removed',
              vote_counts: {},
              votes: {},
              submission_time: '',
            },
        { historical: true, emitNotifications: false }
      );
      confirmedMissing += 1;
      continue;
    }

    if (live) {
      await enrichAndPersistProposal(
        daoAccountId,
        { ...live, id: live.id ?? proposalId },
        { historical, emitNotifications }
      );
    }
  }

  return { synced: proposals.length, confirmedMissing };
}

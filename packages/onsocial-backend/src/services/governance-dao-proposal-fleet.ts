import { logger } from '../logger.js';
import { query } from '../db/index.js';
import { viewContractAt } from './near.js';
import { listDaoCatalogAccountIds } from './governance-dao-catalog-store.js';
import {
  persistDaoProposalSnapshot,
  type PersistedDaoProposalSnapshot,
} from './governance-dao-proposal-store.js';
import { captureProposalPolicyAtFinalizeBlock } from './governance-proposal-policy-snapshot.js';
import {
  loadDaoProposalCursor,
  saveDaoProposalCursor,
} from './governance-dao-proposal-cursor.js';
import {
  commitDaoProposalWindow,
  syncDaoProposalById,
} from './governance-dao-proposal-sync.js';
import {
  daoProposalFleetQueue,
  fleetApiKeyPresent,
  fleetBackfillEnabled,
  fleetBackoffDelayMs,
  isFleetRateLimitError,
  type FleetQueue,
} from './governance-dao-proposal-fleet-queue.js';

const WINDOW_SIZE = 50;
const RATE_LIMIT_ATTEMPTS = 5;
const RECONCILE_INTERVAL_MS = 10 * 60_000;
const TERMINAL_REREAD_LIMIT = 3;
const POLICY_FILL_LIMIT = 25;

export function isSplittableProposalWindowError(
  error: unknown,
  limit: number
): boolean {
  if (limit <= 1) return false;
  if (isFleetRateLimitError(error)) return false;
  const msg = error instanceof Error ? error.message : String(error ?? '');
  // nearcore HostError display (runtime/near-vm-runner/src/logic/errors.rs):
  // GasExceeded "Exceeded the prepaid gas.", GasLimitExceeded, and
  // ReturnedValueLengthExceeded "The length of a returned value … exceeds the limit".
  // View RPC also prints the Debug variant names. Do not match every HostError.
  return /GasLimitExceeded|GasExceeded|Exceeded the prepaid gas|Exceeded the maximum amount of gas allowed to burn per contract|ReturnedValueLengthExceeded|The length of a returned value|too large|payload|response size|request entity too large/i.test(
    msg
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function withRateLimitRetry<T>(
  task: () => Promise<T>,
  sleep: (ms: number) => Promise<void>
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await task();
    } catch (error) {
      if (!isFleetRateLimitError(error) || attempt >= RATE_LIMIT_ATTEMPTS) {
        throw error;
      }
      const delay = fleetBackoffDelayMs(attempt);
      attempt += 1;
      logger.warn(
        { attempt, delayMs: delay },
        'DAO proposal fleet backing off after RPC 429'
      );
      await sleep(delay);
    }
  }
}

async function readChainLastProposalId(daoAccountId: string): Promise<number> {
  const raw = await viewContractAt<number>(
    daoAccountId,
    'get_last_proposal_id',
    {}
  );
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) {
    throw new Error('get_last_proposal_id returned an invalid count.');
  }
  return raw;
}

async function syncWindowReliable(
  daoAccountId: string,
  fromIndex: number,
  limit: number,
  opts: {
    historical: boolean;
    sleep: (ms: number) => Promise<void>;
  }
): Promise<void> {
  try {
    await withRateLimitRetry(
      () =>
        commitDaoProposalWindow(daoAccountId, fromIndex, limit, {
          historical: opts.historical,
          emitNotifications: !opts.historical,
        }),
      opts.sleep
    );
  } catch (error) {
    if (!isSplittableProposalWindowError(error, limit)) throw error;
    const left = Math.floor(limit / 2);
    const right = limit - left;
    await syncWindowReliable(daoAccountId, fromIndex, left, opts);
    await syncWindowReliable(daoAccountId, fromIndex + left, right, opts);
  }
}

/**
 * Read proposal ids from the cursor through chain_last_id - 1.
 * The cursor advances only after each whole window commits.
 */
export async function backfillDaoProposalCursor(
  daoAccountIdInput: string,
  opts: {
    historical?: boolean;
    sleep?: (ms: number) => Promise<void>;
    /**
     * Resume boundary. Ids below it are historical; ids at or above it are live.
     * Stored as chain_last_id until the cursor completes so a second resume
     * still knows where the historical prefix ended.
     */
    boundary?: number | null;
  } = {}
): Promise<void> {
  const daoAccountId = daoAccountIdInput.trim().toLowerCase();
  const sleep = opts.sleep ?? sleepMs;
  const boundary =
    typeof opts.boundary === 'number' &&
    Number.isInteger(opts.boundary) &&
    opts.boundary >= 0
      ? opts.boundary
      : null;
  const existing = await loadDaoProposalCursor(daoAccountId);
  let nextIndex = existing?.nextIndex ?? 0;

  const chainLastId = await withRateLimitRetry(
    () => readChainLastProposalId(daoAccountId),
    sleep
  );

  const preservedBoundary =
    boundary ??
    (existing?.state === 'complete' && existing.chainLastId != null
      ? existing.chainLastId
      : null);
  const chainLastForSave = (next: number): number =>
    preservedBoundary != null && next < chainLastId
      ? preservedBoundary
      : chainLastId;

  if (nextIndex >= chainLastId) {
    await saveDaoProposalCursor({
      daoAccountId,
      nextIndex,
      chainLastId,
      state: 'complete',
      lastError: null,
    });
    return;
  }

  await saveDaoProposalCursor({
    daoAccountId,
    nextIndex,
    chainLastId: chainLastForSave(nextIndex),
    state: 'running',
    lastError: null,
  });

  while (nextIndex < chainLastId) {
    let limit = Math.min(WINDOW_SIZE, chainLastId - nextIndex);
    let historical = opts.historical !== false;
    if (boundary != null && nextIndex < boundary) {
      historical = true;
      limit = Math.min(limit, boundary - nextIndex);
    } else if (boundary != null) {
      historical = false;
    }
    try {
      await syncWindowReliable(daoAccountId, nextIndex, limit, {
        historical,
        sleep,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await saveDaoProposalCursor({
        daoAccountId,
        nextIndex,
        chainLastId: chainLastForSave(nextIndex),
        state: 'error',
        lastError: message.slice(0, 500),
      });
      throw error;
    }
    nextIndex += limit;
    await saveDaoProposalCursor({
      daoAccountId,
      nextIndex,
      chainLastId: chainLastForSave(nextIndex),
      state: nextIndex >= chainLastId ? 'complete' : 'running',
      lastError: null,
    });
  }
}

const daoBusy = new Map<string, Promise<void>>();
let reconcileTickInFlight = false;

export function resetDaoProposalFleetLocksForTests(): void {
  daoBusy.clear();
  reconcileTickInFlight = false;
}

async function withDao<T>(
  daoAccountId: string,
  queue: FleetQueue,
  task: () => Promise<T>
): Promise<T> {
  while (daoBusy.has(daoAccountId)) {
    await daoBusy.get(daoAccountId);
  }
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  daoBusy.set(daoAccountId, gate);
  try {
    return await queue.run(task);
  } finally {
    daoBusy.delete(daoAccountId);
    release();
  }
}

export function enqueueDaoCursorBackfill(
  daoAccountId: string,
  opts: {
    historical?: boolean;
    sleep?: (ms: number) => Promise<void>;
    queue?: FleetQueue;
  } = {}
): Promise<void> {
  const key = daoAccountId.trim().toLowerCase();
  const queue = opts.queue ?? daoProposalFleetQueue;
  return withDao(key, queue, () =>
    backfillDaoProposalCursor(key, {
      historical: opts.historical !== false,
      sleep: opts.sleep,
    })
  );
}

export async function runDaoProposalFleetBackfill(
  opts: {
    daoAccountIds?: string[];
    sleep?: (ms: number) => Promise<void>;
    queue?: FleetQueue;
  } = {}
): Promise<{ skipped: boolean; reason?: string; daos: number }> {
  if (!fleetApiKeyPresent()) {
    logger.warn(
      'DAO proposal fleet backfill skipped: set NEAR_RPC_URL and/or FASTNEAR_API_KEY'
    );
    return { skipped: true, reason: 'missing_api_key', daos: 0 };
  }

  const daoAccountIds =
    opts.daoAccountIds ?? (await listDaoCatalogAccountIds());
  await Promise.all(
    daoAccountIds.map((daoAccountId) =>
      enqueueDaoCursorBackfill(daoAccountId, {
        historical: true,
        sleep: opts.sleep,
        queue: opts.queue,
      })
    )
  );
  return { skipped: false, daos: daoAccountIds.length };
}

async function rereadProposal(
  daoAccountId: string,
  proposalId: number,
  sleep: (ms: number) => Promise<void>
): Promise<void> {
  await withRateLimitRetry(
    () => syncDaoProposalById(daoAccountId, proposalId, { live: true }),
    sleep
  );
}

/**
 * Light drift check. Stores the chain status as returned.
 * Does not walk history from id 0 — that is the fleet backfill.
 * InProgress rows, ids past the cursor, and the last few terminal rows only.
 */
export async function runDaoProposalReconcile(
  daoAccountIds: string[],
  opts: {
    sleep?: (ms: number) => Promise<void>;
    queue?: FleetQueue;
  } = {}
): Promise<void> {
  const sleep = opts.sleep ?? sleepMs;
  const queue = opts.queue ?? daoProposalFleetQueue;
  const settled = await Promise.allSettled(
    daoAccountIds.map((daoAccountIdInput) => {
      const daoAccountId = daoAccountIdInput.trim().toLowerCase();
      return withDao(daoAccountId, queue, () =>
        reconcileOneDao(daoAccountId, sleep)
      );
    })
  );
  const failed = settled.find(
    (result): result is PromiseRejectedResult => result.status === 'rejected'
  );
  if (failed) {
    throw failed.reason;
  }
}

async function reconcileOneDao(
  daoAccountId: string,
  sleep: (ms: number) => Promise<void>
): Promise<void> {
  const cursor = await loadDaoProposalCursor(daoAccountId);
  const chainLastId = await withRateLimitRetry(
    () => readChainLastProposalId(daoAccountId),
    sleep
  );
  const nextIndex = cursor?.nextIndex ?? 0;
  const caughtUp =
    cursor != null &&
    nextIndex < chainLastId &&
    (cursor.state === 'error' ||
      cursor.state === 'running' ||
      cursor.state === 'complete' ||
      cursor.nextIndex > 0);
  const boundary =
    cursor != null && cursor.chainLastId != null && nextIndex < chainLastId
      ? cursor.chainLastId
      : null;

  if (caughtUp) {
    await backfillDaoProposalCursor(daoAccountId, {
      historical: false,
      boundary,
      sleep,
    });
  } else if (cursor) {
    await saveDaoProposalCursor({
      daoAccountId,
      nextIndex,
      chainLastId,
      state: nextIndex >= chainLastId ? 'complete' : cursor.state,
      lastError: cursor.lastError,
    });
  }

  const open = await query<{ proposal_id: string | number }>(
    `SELECT proposal_id
       FROM governance_dao_proposal_snapshots
      WHERE dao_account_id = $1
        AND status = 'InProgress'
      ORDER BY proposal_id ASC`,
    [daoAccountId]
  );
  for (const row of open.rows) {
    const proposalId = Number(row.proposal_id);
    if (!Number.isInteger(proposalId) || proposalId < 0) continue;
    await rereadProposal(daoAccountId, proposalId, sleep);
  }

  const terminal = await query<{ proposal_id: string | number }>(
    `SELECT proposal_id
       FROM governance_dao_proposal_snapshots
      WHERE dao_account_id = $1
        AND status IN ('Approved', 'Rejected', 'Removed', 'Failed', 'Expired', 'Moved')
      ORDER BY proposal_id DESC
      LIMIT $2`,
    [daoAccountId, TERMINAL_REREAD_LIMIT]
  );
  for (const row of terminal.rows) {
    const proposalId = Number(row.proposal_id);
    if (!Number.isInteger(proposalId) || proposalId < 0) continue;
    await rereadProposal(daoAccountId, proposalId, sleep);
  }

  await fillTerminalPolicySnapshots(daoAccountId, sleep);
}

type PolicyFillRow = {
  proposal_id: string | number;
  status: string;
  proposal_snapshot: PersistedDaoProposalSnapshot | string;
};

function proposalFromFillRow(
  row: PolicyFillRow,
  proposalId: number
): PersistedDaoProposalSnapshot | null {
  const snapshot =
    typeof row.proposal_snapshot === 'string'
      ? (JSON.parse(row.proposal_snapshot) as PersistedDaoProposalSnapshot)
      : row.proposal_snapshot;
  if (!snapshot || typeof snapshot !== 'object') return null;
  return {
    ...snapshot,
    id: proposalId,
    proposer: snapshot.proposer ?? '',
    description: snapshot.description ?? '',
    kind: snapshot.kind ?? {},
    status: row.status || snapshot.status,
    vote_counts: snapshot.vote_counts ?? {},
    votes: snapshot.votes ?? {},
    submission_time: snapshot.submission_time ?? '',
  };
}

async function fillOneTerminalPolicy(
  daoAccountId: string,
  row: PolicyFillRow
): Promise<void> {
  const proposalId = Number(row.proposal_id);
  if (!Number.isInteger(proposalId) || proposalId < 0) return;
  const proposal = proposalFromFillRow(row, proposalId);
  if (!proposal) return;

  const captured = await captureProposalPolicyAtFinalizeBlock(
    daoAccountId,
    proposal,
    { strict: true }
  );
  // Null here is a successful empty view or a row with no usable log.
  // An RPC error throws instead, so it is not written as "no council".
  if (!captured) return;

  await persistDaoProposalSnapshot({
    daoAccountId,
    proposal: { ...proposal, policy_snapshot: captured.policy },
    policySnapshot: captured.policy,
    snapshotBlockHeight: captured.snapshotBlockHeight,
  });
}

/**
 * Terminal rows written before the finalize-block capture, or whose lookup
 * failed, still have a null snapshot_block_height. One bounded pass per tick.
 * A 429 is retried by withRateLimitRetry. Anything still failing is left
 * unlocked so the next tick selects it again. One row's error does not skip
 * the rest, and this await finishes before the DAO lock and the tick guard
 * are released.
 */
async function fillTerminalPolicySnapshots(
  daoAccountId: string,
  sleep: (ms: number) => Promise<void>
): Promise<void> {
  const pending = await query<PolicyFillRow>(
    `SELECT proposal_id, status, proposal_snapshot
       FROM governance_dao_proposal_snapshots
      WHERE dao_account_id = $1
        AND status IN ('Approved', 'Rejected', 'Failed', 'Expired', 'Moved')
        AND snapshot_block_height IS NULL
        AND jsonb_typeof(proposal_snapshot->'last_actions_log') = 'array'
        AND jsonb_array_length(proposal_snapshot->'last_actions_log') > 0
      ORDER BY proposal_id DESC
      LIMIT $2`,
    [daoAccountId, POLICY_FILL_LIMIT]
  );

  for (const row of pending.rows) {
    const proposalId = Number(row.proposal_id);
    try {
      await withRateLimitRetry(
        () => fillOneTerminalPolicy(daoAccountId, row),
        sleep
      );
    } catch (error) {
      logger.warn(
        { err: error, daoAccountId, proposalId },
        'DAO council snapshot fill failed'
      );
    }
  }
}

let reconcileTimer: ReturnType<typeof setInterval> | null = null;
let fleetStarted = false;

/** One reconcile pass. A pass already running returns `skipped`. */
export async function runDaoProposalReconcileTick(
  protocolDaoIds: string[]
): Promise<'skipped' | 'ran'> {
  if (reconcileTickInFlight) return 'skipped';
  reconcileTickInFlight = true;
  try {
    if (fleetBackfillEnabled() && fleetApiKeyPresent()) {
      const catalog = await listDaoCatalogAccountIds();
      await runDaoProposalReconcile(catalog);
      return 'ran';
    }
    if (fleetBackfillEnabled() && !fleetApiKeyPresent()) {
      logger.warn(
        'DAO proposal catalog reconcile skipped: set NEAR_RPC_URL and/or FASTNEAR_API_KEY'
      );
    }
    await runDaoProposalReconcile(protocolDaoIds);
    return 'ran';
  } catch (error) {
    logger.warn({ err: error }, 'DAO proposal reconcile failed');
    return 'ran';
  } finally {
    reconcileTickInFlight = false;
  }
}

export function startDaoProposalMaintenance(opts: {
  protocolDaoIds: string[];
}): void {
  const protocolDaoIds = opts.protocolDaoIds
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);

  for (const daoAccountId of protocolDaoIds) {
    void enqueueDaoCursorBackfill(daoAccountId, { historical: true }).catch(
      (error: unknown) => {
        logger.warn(
          { err: error, daoAccountId },
          'DAO proposal cursor backfill failed'
        );
      }
    );
  }

  if (fleetBackfillEnabled()) {
    if (!fleetStarted) {
      fleetStarted = true;
      void runDaoProposalFleetBackfill().catch((error: unknown) => {
        logger.warn({ err: error }, 'DAO proposal fleet backfill failed');
      });
    }
  }

  if (reconcileTimer) return;
  const tick = () => {
    void runDaoProposalReconcileTick(protocolDaoIds);
  };
  reconcileTimer = setInterval(tick, RECONCILE_INTERVAL_MS);
  reconcileTimer.unref?.();
}

export function stopDaoProposalMaintenance(): void {
  if (reconcileTimer) {
    clearInterval(reconcileTimer);
    reconcileTimer = null;
  }
  fleetStarted = false;
  reconcileTickInFlight = false;
}

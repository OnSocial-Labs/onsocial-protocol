import { isFleetRateLimitError } from './governance-dao-proposal-fleet-queue.js';
import {
  fetchWithRetry,
  getDaoPolicyAtBlockCached,
} from './governance-policy-block-cache.js';
import {
  loadPersistedPolicySnapshotDetails,
  persistProposalPolicySnapshot,
} from './governance-proposal-policy-store.js';
import { viewContractAtBlock } from './near.js';

export type GovernanceDaoPolicySnapshot = {
  roles?: unknown[];
  default_vote_policy?: unknown;
  proposal_bond?: string;
  proposal_period?: string;
};

const TERMINAL_DAO_PROPOSAL_STATUSES = new Set([
  'Approved',
  'Rejected',
  'Removed',
  'Failed',
  'Expired',
  'Moved',
]);

export function isTerminalDaoProposalStatus(
  status: string | null | undefined
): boolean {
  return !!status && TERMINAL_DAO_PROPOSAL_STATUSES.has(status);
}

/** Terminal rows except Removed, which stays without a council snapshot. */
export function isDaoPolicyCaptureStatus(
  status: string | null | undefined
): boolean {
  return isTerminalDaoProposalStatus(status) && status !== 'Removed';
}

function readProposalActionBlockHeights(proposal: {
  last_actions_log?: Array<{ block_height?: string | number }>;
}): number[] {
  return (proposal.last_actions_log ?? [])
    .map((entry) => Number(entry.block_height))
    .filter((height) => Number.isFinite(height) && height > 0);
}

export function readProposalSubmissionBlockHeight(proposal: {
  last_actions_log?: Array<{ block_height?: string | number }>;
}): number | null {
  const heights = readProposalActionBlockHeights(proposal);
  if (heights.length === 0) {
    return null;
  }

  return Math.min(...heights);
}

export function readProposalLastActionBlockHeight(proposal: {
  last_actions_log?: Array<{ block_height?: string | number }>;
}): number | null {
  const heights = readProposalActionBlockHeights(proposal);
  if (heights.length === 0) {
    return null;
  }

  return Math.max(...heights);
}

function normalizeActionsLog(
  log: Array<{ block_height?: string | number }> | null | undefined
): Array<{ block_height: string }> {
  if (!Array.isArray(log) || log.length === 0) return [];
  const out: Array<{ block_height: string }> = [];
  for (const entry of log) {
    const height = Number(entry?.block_height);
    if (!Number.isFinite(height) || height <= 0) continue;
    out.push({ block_height: String(Math.trunc(height)) });
  }
  return out;
}

function maxActionsLogHeight(
  log: Array<{ block_height: string }>
): number {
  if (log.length === 0) return 0;
  return Math.max(...log.map((entry) => Number(entry.block_height)));
}

/**
 * Keep the richest action log across live syncs. Sputnik may drop
 * `last_actions_log` after finalize; without it we cannot pick the finalize
 * block for `get_policy`. Prefer the log with the higher max block height.
 */
export function mergeProposalLastActionsLog(
  incoming: Array<{ block_height?: string | number }> | null | undefined,
  previous: Array<{ block_height?: string | number }> | null | undefined
): Array<{ block_height: string }> | undefined {
  const next = normalizeActionsLog(incoming);
  const prev = normalizeActionsLog(previous);
  if (next.length === 0 && prev.length === 0) {
    return undefined;
  }
  if (next.length === 0) return prev;
  if (prev.length === 0) return next;
  return maxActionsLogHeight(next) >= maxActionsLogHeight(prev) ? next : prev;
}

/**
 * Sputnik decides with the policy at the act block. ChangePolicy, AddMember,
 * and RemoveMember write the new policy in that same call, so the council
 * that voted is the policy at max(last_actions_log) - 1. A log pruned to 20
 * still has the deciding action at the max. Null when there is no log or the
 * block is not positive.
 */
export function readProposalFinalizeSnapshotBlock(proposal: {
  last_actions_log?: Array<{ block_height?: string | number }>;
}): number | null {
  const lastAction = readProposalLastActionBlockHeight(proposal);
  if (lastAction === null) return null;
  const blockHeight = lastAction - 1;
  if (!Number.isInteger(blockHeight) || blockHeight <= 0) return null;
  return blockHeight;
}

async function loadDaoPolicyAtBlock(
  daoAccountId: string,
  blockHeight: number,
  strict: boolean
): Promise<GovernanceDaoPolicySnapshot | null> {
  return getDaoPolicyAtBlockCached(daoAccountId, blockHeight, () =>
    fetchWithRetry(
      () =>
        viewContractAtBlock<GovernanceDaoPolicySnapshot>(
          daoAccountId,
          'get_policy',
          {},
          blockHeight
        ),
      4,
      { strict }
    )
  );
}

export function resolveProposalPolicySnapshot(
  proposal: {
    status?: string;
    last_actions_log?: Array<{ block_height?: string | number }>;
  },
  policyByBlock: Map<number, GovernanceDaoPolicySnapshot>
): GovernanceDaoPolicySnapshot | null {
  if (!isDaoPolicyCaptureStatus(proposal.status)) {
    return null;
  }

  const blockHeight = readProposalFinalizeSnapshotBlock(proposal);
  if (blockHeight === null) {
    return null;
  }

  return policyByBlock.get(blockHeight) ?? null;
}

type ProposalPolicySnapshotSource = {
  id?: number;
  status?: string;
  kind?: Record<string, unknown>;
  last_actions_log?: Array<{ block_height?: string | number }>;
};

export type CapturedProposalPolicy = {
  policy: GovernanceDaoPolicySnapshot;
  snapshotBlockHeight: number;
};

/**
 * Read get_policy at the finalize block and store it. A 429 throws. With
 * `strict`, every other RPC error throws too. A null return is a successful
 * view with no policy, or (when not strict) an error that must not be stored.
 */
export async function captureProposalPolicyAtFinalizeBlock(
  daoAccountId: string,
  proposal: ProposalPolicySnapshotSource,
  opts?: { strict?: boolean }
): Promise<CapturedProposalPolicy | null> {
  if (typeof proposal.id !== 'number' || proposal.id < 0) return null;
  if (!isDaoPolicyCaptureStatus(proposal.status)) return null;

  const stored = await loadPersistedPolicySnapshotDetails(daoAccountId, [
    proposal.id,
  ]);
  const existing = stored.get(proposal.id);
  if (existing?.snapshotBlockHeight != null) {
    return {
      policy: existing.policySnapshot,
      snapshotBlockHeight: existing.snapshotBlockHeight,
    };
  }

  const snapshotBlockHeight = readProposalFinalizeSnapshotBlock(proposal);
  if (snapshotBlockHeight == null) return null;

  const policy = await loadDaoPolicyAtBlock(
    daoAccountId,
    snapshotBlockHeight,
    opts?.strict === true
  );
  if (!policy) return null;

  const submissionBlockHeight =
    readProposalSubmissionBlockHeight(proposal) ?? snapshotBlockHeight;
  await persistProposalPolicySnapshot({
    daoAccountId,
    proposalId: proposal.id,
    submissionBlockHeight,
    snapshotBlockHeight,
    policySnapshot: policy,
  });

  return { policy, snapshotBlockHeight };
}

/** Load durable finalize snapshots first, then RPC, persisting new captures. */
export async function resolveProposalPolicySnapshotsForRecords(
  daoAccountId: string,
  proposals: ProposalPolicySnapshotSource[]
): Promise<Map<number, GovernanceDaoPolicySnapshot>> {
  const terminalProposals = proposals.filter(
    (proposal) =>
      typeof proposal.id === 'number' &&
      proposal.id >= 0 &&
      isDaoPolicyCaptureStatus(proposal.status)
  );

  const proposalIds = terminalProposals
    .map((proposal) => proposal.id)
    .filter((proposalId): proposalId is number => proposalId !== undefined);

  const persisted = await loadPersistedPolicySnapshotDetails(
    daoAccountId,
    proposalIds
  );

  const policyByProposalId = new Map<number, GovernanceDaoPolicySnapshot>();
  for (const [proposalId, detail] of persisted) {
    if (detail.snapshotBlockHeight != null) {
      policyByProposalId.set(proposalId, detail.policySnapshot);
    }
  }

  const proposalsNeedingFetch = terminalProposals.filter(
    (proposal) =>
      typeof proposal.id === 'number' && !policyByProposalId.has(proposal.id)
  );

  await Promise.all(
    proposalsNeedingFetch.map(async (proposal) => {
      try {
        const captured = await captureProposalPolicyAtFinalizeBlock(
          daoAccountId,
          proposal,
          { strict: false }
        );
        if (!captured || typeof proposal.id !== 'number') return;
        policyByProposalId.set(proposal.id, captured.policy);
      } catch (error) {
        // Live sync keeps the proposal row. The fill retries the council later.
        if (isFleetRateLimitError(error)) return;
        throw error;
      }
    })
  );

  return policyByProposalId;
}

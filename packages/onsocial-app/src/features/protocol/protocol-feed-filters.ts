import {
  mergeProtocolProposalSnapshot,
  resolveLiveProposal,
} from '@/features/protocol/protocol-card-view';
import {
  protocolProposalFamilyFromBadge,
  type ProtocolProposalFamily,
} from '@/features/protocol/protocol-proposal-family';
import { deriveProtocolProposalPresentation } from '@/features/protocol/protocol-proposal-presentation';
import type {
  ProtocolApplication,
  ProtocolDaoPolicy,
  ProtocolDaoProposal,
} from '@/features/protocol/types';
import type { ProtocolFeedStatusFilter } from '@/lib/app-routes';

export {
  PROTOCOL_FEED_FAMILY_OPTIONS,
  parseProtocolProposalFamily,
  type ProtocolProposalFamily,
} from '@/features/protocol/protocol-proposal-family';

export const PROTOCOL_FEED_STATUS_OPTIONS: Array<{
  id: ProtocolFeedStatusFilter;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'removed', label: 'Removed' },
  { id: 'expired', label: 'Expired' },
  { id: 'failed', label: 'Failed' },
  { id: 'moved', label: 'Moved' },
];

export function buildProtocolSearchText(
  application: ProtocolApplication
): string {
  const proposal = resolveLiveProposal(application);
  const parts = [
    application.label,
    application.app_id,
    application.description,
    application.protocol_kind,
    application.protocol_subject,
    application.protocol_target_account,
    application.protocol_target_method,
    application.governance_proposal?.description,
    application.governance_proposal?.proposer,
    application.governance_proposal?.dao_account,
    proposal?.proposer,
    proposal?.description,
    proposal?.id != null ? String(proposal.id) : null,
    application.governance_proposal?.proposal_id != null
      ? String(application.governance_proposal.proposal_id)
      : null,
  ];
  return parts
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(' ')
    .toLowerCase();
}

/** Resolve coarse feed family from live / indexed proposal kind. */
export function resolveProtocolApplicationFamily(
  application: ProtocolApplication
): ProtocolProposalFamily {
  const proposal = resolveLiveProposal(application);
  const presentation = deriveProtocolProposalPresentation({
    kind: proposal?.kind ?? application.governance_proposal?.kind ?? null,
    description:
      proposal?.description ??
      application.governance_proposal?.description ??
      application.description,
    proposer:
      proposal?.proposer?.trim() ||
      application.governance_proposal?.proposer ||
      null,
  });
  return (
    presentation.family ??
    protocolProposalFamilyFromBadge(presentation.actionBadge)
  );
}

const PROTOCOL_DAO_VOTES = new Set(['Approve', 'Reject', 'Remove']);

/** True when this account has Approve, Reject, or Remove on the live snapshot. */
export function viewerVotedOnProtocolApplication(
  application: ProtocolApplication,
  accountId: string | null | undefined
): boolean {
  const viewer = accountId?.trim().toLowerCase() ?? '';
  if (!viewer) return false;
  const votes = resolveLiveProposal(application)?.votes;
  if (!votes) return false;
  return Object.entries(votes).some(([id, vote]) => {
    if (id.trim().toLowerCase() !== viewer) return false;
    return PROTOCOL_DAO_VOTES.has(vote);
  });
}

/**
 * Filter feed rows by status chip, optional family lens, search query,
 * and the viewer's voted-on lens. `open` = InProgress (not soft-expired).
 */
export function filterProtocolApplications(
  applications: ProtocolApplication[],
  status: ProtocolFeedStatusFilter,
  opts?: {
    isSoftExpired?: (application: ProtocolApplication) => boolean;
    searchQuery?: string | null;
    family?: ProtocolProposalFamily | null;
    /** Keep rows this account has already voted on. */
    votedOnly?: boolean;
    accountId?: string | null;
  }
): ProtocolApplication[] {
  const query = opts?.searchQuery?.trim().toLowerCase() ?? '';
  const family = opts?.family ?? 'all';
  const votedOnly = opts?.votedOnly === true;
  return applications.filter((application) => {
    if (
      votedOnly &&
      !viewerVotedOnProtocolApplication(application, opts?.accountId)
    ) {
      return false;
    }

    if (query) {
      const haystack = buildProtocolSearchText(application);
      if (!haystack.includes(query)) return false;
    }

    if (family !== 'all') {
      if (resolveProtocolApplicationFamily(application) !== family) {
        return false;
      }
    }

    if (status === 'all') return true;

    const proposal = resolveLiveProposal(application);
    const raw = proposal?.status ?? application.governance_proposal?.status;
    const softExpired =
      raw === 'InProgress' && (opts?.isSoftExpired?.(application) ?? false);

    switch (status) {
      case 'open':
        return raw === 'InProgress' && !softExpired;
      case 'expired':
        return raw === 'Expired' || softExpired;
      case 'approved':
        return raw === 'Approved';
      case 'rejected':
        return raw === 'Rejected';
      case 'removed':
        return raw === 'Removed';
      case 'failed':
        return raw === 'Failed';
      case 'moved':
        return raw === 'Moved';
      default:
        return true;
    }
  });
}

export function countProtocolApplicationsByStatus(
  applications: ProtocolApplication[],
  opts?: {
    isSoftExpired?: (application: ProtocolApplication) => boolean;
    searchQuery?: string | null;
    family?: ProtocolProposalFamily | null;
  }
): Record<ProtocolFeedStatusFilter, number> {
  const scoped = filterProtocolApplications(applications, 'all', {
    searchQuery: opts?.searchQuery,
    family: opts?.family,
  });
  const counts: Record<ProtocolFeedStatusFilter, number> = {
    open: 0,
    approved: 0,
    rejected: 0,
    removed: 0,
    expired: 0,
    failed: 0,
    moved: 0,
    all: scoped.length,
  };
  for (const application of scoped) {
    const proposal = resolveLiveProposal(application);
    const raw = proposal?.status ?? application.governance_proposal?.status;
    const softExpired =
      raw === 'InProgress' && (opts?.isSoftExpired?.(application) ?? false);
    if (raw === 'InProgress' && !softExpired) counts.open += 1;
    else if (raw === 'Expired' || softExpired) counts.expired += 1;
    else if (raw === 'Approved') counts.approved += 1;
    else if (raw === 'Rejected') counts.rejected += 1;
    else if (raw === 'Removed') counts.removed += 1;
    else if (raw === 'Failed') counts.failed += 1;
    else if (raw === 'Moved') counts.moved += 1;
  }
  return counts;
}

/** Counts for family chips within the current status + search scope. */
export function countProtocolApplicationsByFamily(
  applications: ProtocolApplication[],
  opts?: {
    isSoftExpired?: (application: ProtocolApplication) => boolean;
    searchQuery?: string | null;
    status?: ProtocolFeedStatusFilter | null;
  }
): Record<ProtocolProposalFamily, number> {
  const scoped = filterProtocolApplications(
    applications,
    opts?.status ?? 'all',
    {
      isSoftExpired: opts?.isSoftExpired,
      searchQuery: opts?.searchQuery,
      family: 'all',
    }
  );
  const counts: Record<ProtocolProposalFamily, number> = {
    all: scoped.length,
    face: 0,
    boost: 0,
    support: 0,
    treasury: 0,
    membership: 0,
    config: 0,
  };
  for (const application of scoped) {
    const family = resolveProtocolApplicationFamily(application);
    if (family !== 'all') counts[family] += 1;
  }
  return counts;
}

/**
 * Proposal drawer body stays on the skeleton until DAO config has settled
 * and policy is either in hand or the feed has finished without one.
 * A still-syncing feed with no policy is not ready — that window is what
 * painted the orange “no roles / closed” hint before the list.
 */
export function proposalDrawerContentReady(input: {
  feedState: 'loading' | 'ready' | 'error';
  syncing: boolean;
  hasPolicy: boolean;
  configSettled: boolean;
}): boolean {
  if (!input.configSettled || input.feedState === 'loading') return false;
  if (input.hasPolicy) return true;
  return !input.syncing;
}

export type ProposalDrawerBody =
  | { state: 'skeleton' }
  | { state: 'error' }
  | { state: 'ready'; applications: ProtocolApplication[] };

/**
 * What the proposal drawer body paints: error wins, then the existing
 * skeleton gate, then the filtered list (status, family, search, voted-on).
 */
export function resolveProposalDrawerBody(input: {
  feedState: 'loading' | 'ready' | 'error';
  syncing: boolean;
  hasPolicy: boolean;
  configSettled: boolean;
  applications: ProtocolApplication[];
  status: ProtocolFeedStatusFilter;
  searchQuery?: string | null;
  family?: ProtocolProposalFamily | null;
  votedOnly?: boolean;
  accountId?: string | null;
  isSoftExpired?: (application: ProtocolApplication) => boolean;
}): ProposalDrawerBody {
  if (input.feedState === 'error') return { state: 'error' };
  const ready = proposalDrawerContentReady({
    feedState: input.feedState,
    syncing: input.syncing,
    hasPolicy: input.hasPolicy,
    configSettled: input.configSettled,
  });
  if (!ready || input.feedState !== 'ready') return { state: 'skeleton' };
  return {
    state: 'ready',
    applications: filterProtocolApplications(input.applications, input.status, {
      isSoftExpired: input.isSoftExpired,
      searchQuery: input.searchQuery,
      family: input.family,
      votedOnly: input.votedOnly,
      accountId: input.accountId,
    }),
  };
}

export function findProtocolApplicationByProposalId(
  applications: ProtocolApplication[],
  proposalId: number
): ProtocolApplication | null {
  return (
    applications.find((row) => {
      const live = resolveLiveProposal(row);
      const id = live?.id ?? row.governance_proposal?.proposal_id;
      return id === proposalId;
    }) ?? null
  );
}

/** Pruned on-chain id — Removed status / kind (still listed in All by id). */
export function isProtocolRemovedFromChainPlaceholder(
  application: ProtocolApplication
): boolean {
  if (application.protocol_target_method?.trim().toLowerCase() === 'removed') {
    return true;
  }
  const proposal = resolveLiveProposal(application);
  if (!proposal?.kind || typeof proposal.kind !== 'object') return false;
  return Object.keys(proposal.kind)[0] === 'Removed';
}

/**
 * Sputnik deletes Removed proposals from storage (`get_proposal` → missing).
 * Keep a stable feed row so indexer lag cannot resurrect In review.
 * Prefer a frozen vote-time policy; else attach live `daoPolicy` so the
 * card does not collapse the council pool to votes cast.
 */
export function buildProtocolRemovedFromChainApplication(
  proposalId: number,
  daoAccountId: string,
  previous?: ProtocolApplication | null,
  daoPolicy?: ProtocolDaoPolicy | null
): ProtocolApplication {
  const prior = resolveLiveProposal(previous);
  const description =
    prior?.description?.trim() ||
    previous?.governance_proposal?.description?.trim() ||
    previous?.description?.trim() ||
    'Removed from chain';
  const snapshot: ProtocolDaoProposal = {
    id: proposalId,
    proposer: prior?.proposer ?? previous?.governance_proposal?.proposer ?? '',
    description,
    kind: { Removed: null },
    status: 'Removed',
    vote_counts: prior?.vote_counts ?? {},
    votes: prior?.votes ?? {},
    submission_time:
      prior?.submission_time ??
      previous?.governance_proposal?.submitted_at ??
      '',
    policy_snapshot: prior?.policy_snapshot ?? daoPolicy ?? null,
  };
  return {
    app_id: previous?.app_id ?? buildProtocolProposalAppId(proposalId),
    label: previous?.label ?? `#${proposalId}`,
    status: 'rejected',
    description,
    created_at: previous?.created_at ?? new Date(0).toISOString(),
    protocol_target_method: 'removed',
    governance_scope: previous?.governance_scope,
    governance_proposal: {
      proposal_id: proposalId,
      status: 'Removed',
      proposer: snapshot.proposer || null,
      description,
      dao_account:
        previous?.governance_proposal?.dao_account?.trim() || daoAccountId,
      tx_hash: previous?.governance_proposal?.tx_hash ?? null,
      submitted_at: snapshot.submission_time || null,
      kind: { Removed: null },
      snapshot,
    },
  };
}

/**
 * Attach live policy to Removed stubs that never froze a vote-time snapshot
 * (cache / prune race). No-op when every stub already has roles.
 */
export function hydrateRemovedFromChainPolicySnapshots(
  applications: ProtocolApplication[],
  daoAccountId: string,
  daoPolicy: ProtocolDaoPolicy | null | undefined
): ProtocolApplication[] {
  if (!daoPolicy?.roles?.length || applications.length === 0) {
    return applications;
  }
  let changed = false;
  const next = applications.map((row) => {
    if (!isProtocolRemovedFromChainPlaceholder(row)) return row;
    const prior = resolveLiveProposal(row);
    if (prior?.policy_snapshot?.roles?.length) return row;
    const proposalId =
      prior?.id ?? row.governance_proposal?.proposal_id ?? null;
    if (proposalId == null) return row;
    changed = true;
    return buildProtocolRemovedFromChainApplication(
      proposalId,
      daoAccountId,
      row,
      daoPolicy
    );
  });
  return changed ? next : applications;
}

/** All statuses — newest proposal id first (Removed stays in sequence). */
export function sortProtocolApplicationsForFeed(
  applications: ProtocolApplication[]
): ProtocolApplication[] {
  return [...applications].sort((left, right) => {
    const leftId =
      resolveLiveProposal(left)?.id ??
      left.governance_proposal?.proposal_id ??
      -1;
    const rightId =
      resolveLiveProposal(right)?.id ??
      right.governance_proposal?.proposal_id ??
      -1;
    if (leftId !== rightId) {
      return rightId - leftId;
    }

    const leftCreated = Date.parse(left.created_at ?? '') || 0;
    const rightCreated = Date.parse(right.created_at ?? '') || 0;
    return rightCreated - leftCreated;
  });
}

export function buildProtocolProposalAppId(proposalId: number): string {
  return `protocol-proposal-${proposalId}`;
}

/** Insert or merge a live on-chain proposal row for detail navigation after submit. */
export function upsertProtocolProposalApplication(
  applications: ProtocolApplication[],
  proposal: ProtocolDaoProposal,
  daoAccountId: string
): ProtocolApplication[] {
  const proposalId = proposal.id ?? null;
  if (proposalId == null) return applications;

  const existing = findProtocolApplicationByProposalId(
    applications,
    proposalId
  );
  if (existing) {
    return applications.map((row) => {
      if (row.app_id !== existing.app_id) return row;
      const gp = row.governance_proposal;
      if (!gp) return row;
      const previousSnapshot = gp.snapshot ?? null;
      const mergedSnapshot = mergeProtocolProposalSnapshot(
        resolveLiveProposal(row) ?? previousSnapshot,
        proposal
      );
      if (!mergedSnapshot) return row;
      return {
        ...row,
        governance_proposal: {
          ...gp,
          status: mergedSnapshot.status,
          proposer: mergedSnapshot.proposer,
          snapshot: {
            ...mergedSnapshot,
            policy_snapshot:
              mergedSnapshot.policy_snapshot ??
              previousSnapshot?.policy_snapshot ??
              null,
          },
          kind: mergedSnapshot.kind,
          description: mergedSnapshot.description,
        },
      };
    });
  }

  return [
    {
      app_id: buildProtocolProposalAppId(proposalId),
      label: 'Proposal',
      status: 'approved',
      description: proposal.description?.trim() || null,
      created_at: proposal.submission_time,
      governance_scope: 'protocol',
      governance_proposal: {
        proposal_id: proposalId,
        status: proposal.status,
        proposer: proposal.proposer,
        description: proposal.description,
        dao_account: daoAccountId,
        tx_hash: null,
        submitted_at: proposal.submission_time,
        kind: proposal.kind,
        snapshot: proposal,
      },
    },
    ...applications,
  ];
}

/** Portal parity — first paint a short batch, reveal more on scroll. */
export const PROTOCOL_FEED_PAGE_SIZE = 10;

export function getVisibleProtocolBatch<T>(
  items: T[],
  visibleCount: number,
  batchSize: number = PROTOCOL_FEED_PAGE_SIZE
) {
  const shownCount = Math.min(Math.max(0, visibleCount), items.length);
  return {
    visibleItems: items.slice(0, shownCount),
    hasMore: shownCount < items.length,
    shownCount,
    batchSize,
  };
}

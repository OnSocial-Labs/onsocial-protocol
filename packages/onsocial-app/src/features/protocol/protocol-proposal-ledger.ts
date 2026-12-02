import {
  applyProtocolProposalSnapshot,
  isTerminalProtocolProposalStatus,
  mergeProtocolProposalSnapshot,
  protocolProposalCaughtUp,
  resolveLiveProposal,
} from '@/features/protocol/protocol-card-view';
import type {
  ProtocolApplication,
  ProtocolDaoProposal,
} from '@/features/protocol/types';

/** Confirmed vote/finalize snapshots until live `get_proposal` agrees. */
export type ProtocolProposalLedger = Map<string, ProtocolDaoProposal>;

const STORAGE_KEY = 'onsocial.protocol.proposal-ledger.v1';

const confirmedProposals: ProtocolProposalLedger = new Map();

function canUseSessionStorage(): boolean {
  return typeof sessionStorage !== 'undefined';
}

function persistLedger(): void {
  if (!canUseSessionStorage()) return;
  try {
    const entries = Array.from(confirmedProposals.entries());
    if (entries.length === 0) {
      sessionStorage.removeItem(STORAGE_KEY);
      return;
    }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Quota / private mode — keep in-memory only.
  }
}

function hydrateLedger(): void {
  if (!canUseSessionStorage() || confirmedProposals.size > 0) return;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const entry of parsed) {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const [key, proposal] = entry;
      if (typeof key !== 'string' || !proposal || typeof proposal !== 'object') {
        continue;
      }
      confirmedProposals.set(key, proposal as ProtocolDaoProposal);
    }
  } catch {
    // Ignore corrupt storage.
  }
}

hydrateLedger();

export function protocolProposalLedgerKey(
  daoAccountId: string,
  proposalId: number
): string {
  return `${daoAccountId.trim().toLowerCase()}::${proposalId}`;
}

function readLockedProposal(
  daoAccountId: string,
  proposalId: number
): ProtocolDaoProposal | undefined {
  hydrateLedger();
  return confirmedProposals.get(
    protocolProposalLedgerKey(daoAccountId, proposalId)
  );
}

export function recordConfirmedProtocolProposal(
  daoAccountId: string,
  proposal: ProtocolDaoProposal
): void {
  const proposalId = proposal.id;
  if (proposalId == null || !Number.isFinite(proposalId)) return;
  const key = protocolProposalLedgerKey(daoAccountId, proposalId);
  const previous = confirmedProposals.get(key);
  confirmedProposals.set(
    key,
    mergeProtocolProposalSnapshot(previous, proposal) ?? proposal
  );
  persistLedger();
}

export function overlayConfirmedProtocolProposal(
  daoAccountId: string,
  proposal: ProtocolDaoProposal
): ProtocolDaoProposal {
  const proposalId = proposal.id;
  if (proposalId == null || !Number.isFinite(proposalId)) return proposal;
  const locked = readLockedProposal(daoAccountId, proposalId);
  if (!locked) return proposal;
  if (protocolProposalCaughtUp(locked, proposal)) {
    // Removed proposals are pruned on-chain — never drop the lock on a
    // transient live snapshot or indexer lag will resurrect In review.
    if (locked.status !== 'Removed') {
      confirmedProposals.delete(
        protocolProposalLedgerKey(daoAccountId, proposalId)
      );
      persistLedger();
    }
    if (locked.status === 'Removed') {
      // Keep the richer locked ballots/tallies; never replace with a thin
      // caught-up frame that only carries status.
      return (
        mergeProtocolProposalSnapshot(locked, {
          ...proposal,
          status: 'Removed',
        }) ?? { ...locked, status: 'Removed' }
      );
    }
    if (proposal.policy_snapshot?.roles?.length || !locked.policy_snapshot) {
      return proposal;
    }
    return {
      ...proposal,
      policy_snapshot: locked.policy_snapshot,
    };
  }
  const merged = mergeProtocolProposalSnapshot(locked, proposal) ?? locked;
  if (!isTerminalProtocolProposalStatus(locked.status)) return merged;
  if (locked.status === 'Approved' && merged.status === 'Failed') return merged;
  if (locked.status === 'Removed') {
    return { ...merged, status: 'Removed' };
  }
  return { ...merged, status: locked.status };
}

export function overlayConfirmedProtocolApplication(
  daoAccountId: string,
  application: ProtocolApplication
): ProtocolApplication {
  const live = resolveLiveProposal(application);
  if (!live) return application;
  const overlaid = overlayConfirmedProtocolProposal(daoAccountId, live);
  if (overlaid === live) return application;
  return applyProtocolProposalSnapshot(application, overlaid);
}

export function overlayConfirmedProtocolApplications(
  daoAccountId: string,
  applications: ProtocolApplication[]
): ProtocolApplication[] {
  let changed = false;
  const next = applications.map((row) => {
    const overlaid = overlayConfirmedProtocolApplication(daoAccountId, row);
    if (overlaid !== row) changed = true;
    return overlaid;
  });
  return changed ? next : applications;
}

/** Test helper — drop all confirmed proposal locks. */
export function clearConfirmedProtocolProposalLedger(): void {
  confirmedProposals.clear();
  if (canUseSessionStorage()) {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

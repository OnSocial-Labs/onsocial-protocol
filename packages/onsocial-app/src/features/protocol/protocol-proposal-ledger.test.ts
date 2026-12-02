import { afterEach, describe, expect, it } from 'vitest';
import { applyOptimisticVote } from '@/features/protocol/protocol-card-view';
import {
  clearConfirmedProtocolProposalLedger,
  overlayConfirmedProtocolApplication,
  overlayConfirmedProtocolProposal,
  recordConfirmedProtocolProposal,
} from '@/features/protocol/protocol-proposal-ledger';
import type {
  ProtocolApplication,
  ProtocolDaoPolicy,
  ProtocolDaoProposal,
} from '@/features/protocol/types';

const soloCouncil: ProtocolDaoPolicy = {
  proposal_period: String(7n * 24n * 60n * 60n * 1_000_000_000n),
  default_vote_policy: {
    quorum: '0',
    threshold: [1, 1],
    weight_kind: 'RoleWeight',
  },
  roles: [
    {
      name: 'council',
      kind: { Group: ['alice.testnet'] },
      permissions: [
        '*:VoteApprove',
        '*:VoteReject',
        '*:VoteRemove',
        '*:Finalize',
      ],
    },
  ],
};

function openProposal(): ProtocolDaoProposal {
  return {
    id: 7,
    proposer: 'alice.testnet',
    description: 'Signal',
    kind: { Vote: {} },
    status: 'InProgress',
    vote_counts: { council: ['0', '0', '0'] },
    votes: {},
    submission_time: '1',
  };
}

afterEach(() => {
  clearConfirmedProtocolProposalLedger();
});

describe('protocol proposal ledger', () => {
  it('holds a concluded reject until live get_proposal agrees', () => {
    const locked = applyOptimisticVote(
      openProposal(),
      'alice.testnet',
      'Reject',
      soloCouncil
    );
    recordConfirmedProtocolProposal('dao.testnet', locked);

    const stale = overlayConfirmedProtocolProposal(
      'dao.testnet',
      openProposal()
    );
    expect(stale.status).toBe('Rejected');
    expect(stale.votes['alice.testnet']).toBe('Reject');

    const live = overlayConfirmedProtocolProposal('dao.testnet', {
      ...locked,
      status: 'Rejected',
    });
    expect(live.status).toBe('Rejected');

    const after = overlayConfirmedProtocolProposal(
      'dao.testnet',
      openProposal()
    );
    expect(after.status).toBe('InProgress');
    expect(after.votes).toEqual({});
  });

  it('keeps Removed locked after catch-up so prune cannot resurrect In review', () => {
    const locked = applyOptimisticVote(
      openProposal(),
      'alice.testnet',
      'Remove',
      soloCouncil
    );
    expect(locked.status).toBe('Removed');
    recordConfirmedProtocolProposal('dao.testnet', locked);

    const liveAgree = overlayConfirmedProtocolProposal('dao.testnet', {
      ...locked,
      status: 'Removed',
    });
    expect(liveAgree.status).toBe('Removed');

    const staleOpen = overlayConfirmedProtocolProposal(
      'dao.testnet',
      openProposal()
    );
    expect(staleOpen.status).toBe('Removed');
    expect(staleOpen.votes['alice.testnet']).toBe('Remove');
  });

  it('keeps richer Remove ballots when a thin Removed frame catches up', () => {
    const twoCouncil: ProtocolDaoPolicy = {
      ...soloCouncil,
      default_vote_policy: {
        quorum: '0',
        threshold: [1, 2],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'council',
          kind: { Group: ['alice.testnet', 'bob.testnet'] },
          permissions: [
            '*:VoteApprove',
            '*:VoteReject',
            '*:VoteRemove',
            '*:Finalize',
          ],
        },
      ],
    };
    const first = applyOptimisticVote(
      openProposal(),
      'alice.testnet',
      'Remove',
      twoCouncil
    );
    const locked = applyOptimisticVote(
      first,
      'bob.testnet',
      'Remove',
      twoCouncil
    );
    expect(locked.status).toBe('Removed');
    expect(Object.keys(locked.votes)).toHaveLength(2);
    recordConfirmedProtocolProposal('dao.testnet', locked);

    const thin: ProtocolDaoProposal = {
      ...locked,
      votes: { 'alice.testnet': 'Remove' },
      vote_counts: { council: ['0', '0', '1'] },
      status: 'Removed',
    };
    const kept = overlayConfirmedProtocolProposal('dao.testnet', thin);
    expect(kept.status).toBe('Removed');
    expect(kept.votes['alice.testnet']).toBe('Remove');
    expect(kept.votes['bob.testnet']).toBe('Remove');
    expect(kept.vote_counts.council?.[2]).toBe('2');
  });

  it('keeps the live council on a caught-up approval that has no chain snapshot yet', () => {
    const threeCouncil: ProtocolDaoPolicy = {
      ...soloCouncil,
      default_vote_policy: {
        quorum: '0',
        threshold: [50, 100],
        weight_kind: 'RoleWeight',
      },
      roles: [
        {
          name: 'council',
          kind: {
            Group: ['alice.testnet', 'bob.testnet', 'carol.testnet'],
          },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const open: ProtocolDaoProposal = {
      ...openProposal(),
      vote_counts: { council: ['1', '0', '0'] },
      votes: { 'bob.testnet': 'Approve' },
    };
    const locked = applyOptimisticVote(
      open,
      'alice.testnet',
      'Approve',
      threeCouncil
    );
    expect(locked.status).toBe('Approved');
    recordConfirmedProtocolProposal('dao.testnet', locked);

    const chain: ProtocolDaoProposal = {
      ...locked,
      policy_snapshot: null,
    };
    const settled = overlayConfirmedProtocolProposal('dao.testnet', chain);
    expect(settled.status).toBe('Approved');
    expect(settled.policy_snapshot?.roles?.[0]?.kind).toEqual({
      Group: ['alice.testnet', 'bob.testnet', 'carol.testnet'],
    });
  });

  it('does not rewind an in-review approve while the second vote is still needed', () => {
    const twoCouncil: ProtocolDaoPolicy = {
      ...soloCouncil,
      roles: [
        {
          name: 'council',
          kind: { Group: ['alice.testnet', 'bob.testnet'] },
          permissions: ['*:VoteApprove', '*:VoteReject', '*:Finalize'],
        },
      ],
    };
    const locked = applyOptimisticVote(
      openProposal(),
      'alice.testnet',
      'Approve',
      twoCouncil
    );
    expect(locked.status).toBe('InProgress');
    recordConfirmedProtocolProposal('dao.testnet', locked);

    const staleApp: ProtocolApplication = {
      app_id: 'protocol-proposal-7',
      label: 'Signal',
      status: 'approved',
      description: null,
      created_at: '1',
      governance_proposal: {
        proposal_id: 7,
        status: 'InProgress',
        description: 'Signal',
        dao_account: 'dao.testnet',
        tx_hash: null,
        submitted_at: '1',
        snapshot: openProposal(),
      },
    };
    const overlaid = overlayConfirmedProtocolApplication(
      'dao.testnet',
      staleApp
    );
    expect(overlaid.governance_proposal?.snapshot?.status).toBe('InProgress');
    expect(
      overlaid.governance_proposal?.snapshot?.votes?.['alice.testnet']
    ).toBe('Approve');
  });
});

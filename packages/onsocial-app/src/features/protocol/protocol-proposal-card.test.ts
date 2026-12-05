// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProtocolProposalCard } from '@/features/protocol/protocol-proposal-card';
import type {
  ProtocolApplication,
  ProtocolDaoPolicy,
  ProtocolDaoProposal,
} from '@/features/protocol/types';
import { GOVERNANCE_DAO_ACCOUNT } from '@/lib/app-config';

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      profiles: {
        statsForAccounts: async () => [],
      },
    },
    profiles: {
      getMany: async () => ({}),
    },
  }),
}));

const NOW_MS = Date.UTC(2026, 11, 5, 4, 10);
const PERIOD_NS = '604800000000000';
const SUBMISSION_NS = '1792096658052238309';

const GUARDIANS = [
  'voter2.onsocial.testnet',
  'greenghost.onsocial.testnet',
  'berrysamba.testnet',
] as const;

const livePolicy: ProtocolDaoPolicy = {
  proposal_period: PERIOD_NS,
  proposal_bond: '100000000000000000000000',
  default_vote_policy: {
    weight_kind: 'RoleWeight',
    quorum: '0',
    threshold: [50, 100],
  },
  roles: [
    {
      name: 'guardians',
      kind: { Group: [...GUARDIANS] },
      permissions: ['*:*'],
    },
  ],
};

function proposal63(
  overrides: Partial<ProtocolDaoProposal> = {}
): ProtocolDaoProposal {
  return {
    id: 63,
    proposer: 'greenghost.onsocial.testnet',
    description:
      'Upgrade social-spend-onsocial to near-sdk 5.29.1 / toolchain 1.93 (update_contract + migrate)',
    kind: {
      FunctionCall: {
        receiver_id: 'social-spend.onsocial.testnet',
        actions: [
          {
            method_name: 'update_contract',
            args: '',
            deposit: '0',
            gas: '300000000000000',
          },
        ],
      },
    },
    status: 'InProgress',
    vote_counts: { guardians: ['1', '0', '0'] },
    votes: { 'greenghost.onsocial.testnet': 'Approve' },
    submission_time: SUBMISSION_NS,
    policy_snapshot: null,
    ...overrides,
  };
}

function applicationFor(
  proposal: ProtocolDaoProposal,
  status = proposal.status
): ProtocolApplication {
  return {
    app_id: `protocol-proposal-${proposal.id ?? 63}`,
    label: 'Call',
    status: 'approved',
    description: proposal.description,
    created_at: proposal.submission_time,
    protocol_kind: 'upgrade',
    protocol_target_account: 'social-spend.onsocial.testnet',
    protocol_target_method: 'update_contract',
    governance_proposal: {
      proposal_id: proposal.id ?? 63,
      status,
      description: proposal.description,
      dao_account: GOVERNANCE_DAO_ACCOUNT,
      tx_hash: null,
      submitted_at: proposal.submission_time,
      kind: proposal.kind,
      snapshot: proposal,
    },
  };
}

function renderCard(
  proposal: ProtocolDaoProposal,
  daoPolicy: ProtocolDaoPolicy | null,
  nowMs = NOW_MS
) {
  return render(
    createElement(ProtocolProposalCard, {
      application: applicationFor(proposal),
      daoPolicy,
      daoAccountId: GOVERNANCE_DAO_ACCOUNT,
      accountId: null,
      nowMs,
      interactive: false,
      onOpenActions: () => undefined,
    })
  );
}

function statusText(): string {
  return (
    document.querySelector('.protocol-card-strip-status')?.textContent ?? ''
  );
}

describe('proposal 63 unfinalized threshold', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the live 2 of 3 rule after the period, still unfinalized', () => {
    const { container } = renderCard(proposal63(), livePolicy);
    const dateLine =
      document.querySelector('.protocol-card-strip-meta-line.is-urgent')
        ?.textContent ?? '';

    expect(screen.getByText('2/3 required')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Votes · 1/3' })).toBeTruthy();
    expect(statusText()).toBe('Expired');
    expect(dateLine).toBe('Closed Oct 22 · not finalized on-chain');
    expect(
      document.querySelector('.protocol-card-strip-status')?.className
    ).toContain('is-expired');
    expect(container.textContent).not.toMatch(/1\/1/);
    expect(container.textContent).not.toContain('Voting ended');

    fireEvent.click(screen.getByRole('button', { name: 'Votes · 1/3' }));
    const roster = [
      ...document.querySelectorAll('.protocol-voter-row'),
    ].map((row) => row.textContent?.replace(/\s+/g, ' ').trim() ?? '');
    expect(roster).toEqual([
      expect.stringContaining('greenghost.onsocial.testnet'),
      expect.stringContaining('voter2.onsocial.testnet'),
      expect.stringContaining('berrysamba.testnet'),
    ]);
    expect(roster[0]).toContain('Approve');
    expect(roster.slice(1)).toEqual([
      expect.stringContaining('Did not vote'),
      expect.stringContaining('Did not vote'),
    ]);
  });

  it('marks the threshold unknown when no policy is available', () => {
    const { container } = renderCard(proposal63(), null);

    expect(screen.getByText('threshold unknown')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Votes · 1' })).toBeTruthy();
    expect(container.textContent).not.toMatch(/1\/1/);
    expect(container.textContent).not.toMatch(/\d+\/\d+ required/);
  });

  it('keeps a chain Expired label and a snapshot-backed pool', () => {
    const snapshotPolicy: ProtocolDaoPolicy = {
      proposal_period: PERIOD_NS,
      default_vote_policy: livePolicy.default_vote_policy,
      roles: [
        {
          name: 'guardians',
          kind: {
            Group: ['greenghost.onsocial.testnet', 'voter2.onsocial.testnet'],
          },
          permissions: ['*:*'],
        },
      ],
    };
    const { container } = renderCard(
      proposal63({
        status: 'Expired',
        policy_snapshot: snapshotPolicy,
      }),
      livePolicy
    );

    expect(statusText()).toBe('Expired');
    expect(
      document.querySelector('.protocol-card-strip-meta-line.is-urgent')
        ?.textContent
    ).toBe('Closed Oct 22');
    expect(container.textContent).not.toContain('not finalized on-chain');
    expect(screen.getByText('2/2 required')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Votes · 1/2' })).toBeTruthy();
    expect(container.textContent).not.toContain('3/3 required');
    expect(container.textContent).not.toContain('threshold unknown');
  });
});

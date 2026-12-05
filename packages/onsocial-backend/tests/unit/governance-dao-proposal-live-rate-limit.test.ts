import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();
const mockViewContractAt = vi.fn();
const mockViewContractAtBlock = vi.fn();

vi.mock('../../src/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../../src/db/index.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

vi.mock('../../src/services/near.js', () => ({
  viewContractAt: (...args: unknown[]) => mockViewContractAt(...args),
  viewContractAtBlock: (...args: unknown[]) => mockViewContractAtBlock(...args),
}));

vi.mock('../../src/services/governance-proposal-resolved-at.js', () => ({
  resolveProposalResolvedAt: async () => null,
}));

vi.mock('../../src/services/governance-proposal-events.js', () => ({
  publishDaoProposalUpdated: vi.fn(),
}));

vi.mock('../../src/services/governance-dao-membership-sync.js', () => ({
  scheduleDaoMembershipSyncAfterProposal: vi.fn(),
}));

vi.mock('../../src/services/governance-dao-catalog-sync.js', () => ({
  scheduleProtocolDaoCatalogSyncAfterProposal: vi.fn(),
}));

vi.mock('../../src/services/governance-dao-notification-emit.js', () => ({
  emitDaoProposalNotifications: vi.fn(),
}));

vi.mock('../../src/services/governance-dao-proposal-tx-history.js', () => ({
  reconstructDaoProposalVotesFromTxHistory: vi.fn(),
}));

import { syncDaoProposalsIncremental } from '../../src/services/governance-dao-proposal-sync.js';

const DAO = 'council.sputnikv2.testnet';

const policy = {
  roles: [{ name: 'council', kind: { Group: ['alice.testnet'] } }],
};

function proposal(
  id: number,
  blockHeight: string,
  voter: string,
  vote: 'Approve' | 'Reject'
) {
  return {
    id,
    proposer: 'alice.testnet',
    description: `Proposal ${id}`,
    kind: { Vote: null },
    status: 'Approved',
    vote_counts: { council: ['1', '0', '0'] },
    votes: { [voter]: vote },
    submission_time: '1700000000000000000',
    last_actions_log: [{ block_height: blockHeight }],
  };
}

describe('syncProposalRange live 429', () => {
  const daoInserts: unknown[][] = [];

  beforeEach(() => {
    daoInserts.length = 0;
    mockQuery.mockReset();
    mockViewContractAt.mockReset();
    mockViewContractAtBlock.mockReset();

    mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql.includes('MAX(proposal_id)')) {
        return { rows: [{ max_id: null }] };
      }
      if (sql.includes('INSERT INTO governance_dao_proposal_snapshots')) {
        daoInserts.push(params ?? []);
        return { rows: [] };
      }
      return { rows: [] };
    });

    mockViewContractAt.mockImplementation(
      async (_dao: string, method: string) => {
        if (method === 'get_last_proposal_id') return 2;
        if (method === 'get_proposals') {
          return [
            proposal(0, '100', 'alice.testnet', 'Approve'),
            proposal(1, '200', 'bob.testnet', 'Reject'),
          ];
        }
        throw new Error(`unexpected view ${method}`);
      }
    );

    mockViewContractAtBlock.mockImplementation(
      async (
        _dao: string,
        method: string,
        _args: unknown,
        blockHeight: number
      ) => {
        if (method !== 'get_policy') {
          throw new Error(`unexpected block view ${method}`);
        }
        if (blockHeight === 199) {
          throw new Error('HTTP 429: rate limited by archival rpc');
        }
        return policy;
      }
    );
  });

  it('persists every id when one council read is throttled', async () => {
    await expect(syncDaoProposalsIncremental(DAO)).resolves.toEqual({
      synced: 2,
      lastProposalId: 2,
    });

    expect(daoInserts).toHaveLength(2);
    const byId = new Map(
      daoInserts.map((params) => [Number(params[1]), params])
    );

    const kept = byId.get(0);
    const throttled = byId.get(1);
    expect(kept?.[2]).toBe('Approved');
    expect(JSON.parse(String(kept?.[7])).votes).toEqual({
      'alice.testnet': 'Approve',
    });
    expect(kept?.[9]).toBe(99);
    expect(JSON.parse(String(kept?.[8]))).toEqual(policy);

    expect(throttled?.[2]).toBe('Approved');
    expect(JSON.parse(String(throttled?.[7])).votes).toEqual({
      'bob.testnet': 'Reject',
    });
    expect(throttled?.[8]).toBeNull();
    expect(throttled?.[9]).toBeNull();
  });
});

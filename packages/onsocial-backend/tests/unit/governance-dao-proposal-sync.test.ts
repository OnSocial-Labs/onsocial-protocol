import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();
const mockViewContractAt = vi.fn();

vi.mock('../../src/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock('../../src/db/index.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

vi.mock('../../src/services/near.js', () => ({
  viewContractAt: (...args: unknown[]) => mockViewContractAt(...args),
}));

vi.mock('../../src/services/governance-proposal-policy-snapshot.js', () => ({
  isTerminalDaoProposalStatus: () => false,
  isDaoPolicyCaptureStatus: () => false,
  readProposalLastActionBlockHeight: () => null,
  readProposalSubmissionBlockHeight: () => null,
  readProposalFinalizeSnapshotBlock: () => null,
  mergeProposalLastActionsLog: (
    incoming: unknown,
    previous: unknown
  ) => incoming ?? previous ?? undefined,
  resolveProposalPolicySnapshotsForRecords: async () => new Map(),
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

const mockReconstructVotes = vi.fn();
vi.mock('../../src/services/governance-dao-proposal-tx-history.js', () => ({
  reconstructDaoProposalVotesFromTxHistory: (...args: unknown[]) =>
    mockReconstructVotes(...args),
}));

import { getMaxPersistedProposalId } from '../../src/services/governance-dao-proposal-store.js';
import {
  syncDaoProposalById,
  syncDaoProposalsIncremental,
} from '../../src/services/governance-dao-proposal-sync.js';

const DAO = 'new-dao.sputnikv2.testnet';

describe('getMaxPersistedProposalId', () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('returns null (not 0) when the DAO has no persisted proposals yet', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ max_id: null }] });
    expect(await getMaxPersistedProposalId(DAO)).toBeNull();
  });

  it('returns 0 when proposal #0 is the highest persisted proposal', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ max_id: '0' }] });
    expect(await getMaxPersistedProposalId(DAO)).toBe(0);
  });

  it('returns the integer id for higher watermarks', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ max_id: '66' }] });
    expect(await getMaxPersistedProposalId(DAO)).toBe(66);
  });
});

describe('syncDaoProposalsIncremental', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockViewContractAt.mockReset();
  });

  it('syncs proposal #0 on a brand-new DAO (max_id = null, get_last_proposal_id = 1)', async () => {
    const persistedIds: number[] = [];
    mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql.includes('MAX(proposal_id)')) {
        return { rows: [{ max_id: null }] };
      }
      if (sql.includes('INSERT INTO governance_dao_proposal_snapshots')) {
        persistedIds.push(Number(params?.[1]));
        return { rows: [] };
      }
      return { rows: [] };
    });

    mockViewContractAt.mockImplementation(
      async (_dao: string, method: string, args: Record<string, unknown>) => {
        if (method === 'get_last_proposal_id') return 1;
        if (method === 'get_proposals') {
          expect(args).toEqual({ from_index: 0, limit: 1 });
          return [
            {
              id: 0,
              proposer: 'alice.testnet',
              description: 'Publish OnSocial profile',
              kind: { FunctionCall: {} },
              status: 'InProgress',
              vote_counts: {},
              votes: {},
              submission_time: '1700000000000000000',
            },
          ];
        }
        throw new Error(`unexpected view ${method}`);
      }
    );

    const result = await syncDaoProposalsIncremental(DAO);
    expect(result).toEqual({ synced: 1, lastProposalId: 1 });
    expect(persistedIds).toEqual([0]);
  });

  it('does not fetch proposals when get_last_proposal_id is 0 (empty DAO)', async () => {
    mockViewContractAt.mockResolvedValueOnce(0);

    const result = await syncDaoProposalsIncremental(DAO);
    expect(result).toEqual({ synced: 0, lastProposalId: 0 });
    expect(mockViewContractAt).toHaveBeenCalledTimes(1);
  });

  it('stops when max persisted id equals lastProposalId - 1 (caught up)', async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('MAX(proposal_id)')) {
        return { rows: [{ max_id: '0' }] };
      }
      return { rows: [] };
    });
    mockViewContractAt.mockResolvedValueOnce(1);

    const result = await syncDaoProposalsIncremental(DAO);
    expect(result).toEqual({ synced: 0, lastProposalId: 1 });
    expect(mockViewContractAt).toHaveBeenCalledTimes(1);
  });
});

describe('syncDaoProposalById pruned recovery', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockViewContractAt.mockReset();
    mockReconstructVotes.mockReset();
  });

  it('persists reconstructed Remove ballots when get_proposal is pruned', async () => {
    mockViewContractAt.mockRejectedValueOnce(
      new Error("panicked at 'ERR_NO_PROPOSAL'")
    );
    mockReconstructVotes.mockResolvedValueOnce({
      votes: {
        'alice.testnet': 'Remove',
        'bob.testnet': 'Remove',
      },
      vote_counts: { council: ['0', '0', '2'] },
    });

    const persisted: unknown[] = [];
    mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (
        sql.includes('FROM governance_dao_proposal_snapshots') &&
        sql.includes('WHERE')
      ) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO governance_dao_proposal_snapshots')) {
        persisted.push(params?.[6] ?? params);
        return { rows: [] };
      }
      return { rows: [] };
    });

    const result = await syncDaoProposalById(DAO, 15, { live: true });
    expect(result?.status).toBe('Removed');
    expect(result?.votes).toEqual({
      'alice.testnet': 'Remove',
      'bob.testnet': 'Remove',
    });
    expect(result?.vote_counts.council?.[2]).toBe('2');
    expect(mockReconstructVotes).toHaveBeenCalledWith(DAO, 15);
    expect(persisted.length).toBeGreaterThan(0);
  });

  it('rethrows a transient get_proposal RPC error instead of pruning', async () => {
    mockViewContractAt.mockRejectedValueOnce(
      new Error(
        'RPC error calling get_proposal: {"cause":{"name":"UNAVAILABLE_SHARD"}}'
      )
    );
    const persisted: unknown[] = [];
    mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql.includes('INSERT INTO governance_dao_proposal_snapshots')) {
        persisted.push(params);
        return { rows: [] };
      }
      return { rows: [] };
    });

    await expect(syncDaoProposalById(DAO, 15, { live: true })).rejects.toThrow(
      /UNAVAILABLE_SHARD/
    );
    expect(persisted).toEqual([]);
    expect(mockReconstructVotes).not.toHaveBeenCalled();
  });
});

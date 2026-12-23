import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredDaoProposalRow } from '../../src/services/governance-dao-proposal-store.js';

const mockLoadSnapshots = vi.fn();
const mockCatalog = vi.fn();
const mockKickSync = vi.fn();

vi.mock('../../src/services/governance-dao-proposal-store.js', () => ({
  loadDaoProposalSnapshotsForDaos: (...args: unknown[]) =>
    mockLoadSnapshots(...args),
}));

vi.mock('../../src/services/governance-dao-catalog-store.js', () => ({
  getDaoCatalogRowsByIds: (...args: unknown[]) => mockCatalog(...args),
}));

vi.mock('../../src/services/governance-dao-proposal-sync.js', () => ({
  kickDaoProposalsSync: (...args: unknown[]) => mockKickSync(...args),
}));

import { getDaoProposalPeeks } from '../../src/services/governance-dao-proposal-peeks.js';

function storedRow(
  proposalId: number,
  status: string,
  submissionTime: string
): StoredDaoProposalRow {
  return {
    daoAccountId: 'dao.near',
    proposalId,
    status,
    submissionTime,
    submissionBlockHeight: null,
    resolvedBlockHeight: null,
    resolvedAt: null,
    proposalSnapshot: {
      id: proposalId,
      proposer: 'alice.testnet',
      description: `Proposal ${proposalId}`,
      kind: { Transfer: {} },
      status,
      vote_counts: {},
      votes: {},
      submission_time: submissionTime,
    },
    policySnapshot: null,
    syncedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('getDaoProposalPeeks order', () => {
  beforeEach(() => {
    mockLoadSnapshots.mockReset();
    mockCatalog.mockReset();
    mockKickSync.mockReset();
    mockKickSync.mockResolvedValue(undefined);
    mockCatalog.mockResolvedValue([
      {
        daoAccountId: 'dao.near',
        name: 'Cool DAO',
      },
    ]);
  });

  it('keeps the snapshot query order, including a newer closed proposal ahead of older open ones', async () => {
    mockLoadSnapshots.mockResolvedValueOnce([
      storedRow(168, 'Approved', '1800000000000000000'),
      storedRow(57, 'InProgress', '1700000000000000000'),
      storedRow(17, 'InProgress', '1600000000000000000'),
    ]);

    const result = await getDaoProposalPeeks(['dao.near'], 24);

    expect(mockLoadSnapshots).toHaveBeenCalledWith(['dao.near'], 24);
    expect(result.peeks.map((peek) => peek.proposalId)).toEqual([168, 57, 17]);
    expect(result.peeks.map((peek) => peek.status)).toEqual([
      'Approved',
      'InProgress',
      'InProgress',
    ]);
    expect(result.peeks[0]?.open).toBe(false);
  });
});

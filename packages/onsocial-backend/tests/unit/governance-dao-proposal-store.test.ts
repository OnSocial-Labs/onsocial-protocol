import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();

vi.mock('../../src/db/index.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import { loadDaoProposalSnapshotsForDaos } from '../../src/services/governance-dao-proposal-store.js';

function snapshotRow(overrides: {
  dao_account_id: string;
  proposal_id: number;
  status: string;
  submission_time: string;
}) {
  return {
    dao_account_id: overrides.dao_account_id,
    proposal_id: overrides.proposal_id,
    status: overrides.status,
    submission_time: overrides.submission_time,
    submission_block_height: null,
    resolved_block_height: null,
    resolved_at: null,
    proposal_snapshot: {
      id: overrides.proposal_id,
      proposer: 'alice.testnet',
      description: 'Fund runway',
      kind: { Transfer: {} },
      status: overrides.status,
      vote_counts: {},
      votes: {},
      submission_time: overrides.submission_time,
    },
    synced_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

describe('loadDaoProposalSnapshotsForDaos', () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('orders Home peeks by newest submission, then proposal id, with no open-status priority', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        snapshotRow({
          dao_account_id: 'adf-aureveil-278286663.sputnik-dao.near',
          proposal_id: 168,
          status: 'Approved',
          submission_time: '1800000000000000000',
        }),
        snapshotRow({
          dao_account_id: 'adf-aureveil-278286663.sputnik-dao.near',
          proposal_id: 57,
          status: 'InProgress',
          submission_time: '1700000000000000000',
        }),
      ],
    });

    const rows = await loadDaoProposalSnapshotsForDaos(
      ['adf-aureveil-278286663.sputnik-dao.near'],
      24
    );

    expect(mockQuery).toHaveBeenCalledTimes(1);
    const sql = String(mockQuery.mock.calls[0]?.[0] ?? '');
    expect(sql).toMatch(/ORDER BY submission_time DESC, proposal_id DESC/);
    expect(sql).not.toMatch(/inprogress/i);
    expect(sql).not.toMatch(/lower\(status\)/);
    expect(sql).not.toMatch(/CASE/);
    expect(mockQuery.mock.calls[0]?.[1]).toEqual([
      ['adf-aureveil-278286663.sputnik-dao.near'],
      24,
    ]);
    expect(rows.map((row) => row.proposalId)).toEqual([168, 57]);
    expect(rows[0]?.status).toBe('Approved');
  });
});

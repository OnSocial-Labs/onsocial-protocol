import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.hoisted(() => {
  process.env.TELEGRAM_BOT_TOKEN ||= 'test-token';
  process.env.NODE_ENV ||= 'test';
});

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

vi.mock('../../src/services/governance-dao-membership-sync.js', () => ({
  scheduleDaoMembershipSyncAfterProposal: vi.fn(),
}));

vi.mock('../../src/services/governance-dao-catalog-sync.js', () => ({
  scheduleProtocolDaoCatalogSyncAfterProposal: vi.fn(),
  getDaoCatalogSyncStatus: vi.fn(),
  resolveDaoCatalogAccount: vi.fn(),
}));

vi.mock('../../src/services/governance-dao-notification-emit.js', () => ({
  emitDaoProposalNotifications: vi.fn(),
}));

vi.mock('../../src/services/governance-dao-proposal-tx-history.js', () => ({
  reconstructDaoProposalVotesFromTxHistory: vi.fn(),
}));

const { default: governanceRouter } = await import(
  '../../src/routes/governance.js'
);

const DAO = 'council.sputnikv2.testnet';

function app() {
  const server = express();
  server.use('/v1/governance', governanceRouter);
  return server;
}

describe('GET /v1/governance/proposal?live', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockViewContractAt.mockReset();
    mockViewContractAtBlock.mockReset();
    mockQuery.mockResolvedValue({ rows: [] });
    mockViewContractAt.mockImplementation(
      async (_dao: string, method: string) => {
        if (method !== 'get_proposal') {
          throw new Error(`unexpected view ${method}`);
        }
        return {
          id: 4,
          proposer: 'alice.testnet',
          description: 'Signal',
          kind: { Vote: null },
          status: 'Approved',
          vote_counts: { council: ['1', '0', '0'] },
          votes: { 'alice.testnet': 'Approve' },
          submission_time: '1700000000000000000',
          last_actions_log: [{ block_height: '200' }],
        };
      }
    );
    mockViewContractAtBlock.mockRejectedValue(
      new Error('HTTP 429: rate limited by archival rpc')
    );
  });

  it('returns 200 and the proposal when the policy read is rate limited', async () => {
    const response = await request(app()).get('/v1/governance/proposal').query({
      proposalId: 4,
      daoAccountId: DAO,
      live: 'true',
    });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.live).toBe(true);
    expect(response.body.proposal).toMatchObject({
      id: 4,
      status: 'Approved',
      votes: { 'alice.testnet': 'Approve' },
    });
    expect(response.body.proposal.policy_snapshot ?? null).toBeNull();
  });
});

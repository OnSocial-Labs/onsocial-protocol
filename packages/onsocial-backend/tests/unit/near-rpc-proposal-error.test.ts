import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCall = vi.hoisted(() => vi.fn());
const mockQuery = vi.hoisted(() => vi.fn());

vi.hoisted(() => {
  process.env.TELEGRAM_BOT_TOKEN ||= 'test-token';
  process.env.NODE_ENV ||= 'test';
});

vi.mock('@onsocial/rpc', () => ({
  createConfiguredNearRpc: () => ({ call: mockCall }),
  resolveNearRpcUrl: () => 'http://rpc.test',
}));

vi.mock('../../src/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../../src/db/index.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

vi.mock('../../src/db/indexer.js', () => ({
  indexerQuery: vi.fn(),
  indexerPool: { on: vi.fn() },
  closeIndexer: vi.fn(),
}));

vi.mock('../../src/services/governance-dao-catalog-store.js', () => ({
  listDaoCatalogAccountIds: vi.fn(async () => []),
}));

vi.mock('../../src/services/governance-proposal-policy-snapshot.js', () => ({
  isTerminalDaoProposalStatus: (status: string | null | undefined) =>
    status === 'Removed',
  isDaoPolicyCaptureStatus: () => false,
  readProposalLastActionBlockHeight: () => null,
  readProposalSubmissionBlockHeight: () => null,
  readProposalFinalizeSnapshotBlock: () => null,
  mergeProposalLastActionsLog: (
    incoming: unknown,
    previous: unknown
  ) => incoming ?? previous ?? undefined,
  captureProposalPolicyAtFinalizeBlock: vi.fn(async () => null),
  resolveProposalPolicySnapshotsForRecords: vi.fn(async () => new Map()),
}));

vi.mock('../../src/services/governance-proposal-resolved-at.js', () => ({
  resolveProposalResolvedAt: vi.fn(async () => null),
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
  reconstructDaoProposalVotesFromTxHistory: vi.fn(async () => null),
}));

import { nearQueryCallFunctionRaw } from '../../src/services/near-rpc-client.js';
import { createFleetQueue } from '../../src/services/governance-dao-proposal-fleet-queue.js';
import {
  resetDaoProposalFleetLocksForTests,
  runDaoProposalFleetBackfill,
} from '../../src/services/governance-dao-proposal-fleet.js';

const DAO = 'governance.onsocial.testnet';
const PANIC_NO_PROPOSAL =
  'wasm execution failed with error: HostError(GuestPanic { panic_msg: "panicked at sputnikdao2/src/views.rs:100:48:\nERR_NO_PROPOSAL" })';
const PANIC_OTHER =
  'wasm execution failed with error: HostError(GuestPanic { panic_msg: "panicked at sputnikdao2/src/proposals.rs:12:5:\nERR_INTERNAL" })';

type CursorRow = {
  next: number;
  chain: number | null;
  state: string;
};

function viewResult(value: unknown) {
  return {
    result: {
      result: Array.from(Buffer.from(JSON.stringify(value), 'utf8')),
    },
  };
}

function proposal(id: number) {
  return {
    id,
    proposer: 'alice.testnet',
    description: 'Signal',
    kind: { Vote: null },
    status: 'InProgress',
    vote_counts: { council: ['0', '0', '0'] },
    votes: {},
    submission_time: '1700000000000000000',
  };
}

describe('nearQueryCallFunctionRaw contract panics', () => {
  beforeEach(() => {
    mockCall.mockReset();
  });

  it('keeps JSON-RPC error objects on the thrown message', async () => {
    mockCall.mockResolvedValueOnce({
      error: { cause: { name: 'UNAVAILABLE_SHARD' } },
    });

    await expect(
      nearQueryCallFunctionRaw(DAO, 'get_proposal', { id: 1 })
    ).rejects.toThrow(
      'RPC error calling get_proposal: {"cause":{"name":"UNAVAILABLE_SHARD"}}'
    );
  });

  it('surfaces result.error panic text when the JSON-RPC error is absent', async () => {
    mockCall.mockResolvedValueOnce({
      result: { error: PANIC_NO_PROPOSAL },
    });

    await expect(
      nearQueryCallFunctionRaw(DAO, 'get_proposal', { id: 999999 })
    ).rejects.toThrow(`RPC error calling get_proposal: ${PANIC_NO_PROPOSAL}`);
  });
});

describe('proposal backfill through the RPC client', () => {
  const cursors = new Map<string, CursorRow>();
  const snapshots = new Map<string, { status?: string }>();
  const originalKey = process.env.FASTNEAR_API_KEY;

  beforeEach(() => {
    cursors.clear();
    snapshots.clear();
    mockCall.mockReset();
    mockQuery.mockReset();
    resetDaoProposalFleetLocksForTests();
    process.env.FASTNEAR_API_KEY = 'test-fastnear-key';

    mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (
        sql.includes('governance_dao_proposal_backfill') &&
        sql.startsWith('SELECT')
      ) {
        const row = cursors.get(String(params?.[0]));
        if (!row) return { rows: [] };
        return {
          rows: [
            {
              dao_account_id: params?.[0],
              next_index: row.next,
              chain_last_id: row.chain,
              state: row.state,
              last_error: null,
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO governance_dao_proposal_backfill')) {
        cursors.set(String(params?.[0]), {
          next: Number(params?.[1]),
          chain: params?.[2] == null ? null : Number(params?.[2]),
          state: String(params?.[3]),
        });
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO governance_dao_proposal_snapshots')) {
        const raw = params?.[7];
        const parsed =
          typeof raw === 'string'
            ? (JSON.parse(raw) as { status?: string })
            : { status: String(params?.[2]) };
        snapshots.set(`${params?.[0]}:${Number(params?.[1])}`, parsed);
        return { rows: [] };
      }
      return { rows: [] };
    });
  });

  afterEach(() => {
    if (originalKey == null) delete process.env.FASTNEAR_API_KEY;
    else process.env.FASTNEAR_API_KEY = originalKey;
  });

  it('still marks a real ERR_NO_PROPOSAL panic as Removed', async () => {
    mockCall.mockImplementation(
      async (_method: string, params: { method_name?: string }) => {
        if (params.method_name === 'get_last_proposal_id') return viewResult(2);
        if (params.method_name === 'get_proposals') {
          return viewResult([proposal(0)]);
        }
        if (params.method_name === 'get_proposal') {
          return { result: { error: PANIC_NO_PROPOSAL } };
        }
        throw new Error(`unexpected ${params.method_name}`);
      }
    );

    await runDaoProposalFleetBackfill({
      daoAccountIds: [DAO],
      queue: createFleetQueue(2),
      sleep: async () => undefined,
    });

    expect(snapshots.get(`${DAO}:1`)?.status).toBe('Removed');
    expect(cursors.get(DAO)).toMatchObject({ next: 2, state: 'complete' });
  });

  it('leaves the cursor untouched when get_proposals panics for a non-gas reason', async () => {
    const limits: number[] = [];
    mockCall.mockImplementation(
      async (
        _method: string,
        params: { method_name?: string; args_base64?: string }
      ) => {
        if (params.method_name === 'get_last_proposal_id') return viewResult(4);
        if (params.method_name === 'get_proposals') {
          const args = JSON.parse(
            Buffer.from(params.args_base64 ?? '', 'base64').toString('utf8')
          ) as { limit?: number };
          limits.push(Number(args.limit));
          return { result: { error: PANIC_OTHER } };
        }
        throw new Error(`unexpected ${params.method_name}`);
      }
    );

    await expect(
      runDaoProposalFleetBackfill({
        daoAccountIds: [DAO],
        queue: createFleetQueue(2),
        sleep: async () => undefined,
      })
    ).rejects.toThrow(/ERR_INTERNAL/);

    expect(cursors.get(DAO)).toMatchObject({ next: 0, state: 'error' });
    expect(snapshots.size).toBe(0);
    expect(limits).toEqual([4]);
  });
});

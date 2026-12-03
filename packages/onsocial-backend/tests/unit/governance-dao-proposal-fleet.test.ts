import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();
const mockView = vi.fn();

vi.mock('../../src/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../../src/db/index.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

vi.mock('../../src/services/near.js', () => ({
  viewContractAt: (...args: unknown[]) => mockView(...args),
}));

vi.mock('../../src/services/governance-proposal-policy-snapshot.js', () => ({
  isTerminalDaoProposalStatus: (status: string | null | undefined) =>
    status === 'Approved' ||
    status === 'Rejected' ||
    status === 'Removed' ||
    status === 'Failed' ||
    status === 'Expired' ||
    status === 'Moved',
  readProposalLastActionBlockHeight: () => null,
  readProposalSubmissionBlockHeight: () => null,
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
  reconstructDaoProposalVotesFromTxHistory: vi.fn(),
}));

vi.mock('../../src/services/governance-dao-catalog-store.js', () => ({
  listDaoCatalogAccountIds: vi.fn(async () => []),
}));

import { resolveProposalPolicySnapshotsForRecords } from '../../src/services/governance-proposal-policy-snapshot.js';
import { resolveProposalResolvedAt } from '../../src/services/governance-proposal-resolved-at.js';
import {
  createFleetQueue,
  fleetBackoffDelayMs,
} from '../../src/services/governance-dao-proposal-fleet-queue.js';
import {
  resetDaoProposalFleetLocksForTests,
  runDaoProposalFleetBackfill,
} from '../../src/services/governance-dao-proposal-fleet.js';

const DAO = 'governance.onsocial.testnet';

type CursorRow = {
  next: number;
  chain: number | null;
  state: string;
  error: string | null;
};

function proposal(id: number) {
  return {
    id,
    proposer: 'alice.testnet',
    description: 'Signal',
    kind: { Vote: null },
    status: 'InProgress',
    vote_counts: { council: [1, 0, 0] },
    votes: {},
    submission_time: '1700000000000000000',
  };
}

describe('fleet queue', () => {
  it('runs at most two tasks at once', async () => {
    const queue = createFleetQueue(2);
    let active = 0;
    let max = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const tasks = [0, 1, 2].map(() =>
      queue.run(async () => {
        active += 1;
        max = Math.max(max, active);
        await gate;
        active -= 1;
      })
    );

    await vi.waitFor(() => {
      expect(active).toBe(2);
      expect(queue.active()).toBe(2);
    });
    expect(max).toBe(2);
    release();
    await Promise.all(tasks);
    expect(max).toBe(2);
    expect(queue.active()).toBe(0);
  });

  it('backs off exponentially after a 429 and honours retry-after', () => {
    expect(fleetBackoffDelayMs(0)).toBe(1000);
    expect(fleetBackoffDelayMs(1)).toBe(2000);
    expect(fleetBackoffDelayMs(2)).toBe(4000);
    expect(fleetBackoffDelayMs(10)).toBe(60_000);
    expect(fleetBackoffDelayMs(0, 2)).toBe(2000);
  });
});

describe('runDaoProposalFleetBackfill', () => {
  const cursors = new Map<string, CursorRow>();
  const snapshots = new Map<string, { status: string }>();
  let failProposalId: number | null = null;
  const originalKey = process.env.FASTNEAR_API_KEY;

  beforeEach(() => {
    cursors.clear();
    snapshots.clear();
    failProposalId = null;
    mockQuery.mockReset();
    mockView.mockReset();
    vi.mocked(resolveProposalPolicySnapshotsForRecords).mockClear();
    vi.mocked(resolveProposalResolvedAt).mockClear();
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
              last_error: row.error,
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO governance_dao_proposal_backfill')) {
        cursors.set(String(params?.[0]), {
          next: Number(params?.[1]),
          chain: params?.[2] == null ? null : Number(params?.[2]),
          state: String(params?.[3]),
          error: params?.[4] == null ? null : String(params?.[4]),
        });
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO governance_dao_proposal_snapshots')) {
        const id = Number(params?.[1]);
        if (failProposalId != null && id === failProposalId) {
          throw new Error('persist failed');
        }
        snapshots.set(`${params?.[0]}:${id}`, { status: String(params?.[2]) });
        return { rows: [] };
      }
      return { rows: [] };
    });
  });

  afterEach(() => {
    if (originalKey == null) delete process.env.FASTNEAR_API_KEY;
    else process.env.FASTNEAR_API_KEY = originalKey;
  });

  function cursor() {
    return cursors.get(DAO);
  }

  it('refuses to run without FASTNEAR_API_KEY', async () => {
    delete process.env.FASTNEAR_API_KEY;
    const result = await runDaoProposalFleetBackfill({
      daoAccountIds: [DAO],
      queue: createFleetQueue(2),
      sleep: async () => undefined,
    });
    expect(result).toEqual({
      skipped: true,
      reason: 'missing_api_key',
      daos: 0,
    });
    expect(mockView).not.toHaveBeenCalled();
  });

  it('resumes at the cursor and does not re-read earlier ids', async () => {
    cursors.set(DAO, { next: 2, chain: 2, state: 'running', error: null });
    mockView.mockImplementation(
      async (
        _dao: string,
        method: string,
        args: { from_index?: number; limit?: number }
      ) => {
        if (method === 'get_last_proposal_id') return 4;
        if (method === 'get_proposals') {
          expect(args).toEqual({ from_index: 2, limit: 2 });
          return [proposal(2), proposal(3)];
        }
        throw new Error(`unexpected ${method}`);
      }
    );

    const result = await runDaoProposalFleetBackfill({
      daoAccountIds: [DAO],
      queue: createFleetQueue(2),
      sleep: async () => undefined,
    });

    expect(result.skipped).toBe(false);
    expect(cursor()).toMatchObject({ next: 4, chain: 4, state: 'complete' });
    expect(snapshots.has(`${DAO}:2`)).toBe(true);
    expect(snapshots.has(`${DAO}:0`)).toBe(false);
    expect(resolveProposalPolicySnapshotsForRecords).not.toHaveBeenCalled();
    expect(resolveProposalResolvedAt).not.toHaveBeenCalled();
  });

  it('confirms a hole inside a window before marking it Removed', async () => {
    mockView.mockImplementation(
      async (
        _dao: string,
        method: string,
        args: { id?: number; limit?: number }
      ) => {
        if (method === 'get_last_proposal_id') return 2;
        if (method === 'get_proposals') {
          expect(args.limit).toBe(2);
          return [proposal(0)];
        }
        if (method === 'get_proposal' && args.id === 1) {
          throw new Error("panicked at 'ERR_NO_PROPOSAL'");
        }
        throw new Error(`unexpected ${method}`);
      }
    );

    await runDaoProposalFleetBackfill({
      daoAccountIds: [DAO],
      queue: createFleetQueue(2),
      sleep: async () => undefined,
    });

    expect(snapshots.get(`${DAO}:0`)?.status).toBe('InProgress');
    expect(snapshots.get(`${DAO}:1`)?.status).toBe('Removed');
    expect(cursor()).toMatchObject({ next: 2, state: 'complete' });
    expect(resolveProposalPolicySnapshotsForRecords).not.toHaveBeenCalled();
    expect(resolveProposalResolvedAt).not.toHaveBeenCalled();
  });

  it('splits a window on a gas error and still advances one cursor step', async () => {
    mockView.mockImplementation(
      async (
        _dao: string,
        method: string,
        args: { from_index?: number; limit?: number }
      ) => {
        if (method === 'get_last_proposal_id') return 2;
        if (method === 'get_proposals' && args.limit === 2) {
          throw new Error('HostError GasLimitExceeded');
        }
        if (method === 'get_proposals' && args.limit === 1) {
          return [proposal(args.from_index ?? 0)];
        }
        throw new Error(`unexpected ${method} ${JSON.stringify(args)}`);
      }
    );

    await runDaoProposalFleetBackfill({
      daoAccountIds: [DAO],
      queue: createFleetQueue(2),
      sleep: async () => undefined,
    });

    expect(snapshots.has(`${DAO}:0`)).toBe(true);
    expect(snapshots.has(`${DAO}:1`)).toBe(true);
    expect(cursor()).toMatchObject({ next: 2, state: 'complete' });
    expect(resolveProposalPolicySnapshotsForRecords).not.toHaveBeenCalled();
  });

  it('does not advance the cursor when a window fails to commit', async () => {
    failProposalId = 1;
    mockView.mockImplementation(async (_dao: string, method: string) => {
      if (method === 'get_last_proposal_id') return 2;
      if (method === 'get_proposals') return [proposal(0), proposal(1)];
      throw new Error(`unexpected ${method}`);
    });

    await expect(
      runDaoProposalFleetBackfill({
        daoAccountIds: [DAO],
        queue: createFleetQueue(2),
        sleep: async () => undefined,
      })
    ).rejects.toThrow(/persist failed/);

    expect(cursor()).toMatchObject({ next: 0, state: 'error' });
    expect(snapshots.has(`${DAO}:0`)).toBe(true);
    expect(snapshots.has(`${DAO}:1`)).toBe(false);
  });

  it('waits out a 429 and then finishes the DAO', async () => {
    let lasts = 0;
    const delays: number[] = [];
    mockView.mockImplementation(async (_dao: string, method: string) => {
      if (method === 'get_last_proposal_id') {
        lasts += 1;
        if (lasts === 1) {
          throw new Error('HTTP 429: rate limited by rpc.testnet.fastnear.com');
        }
        return 0;
      }
      throw new Error(`unexpected ${method}`);
    });

    const result = await runDaoProposalFleetBackfill({
      daoAccountIds: [DAO],
      queue: createFleetQueue(2),
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    expect(result.skipped).toBe(false);
    expect(delays).toEqual([1000]);
    expect(lasts).toBe(2);
    expect(cursor()).toMatchObject({ next: 0, chain: 0, state: 'complete' });
  });
});

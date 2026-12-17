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

const {
  resolveProposalPolicySnapshotsForRecords,
  captureProposalPolicyAtFinalizeBlock,
} = vi.hoisted(() => ({
  resolveProposalPolicySnapshotsForRecords: vi.fn(async () => new Map()),
  captureProposalPolicyAtFinalizeBlock: vi.fn(async () => null),
}));

vi.mock(
  '../../src/services/governance-proposal-policy-snapshot.js',
  async () => {
    const actual = await vi.importActual<
      typeof import('../../src/services/governance-proposal-policy-snapshot.js')
    >('../../src/services/governance-proposal-policy-snapshot.js');
    return {
      ...actual,
      resolveProposalPolicySnapshotsForRecords,
      captureProposalPolicyAtFinalizeBlock,
    };
  }
);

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

import { persistDaoProposalSnapshot } from '../../src/services/governance-dao-proposal-store.js';
import { persistProposalPolicySnapshot } from '../../src/services/governance-proposal-policy-store.js';
import { resolveProposalResolvedAt } from '../../src/services/governance-proposal-resolved-at.js';
import { listDaoCatalogAccountIds } from '../../src/services/governance-dao-catalog-store.js';
import { emitDaoProposalNotifications } from '../../src/services/governance-dao-notification-emit.js';
import {
  createFleetQueue,
  fleetBackoffDelayMs,
} from '../../src/services/governance-dao-proposal-fleet-queue.js';
import {
  resetDaoProposalFleetLocksForTests,
  runDaoProposalFleetBackfill,
  runDaoProposalReconcile,
  runDaoProposalReconcileTick,
} from '../../src/services/governance-dao-proposal-fleet.js';

const DAO = 'governance.onsocial.testnet';

type CursorRow = {
  next: number;
  chain: number | null;
  state: string;
  error: string | null;
};

type SnapshotRow = {
  id?: number;
  status: string;
  proposer?: string;
  description?: string;
  kind?: Record<string, unknown>;
  votes?: Record<string, string>;
  vote_counts?: Record<string, [string, string, string]>;
  submission_time?: string;
};

const SHARD_ERROR =
  'RPC error calling get_proposal: {"cause":{"name":"UNAVAILABLE_SHARD"}}';
const REMOVED_PLACEHOLDER =
  'This proposal ID was used on-chain, but the DAO no longer keeps its details.';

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
  const snapshots = new Map<string, SnapshotRow>();
  const cursorWrites: CursorRow[] = [];
  let failProposalId: number | null = null;
  let policyFillRows: Array<Record<string, unknown>> = [];
  const originalKey = process.env.FASTNEAR_API_KEY;
  const originalNearRpc = process.env.NEAR_RPC_URL;
  const originalFleet = process.env.DAO_PROPOSAL_FLEET_BACKFILL;

  beforeEach(() => {
    cursors.clear();
    snapshots.clear();
    cursorWrites.length = 0;
    failProposalId = null;
    policyFillRows = [];
    mockQuery.mockReset();
    mockView.mockReset();
    resolveProposalPolicySnapshotsForRecords.mockReset();
    resolveProposalPolicySnapshotsForRecords.mockResolvedValue(new Map());
    captureProposalPolicyAtFinalizeBlock.mockReset();
    captureProposalPolicyAtFinalizeBlock.mockResolvedValue(null);
    vi.mocked(resolveProposalResolvedAt).mockClear();
    resetDaoProposalFleetLocksForTests();
    process.env.FASTNEAR_API_KEY = 'test-fastnear-key';
    delete process.env.NEAR_RPC_URL;

    mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql.includes('snapshot_block_height IS NULL')) {
        return { rows: policyFillRows };
      }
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
        const row: CursorRow = {
          next: Number(params?.[1]),
          chain: params?.[2] == null ? null : Number(params?.[2]),
          state: String(params?.[3]),
          error: params?.[4] == null ? null : String(params?.[4]),
        };
        cursors.set(String(params?.[0]), row);
        cursorWrites.push(row);
        return { rows: [] };
      }
      if (
        sql.includes('FROM governance_dao_proposal_snapshots') &&
        sql.includes('proposal_id = $2')
      ) {
        const snap = snapshots.get(`${params?.[0]}:${Number(params?.[1])}`);
        if (!snap) return { rows: [] };
        return {
          rows: [
            {
              dao_account_id: params?.[0],
              proposal_id: Number(params?.[1]),
              status: snap.status,
              submission_time: snap.submission_time ?? '',
              submission_block_height: null,
              resolved_block_height: null,
              resolved_at: null,
              proposal_snapshot: snap,
              policy_snapshot: null,
              synced_at: '2020-01-01T00:00:00.000Z',
              updated_at: '2020-01-01T00:00:00.000Z',
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO governance_dao_proposal_snapshots')) {
        const id = Number(params?.[1]);
        if (failProposalId != null && id === failProposalId) {
          throw new Error('persist failed');
        }
        const raw = params?.[7];
        const parsed =
          typeof raw === 'string'
            ? (JSON.parse(raw) as SnapshotRow)
            : { status: String(params?.[2]) };
        snapshots.set(`${params?.[0]}:${id}`, {
          ...parsed,
          status: parsed.status ?? String(params?.[2]),
        });
        return { rows: [] };
      }
      return { rows: [] };
    });
  });

  afterEach(() => {
    if (originalKey == null) delete process.env.FASTNEAR_API_KEY;
    else process.env.FASTNEAR_API_KEY = originalKey;
    if (originalNearRpc == null) delete process.env.NEAR_RPC_URL;
    else process.env.NEAR_RPC_URL = originalNearRpc;
    if (originalFleet == null) delete process.env.DAO_PROPOSAL_FLEET_BACKFILL;
    else process.env.DAO_PROPOSAL_FLEET_BACKFILL = originalFleet;
    vi.useRealTimers();
    vi.mocked(listDaoCatalogAccountIds).mockReset();
    vi.mocked(listDaoCatalogAccountIds).mockResolvedValue([]);
    vi.mocked(emitDaoProposalNotifications).mockClear();
  });

  function cursor() {
    return cursors.get(DAO);
  }

  it('refuses to run without NEAR_RPC_URL or FASTNEAR_API_KEY', async () => {
    delete process.env.FASTNEAR_API_KEY;
    delete process.env.NEAR_RPC_URL;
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

  it('runs fleet backfill when only NEAR_RPC_URL is set', async () => {
    delete process.env.FASTNEAR_API_KEY;
    process.env.NEAR_RPC_URL = 'http://127.0.0.1:3030';
    mockView.mockImplementation(async (_dao: string, method: string) => {
      if (method === 'get_last_proposal_id') return 0;
      throw new Error(`unexpected ${method}`);
    });
    const result = await runDaoProposalFleetBackfill({
      daoAccountIds: [DAO],
      queue: createFleetQueue(2),
      sleep: async () => undefined,
    });
    expect(result).toEqual({ skipped: false, daos: 1 });
    expect(mockView).toHaveBeenCalled();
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

  it('resumes a cursor that errored at the first proposal', async () => {
    cursors.set(DAO, { next: 0, chain: 2, state: 'error', error: 'rpc down' });
    mockView.mockImplementation(
      async (
        _dao: string,
        method: string,
        args: { from_index?: number; limit?: number }
      ) => {
        if (method === 'get_last_proposal_id') return 2;
        if (method === 'get_proposals') {
          expect(args).toEqual({ from_index: 0, limit: 2 });
          return [proposal(0), proposal(1)];
        }
        throw new Error(`unexpected ${method}`);
      }
    );

    await runDaoProposalReconcile([DAO], {
      queue: createFleetQueue(2),
      sleep: async () => undefined,
    });

    expect(snapshots.has(`${DAO}:0`)).toBe(true);
    expect(snapshots.has(`${DAO}:1`)).toBe(true);
    expect(cursor()).toMatchObject({ next: 2, state: 'complete' });
  });

  it('splits a window on a real gas-limit panic', async () => {
    mockView.mockImplementation(
      async (
        _dao: string,
        method: string,
        args: { from_index?: number; limit?: number }
      ) => {
        if (method === 'get_last_proposal_id') return 2;
        if (method === 'get_proposals' && args.limit === 2) {
          throw new Error(
            'wasm execution failed with error: HostError(GasLimitExceeded)'
          );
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
  });

  it('does not split a window on a guest panic', async () => {
    const limits: number[] = [];
    mockView.mockImplementation(
      async (
        _dao: string,
        method: string,
        args: { from_index?: number; limit?: number }
      ) => {
        if (method === 'get_last_proposal_id') return 2;
        if (method === 'get_proposals') {
          limits.push(args.limit ?? 0);
          throw new Error(
            'wasm execution failed with error: HostError(GuestPanic { panic_msg: "ERR_INTERNAL" })'
          );
        }
        throw new Error(`unexpected ${method}`);
      }
    );

    await expect(
      runDaoProposalFleetBackfill({
        daoAccountIds: [DAO],
        queue: createFleetQueue(2),
        sleep: async () => undefined,
      })
    ).rejects.toThrow(/ERR_INTERNAL/);

    expect(limits).toEqual([2]);
    expect(cursor()).toMatchObject({ next: 0, state: 'error' });
    expect(snapshots.size).toBe(0);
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

  it('does not persist a Removed row when get_proposal hits a shard error', async () => {
    mockView.mockImplementation(
      async (_dao: string, method: string, args: { id?: number }) => {
        if (method === 'get_last_proposal_id') return 2;
        if (method === 'get_proposals') return [proposal(0)];
        if (method === 'get_proposal' && args.id === 1) {
          throw new Error(SHARD_ERROR);
        }
        throw new Error(`unexpected ${method}`);
      }
    );

    await expect(
      runDaoProposalFleetBackfill({
        daoAccountIds: [DAO],
        queue: createFleetQueue(2),
        sleep: async () => undefined,
      })
    ).rejects.toThrow(/UNAVAILABLE_SHARD/);

    expect(snapshots.has(`${DAO}:1`)).toBe(false);
    expect(cursor()).toMatchObject({ next: 0, state: 'error' });
  });

  it('keeps a stored proposal when a confirmed hole is marked Removed', async () => {
    snapshots.set(`${DAO}:1`, {
      id: 1,
      proposer: 'alice.testnet',
      description: 'Keep the original text',
      kind: { Vote: null },
      status: 'InProgress',
      vote_counts: { council: ['1', '0', '2'] },
      votes: { 'bob.testnet': 'Approve' },
      submission_time: '1700000000000000000',
    });
    mockView.mockImplementation(
      async (_dao: string, method: string, args: { id?: number }) => {
        if (method === 'get_last_proposal_id') return 2;
        if (method === 'get_proposals') return [proposal(0)];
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

    expect(snapshots.get(`${DAO}:1`)).toMatchObject({
      proposer: 'alice.testnet',
      description: 'Keep the original text',
      votes: { 'bob.testnet': 'Approve' },
      vote_counts: { council: ['1', '0', '2'] },
      status: 'Removed',
    });
  });

  it('writes the Removed placeholder when a hole has no stored snapshot', async () => {
    mockView.mockImplementation(
      async (_dao: string, method: string, args: { id?: number }) => {
        if (method === 'get_last_proposal_id') return 2;
        if (method === 'get_proposals') return [proposal(0)];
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

    expect(snapshots.get(`${DAO}:1`)).toMatchObject({
      proposer: '',
      description: REMOVED_PLACEHOLDER,
      votes: {},
      status: 'Removed',
    });
  });

  it.each(['error', 'running'] as const)(
    'resumes a cursor in %s below chain_last_id without replaying earlier notifications',
    async (state) => {
      cursors.set(DAO, { next: 2, chain: 4, state, error: 'rpc down' });
      mockView.mockImplementation(
        async (
          _dao: string,
          method: string,
          args: { from_index?: number; limit?: number }
        ) => {
          if (method === 'get_last_proposal_id') return 6;
          if (method === 'get_proposals') {
            const from = args.from_index ?? 0;
            const limit = args.limit ?? 0;
            return Array.from({ length: limit }, (_, index) =>
              proposal(from + index)
            );
          }
          throw new Error(`unexpected ${method}`);
        }
      );

      await runDaoProposalReconcile([DAO], {
        queue: createFleetQueue(2),
        sleep: async () => undefined,
      });

      const notified = vi
        .mocked(emitDaoProposalNotifications)
        .mock.calls.map((call) => call[0].next.id);
      expect(notified.filter((id) => id < 4)).toEqual([]);
      expect(notified.filter((id) => id >= 4).sort((a, b) => a - b)).toEqual([
        4, 5,
      ]);
      const openWrites = cursorWrites.filter((row) => row.state !== 'complete');
      expect(openWrites.length).toBeGreaterThan(0);
      expect(openWrites.every((row) => row.chain === 4)).toBe(true);
      expect(cursor()).toMatchObject({ next: 6, chain: 6, state: 'complete' });
    }
  );

  it('notifies ids past the last completed chain id after a live pass fails', async () => {
    cursors.set(DAO, { next: 3, chain: 3, state: 'complete', error: null });
    let failLivePass = true;
    mockView.mockImplementation(
      async (
        _dao: string,
        method: string,
        args: { from_index?: number; limit?: number }
      ) => {
        if (method === 'get_last_proposal_id') return 6;
        if (method === 'get_proposals') {
          const from = args.from_index ?? 0;
          const limit = args.limit ?? 0;
          if (failLivePass && from <= 4 && from + limit > 4) {
            throw new Error('live pass failed at next 4');
          }
          return Array.from({ length: limit }, (_, index) =>
            proposal(from + index)
          );
        }
        throw new Error(`unexpected ${method} ${JSON.stringify(args)}`);
      }
    );

    await expect(
      runDaoProposalReconcile([DAO], {
        queue: createFleetQueue(2),
        sleep: async () => undefined,
      })
    ).rejects.toThrow(/live pass failed at next 4/);

    const wroteThree = snapshots.has(`${DAO}:3`);
    vi.mocked(emitDaoProposalNotifications).mockClear();
    failLivePass = false;
    await runDaoProposalReconcile([DAO], {
      queue: createFleetQueue(2),
      sleep: async () => undefined,
    });

    const notified = vi
      .mocked(emitDaoProposalNotifications)
      .mock.calls.map((call) => call[0].next.id);
    expect(notified.filter((id) => id < 3)).toEqual([]);
    const resumed = [...notified].sort((a, b) => a - b);
    expect(resumed).toEqual(wroteThree ? [4, 5] : [3, 4, 5]);
  });

  it('does not hold a queue slot while a duplicate DAO waits on the lock', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inView = 0;
    mockView.mockImplementation(async (_dao: string, method: string) => {
      if (method === 'get_last_proposal_id') {
        inView += 1;
        await gate;
        return 0;
      }
      throw new Error(`unexpected ${method}`);
    });

    const queue = createFleetQueue(2);
    const tasks = [0, 1, 2].map(() =>
      runDaoProposalReconcile([DAO], {
        queue,
        sleep: async () => undefined,
      })
    );

    await vi.waitFor(() => {
      expect(inView).toBe(1);
    });
    expect(queue.active()).toBe(1);
    release();
    await Promise.all(tasks);
    expect(inView).toBe(3);
    expect(queue.active()).toBe(0);
  });

  it('skips an overlapping reconcile tick', async () => {
    vi.useFakeTimers();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let views = 0;
    mockView.mockImplementation(async (_dao: string, method: string) => {
      if (method === 'get_last_proposal_id') {
        views += 1;
        await gate;
        return 0;
      }
      throw new Error(`unexpected ${method}`);
    });
    vi.mocked(listDaoCatalogAccountIds).mockResolvedValue([DAO]);
    process.env.DAO_PROPOSAL_FLEET_BACKFILL = '1';
    process.env.FASTNEAR_API_KEY = 'test-fastnear-key';

    const first = runDaoProposalReconcileTick([]);
    try {
      for (let step = 0; step < 50 && views < 1; step += 1) {
        await Promise.resolve();
      }
      expect(views).toBe(1);

      const second = runDaoProposalReconcileTick([]);
      await vi.advanceTimersByTimeAsync(0);
      await expect(second).resolves.toBe('skipped');
      expect(vi.mocked(listDaoCatalogAccountIds)).toHaveBeenCalledTimes(1);
      expect(views).toBe(1);
    } finally {
      release();
      await first;
    }
  });

  it('keeps the tick in flight until a throwing dao pass settles the rest', async () => {
    const alpha = 'alpha.sputnikv2.testnet';
    const beta = 'beta.sputnikv2.testnet';
    let releaseBeta: () => void = () => undefined;
    const betaGate = new Promise<void>((resolve) => {
      releaseBeta = resolve;
    });
    let betaEntered = false;
    let betaFinished = false;
    mockView.mockImplementation(async (dao: string, method: string) => {
      if (method !== 'get_last_proposal_id') {
        throw new Error(`unexpected ${method}`);
      }
      if (dao === alpha) {
        throw new Error('alpha down');
      }
      betaEntered = true;
      await betaGate;
      betaFinished = true;
      return 0;
    });
    vi.mocked(listDaoCatalogAccountIds).mockResolvedValue([alpha, beta]);
    process.env.DAO_PROPOSAL_FLEET_BACKFILL = '1';
    process.env.FASTNEAR_API_KEY = 'test-fastnear-key';

    const first = runDaoProposalReconcileTick([]);
    try {
      await vi.waitFor(() => {
        expect(betaEntered).toBe(true);
      });
      for (let step = 0; step < 30; step += 1) {
        await Promise.resolve();
      }
      expect(betaFinished).toBe(false);

      await expect(runDaoProposalReconcileTick([])).resolves.toBe('skipped');
      expect(vi.mocked(listDaoCatalogAccountIds)).toHaveBeenCalledTimes(1);

      releaseBeta();
      await first;
      expect(betaFinished).toBe(true);
    } finally {
      releaseBeta();
    }
  });

  function approvedOnChain(id: number, blockHeight: number) {
    return {
      ...proposal(id),
      status: 'Approved',
      last_actions_log: [{ block_height: String(blockHeight) }],
    };
  }

  function policyFillRow(id: number, blockHeight = 40) {
    return {
      proposal_id: id,
      status: 'Approved',
      proposal_snapshot: {
        id,
        proposer: 'alice.testnet',
        description: 'Signal',
        kind: { Vote: null },
        status: 'Approved',
        vote_counts: {},
        votes: {},
        submission_time: '1700000000000000000',
        last_actions_log: [{ block_height: String(blockHeight) }],
      },
    };
  }

  const councilPolicy = {
    roles: [{ name: 'council', kind: { Group: ['alice.testnet'] } }],
  };

  function chainIsEmpty() {
    mockView.mockImplementation(async (_dao: string, method: string) => {
      if (method === 'get_last_proposal_id') return 0;
      throw new Error(`unexpected ${method}`);
    });
  }

  it('gives a historical terminal row the council at the finalize block', async () => {
    resolveProposalPolicySnapshotsForRecords.mockResolvedValue(
      new Map([[0, councilPolicy]])
    );
    mockView.mockImplementation(async (_dao: string, method: string) => {
      if (method === 'get_last_proposal_id') return 1;
      if (method === 'get_proposals') return [approvedOnChain(0, 500)];
      throw new Error(`unexpected ${method}`);
    });

    await runDaoProposalFleetBackfill({
      daoAccountIds: [DAO],
      queue: createFleetQueue(2),
      sleep: async () => undefined,
    });

    expect(resolveProposalPolicySnapshotsForRecords).toHaveBeenCalledWith(DAO, [
      expect.objectContaining({ id: 0, status: 'Approved' }),
    ]);
    expect(resolveProposalResolvedAt).not.toHaveBeenCalled();
    expect(snapshots.get(`${DAO}:0`)?.policy_snapshot).toEqual(councilPolicy);
    const insert = mockQuery.mock.calls.find((call) =>
      String(call[0]).includes('INSERT INTO governance_dao_proposal_snapshots')
    );
    const params = insert?.[1] as unknown[];
    expect(params?.[8]).toBe(JSON.stringify(councilPolicy));
    expect(params?.[9]).toBe(499);
  });

  it('retries a 429 while filling a council and does not store null', async () => {
    chainIsEmpty();
    policyFillRows = [policyFillRow(9, 40)];
    let calls = 0;
    captureProposalPolicyAtFinalizeBlock.mockImplementation(async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error('HTTP 429: rate limited by rpc.testnet.fastnear.com');
      }
      return { policy: councilPolicy, snapshotBlockHeight: 39 };
    });
    const delays: number[] = [];

    await runDaoProposalReconcile([DAO], {
      queue: createFleetQueue(2),
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    expect(delays).toEqual([1000]);
    expect(calls).toBe(2);
    expect(captureProposalPolicyAtFinalizeBlock).toHaveBeenCalledWith(
      DAO,
      expect.objectContaining({ id: 9, status: 'Approved' }),
      { strict: true }
    );
    expect(snapshots.get(`${DAO}:9`)?.policy_snapshot).toEqual(councilPolicy);
    const policyWrites = mockQuery.mock.calls
      .filter((call) =>
        String(call[0]).includes(
          'INSERT INTO governance_dao_proposal_snapshots'
        )
      )
      .map((call) => (call[1] as unknown[])[8]);
    expect(policyWrites).toEqual([JSON.stringify(councilPolicy)]);
  });

  it('leaves a throttled council row unlocked so the next tick can retry it', async () => {
    chainIsEmpty();
    policyFillRows = [policyFillRow(4)];
    captureProposalPolicyAtFinalizeBlock.mockRejectedValue(
      new Error('HTTP 429: Too Many Requests')
    );
    const delays: number[] = [];

    await runDaoProposalReconcile([DAO], {
      queue: createFleetQueue(2),
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    expect(delays).toHaveLength(5);
    expect(snapshots.has(`${DAO}:4`)).toBe(false);
    const inserts = mockQuery.mock.calls.filter((call) =>
      String(call[0]).includes('INSERT INTO governance_dao_proposal_snapshots')
    );
    expect(inserts).toHaveLength(0);
  });

  it('keeps filling the rest of the council batch when one row throws', async () => {
    chainIsEmpty();
    policyFillRows = [policyFillRow(8), policyFillRow(7)];
    captureProposalPolicyAtFinalizeBlock.mockImplementation(
      async (_dao: string, proposal: { id?: number }) => {
        if (proposal.id === 8) throw new Error('archival down');
        return { policy: councilPolicy, snapshotBlockHeight: 39 };
      }
    );

    await runDaoProposalReconcile([DAO], {
      queue: createFleetQueue(2),
      sleep: async () => undefined,
    });

    expect(snapshots.has(`${DAO}:8`)).toBe(false);
    expect(snapshots.get(`${DAO}:7`)?.policy_snapshot).toEqual(councilPolicy);
  });

  it('holds the reconcile guard while a council fill is still running', async () => {
    chainIsEmpty();
    policyFillRows = [policyFillRow(3)];
    let releaseFill: () => void = () => undefined;
    const fillGate = new Promise<void>((resolve) => {
      releaseFill = resolve;
    });
    let fillEntered = false;
    captureProposalPolicyAtFinalizeBlock.mockImplementation(async () => {
      fillEntered = true;
      await fillGate;
      return null;
    });
    vi.mocked(listDaoCatalogAccountIds).mockResolvedValue([DAO]);
    process.env.DAO_PROPOSAL_FLEET_BACKFILL = '1';

    const first = runDaoProposalReconcileTick([]);
    try {
      await vi.waitFor(() => {
        expect(fillEntered).toBe(true);
      });
      await expect(runDaoProposalReconcileTick([])).resolves.toBe('skipped');
      expect(snapshots.has(`${DAO}:3`)).toBe(false);
    } finally {
      releaseFill();
      await first;
    }
  });

  it('replaces a legacy council row once and never replaces a finalize row', async () => {
    const sqls: string[] = [];
    mockQuery.mockImplementation(async (sql: string) => {
      sqls.push(sql);
      return { rows: [] };
    });

    await persistProposalPolicySnapshot({
      daoAccountId: DAO,
      proposalId: 4,
      submissionBlockHeight: 500,
      snapshotBlockHeight: 499,
      policySnapshot: councilPolicy,
    });
    await persistDaoProposalSnapshot({
      daoAccountId: DAO,
      proposal: {
        id: 4,
        proposer: 'alice.testnet',
        description: 'Change the council',
        kind: { ChangePolicy: {} },
        status: 'Approved',
        vote_counts: {},
        votes: {},
        submission_time: '1',
      },
      policySnapshot: councilPolicy,
      snapshotBlockHeight: 499,
    });

    const policySql = sqls[0] ?? '';
    expect(policySql).toContain('snapshot_block_height');
    expect(policySql).toMatch(
      /ON CONFLICT \(dao_account_id, proposal_id\) DO UPDATE/
    );
    expect(policySql).toMatch(
      /WHERE governance_proposal_policy_snapshots\.snapshot_block_height IS NULL/
    );
    expect(policySql).not.toContain('DO NOTHING');

    const daoSql = sqls[1] ?? '';
    expect(daoSql).toContain(
      'WHEN governance_dao_proposal_snapshots.snapshot_block_height IS NOT NULL'
    );
    expect(daoSql).toContain('WHEN EXCLUDED.snapshot_block_height IS NOT NULL');
    expect(daoSql).toContain(
      `snapshot_block_height = COALESCE(
             governance_dao_proposal_snapshots.snapshot_block_height,
             EXCLUDED.snapshot_block_height
           )`
    );
    expect(daoSql).not.toMatch(
      /policy_snapshot = COALESCE\(\s*governance_dao_proposal_snapshots\.policy_snapshot/
    );
  });
});

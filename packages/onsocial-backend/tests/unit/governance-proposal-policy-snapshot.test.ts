import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { loadPersistedPolicySnapshotDetails, persistProposalPolicySnapshot } =
  vi.hoisted(() => ({
    loadPersistedPolicySnapshotDetails: vi.fn(),
    persistProposalPolicySnapshot: vi.fn(),
  }));

vi.mock('../../src/services/governance-proposal-policy-store.js', () => ({
  loadPersistedPolicySnapshotDetails,
  loadPersistedPolicySnapshotsByProposalIds: vi.fn(),
  persistProposalPolicySnapshot,
}));

vi.mock('../../src/services/governance-policy-block-cache.js', async () => {
  const actual = await vi.importActual<
    typeof import('../../src/services/governance-policy-block-cache.js')
  >('../../src/services/governance-policy-block-cache.js');

  return {
    ...actual,
    getDaoPolicyAtBlockCached: vi.fn(
      async (
        _daoAccountId: string,
        _blockHeight: number,
        fetch: () => Promise<unknown>
      ) => fetch()
    ),
  };
});

vi.mock('../../src/services/near.js', () => ({
  viewContractAtBlock: vi.fn(),
}));

import { fetchWithRetry } from '../../src/services/governance-policy-block-cache.js';
import {
  mergeProposalLastActionsLog,
  readProposalFinalizeSnapshotBlock,
  resolveProposalPolicySnapshot,
  resolveProposalPolicySnapshotsForRecords,
} from '../../src/services/governance-proposal-policy-snapshot.js';
import { viewContractAtBlock } from '../../src/services/near.js';

const daoAccountId = 'governance.onsocial.testnet';

const persistedPolicy = {
  roles: [{ name: 'guardians', kind: { Group: ['a.testnet', 'b.testnet'] } }],
  default_vote_policy: {
    weight_kind: 'RoleWeight',
    quorum: '0',
    threshold: [50, 100],
  },
};

const fetchedPolicy = {
  roles: [{ name: 'guardians', kind: { Group: ['a.testnet'] } }],
  default_vote_policy: {
    weight_kind: 'RoleWeight',
    quorum: '0',
    threshold: [50, 100],
  },
};

describe('readProposalFinalizeSnapshotBlock', () => {
  it('uses max log height minus one, including a log pruned to 20', () => {
    const pruned = Array.from({ length: 20 }, (_, index) => ({
      block_height: String(1000 + index * 10),
    }));
    expect(
      readProposalFinalizeSnapshotBlock({ last_actions_log: pruned })
    ).toBe(1189);
    expect(
      readProposalFinalizeSnapshotBlock({
        last_actions_log: [
          { block_height: '100' },
          { block_height: 250 },
          { block_height: '400' },
        ],
      })
    ).toBe(399);
  });

  it('returns null when there is no log or the block is not positive', () => {
    expect(readProposalFinalizeSnapshotBlock({})).toBeNull();
    expect(
      readProposalFinalizeSnapshotBlock({ last_actions_log: [] })
    ).toBeNull();
    expect(
      readProposalFinalizeSnapshotBlock({
        last_actions_log: [{ block_height: 1 }],
      })
    ).toBeNull();
    expect(
      readProposalFinalizeSnapshotBlock({
        last_actions_log: [{ block_height: '0' }],
      })
    ).toBeNull();
  });
});

describe('mergeProposalLastActionsLog', () => {
  it('keeps the stored log when live get_proposal returns null or empty', () => {
    const previous = [
      { block_height: '100' },
      { block_height: '250' },
    ];
    expect(mergeProposalLastActionsLog(null, previous)).toEqual(previous);
    expect(mergeProposalLastActionsLog([], previous)).toEqual(previous);
    expect(mergeProposalLastActionsLog(undefined, previous)).toEqual(previous);
  });

  it('prefers the log with the newer finalize action', () => {
    expect(
      mergeProposalLastActionsLog(
        [{ block_height: '400' }],
        [
          { block_height: '100' },
          { block_height: '250' },
        ]
      )
    ).toEqual([{ block_height: '400' }]);
    expect(
      mergeProposalLastActionsLog(
        [{ block_height: '200' }],
        [{ block_height: '500' }]
      )
    ).toEqual([{ block_height: '500' }]);
  });

  it('still yields a finalize block after a pruned live log merge', () => {
    const merged = mergeProposalLastActionsLog(null, [
      { block_height: '12345' },
    ]);
    expect(readProposalFinalizeSnapshotBlock({ last_actions_log: merged })).toBe(
      12344
    );
  });
});

describe('resolveProposalPolicySnapshot', () => {
  it('reads a policy-change proposal at N-1 and ignores Removed', () => {
    const policyByBlock = new Map([[249, fetchedPolicy]]);
    expect(
      resolveProposalPolicySnapshot(
        {
          status: 'Approved',
          last_actions_log: [{ block_height: '100' }, { block_height: '250' }],
        },
        policyByBlock
      )
    ).toEqual(fetchedPolicy);
    expect(
      resolveProposalPolicySnapshot(
        {
          status: 'Removed',
          last_actions_log: [{ block_height: '250' }],
        },
        policyByBlock
      )
    ).toBeNull();
    expect(
      resolveProposalPolicySnapshot(
        { status: 'Approved', last_actions_log: [] },
        policyByBlock
      )
    ).toBeNull();
    expect(
      resolveProposalPolicySnapshot(
        { status: 'InProgress', last_actions_log: [{ block_height: '250' }] },
        policyByBlock
      )
    ).toBeNull();
  });
});

describe('resolveProposalPolicySnapshotsForRecords', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    loadPersistedPolicySnapshotDetails.mockResolvedValue(new Map());
    persistProposalPolicySnapshot.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns a finalize snapshot without fetching RPC', async () => {
    loadPersistedPolicySnapshotDetails.mockResolvedValue(
      new Map([
        [
          22,
          { policySnapshot: persistedPolicy, snapshotBlockHeight: 243788554 },
        ],
      ])
    );

    const result = await resolveProposalPolicySnapshotsForRecords(
      daoAccountId,
      [
        {
          id: 22,
          status: 'Approved',
          last_actions_log: [{ block_height: '243788555' }],
        },
      ]
    );

    expect(result.get(22)).toEqual(persistedPolicy);
    expect(persistProposalPolicySnapshot).not.toHaveBeenCalled();
    expect(viewContractAtBlock).not.toHaveBeenCalled();
  });

  it('refetches a legacy row at max-1 and persists that block once', async () => {
    loadPersistedPolicySnapshotDetails.mockResolvedValue(
      new Map([
        [38, { policySnapshot: persistedPolicy, snapshotBlockHeight: null }],
      ])
    );
    vi.mocked(viewContractAtBlock).mockResolvedValue(fetchedPolicy);

    const result = await resolveProposalPolicySnapshotsForRecords(
      daoAccountId,
      [
        {
          id: 38,
          status: 'Approved',
          kind: { ChangePolicy: { policy: {} } },
          last_actions_log: [
            { block_height: '100' },
            { block_height: '12345' },
          ],
        },
      ]
    );

    expect(result.get(38)).toEqual(fetchedPolicy);
    expect(viewContractAtBlock).toHaveBeenCalledWith(
      daoAccountId,
      'get_policy',
      {},
      12344
    );
    expect(persistProposalPolicySnapshot).toHaveBeenCalledWith({
      daoAccountId,
      proposalId: 38,
      submissionBlockHeight: 100,
      snapshotBlockHeight: 12344,
      policySnapshot: fetchedPolicy,
    });
  });

  it('persists a new terminal snapshot at the finalize block', async () => {
    vi.mocked(viewContractAtBlock).mockResolvedValue(fetchedPolicy);

    const result = await resolveProposalPolicySnapshotsForRecords(
      daoAccountId,
      [
        {
          id: 38,
          status: 'Approved',
          last_actions_log: [{ block_height: '12345' }],
        },
      ]
    );

    expect(result.get(38)).toEqual(fetchedPolicy);
    expect(viewContractAtBlock).toHaveBeenCalledWith(
      daoAccountId,
      'get_policy',
      {},
      12344
    );
    expect(persistProposalPolicySnapshot).toHaveBeenCalledWith({
      daoAccountId,
      proposalId: 38,
      submissionBlockHeight: 12345,
      snapshotBlockHeight: 12344,
      policySnapshot: fetchedPolicy,
    });
  });

  it('does not fetch or persist when there is no log or the row is Removed', async () => {
    const removed = await resolveProposalPolicySnapshotsForRecords(
      daoAccountId,
      [
        {
          id: 4,
          status: 'Removed',
          last_actions_log: [{ block_height: '900' }],
        },
      ]
    );
    const missing = await resolveProposalPolicySnapshotsForRecords(
      daoAccountId,
      [{ id: 5, status: 'Expired', last_actions_log: [] }]
    );

    expect(removed.size).toBe(0);
    expect(missing.size).toBe(0);
    expect(viewContractAtBlock).not.toHaveBeenCalled();
    expect(persistProposalPolicySnapshot).not.toHaveBeenCalled();
  });

  it('returns no snapshot when the live policy read is rate limited', async () => {
    vi.mocked(viewContractAtBlock).mockRejectedValue(
      new Error('HTTP 429: rate limited')
    );

    const result = await resolveProposalPolicySnapshotsForRecords(
      daoAccountId,
      [
        {
          id: 7,
          status: 'Rejected',
          last_actions_log: [{ block_height: '80' }],
        },
      ]
    );

    expect(result.size).toBe(0);
    expect(persistProposalPolicySnapshot).not.toHaveBeenCalled();
    expect(viewContractAtBlock).toHaveBeenCalledTimes(1);
  });

  it('does not persist when a non-429 error becomes null', async () => {
    vi.useFakeTimers();
    vi.mocked(viewContractAtBlock).mockRejectedValue(
      new Error('archival down')
    );

    const pending = resolveProposalPolicySnapshotsForRecords(daoAccountId, [
      {
        id: 7,
        status: 'Failed',
        last_actions_log: [{ block_height: '80' }],
      },
    ]);
    await vi.runAllTimersAsync();
    const result = await pending;

    expect(result.size).toBe(0);
    expect(persistProposalPolicySnapshot).not.toHaveBeenCalled();
  });
});

describe('fetchWithRetry', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns null on a live 429 and rethrows it only for the fill path', async () => {
    let liveCalls = 0;
    await expect(
      fetchWithRetry(async () => {
        liveCalls += 1;
        throw new Error('HTTP 429');
      })
    ).resolves.toBeNull();
    expect(liveCalls).toBe(1);

    let strictCalls = 0;
    await expect(
      fetchWithRetry(
        async () => {
          strictCalls += 1;
          throw new Error('HTTP 429');
        },
        4,
        { strict: true }
      )
    ).rejects.toThrow(/429/);
    expect(strictCalls).toBe(1);
  });

  it('returns null for other errors unless the fill path asks it to throw', async () => {
    vi.useFakeTimers();
    let softCalls = 0;
    const soft = fetchWithRetry(async () => {
      softCalls += 1;
      throw new Error('archival down');
    });
    await vi.runAllTimersAsync();
    await expect(soft).resolves.toBeNull();
    expect(softCalls).toBe(4);

    let strictCalls = 0;
    const strict = fetchWithRetry(
      async () => {
        strictCalls += 1;
        throw new Error('archival down');
      },
      4,
      { strict: true }
    );
    const assertion = expect(strict).rejects.toThrow(/archival down/);
    await vi.runAllTimersAsync();
    await assertion;
    expect(strictCalls).toBe(4);
  });
});

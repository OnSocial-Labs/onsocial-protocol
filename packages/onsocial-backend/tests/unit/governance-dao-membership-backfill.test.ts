import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/services/governance-dao-membership-store.js', () => ({
  listDaoAccountsNeedingMembershipSync: vi.fn(async () => []),
  listDaoMembershipSyncAges: vi.fn(async () => new Map()),
}));

vi.mock('../../src/services/governance-dao-membership-sync.js', () => ({
  syncDaoMemberships: vi.fn(async () => undefined),
}));

vi.mock('../../src/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  runDaoMembershipCatalogBackfillPass,
  scheduleMyDaoMembershipRefresh,
  stopDaoMembershipBackfillInBackground,
} from '../../src/services/governance-dao-membership-backfill.js';
import {
  listDaoAccountsNeedingMembershipSync,
  listDaoMembershipSyncAges,
} from '../../src/services/governance-dao-membership-store.js';
import { syncDaoMemberships } from '../../src/services/governance-dao-membership-sync.js';

describe('runDaoMembershipCatalogBackfillPass', () => {
  const originalKey = process.env.FASTNEAR_API_KEY;
  const originalNear = process.env.NEAR_RPC_URL;

  beforeEach(() => {
    vi.mocked(listDaoAccountsNeedingMembershipSync).mockReset();
    vi.mocked(listDaoAccountsNeedingMembershipSync).mockResolvedValue([]);
    vi.mocked(syncDaoMemberships).mockReset();
    vi.mocked(syncDaoMemberships).mockResolvedValue(undefined);
    process.env.FASTNEAR_API_KEY = 'test-key';
    delete process.env.NEAR_RPC_URL;
  });

  afterEach(() => {
    if (originalKey == null) delete process.env.FASTNEAR_API_KEY;
    else process.env.FASTNEAR_API_KEY = originalKey;
    if (originalNear == null) delete process.env.NEAR_RPC_URL;
    else process.env.NEAR_RPC_URL = originalNear;
    stopDaoMembershipBackfillInBackground();
  });

  it('skips when neither NEAR_RPC_URL nor FASTNEAR_API_KEY is set', async () => {
    delete process.env.FASTNEAR_API_KEY;
    delete process.env.NEAR_RPC_URL;
    const result = await runDaoMembershipCatalogBackfillPass({
      sleep: async () => undefined,
    });
    expect(result).toEqual({
      synced: 0,
      skipped: true,
      reason: 'missing_api_key',
    });
    expect(listDaoAccountsNeedingMembershipSync).not.toHaveBeenCalled();
  });

  it('force-syncs never-synced / stale catalog DAOs', async () => {
    vi.mocked(listDaoAccountsNeedingMembershipSync).mockResolvedValue([
      'alpha.sputnikv2.testnet',
      'beta.sputnikv2.testnet',
    ]);
    const result = await runDaoMembershipCatalogBackfillPass({
      pauseMs: 0,
      sleep: async () => undefined,
      now: 1_000_000,
    });
    expect(result).toEqual({ synced: 2, skipped: false });
    expect(listDaoAccountsNeedingMembershipSync).toHaveBeenCalledWith({
      limit: 12,
      staleBefore: new Date(1_000_000 - 24 * 60 * 60 * 1000),
    });
    expect(syncDaoMemberships).toHaveBeenCalledWith(
      'alpha.sputnikv2.testnet',
      { force: true }
    );
    expect(syncDaoMemberships).toHaveBeenCalledWith('beta.sputnikv2.testnet', {
      force: true,
    });
  });

  it('runs when only NEAR_RPC_URL is set', async () => {
    delete process.env.FASTNEAR_API_KEY;
    process.env.NEAR_RPC_URL = 'http://127.0.0.1:3030';
    vi.mocked(listDaoAccountsNeedingMembershipSync).mockResolvedValue([
      'gamma.sputnikv2.testnet',
    ]);
    const result = await runDaoMembershipCatalogBackfillPass({
      pauseMs: 0,
      sleep: async () => undefined,
    });
    expect(result).toEqual({ synced: 1, skipped: false });
  });
});

describe('scheduleMyDaoMembershipRefresh', () => {
  const originalKey = process.env.FASTNEAR_API_KEY;

  beforeEach(() => {
    vi.mocked(listDaoMembershipSyncAges).mockReset();
    vi.mocked(syncDaoMemberships).mockReset();
    vi.mocked(syncDaoMemberships).mockResolvedValue(undefined);
    process.env.FASTNEAR_API_KEY = 'test-key';
  });

  afterEach(() => {
    if (originalKey == null) delete process.env.FASTNEAR_API_KEY;
    else process.env.FASTNEAR_API_KEY = originalKey;
  });

  it('refreshes missing or stale rows only', async () => {
    const now = Date.parse('2026-12-17T16:00:00.000Z');
    vi.mocked(listDaoMembershipSyncAges).mockResolvedValue(
      new Map([
        ['fresh.sputnikv2.testnet', '2026-12-17T15:50:00.000Z'],
        ['stale.sputnikv2.testnet', '2026-12-17T12:00:00.000Z'],
      ])
    );

    scheduleMyDaoMembershipRefresh(
      [
        'fresh.sputnikv2.testnet',
        'stale.sputnikv2.testnet',
        'missing.sputnikv2.testnet',
      ],
      { now, staleMs: 30 * 60 * 1000, limit: 8 }
    );

    await vi.waitFor(() => {
      expect(syncDaoMemberships).toHaveBeenCalled();
    });

    const synced = vi.mocked(syncDaoMemberships).mock.calls.map((c) => c[0]);
    expect(synced).toContain('stale.sputnikv2.testnet');
    expect(synced).toContain('missing.sputnikv2.testnet');
    expect(synced).not.toContain('fresh.sputnikv2.testnet');
  });
});

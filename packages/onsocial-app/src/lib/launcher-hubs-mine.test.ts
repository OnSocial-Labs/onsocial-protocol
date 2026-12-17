import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppView } from '@/features/scarces/apps-data';
import {
  HUB_LAUNCHER_MINE_LIMIT,
  HUB_LAUNCHER_PEEK_FETCH_LIMIT,
  clearOptimisticLauncherHubMineForTests,
  mergeLauncherHubMine,
  readMergedLauncherHubMine,
  readOptimisticLauncherHubMineForTests,
  removeLauncherHubMine,
  upsertLauncherHubMine,
} from '@/lib/launcher-hubs-mine';
import {
  clearLauncherLatestSession,
  readLauncherLatestSession,
  writeLauncherLatestSession,
} from '@/lib/launcher-latest-session';
import {
  clearLauncherMineSession,
  readLauncherMineSession,
} from '@/lib/launcher-mine-session';

const hub = (appId: string, title: string): AppView => ({
  appId,
  ownerId: 'alice.near',
  title,
  mediaUrl: null,
  bannerUrl: null,
  categories: ['music'],
  category: 'music',
  primarySaleBps: 250,
  commissionPct: '2.5',
  creatorAccess: 'open',
  moderators: [],
  approvedCreators: [],
  metadataRaw: null,
});

afterEach(() => {
  clearOptimisticLauncherHubMineForTests();
  clearLauncherMineSession();
  clearLauncherLatestSession();
});

describe('launcher hubs mine', () => {
  it('shares mine and peek caps used by Hubs Home', () => {
    expect(HUB_LAUNCHER_MINE_LIMIT).toBe(24);
    expect(HUB_LAUNCHER_PEEK_FETCH_LIMIT).toBe(24);
    const libDir = dirname(fileURLToPath(import.meta.url));
    const latestSrc = readFileSync(
      join(libDir, '../features/scarces/hubs-latest-drops-panel.tsx'),
      'utf8'
    );
    const indexSrc = readFileSync(
      join(libDir, '../features/scarces/hubs-index-panel.tsx'),
      'utf8'
    );
    const pageSrc = readFileSync(
      join(libDir, '../app/(app)/apps/page.tsx'),
      'utf8'
    );
    const createSrc = readFileSync(
      join(libDir, '../features/scarces/create-app-panel.tsx'),
      'utf8'
    );
    expect(latestSrc).toContain('HUB_LAUNCHER_MINE_LIMIT');
    expect(latestSrc).toContain('HUB_LAUNCHER_PEEK_FETCH_LIMIT');
    expect(latestSrc).toContain('CoverPeekDropRow');
    expect(latestSrc).toContain('CoverPeekListSkeleton');
    expect(latestSrc).not.toContain('LauncherSocialPeekRow');
    expect(indexSrc).toContain('launcherHomeShowLatestSection');
    expect(indexSrc).toContain('useListScrollRestore');
    expect(pageSrc).toContain('walletAccountHintFromCookie');
    expect(createSrc).toContain('upsertLauncherHubMine');
  });

  it('upserts a hub onto the mine rail ahead of indexer lag', () => {
    upsertLauncherHubMine({
      accountId: 'alice.near',
      hub: hub('neon', 'Neon'),
    });
    expect(readLauncherMineSession('hubs', 'alice.near')).toEqual([
      hub('neon', 'Neon'),
    ]);
    expect(readOptimisticLauncherHubMineForTests('alice.near')).toEqual([
      hub('neon', 'Neon'),
    ]);
  });

  it('keeps create hints until publishable apps returns them', () => {
    upsertLauncherHubMine({
      accountId: 'alice.near',
      hub: hub('neon', 'Neon'),
    });
    expect(
      readMergedLauncherHubMine('alice.near')?.map((row) => row.appId)
    ).toEqual(['neon']);

    const merged = mergeLauncherHubMine([hub('other', 'Other')], 'alice.near');
    expect(merged.map((row) => row.appId)).toEqual(['neon', 'other']);
    expect(readOptimisticLauncherHubMineForTests('alice.near')).toEqual([
      hub('neon', 'Neon'),
    ]);

    const caughtUp = mergeLauncherHubMine(
      [hub('other', 'Other'), hub('neon', 'Neon')],
      'alice.near'
    );
    expect(caughtUp.map((row) => row.appId)).toEqual(['other', 'neon']);
    expect(readOptimisticLauncherHubMineForTests('alice.near')).toEqual([]);
  });

  it('removes a hub from mine and latest peeks', () => {
    upsertLauncherHubMine({
      accountId: 'alice.near',
      hub: hub('neon', 'Neon'),
    });
    writeLauncherLatestSession({
      kind: 'hubs',
      accountId: 'alice.near',
      items: [
        { appId: 'neon', key: 'a' },
        { appId: 'other', key: 'b' },
      ],
    });

    removeLauncherHubMine({ accountId: 'alice.near', appId: 'neon' });

    expect(readLauncherMineSession('hubs', 'alice.near')).toEqual([]);
    expect(readOptimisticLauncherHubMineForTests('alice.near')).toEqual([]);
    expect(readLauncherLatestSession('hubs', 'alice.near')).toEqual([
      { appId: 'other', key: 'b' },
    ]);
  });
});

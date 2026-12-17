import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { GuildSummaryCardModel } from '@/features/guilds/guild-summary-card';
import {
  GUILD_LAUNCHER_MINE_LIMIT,
  GUILD_LAUNCHER_PEEK_FETCH_LIMIT,
  clearOptimisticLauncherGuildMineForTests,
  mergeLauncherGuildMine,
  readMergedLauncherGuildMine,
  readOptimisticLauncherGuildMineForTests,
  removeLauncherGuildMine,
  upsertLauncherGuildMine,
} from '@/lib/launcher-guilds-mine';
import {
  clearLauncherLatestSession,
  readLauncherLatestSession,
  writeLauncherLatestSession,
} from '@/lib/launcher-latest-session';
import {
  clearLauncherMineSession,
  readLauncherMineSession,
} from '@/lib/launcher-mine-session';

const card = (groupId: string, name: string): GuildSummaryCardModel => ({
  groupId,
  name,
  description: null,
  bannerUrl: null,
  badgeUrl: null,
  accessGated: false,
  memberDriven: false,
  memberCount: 1,
  topics: [],
  role: 'Member',
});

afterEach(() => {
  clearOptimisticLauncherGuildMineForTests();
  clearLauncherMineSession();
  clearLauncherLatestSession();
});

describe('launcher guilds mine', () => {
  it('shares one mine/feed group cap and a peek fetch cap', () => {
    expect(GUILD_LAUNCHER_MINE_LIMIT).toBe(50);
    expect(GUILD_LAUNCHER_PEEK_FETCH_LIMIT).toBe(24);
    const latestSrc = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../features/guilds/guilds-latest-posts-panel.tsx'
      ),
      'utf8'
    );
    const indexSrc = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../features/guilds/live-guilds-index-panel.tsx'
      ),
      'utf8'
    );
    expect(latestSrc).toContain('GUILD_LAUNCHER_MINE_LIMIT');
    expect(latestSrc).toContain('GUILD_LAUNCHER_PEEK_FETCH_LIMIT');
    expect(latestSrc).toContain('resolveLauncherPostPeekOpen');
    expect(latestSrc).toContain('overlayRoot={open.overlayRoot}');
    expect(latestSrc).toContain('seedReplies={open.seedReplies}');
    expect(latestSrc).not.toContain('GUILD_FEED_LIMIT');
    expect(indexSrc).toContain('GUILD_LAUNCHER_MINE_LIMIT');
    expect(indexSrc).toContain('launcherHomeShowLatestSection');
    expect(indexSrc).toContain('useListScrollRestore');
    expect(indexSrc).toContain('initialAccountId');
    expect(indexSrc).toContain('writeGuildShellCache');
    expect(indexSrc).toContain('launcherMineEmptyLoggedOut');
    const pageSrc = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../app/(app)/groups/page.tsx'
      ),
      'utf8'
    );
    expect(pageSrc).toContain('walletAccountHintFromCookie');
    expect(pageSrc).toContain('LiveGuildsIndexPanel');
    expect(pageSrc).not.toContain('guilds-panels');
  });

  it('upserts a guild onto the mine rail ahead of indexer lag', () => {
    upsertLauncherGuildMine({
      accountId: 'alice.near',
      card: card('builders', 'Builders'),
    });

    expect(readLauncherMineSession('guilds', 'alice.near')).toEqual([
      card('builders', 'Builders'),
    ]);
    expect(readOptimisticLauncherGuildMineForTests('alice.near')).toEqual([
      card('builders', 'Builders'),
    ]);
  });

  it('keeps create/join hints until membershipsBy returns them', () => {
    upsertLauncherGuildMine({
      accountId: 'alice.near',
      card: card('builders', 'Builders'),
    });

    expect(
      readMergedLauncherGuildMine('alice.near')?.map((row) => row.groupId)
    ).toEqual(['builders']);
    expect(readOptimisticLauncherGuildMineForTests('alice.near')).toEqual([
      card('builders', 'Builders'),
    ]);

    const merged = mergeLauncherGuildMine(
      [card('other', 'Other')],
      'alice.near'
    );
    expect(merged.map((row) => row.groupId)).toEqual(['builders', 'other']);
    expect(readOptimisticLauncherGuildMineForTests('alice.near')).toEqual([
      card('builders', 'Builders'),
    ]);

    const caughtUp = mergeLauncherGuildMine(
      [card('other', 'Other'), card('builders', 'Builders')],
      'alice.near'
    );
    expect(caughtUp.map((row) => row.groupId)).toEqual([
      'other',
      'builders',
    ]);
    expect(readOptimisticLauncherGuildMineForTests('alice.near')).toEqual([]);
  });

  it('wires join/leave into the membership action hook', () => {
    const libDir = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(
      join(libDir, '../features/guilds/use-guild-membership-action.ts'),
      'utf8'
    );
    expect(source).toContain('upsertLauncherGuildMine');
    expect(source).toContain('removeLauncherGuildMine');
    expect(source).toContain("outcome === 'joined'");
    expect(source).toContain("outcome === 'left'");
  });

  it('removes a left guild from mine and latest peeks', () => {
    upsertLauncherGuildMine({
      accountId: 'alice.near',
      card: card('builders', 'Builders'),
    });
    writeLauncherLatestSession({
      kind: 'guilds',
      accountId: 'alice.near',
      items: [
        { groupId: 'builders', key: 'a' },
        { groupId: 'other', key: 'b' },
      ],
    });

    removeLauncherGuildMine({ accountId: 'alice.near', groupId: 'builders' });

    expect(readLauncherMineSession('guilds', 'alice.near')).toEqual([]);
    expect(readOptimisticLauncherGuildMineForTests('alice.near')).toEqual([]);
    expect(readLauncherLatestSession('guilds', 'alice.near')).toEqual([
      { groupId: 'other', key: 'b' },
    ]);
  });
});

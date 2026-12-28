import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  LAUNCHER_MINE_SESSION_TTL_MS,
  clearLauncherMineSession,
  launcherHomeShowLatestSection,
  peekLauncherMineSession,
  readLauncherMineSession,
  writeLauncherMineSession,
} from './launcher-mine-session';

afterEach(() => {
  clearLauncherMineSession();
});

describe('launcher mine session snapshot', () => {
  it('round-trips guilds, hubs, and daos separately in memory', () => {
    writeLauncherMineSession({
      kind: 'guilds',
      accountId: 'alice.near',
      items: [{ groupId: 'os' }],
    });
    writeLauncherMineSession({
      kind: 'hubs',
      accountId: 'alice.near',
      items: [{ appId: 'shop' }],
    });
    writeLauncherMineSession({
      kind: 'daos',
      accountId: 'alice.near',
      items: [{ daoAccountId: 'os-gov.near' }],
    });

    expect(readLauncherMineSession('guilds', 'alice.near')).toEqual([
      { groupId: 'os' },
    ]);
    expect(readLauncherMineSession('hubs', 'ALICE.near')).toEqual([
      { appId: 'shop' },
    ]);
    expect(readLauncherMineSession('daos', 'alice.near')).toEqual([
      { daoAccountId: 'os-gov.near' },
    ]);
    expect(readLauncherMineSession('guilds', 'bob.near')).toBeNull();
    expect(peekLauncherMineSession('guilds')?.items).not.toBe(
      peekLauncherMineSession('guilds')?.items
    );
  });

  it('stores an empty mine rail so a known empty does not skeleton', () => {
    writeLauncherMineSession({
      kind: 'guilds',
      accountId: 'alice.near',
      items: [],
    });
    expect(readLauncherMineSession('guilds', 'alice.near')).toEqual([]);
  });

  it('does not store an unfetched rail', () => {
    writeLauncherMineSession({
      kind: 'hubs',
      accountId: 'alice.near',
      items: null,
    });
    expect(peekLauncherMineSession('hubs')).toBeNull();
  });

  it('gates Latest by painted mine (empty, cold, warm)', () => {
    expect(
      launcherHomeShowLatestSection({
        accountId: 'alice.near',
        mineReady: false,
        hasMineItems: false,
        paintedMine: [],
      })
    ).toBe(false);
    expect(
      launcherHomeShowLatestSection({
        accountId: 'alice.near',
        mineReady: false,
        hasMineItems: false,
        paintedMine: null,
      })
    ).toBe(false);
    expect(
      launcherHomeShowLatestSection({
        accountId: 'alice.near',
        mineReady: true,
        hasMineItems: false,
        paintedMine: null,
      })
    ).toBe(false);
    expect(
      launcherHomeShowLatestSection({
        accountId: 'alice.near',
        mineReady: true,
        hasMineItems: true,
        paintedMine: null,
      })
    ).toBe(true);
    expect(
      launcherHomeShowLatestSection({
        accountId: 'alice.near',
        mineReady: false,
        hasMineItems: false,
        paintedMine: [{ groupId: 'os' }],
      })
    ).toBe(true);
    expect(
      launcherHomeShowLatestSection({
        accountId: 'alice.near',
        mineReady: true,
        hasMineItems: true,
        paintedMine: [{ groupId: 'os' }],
      })
    ).toBe(true);
    expect(
      launcherHomeShowLatestSection({
        accountId: null,
        mineReady: false,
        hasMineItems: false,
        paintedMine: [],
      })
    ).toBe(false);
  });

  it('expires after the session TTL', () => {
    writeLauncherMineSession({
      kind: 'guilds',
      accountId: 'alice.near',
      items: [{ groupId: 'os' }],
      now: 1_000,
    });
    expect(
      peekLauncherMineSession(
        'guilds',
        1_000 + LAUNCHER_MINE_SESSION_TTL_MS + 1
      )
    ).toBeNull();
  });
});

describe('launcher mine session wiring', () => {
  it('restores Guilds, Hubs, and DAOs mine rails on remount without storage', () => {
    const libDir = dirname(fileURLToPath(import.meta.url));
    const guildsSrc = readFileSync(
      join(libDir, '../features/guilds/live-guilds-index-panel.tsx'),
      'utf8'
    );
    const hubsSrc = readFileSync(
      join(libDir, '../features/scarces/hubs-index-panel.tsx'),
      'utf8'
    );
    const daosSrc = readFileSync(
      join(libDir, '../features/protocol/daos-index-panel.tsx'),
      'utf8'
    );
    expect(guildsSrc).toContain('readMergedLauncherGuildMine');
    expect(guildsSrc).toContain('mergeLauncherGuildMine');
    expect(guildsSrc).toContain('writeLauncherMineSession');
    expect(guildsSrc).not.toContain('sessionStorage.setItem');
    expect(hubsSrc).toContain('readMergedLauncherHubMine');
    expect(hubsSrc).toContain('mergeLauncherHubMine');
    expect(hubsSrc).toContain('writeLauncherMineSession');
    expect(hubsSrc).toContain('useListScrollRestore');
    expect(hubsSrc).toContain('initialAccountId');
    expect(hubsSrc).not.toContain('sessionStorage.setItem');
    expect(daosSrc).toContain('seedMyDaos');
    expect(daosSrc).toContain('writeLauncherMineSession');
    expect(daosSrc).toContain('useListScrollRestore');
    expect(daosSrc).toContain('initialAccountId');
    expect(guildsSrc).toContain('launcherHomeShowLatestSection');
    expect(guildsSrc).toContain('walletSettling');
    expect(guildsSrc).toContain('if (listedFor !== accountId)');
    expect(hubsSrc).toContain('launcherHomeShowLatestSection');
    expect(daosSrc).toContain('launcherHomeShowLatestSection');
    expect(daosSrc).toContain('Couldn’t refresh your DAOs.');
    expect(daosSrc).not.toContain('sessionStorage.setItem');
    const daosPageSrc = readFileSync(
      join(libDir, '../app/(app)/daos/page.tsx'),
      'utf8'
    );
    expect(daosPageSrc).toContain('walletAccountHintFromCookie');
  });
});

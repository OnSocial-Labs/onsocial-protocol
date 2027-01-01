import { describe, expect, it } from 'vitest';
import {
  APP_APPS_PATH,
  APP_DAOS_PATH,
  APP_DROPS_PATH,
  APP_GROUPS_PATH,
  APP_HOME_PATH,
  APP_MARKET_PATH,
} from '@/lib/app-routes';
import {
  OS_LEAVE_HOME_INDEX_IDS,
  OS_LEAVE_MAP,
  osLeaveRowsByVerdict,
} from '@/lib/os-leave-map';
import { OS_INDEX_LEAVE_HREF } from '@/lib/os-leave';

function row(id: (typeof OS_LEAVE_MAP)[number]['id']) {
  const found = OS_LEAVE_MAP.find((entry) => entry.id === id);
  if (!found) throw new Error(`missing leave-map row ${id}`);
  return found;
}

describe('os leave map', () => {
  it('keeps Home as the daily root with no dock Back', () => {
    expect(row('home')).toMatchObject({
      dockBack: false,
      parent: null,
      verdict: 'matches',
    });
    expect(OS_INDEX_LEAVE_HREF).toBe(APP_HOME_PATH);
    expect(OS_INDEX_LEAVE_HREF).not.toBe('/');
  });

  it('sends matching indexes to Home, including Drops', () => {
    expect(OS_LEAVE_HOME_INDEX_IDS).toContain('drops-index');
    for (const id of OS_LEAVE_HOME_INDEX_IDS) {
      expect(row(id)).toMatchObject({
        dockBack: true,
        parent: OS_INDEX_LEAVE_HREF,
        verdict: 'matches',
      });
    }
  });

  it('has no open leave decisions', () => {
    expect(osLeaveRowsByVerdict('needs-decision')).toEqual([]);
  });

  it('sends create places to their index', () => {
    expect(row('guild-create').parent).toBe(APP_GROUPS_PATH);
    expect(row('hub-create').parent).toBe(APP_APPS_PATH);
    expect(row('dao-create').parent).toBe(APP_DAOS_PATH);
    expect(row('drop-create').parent).toBe(APP_DROPS_PATH);
  });

  it('keeps dock Back off create pages that leave from the header', () => {
    for (const id of [
      'guild-create',
      'hub-create',
      'dao-create',
      'drop-create',
    ] as const) {
      expect(row(id).dockBack).toBe(false);
    }
  });

  it('sends visitor drops to Drops', () => {
    expect(row('drop')).toMatchObject({
      parent: APP_DROPS_PATH,
      verdict: 'matches',
    });
    expect(row('drop-loading')).toMatchObject({
      parent: APP_DROPS_PATH,
      verdict: 'matches',
    });
  });

  it('keeps series leave on Market for visitors, same as the loading shell', () => {
    expect(row('series')).toMatchObject({
      dockBack: true,
      parent: APP_MARKET_PATH,
      verdict: 'matches',
    });
    expect(row('series-loading')).toMatchObject({
      dockBack: true,
      parent: APP_MARKET_PATH,
      verdict: 'matches',
    });
  });

  it('leaves a portfolio vault to the in-tab previous screen, else the drawer', () => {
    expect(row('collectibles-vault')).toMatchObject({
      dockBack: true,
      parent: '/@[accountId]?tab=collection',
      verdict: 'matches',
      note: expect.stringMatching(/previous screen in this tab/),
    });
  });

  it('leaves the portfolio face to the in-tab previous screen, else Home', () => {
    expect(row('portfolio-face')).toMatchObject({
      dockBack: true,
      parent: APP_HOME_PATH,
      verdict: 'matches',
      note: expect.stringMatching(/previous screen via router\.back/),
    });
  });

  it('returns an in-app hub open to the screen that opened it', () => {
    expect(row('hub')).toMatchObject({
      dockBack: true,
      parent: APP_APPS_PATH,
      verdict: 'matches',
      note: expect.stringMatching(/screen that opened the hub/),
    });
  });

  it('leaves a cold post permalink to Home from the header', () => {
    expect(row('personal-post')).toMatchObject({
      dockBack: false,
      parent: APP_HOME_PATH,
      verdict: 'matches',
      note: expect.stringMatching(/Header leave/),
    });
  });

  it('has no leftover leave mismatches', () => {
    expect(osLeaveRowsByVerdict('mismatch')).toEqual([]);
    expect(row('collectibles-play-loading').verdict).toBe('matches');
  });
});

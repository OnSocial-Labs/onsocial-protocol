import { describe, expect, it } from 'vitest';
import { APP_HOME_PATH } from '@/lib/app-routes';
import {
  isRootOsTrailHref,
  normalizeOsTrailHref,
  OS_IN_APP_TRAIL_MAX,
  previousOsInAppHref,
  reduceOsInAppTrail,
  restoreOsInAppTrail,
} from '@/lib/os-in-app-trail';

describe('normalizeOsTrailHref', () => {
  it('keeps app paths and query, drops gate, hash, and /api', () => {
    expect(normalizeOsTrailHref('/discover?tab=profiles')).toBe(
      '/discover?tab=profiles'
    );
    expect(normalizeOsTrailHref('/home#x')).toBe('/home');
    expect(normalizeOsTrailHref('/')).toBeNull();
    expect(normalizeOsTrailHref('https://onsocial.id/home')).toBeNull();
    expect(normalizeOsTrailHref('/api/graph')).toBeNull();
  });

  it('recognizes plain /home as the root reset href', () => {
    expect(isRootOsTrailHref(APP_HOME_PATH)).toBe(true);
    expect(isRootOsTrailHref('/home?focus=post')).toBe(false);
    expect(isRootOsTrailHref('/discover')).toBe(false);
  });
});

describe('os in-app trail', () => {
  it('keeps the list under a player after the player closes', () => {
    let trail = reduceOsInAppTrail([], '/@ada.near?tab=collection', 'push');
    trail = reduceOsInAppTrail(trail, '/@ada.near/collectibles', 'push');
    trail = reduceOsInAppTrail(
      trail,
      '/collectibles/play?play=night-drive',
      'push'
    );
    expect(previousOsInAppHref(trail)).toBe('/@ada.near/collectibles');
    trail = reduceOsInAppTrail(trail, '/@ada.near/collectibles', 'pop');
    expect(trail).toEqual([
      '/@ada.near?tab=collection',
      '/@ada.near/collectibles',
    ]);
    expect(previousOsInAppHref(trail)).toBe('/@ada.near?tab=collection');
  });

  it('remembers another face when the vault is not that face', () => {
    let trail = reduceOsInAppTrail([], '/@them.near?tab=collection', 'push');
    trail = reduceOsInAppTrail(trail, '/@you.near/collectibles', 'push');
    expect(previousOsInAppHref(trail)).toBe('/@them.near?tab=collection');
  });

  it('keeps Discover under a hub after the provider remounts', () => {
    expect(
      restoreOsInAppTrail(
        ['/discover', '/apps/night-market'],
        '/apps/night-market'
      )
    ).toEqual(['/discover', '/apps/night-market']);
    expect(restoreOsInAppTrail(['/discover'], '/apps/night-market')).toEqual([
      '/discover',
      '/apps/night-market',
    ]);
  });

  it('pops step-by-step across Home → Discover → Profile A → Profile B → Guilds', () => {
    let trail = reduceOsInAppTrail([], '/home', 'push');
    trail = reduceOsInAppTrail(trail, '/discover', 'push');
    trail = reduceOsInAppTrail(trail, '/@alice.near', 'push');
    trail = reduceOsInAppTrail(trail, '/@bob.near', 'push');
    trail = reduceOsInAppTrail(trail, '/groups', 'push');
    expect(previousOsInAppHref(trail)).toBe('/@bob.near');

    trail = reduceOsInAppTrail(trail, '/@bob.near', 'pop');
    expect(previousOsInAppHref(trail)).toBe('/@alice.near');

    trail = reduceOsInAppTrail(trail, '/@alice.near', 'pop');
    expect(previousOsInAppHref(trail)).toBe('/discover');

    trail = reduceOsInAppTrail(trail, '/discover', 'pop');
    expect(previousOsInAppHref(trail)).toBe('/home');

    trail = reduceOsInAppTrail(trail, '/home', 'pop');
    expect(trail).toEqual(['/home']);
    expect(previousOsInAppHref(trail)).toBeNull();
  });

  it('replaces the top entry on replaceState without growing a cold trail', () => {
    let trail = reduceOsInAppTrail([], '/leaderboard', 'push');
    trail = reduceOsInAppTrail(
      trail,
      '/leaderboard?track=influence',
      'replace'
    );
    trail = reduceOsInAppTrail(trail, '/leaderboard?track=earners', 'replace');
    trail = reduceOsInAppTrail(trail, '/leaderboard', 'replace');
    expect(trail).toEqual(['/leaderboard']);
    expect(previousOsInAppHref(trail)).toBeNull();
  });

  it('preserves the opener under a screen whose tabs use replaceState', () => {
    let trail = reduceOsInAppTrail([], '/messages', 'push');
    trail = reduceOsInAppTrail(trail, '/leaderboard', 'push');
    trail = reduceOsInAppTrail(
      trail,
      '/leaderboard?track=influence',
      'replace'
    );
    expect(trail).toEqual(['/messages', '/leaderboard?track=influence']);
    expect(previousOsInAppHref(trail)).toBe('/messages');
  });

  it('resets the trail to [/home] when landing on plain Home', () => {
    let trail = reduceOsInAppTrail([], '/discover', 'push');
    trail = reduceOsInAppTrail(trail, '/groups', 'push');
    trail = reduceOsInAppTrail(trail, '/home', 'push');
    expect(trail).toEqual(['/home']);
    expect(restoreOsInAppTrail(['/discover', '/groups'], '/home')).toEqual([
      '/home',
    ]);
  });

  it('caps trail length at OS_IN_APP_TRAIL_MAX', () => {
    let trail: string[] = [];
    for (let i = 0; i < OS_IN_APP_TRAIL_MAX + 15; i += 1) {
      trail = reduceOsInAppTrail(trail, `/@user-${i}.near`, 'push');
    }
    expect(trail.length).toBe(OS_IN_APP_TRAIL_MAX);
    expect(trail[trail.length - 1]).toBe(
      `/@user-${OS_IN_APP_TRAIL_MAX + 14}.near`
    );
  });
});

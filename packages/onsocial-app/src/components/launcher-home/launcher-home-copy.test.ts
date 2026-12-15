import { describe, expect, it } from 'vitest';
import {
  LAUNCHER_PEEK_DISPLAY_LIMIT,
  launcherMineEmptyLoggedOut,
  launcherMineEmptyNone,
  launcherPeekHasOverflow,
  launcherPeekSeeAllLabel,
} from '@/components/launcher-home/launcher-home-copy';

describe('launcher-home-copy', () => {
  it('caps visible peeks at eight', () => {
    expect(LAUNCHER_PEEK_DISPLAY_LIMIT).toBe(8);
  });

  it('keeps mine empties short', () => {
    expect(launcherMineEmptyLoggedOut('guild')).toBe(
      'Connect to see your guilds.'
    );
    expect(launcherMineEmptyNone('guild')).toBe(
      'No guilds yet. Search or start one.'
    );
    expect(launcherMineEmptyNone('hub')).toContain('hubs');
    expect(launcherMineEmptyLoggedOut('dao')).toContain('DAOs');
  });

  it('gates see-all without promising a count', () => {
    expect(launcherPeekHasOverflow(8)).toBe(false);
    expect(launcherPeekHasOverflow(9)).toBe(true);
    expect(launcherPeekSeeAllLabel('home')).toBe('See all in Home');
    expect(launcherPeekSeeAllLabel('discover')).toBe('See all');
  });
});

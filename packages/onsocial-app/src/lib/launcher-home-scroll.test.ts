import { afterEach, describe, expect, it } from 'vitest';
import {
  clearLauncherHomeScrollForTests,
  readLauncherHomeScroll,
  writeLauncherHomeScroll,
} from '@/lib/launcher-home-scroll';

afterEach(() => {
  clearLauncherHomeScrollForTests();
});

describe('launcher home scroll', () => {
  it('remembers positive scroll lines per launcher Home', () => {
    writeLauncherHomeScroll('guilds', 420);
    writeLauncherHomeScroll('hubs', 12);
    expect(readLauncherHomeScroll('guilds')).toBe(420);
    expect(readLauncherHomeScroll('hubs')).toBe(12);
    expect(readLauncherHomeScroll('daos')).toBe(0);
  });

  it('ignores invalid tops', () => {
    writeLauncherHomeScroll('guilds', 80);
    writeLauncherHomeScroll('guilds', -1);
    expect(readLauncherHomeScroll('guilds')).toBe(80);
  });
});

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  homeFeedLensEmptyAction,
  homeFeedLensEmptySecondary,
} from '@/features/home/home-feed-lens';
import { APP_DISCOVER_PATH } from '@/lib/app-routes';

describe('home feed lens empty recovery', () => {
  it('explains pulse and circle and routes to Discover', () => {
    expect(homeFeedLensEmptySecondary('pulse')).toBe(
      'Pulse is from everyone you stand with—their posts and threads they join.'
    );
    expect(homeFeedLensEmptySecondary('circle')).toMatch(/everyone you stand with/i);
    expect(homeFeedLensEmptyAction('pulse')).toEqual({
      label: 'Discover',
      href: APP_DISCOVER_PATH,
    });
    expect(homeFeedLensEmptyAction('global')).toBeNull();
  });
});

describe('home feed empty wiring', () => {
  it('uses standing-panel empty without the dashed home-feed-state box', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const home = readFileSync(join(dir, 'home-feed.tsx'), 'utf8');
    const empty = readFileSync(join(dir, 'home-feed-empty.tsx'), 'utf8');
    expect(home).toContain('HomeFeedEmpty');
    expect(home).not.toContain('home-feed-state');
    expect(empty).toContain('standing-panel-empty-block');
    expect(empty).toContain('OsEmptyAction');
  });
});
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { PostScarceEmbed } from '@onsocial/sdk';
import { scarceCommerceLinks } from '@/features/scarces/post-scarce-cta';

const here = dirname(fileURLToPath(import.meta.url));

function lazy(partial: Partial<PostScarceEmbed> = {}): PostScarceEmbed {
  return {
    status: 'lazy_listing',
    listingId: 'll:1',
    remaining: 4,
    copies: 5,
    priceNear: '0.1',
    events: [],
    ...partial,
  };
}

describe('scarceCommerceLinks', () => {
  it('offers Market for a lazy listing by author', () => {
    expect(
      scarceCommerceLinks(lazy(), 'test03.onsocial.testnet').map(
        (link) => link.label
      )
    ).toEqual(['Market']);
    expect(
      scarceCommerceLinks(lazy(), 'test03.onsocial.testnet')[0]?.href
    ).toBe('/market?creator=test03.onsocial.testnet');
  });

  it('hides Market when that creator shop is already open', () => {
    expect(
      scarceCommerceLinks(
        lazy(),
        'test03.onsocial.testnet',
        '/market?creator=test03.onsocial.testnet'
      )
    ).toEqual([]);
  });

  it('keeps Market when Market is open without that creator filter', () => {
    expect(
      scarceCommerceLinks(lazy(), 'test03.onsocial.testnet', '/market').map(
        (link) => link.label
      )
    ).toEqual(['Market']);
  });
});

describe('post place Market leave', () => {
  it('lands shell Market on the destination before dropping the sheet', () => {
    const layer = readFileSync(
      join(here, '../home/post-thread-layer.tsx'),
      'utf8'
    );
    expect(layer).toContain('isPlaceShellLeavePath');
    expect(layer).toContain('const dismissShellOntoHref = useCallback');
    expect(layer).toContain('const finishShellLand = useCallback');
    expect(layer).toContain('pendingShellLandRef');
    expect(layer).toContain('router.replace(href)');
    expect(layer).toContain('SHELL_LAND_COVER_MS');
    expect(layer).toContain(
      'if (!isPortfolioFaceHref(href) && !isPlaceShellLeavePath(path)) return'
    );
    const shellHelperAt = layer.indexOf(
      'const dismissShellOntoHref = useCallback'
    );
    const shellHelper = layer.slice(shellHelperAt, shellHelperAt + 1200);
    expect(shellHelper).not.toContain('schedulePlaceHistoryGo');
    expect(shellHelper).toContain('pendingShellLandRef.current = href');
    expect(shellHelper).not.toContain('setStack([])');
    expect(layer).toMatch(
      /finishShellLand[\s\S]*?pendingHopRestoreRef\.current = true/
    );
    expect(layer).toContain('dismissShellOntoHref(href)');
  });

  it('routes feed Read shell leave through the same land-first helper', () => {
    const layer = readFileSync(
      join(here, '../home/post-thread-layer.tsx'),
      'utf8'
    );
    const leaveAt = layer.indexOf('const leaveFeedRead = useCallback');
    expect(leaveAt).toBeGreaterThan(-1);
    const leave = layer.slice(leaveAt, leaveAt + 1600);
    expect(leave).toContain('if (isPlaceShellLeavePath(path))');
    expect(leave).toContain('dismissShellOntoHref(href)');
  });
});

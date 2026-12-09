import { describe, expect, it } from 'vitest';
import type { PostScarceEmbed } from '@onsocial/sdk';
import { scarceCommerceLinks } from '@/features/scarces/post-scarce-cta';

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

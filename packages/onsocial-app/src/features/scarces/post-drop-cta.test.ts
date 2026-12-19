import { describe, expect, it } from 'vitest';
import type { PostScarceEmbed } from '@onsocial/sdk';
import {
  isPrimaryMintStatus,
  postDropIsPlayable,
  postDropIsReadable,
  resolvePostDropCta,
} from '@/features/scarces/post-drop-cta';

function drop(partial: Partial<PostScarceEmbed> = {}): PostScarceEmbed {
  return {
    status: 'drop',
    collectionId: 'drop-1',
    remaining: 3,
    copies: 10,
    priceNear: '1',
    events: [],
    ...partial,
  };
}

describe('resolvePostDropCta', () => {
  it('mutes Your Drop for the post author on a primary Drop', () => {
    expect(resolvePostDropCta({ embed: drop(), isPostAuthor: true })).toEqual({
      kind: 'muted',
      mutedLabel: 'Your Drop',
    });
  });

  it('mutes Your edition when the author posted a holder token', () => {
    expect(
      resolvePostDropCta({
        embed: drop({ tokenId: 'drop-1:2', status: 'listed' }),
        isPostAuthor: true,
      })
    ).toEqual({ kind: 'muted', mutedLabel: 'Your edition' });
  });

  it('names the held unit on a pass or coupon drop', () => {
    expect(
      resolvePostDropCta({
        embed: drop({
          tokenId: 'gate:2',
          status: 'listed',
          mediumKind: 'ticket',
        }),
        isPostAuthor: true,
      })
    ).toEqual({ kind: 'muted', mutedLabel: 'Your pass' });
    expect(
      resolvePostDropCta({
        embed: drop({
          tokenId: 'save:3',
          status: 'listed',
          mediumKind: 'coupon',
        }),
        isPostAuthor: true,
      })
    ).toEqual({ kind: 'muted', mutedLabel: 'Your coupon' });
  });

  it('mints for viewers when primary supply remains', () => {
    expect(resolvePostDropCta({ embed: drop(), isPostAuthor: false })).toEqual({
      kind: 'mint',
    });
  });

  it('opens Drop when the ask never arrived', () => {
    expect(
      resolvePostDropCta({
        embed: drop({ priceNear: undefined, usdE6: undefined }),
        isPostAuthor: false,
      })
    ).toEqual({ kind: 'open' });
  });

  it('opens Drop when primary supply is exhausted', () => {
    expect(
      resolvePostDropCta({
        embed: drop({ status: 'sold', remaining: 0 }),
        isPostAuthor: false,
      })
    ).toEqual({ kind: 'open' });
  });

  it('buys when a holder edition is listed', () => {
    expect(
      resolvePostDropCta({
        embed: drop({ tokenId: 'drop-1:2', status: 'listed' }),
        isPostAuthor: false,
      })
    ).toEqual({ kind: 'buy' });
  });

  it('opens Drop for holder posts that are not listed', () => {
    expect(
      resolvePostDropCta({
        embed: drop({ tokenId: 'drop-1:2', status: 'drop', remaining: 5 }),
        isPostAuthor: false,
      })
    ).toEqual({ kind: 'open' });
  });
});

describe('isPrimaryMintStatus', () => {
  it('treats drop and lazy listing as Mint, listed as Buy', () => {
    expect(isPrimaryMintStatus('drop')).toBe(true);
    expect(isPrimaryMintStatus('lazy_listing')).toBe(true);
    expect(isPrimaryMintStatus('listed')).toBe(false);
    expect(isPrimaryMintStatus('auction')).toBe(false);
  });
});

describe('postDropIsReadable', () => {
  it('detects writing media kinds', () => {
    expect(postDropIsReadable(drop({ mediumKind: 'writing' }))).toBe(true);
    expect(postDropIsReadable(drop({ mediumKind: 'book' }))).toBe(true);
    expect(postDropIsReadable(drop({ mediumKind: 'audio' }))).toBe(false);
    expect(postDropIsPlayable(drop({ mediumKind: 'audio' }))).toBe(true);
    expect(postDropIsPlayable(drop({ mediumKind: 'art' }))).toBe(false);
    expect(
      postDropIsPlayable(drop({ mediumKind: 'art' }), { hasPlayable: true })
    ).toBe(true);
    expect(
      postDropIsPlayable(drop({ mediumKind: 'postcard' }), {
        hasPlayable: true,
      })
    ).toBe(true);
    expect(
      postDropIsPlayable(drop({ mediumKind: 'writing' }), { hasPlayable: true })
    ).toBe(false);
    expect(
      postDropIsPlayable(drop({ mediumKind: 'ticket' }), { hasPlayable: false })
    ).toBe(false);
  });
});

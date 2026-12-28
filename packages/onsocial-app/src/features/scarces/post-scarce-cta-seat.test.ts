import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PostScarceEmbed } from '@onsocial/sdk';
import {
  PostScarceCtaPending,
  scarceEmbedAllowsNewDrop,
  scarcePostCtaPhase,
  type ScarcePostCtaPhase,
} from '@/features/scarces/post-scarce-cta';

function noneEmbed(): PostScarceEmbed {
  return { status: 'none', events: [] };
}

/** Same branch the feed card uses: pending component, or nothing. */
function renderSeat(input: {
  isRepostShell?: boolean;
  embed: PostScarceEmbed | null;
  hasDropPaint?: boolean;
  hasCollectionEmbed?: boolean;
  hasTokenEmbed?: boolean;
}): string {
  const phase: ScarcePostCtaPhase = scarcePostCtaPhase({
    isRepostShell: input.isRepostShell ?? false,
    embed: input.embed,
    hasDropPaint: input.hasDropPaint ?? false,
    hasCollectionEmbed: input.hasCollectionEmbed ?? false,
    hasTokenEmbed: input.hasTokenEmbed ?? false,
  });
  const node: ReactNode =
    phase === 'pending' ? createElement(PostScarceCtaPending) : null;
  return renderToStaticMarkup(createElement('div', null, node));
}

describe('scarce post CTA seat', () => {
  it('renders no seat when a settled none seed is a delisted collection', () => {
    const html = renderSeat({
      embed: noneEmbed(),
      hasCollectionEmbed: true,
      hasDropPaint: true,
    });
    expect(html).toBe('<div></div>');
    expect(html).not.toContain('post-card-scarce-cta--pending');
  });

  it('renders no seat when a settled none seed is a delisted token', () => {
    const html = renderSeat({
      embed: noneEmbed(),
      hasTokenEmbed: true,
    });
    expect(html).toBe('<div></div>');
    expect(html).not.toContain('post-card-scarce-cta--pending');
  });

  it('still seats a known jacket whose ask has not landed', () => {
    const html = renderSeat({
      embed: {
        status: 'drop',
        collectionId: 'drop-1',
        events: [],
      },
      hasCollectionEmbed: true,
    });
    expect(html).toContain('post-card-scarce-cta--pending');
  });

  it('drops the seat once the read finishes without a price', () => {
    expect(
      scarcePostCtaPhase({
        isRepostShell: false,
        embed: {
          status: 'drop',
          collectionId: 'drop-1',
          events: [],
        },
        hasDropPaint: false,
        hasCollectionEmbed: true,
        hasTokenEmbed: false,
        fetchSettled: true,
      })
    ).toBe('live');
  });

  it('keeps the card clear when the seed is none and offers Create Drop', () => {
    expect(
      scarcePostCtaPhase({
        isRepostShell: false,
        embed: noneEmbed(),
        hasDropPaint: false,
        hasCollectionEmbed: false,
        hasTokenEmbed: false,
      })
    ).toBe('hidden');
    expect(scarceEmbedAllowsNewDrop(noneEmbed())).toBe(true);
    expect(
      scarceEmbedAllowsNewDrop({
        status: 'drop',
        collectionId: 'drop-1',
        events: [],
      })
    ).toBe(false);
  });
});

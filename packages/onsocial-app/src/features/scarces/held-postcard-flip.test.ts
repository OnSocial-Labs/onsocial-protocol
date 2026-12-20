import { describe, expect, it } from 'vitest';
import { heldPostcardFlipToken } from '@/features/scarces/held-postcard-flip';

describe('heldPostcardFlipToken', () => {
  it('returns the copy the holder can flip', () => {
    expect(
      heldPostcardFlipToken({
        mediumKind: 'postcard',
        tokenId: 'postcard-note:1',
        viewerHolds: true,
      })
    ).toBe('postcard-note:1');
  });

  it('stays quiet for a visitor, another kind, or a grouped shelf row', () => {
    expect(
      heldPostcardFlipToken({
        mediumKind: 'postcard',
        tokenId: 'postcard-note:1',
        viewerHolds: false,
      })
    ).toBe('');
    expect(
      heldPostcardFlipToken({
        mediumKind: 'art',
        tokenId: 'quiet-print:1',
        viewerHolds: true,
      })
    ).toBe('');
    expect(
      heldPostcardFlipToken({
        mediumKind: 'postcard',
        tokenId: 'harbor-card:1',
        editionCount: 2,
        viewerHolds: true,
      })
    ).toBe('');
  });
});

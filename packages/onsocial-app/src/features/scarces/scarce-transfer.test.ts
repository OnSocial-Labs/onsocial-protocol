import { describe, expect, it } from 'vitest';
import type { OwnedScarceItem } from '@/features/market/market-listings';
import { displayName } from '@/lib/profile-display';
import {
  SCARCE_BATCH_TRANSFER_MAX,
  SCARCE_SEND_NOTE_MAX,
  buildScarceSendPlan,
  scarceSendPlanRecipients,
  ownedScarceCanBurn,
  ownedScarceCanTransfer,
  scarceSendPlanHint,
  scarceSendSuccessMessage,
  scarceTransferAllowsNote,
  scarceTransferClipSession,
  transferableSendCopies,
} from '@/features/scarces/scarce-transfer';

function owned(
  partial: Partial<OwnedScarceItem> & Pick<OwnedScarceItem, 'tokenId'>
): OwnedScarceItem {
  return {
    title: 'Postcard',
    ownerId: 'alice.near',
    listingKind: null,
    mediumKind: 'postcard',
    collectionId: 'card',
    ...partial,
  };
}

describe('ownedScarceCanTransfer', () => {
  it('allows an unlisted transferable scarce', () => {
    expect(
      ownedScarceCanTransfer({
        transferable: true,
        listingKind: null,
        bidCount: 0,
      })
    ).toBe(true);
  });

  it('allows a fixed listing so the sale comes down in the same transfer', () => {
    expect(
      ownedScarceCanTransfer({
        transferable: true,
        listingKind: 'fixed',
        bidCount: 0,
      })
    ).toBe(true);
  });

  it('hides soulbound drops', () => {
    expect(
      ownedScarceCanTransfer({
        transferable: false,
        listingKind: null,
      })
    ).toBe(false);
  });

  it('hides auctions that already have a bid', () => {
    expect(
      ownedScarceCanTransfer({
        transferable: true,
        listingKind: 'auction',
        bidCount: 1,
      })
    ).toBe(false);
  });
});

describe('ownedScarceCanBurn', () => {
  it('shows burn only when the drop allows it', () => {
    expect(ownedScarceCanBurn({ burnable: true, listingKind: null })).toBe(
      true
    );
    expect(ownedScarceCanBurn({ burnable: false, listingKind: null })).toBe(
      false
    );
    expect(ownedScarceCanBurn({ listingKind: null })).toBe(false);
  });

  it('hides burn while an auction has a bid', () => {
    expect(
      ownedScarceCanBurn({
        burnable: true,
        listingKind: 'auction',
        bidCount: 2,
      })
    ).toBe(false);
  });
});

describe('scarceTransferClipSession', () => {
  it('joins the drop the edition belongs to', () => {
    expect(
      scarceTransferClipSession({
        tokenId: 'drop-1:3',
        title: 'Night',
        collectionId: null,
        creatorId: 'artist.testnet',
        audioFormat: 'album',
        facets: ['jazz'],
      })
    ).toEqual({
      collectionId: 'drop-1',
      title: 'Night',
      creatorId: 'artist.testnet',
      audioFormat: 'album',
      facets: ['jazz'],
    });
  });

  it('keeps an explicit collection id', () => {
    expect(
      scarceTransferClipSession({
        tokenId: 'other:1',
        title: '  Day  ',
        collectionId: 'drop-9',
      })
    ).toEqual({
      collectionId: 'drop-9',
      title: 'Day',
    });
  });

  it('uses a post scarce token as its own session', () => {
    expect(
      scarceTransferClipSession({
        tokenId: 's:319',
        title: 'Post',
      })
    ).toEqual({
      collectionId: 's:319',
      title: 'Post',
    });
  });
});

describe('scarceTransferAllowsNote', () => {
  it('allows a note on a postcard', () => {
    expect(scarceTransferAllowsNote(owned({ tokenId: 'card:1' }))).toBe(true);
    expect(
      scarceTransferAllowsNote(
        owned({ tokenId: 'card:1', mediumKind: 'Postcard' })
      )
    ).toBe(true);
  });

  it('leaves the note off other kinds', () => {
    expect(
      scarceTransferAllowsNote(
        owned({ tokenId: 'night-drive:1', mediumKind: 'audio' })
      )
    ).toBe(false);
    expect(
      scarceTransferAllowsNote(
        owned({ tokenId: 'night-drive:1', mediumKind: null })
      )
    ).toBe(false);
  });

  it('uses a sibling copy when the opened copy has no medium', () => {
    expect(
      scarceTransferAllowsNote(owned({ tokenId: 'card:1', mediumKind: null }), [
        owned({ tokenId: 'card:1', mediumKind: 'postcard' }),
      ])
    ).toBe(true);
  });
});

describe('transferableSendCopies', () => {
  it('keeps the opened copy first, then other unlisted copies, and caps at 20', () => {
    const anchor = owned({ tokenId: 'card:4', listingKind: 'fixed' });
    const siblings = [
      owned({ tokenId: 'card:2', listingKind: 'fixed' }),
      owned({ tokenId: 'card:9' }),
      owned({ tokenId: 'other:1', collectionId: 'other' }),
      owned({ tokenId: 'card:1', transferable: false }),
      owned({
        tokenId: 'card:8',
        listingKind: 'auction',
        bidCount: 2,
      }),
      ...Array.from({ length: 22 }, (_, index) =>
        owned({ tokenId: `card:${index + 10}` })
      ),
    ];
    const copies = transferableSendCopies(anchor, siblings);
    expect(copies[0]?.tokenId).toBe('card:4');
    expect(copies).toHaveLength(SCARCE_BATCH_TRANSFER_MAX);
    expect(copies.map((copy) => copy.tokenId)).not.toContain('card:1');
    expect(copies.map((copy) => copy.tokenId)).not.toContain('card:8');
    expect(copies.map((copy) => copy.tokenId)).not.toContain('other:1');
    expect(copies[1]?.tokenId).toBe('card:9');
  });
});

describe('buildScarceSendPlan', () => {
  const copies = [
    { tokenId: 'card:1' },
    { tokenId: 'card:2' },
    { tokenId: 'card:3' },
  ];

  it('uses transfer_scarce for one recipient and keeps the note', () => {
    expect(
      buildScarceSendPlan({
        copies,
        recipients: [{ accountId: 'Bob.Near', note: '' }],
        sharedNote: '  Wish you were here  ',
        ownerId: 'alice.near',
      })
    ).toEqual({
      ok: true,
      plan: {
        mode: 'single',
        tokenId: 'card:1',
        receiverId: 'bob.near',
        memo: 'Wish you were here',
      },
    });
  });

  it('omits an empty memo', () => {
    const result = buildScarceSendPlan({
      copies,
      recipients: [{ accountId: 'bob.near' }],
      sharedNote: '   ',
      ownerId: 'alice.near',
    });
    expect(result.ok).toBe(true);
    if (!result.ok || result.plan.mode !== 'single') {
      throw new Error('expected a single transfer');
    }
    expect(result.plan.memo).toBeUndefined();
  });

  it('uses batch_transfer for several recipients, one token each', () => {
    expect(
      buildScarceSendPlan({
        copies,
        recipients: [
          { accountId: 'bob.near', note: 'For Bob' },
          { accountId: 'cara.near' },
        ],
        sharedNote: 'Shared',
        ownerId: 'alice.near',
      })
    ).toEqual({
      ok: true,
      plan: {
        mode: 'batch',
        transfers: [
          { token_id: 'card:1', receiver_id: 'bob.near', memo: 'For Bob' },
          { token_id: 'card:2', receiver_id: 'cara.near' },
        ],
      },
    });
  });

  it('refuses self, duplicates, extra recipients, and more than 20', () => {
    expect(
      buildScarceSendPlan({
        copies,
        recipients: [{ accountId: 'alice.near' }],
        ownerId: 'alice.near',
      })
    ).toEqual({ ok: false, reason: 'Choose another account.' });
    expect(
      buildScarceSendPlan({
        copies,
        recipients: [{ accountId: 'bob.near' }, { accountId: 'Bob.Near' }],
        ownerId: 'alice.near',
      })
    ).toEqual({ ok: false, reason: 'Each recipient once.' });
    expect(
      buildScarceSendPlan({
        copies: [{ tokenId: 'card:1' }],
        recipients: [{ accountId: 'bob.near' }, { accountId: 'cara.near' }],
        ownerId: 'alice.near',
      })
    ).toEqual({ ok: false, reason: 'Not enough copies.' });
    expect(
      buildScarceSendPlan({
        copies: Array.from({ length: 25 }, (_, index) => ({
          tokenId: `card:${index + 1}`,
        })),
        recipients: Array.from({ length: 21 }, (_, index) => ({
          accountId: `fan${index}.near`,
        })),
        ownerId: 'alice.near',
      }).ok
    ).toBe(false);
    expect(scarceSendPlanHint('Add a recipient.')).toBeNull();
    expect(scarceSendPlanHint('Each recipient once.')).toBe(
      'Each recipient once.'
    );
  });

  it('uses the single note for one recipient and each recipient note for several', () => {
    const leftover = scarceSendPlanRecipients([
      { accountId: 'bob.near', note: 'Just for Bob' },
    ]);
    expect(
      buildScarceSendPlan({
        copies,
        recipients: leftover,
        sharedNote: 'For everyone',
        ownerId: 'alice.near',
      })
    ).toEqual({
      ok: true,
      plan: {
        mode: 'single',
        tokenId: 'card:1',
        receiverId: 'bob.near',
        memo: 'For everyone',
      },
    });

    const both = scarceSendPlanRecipients([
      { accountId: 'bob.near', note: 'Just for Bob' },
      { accountId: 'cara.near' },
    ]);
    expect(
      buildScarceSendPlan({
        copies,
        recipients: both,
        sharedNote: 'For everyone',
        ownerId: 'alice.near',
      })
    ).toMatchObject({
      ok: true,
      plan: {
        mode: 'batch',
        transfers: [
          { receiver_id: 'bob.near', memo: 'Just for Bob' },
          { receiver_id: 'cara.near' },
        ],
      },
    });
  });

  it('clips a note to the send limit', () => {
    const note = 'n'.repeat(SCARCE_SEND_NOTE_MAX + 40);
    const result = buildScarceSendPlan({
      copies,
      recipients: [{ accountId: 'bob.near' }],
      sharedNote: note,
      ownerId: 'alice.near',
    });
    expect(
      result.ok && result.plan.mode === 'single' && result.plan.memo
    ).toHaveLength(SCARCE_SEND_NOTE_MAX);
  });
});

describe('scarceSendSuccessMessage', () => {
  it('names two people and counts a larger batch', () => {
    expect(
      scarceSendSuccessMessage(
        {
          mode: 'batch',
          transfers: [
            { token_id: 'card:1', receiver_id: 'bob.near' },
            { token_id: 'card:2', receiver_id: 'cara.near' },
          ],
        },
        'unused'
      )
    ).toBe(
      `Sent to ${displayName('bob.near')} and ${displayName('cara.near')}.`
    );
    expect(
      scarceSendSuccessMessage(
        {
          mode: 'batch',
          transfers: [
            { token_id: 'card:1', receiver_id: 'bob.near' },
            { token_id: 'card:2', receiver_id: 'cara.near' },
            { token_id: 'card:3', receiver_id: 'dee.near' },
          ],
        },
        'unused'
      )
    ).toBe('Sent to 3 people.');
  });
});

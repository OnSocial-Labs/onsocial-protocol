import { describe, expect, it } from 'vitest';
import {
  appCatalogCursor,
  applyDropCommerce,
  applyDropSupply,
  collectionMintedCountAccessibleLabel,
  collectionMintedCountLabel,
  collectionShellHintFromCurrentRow,
  collectionStatusLabel,
  collectionStatusTone,
  collectionSupplyFromRecord,
  dropCommerceFromCurrent,
  dropSupplyShouldPoll,
  editionCoverUrl,
  toCollectionView,
  type LazyCollectionRecord,
} from './collections-data';

function variationRecord(
  overrides: Partial<LazyCollectionRecord> = {}
): LazyCollectionRecord {
  return {
    collection_id: 'egg-1',
    creator_id: 'alice.near',
    total_supply: 5,
    minted_count: 0,
    metadata_template: JSON.stringify({
      title: 'Egg #{seat_number}',
      media: 'https://gateway.example/ipfs/bafy123/{seat_number}.png',
    }),
    ...overrides,
  };
}

describe('app catalog cursor', () => {
  it('keeps the raw page size when a hub filter drops rows', () => {
    const page = appCatalogCursor(48, 'hub', [
      { appId: 'hub', collectionId: 'keep' },
      { appId: 'other', collectionId: 'drop' },
      { appId: null, collectionId: 'open' },
    ]);
    expect(page.fetched).toBe(48);
    expect(page.views.map((view) => view.collectionId)).toEqual([
      'keep',
      'open',
    ]);
  });
});

describe('toCollectionView cover seat', () => {
  it('fronts the drop with seat 1 by default', () => {
    const view = toCollectionView(variationRecord());
    expect(view?.isVariations).toBe(true);
    expect(view?.mediaUrl).toContain('/1.png');
  });

  it('resolves a public edition link to that seat, and keeps the drop cover otherwise', () => {
    const view = toCollectionView(variationRecord());
    expect(view?.variationMediaTemplate).toContain('{seat_number}.png');
    expect(editionCoverUrl(view!, 'egg-1:3')).toContain('/3.png');
    expect(editionCoverUrl(view!, null)).toBe(view!.mediaUrl);
    expect(editionCoverUrl(view!, 's:post')).toBe(view!.mediaUrl);
    expect(editionCoverUrl({ ...view!, isVariations: false }, 'egg-1:3')).toBe(
      view!.mediaUrl
    );
  });

  it('uses the creator-chosen cover seat from metadata', () => {
    const view = toCollectionView(
      variationRecord({ metadata: JSON.stringify({ cover: { seat: 3 } }) })
    );
    expect(view?.mediaUrl).toContain('/3.png');
  });

  it('falls back to seat 1 when the chosen seat is out of range', () => {
    const view = toCollectionView(
      variationRecord({ metadata: JSON.stringify({ cover: { seat: 7 } }) })
    );
    expect(view?.mediaUrl).toContain('/1.png');
  });

  it('ignores malformed cover metadata', () => {
    const view = toCollectionView(
      variationRecord({ metadata: '{"cover":{"seat":"nope"}}' })
    );
    expect(view?.mediaUrl).toContain('/1.png');
  });

  it('exposes sample piece URLs for variation sets', () => {
    const view = toCollectionView(
      variationRecord({
        metadata: JSON.stringify({ cover: { seat: 3 } }),
        metadata_template: JSON.stringify({
          title: 'Egg #{seat_number}',
          media: 'https://gateway.example/ipfs/bafy123/{seat_number}.png',
          reference:
            'https://gateway.example/ipfs/bafytraits/{seat_number}.json',
        }),
      })
    );
    expect(view?.variationSamples?.length).toBeGreaterThan(0);
    expect(view?.variationSamples?.some((url) => url.includes('/3.png'))).toBe(
      true
    );
    expect(view?.variationSamples?.some((url) => url.includes('/1.png'))).toBe(
      true
    );
    expect(view?.variationReferenceTemplate).toBe(
      'https://gateway.example/ipfs/bafytraits/{seat_number}.json'
    );
  });

  it('strips the seat placeholder from the drop display title', () => {
    const view = toCollectionView(variationRecord());
    expect(view?.title).toBe('Egg');
  });

  it('prefers the collection postpone end over template and metadata', () => {
    const view = toCollectionView(
      variationRecord({
        event_ends_at: 1_900_000_000_000,
        metadata: JSON.stringify({ eventEndsAt: 1_800_000_000_000 }),
        metadata_template: JSON.stringify({
          title: 'Show',
          extra: JSON.stringify({
            kind: 'ticket',
            eventEndsAt: 1_700_000_000_000,
          }),
        }),
      })
    );
    expect(view?.eventEndsAtMs).toBe(1_900_000_000_000);
  });

  it('reads the series pointer alongside the cover', () => {
    const view = toCollectionView(
      variationRecord({
        metadata: JSON.stringify({
          series: { id: 'eggs', title: 'Eggs' },
          cover: { seat: 2 },
        }),
      })
    );
    expect(view?.seriesId).toBe('eggs');
    expect(view?.seriesTitle).toBe('Eggs');
    expect(view?.mediaUrl).toContain('/2.png');
  });

  it('keeps a postcard clip as postcard, not an album', () => {
    const view = toCollectionView({
      collection_id: 'note-1',
      creator_id: 'alice.near',
      total_supply: 10,
      minted_count: 0,
      metadata_template: JSON.stringify({
        title: 'Thanks',
        media: 'https://cdn.example/ipfs/bafycover',
        extra: JSON.stringify({
          kind: 'postcard',
          playable: [{ cid: 'bafynote', mime: 'audio/mpeg', title: 'Note' }],
        }),
      }),
    });
    expect(view?.kind).toBe('postcard');
    expect(view?.audioFormat).toBeNull();
    expect(view?.playables).toHaveLength(1);
    expect(view?.playables[0]?.title).toBe('Note');
  });

  it('reads audio playables from the token template extra', () => {
    const view = toCollectionView({
      collection_id: 'album-1',
      creator_id: 'alice.near',
      total_supply: 10,
      minted_count: 0,
      metadata_template: JSON.stringify({
        title: 'Album',
        media: 'https://cdn.example/ipfs/bafycover',
        extra: JSON.stringify({
          kind: 'audio',
          playable: [
            { cid: 'bafy1', mime: 'audio/mpeg', title: 'One' },
            { cid: 'bafy2', mime: 'audio/mpeg', title: 'Two' },
            { cid: 'bafy3', mime: 'audio/mpeg', title: 'Three' },
          ],
        }),
      }),
    });
    expect(view?.kind).toBe('audio');
    expect(view?.audioFormat).toBe('album');
    expect(view?.facets).toEqual([]);
    expect(view?.playables.map((t) => t.title)).toEqual([
      'One',
      'Two',
      'Three',
    ]);
    expect(view?.playables.map((t) => t.url)).toEqual([
      expect.stringContaining('bafy1'),
      expect.stringContaining('bafy2'),
      expect.stringContaining('bafy3'),
    ]);
    expect(view?.playables.map((t) => t.cid)).toEqual([
      'bafy1',
      'bafy2',
      'bafy3',
    ]);
  });

  it('keeps album playable order after skipping a bad entry', () => {
    const view = toCollectionView({
      collection_id: 'album-2',
      creator_id: 'alice.near',
      total_supply: 10,
      minted_count: 0,
      metadata_template: JSON.stringify({
        title: 'Album',
        media: 'https://cdn.example/ipfs/bafycover',
        extra: JSON.stringify({
          kind: 'audio',
          playable: [
            { cid: 'bafy1', mime: 'audio/mpeg', title: 'One' },
            { cid: '', mime: 'audio/mpeg', title: 'Broken' },
            { cid: 'bafy3', mime: 'audio/mpeg', title: 'Three' },
          ],
        }),
      }),
    });
    expect(view?.playables.map((t) => t.title)).toEqual(['One', 'Three']);
  });

  it('reads writing manifesto CID and legacy readable chapters', () => {
    const view = toCollectionView({
      collection_id: 'book-1',
      creator_id: 'alice.near',
      total_supply: 10,
      minted_count: 0,
      metadata_template: JSON.stringify({
        title: 'Novella',
        media: 'https://cdn.example/ipfs/bafycover',
        extra: JSON.stringify({
          kind: 'writing',
          writingFormat: 'book',
          writingManifest: 'bafymanifestaaaaaaaaaaaaaaaaaaaa',
          readable: [
            {
              cid: 'bafymd1aaaaaaaaaaaaaaaaaaaaaaaa',
              mime: 'text/markdown',
              title: 'One',
            },
            {
              cid: 'bafymd2aaaaaaaaaaaaaaaaaaaaaaaa',
              mime: 'text/markdown',
              title: 'Two',
            },
          ],
        }),
      }),
    });
    expect(view?.kind).toBe('writing');
    expect(view?.writingFormat).toBe('book');
    expect(view?.audioFormat).toBeNull();
    expect(view?.facets).toEqual([]);
    expect(view?.writingManifestCid).toBe('bafymanifestaaaaaaaaaaaaaaaaaaaa');
    expect(view?.readables.map((t) => t.title)).toEqual(['One', 'Two']);
    expect(view?.readables[0]?.url).toMatch(/^\/api\/ipfs\//);
    expect(view?.bookPdf).toBeNull();
  });

  it('reads manifesto-only writing drops without inline chapters', () => {
    const view = toCollectionView({
      collection_id: 'book-2',
      creator_id: 'alice.near',
      total_supply: 10,
      minted_count: 0,
      metadata_template: JSON.stringify({
        title: 'Essay',
        media: 'https://cdn.example/ipfs/bafycover',
        extra: JSON.stringify({
          kind: 'writing',
          writingFormat: 'issue',
          writingManifest: 'bafymanifestaaaaaaaaaaaaaaaaaaaa',
          chapterCount: 1,
        }),
      }),
    });
    expect(view?.kind).toBe('writing');
    expect(view?.writingFormat).toBe('issue');
    expect(view?.writingManifestCid).toBe('bafymanifestaaaaaaaaaaaaaaaaaaaa');
    expect(view?.readables).toEqual([]);
  });

  it('reads audioFormat and facets from extra', () => {
    const view = toCollectionView({
      collection_id: 'single-1',
      creator_id: 'alice.near',
      total_supply: 10,
      minted_count: 0,
      metadata_template: JSON.stringify({
        title: 'Track',
        media: 'https://cdn.example/ipfs/bafycover',
        extra: JSON.stringify({
          kind: 'audio',
          audioFormat: 'single',
          facets: ['jazz', 'soul', 'not-a-genre'],
          playable: [{ cid: 'bafy1', mime: 'audio/mpeg', title: 'One' }],
        }),
      }),
    });
    expect(view?.audioFormat).toBe('single');
    expect(view?.facets).toEqual(['jazz', 'soul']);
  });

  it('reads NEP-177 expires_at as accessEndsAtMs for coupons', () => {
    const view = toCollectionView({
      collection_id: 'perk-1',
      creator_id: 'alice.near',
      total_supply: 100,
      minted_count: 0,
      renewable: true,
      metadata_template: JSON.stringify({
        title: 'Coffee',
        media: 'https://cdn.example/ipfs/bafycover',
        expires_at: 1_800_000_000_000,
        extra: JSON.stringify({ kind: 'coupon' }),
      }),
    });
    expect(view?.kind).toBe('coupon');
    expect(view?.accessEndsAtMs).toBe(1_800_000_000_000);
  });

  it('marks early access from Opens time, not allowlist_price', () => {
    const timed = toCollectionView(
      variationRecord({
        start_time: Date.now() + 86_400_000,
        allowlist_price: null,
      })
    );
    expect(timed?.hasAllowlist).toBe(true);

    const untimed = toCollectionView(
      variationRecord({
        allowlist_price: '500000000000000000000000',
      })
    );
    expect(untimed?.hasAllowlist).toBe(false);
  });

  it('reads burnable from the collection record and leaves catalog rows unknown', () => {
    expect(
      toCollectionView(variationRecord({ burnable: false }))?.burnable
    ).toBe(false);
    expect(
      toCollectionView(variationRecord({ burnable: true }))?.burnable
    ).toBe(true);
    expect(toCollectionView(variationRecord())?.burnable).toBeNull();
  });

  it('reads uncancellable from the collection record and treats missing as cancellable', () => {
    expect(
      toCollectionView(variationRecord({ uncancellable: true }))?.uncancellable
    ).toBe(true);
    expect(
      toCollectionView(variationRecord({ uncancellable: false }))?.uncancellable
    ).toBe(false);
    expect(toCollectionView(variationRecord())?.uncancellable).toBe(false);
  });
});

const ONE_NEAR = '1000000000000000000000000';
const TWO_NEAR = '2000000000000000000000000';

describe('drop supply patch', () => {
  it('takes minted from the chain and leaves the dollar ask', () => {
    const view = toCollectionView(
      variationRecord({
        total_supply: 5,
        minted_count: 1,
        price_near: '1',
      })
    )!;
    const withAsk = { ...view, priceNear: null, usdE6: '2000000' };
    const patch = collectionSupplyFromRecord({
      total_supply: 5,
      minted_count: 3,
      paused: false,
      cancelled: false,
    });
    expect(patch).toEqual({
      minted: 3,
      remaining: 2,
      totalSupply: 5,
      paused: false,
      cancelled: false,
    });
    const next = applyDropSupply(withAsk, patch!);
    expect(next.minted).toBe(3);
    expect(next.remaining).toBe(2);
    expect(next.usdE6).toBe('2000000');
    expect(next.priceNear).toBeNull();
    expect(next.title).toBe(view.title);
  });

  it('keeps the same view when the chain count matches', () => {
    const view = toCollectionView(
      variationRecord({ total_supply: 5, minted_count: 1 })
    )!;
    const patch = collectionSupplyFromRecord({
      total_supply: view.totalSupply,
      minted_count: view.minted,
      paused: view.paused,
      cancelled: view.cancelled,
    });
    expect(applyDropSupply(view, patch!)).toBe(view);
  });

  it('ignores a banned chain record', () => {
    expect(
      collectionSupplyFromRecord({
        total_supply: 5,
        minted_count: 1,
        banned: true,
      })
    ).toBeNull();
  });
});

describe('drop commerce patch', () => {
  it('moves minted and price onto the open drop and leaves the title', () => {
    const view = toCollectionView(
      variationRecord({
        total_supply: 10,
        minted_count: 2,
        price_near: ONE_NEAR,
      })
    );
    expect(view).not.toBeNull();
    const patch = dropCommerceFromCurrent({
      mintedCount: 5,
      remaining: 5,
      totalSupply: 10,
      paused: false,
      cancelled: false,
      banned: false,
      price: TWO_NEAR,
      usdE6: '2500000',
    });
    expect(patch?.priceNear).toBe('2');
    const next = applyDropCommerce(view!, patch!);
    expect(next.minted).toBe(5);
    expect(next.remaining).toBe(5);
    expect(next.priceYocto).toBe(TWO_NEAR);
    expect(next.priceNear).toBe('2');
    expect(next.usdE6).toBe('2500000');
    expect(next.soldOut).toBe(false);
    expect(next.title).toBe(view!.title);
    expect(next.mediaUrl).toBe(view!.mediaUrl);
  });

  it('marks the drop sold out when nothing is left', () => {
    const view = toCollectionView(
      variationRecord({ total_supply: 10, minted_count: 2 })
    )!;
    const patch = dropCommerceFromCurrent({
      mintedCount: 10,
      remaining: 0,
      totalSupply: 10,
      paused: false,
      cancelled: false,
      banned: false,
      price: ONE_NEAR,
    });
    expect(applyDropCommerce(view, patch!).soldOut).toBe(true);
  });

  it('keeps the same view when the read matches', () => {
    const view = toCollectionView(
      variationRecord({
        total_supply: 10,
        minted_count: 2,
        price_near: ONE_NEAR,
      })
    )!;
    const patch = dropCommerceFromCurrent({
      mintedCount: view.minted,
      remaining: view.remaining,
      totalSupply: view.totalSupply,
      paused: view.paused,
      cancelled: view.cancelled,
      banned: false,
      price: view.priceYocto,
      usdE6: view.usdE6,
    });
    expect(applyDropCommerce(view, patch!)).toBe(view);
  });

  it('ignores a banned or unreadable read', () => {
    expect(
      dropCommerceFromCurrent({
        mintedCount: 1,
        remaining: 1,
        totalSupply: 2,
        paused: false,
        cancelled: false,
        banned: true,
        price: ONE_NEAR,
      })
    ).toBeNull();
    expect(
      dropCommerceFromCurrent({
        mintedCount: Number.NaN,
        remaining: 1,
        totalSupply: 2,
        paused: false,
        cancelled: false,
        banned: false,
        price: ONE_NEAR,
      })
    ).toBeNull();
  });

  it('polls while editions can still move, including before Opens', () => {
    const now = 1_700_000_000_000;
    const live = toCollectionView(
      variationRecord({ total_supply: 10, minted_count: 2 })
    )!;
    expect(dropSupplyShouldPoll(live, now)).toBe(true);
    expect(
      dropSupplyShouldPoll(
        {
          ...live,
          startTimeMs: now + 60_000,
        },
        now
      )
    ).toBe(true);
    expect(
      dropSupplyShouldPoll({ ...live, remaining: 0, soldOut: true }, now)
    ).toBe(false);
    expect(dropSupplyShouldPoll({ ...live, paused: true }, now)).toBe(false);
    expect(dropSupplyShouldPoll({ ...live, cancelled: true }, now)).toBe(false);
    expect(dropSupplyShouldPoll({ ...live, endTimeMs: now - 1 }, now)).toBe(
      false
    );
  });
});

describe('collectionShellHintFromCurrentRow', () => {
  it('shapes cold skeleton from a thin indexer row and skips banned', () => {
    expect(
      collectionShellHintFromCurrentRow({
        kind: 'audio',
        media: 'ipfs://cover',
        startTime: null,
        endTime: null,
        paused: false,
        cancelled: false,
        banned: true,
        totalSupply: 10,
        mintedCount: 0,
        remaining: 10,
      })
    ).toBeNull();
    expect(
      collectionShellHintFromCurrentRow({
        kind: 'audio',
        media: 'ipfs://cover',
        startTime: null,
        endTime: null,
        paused: false,
        cancelled: false,
        banned: false,
        totalSupply: 10,
        mintedCount: 0,
        remaining: 10,
      })
    ).toMatchObject({
      kind: 'audio',
      mediaUrl: 'ipfs://cover',
      hasAllowlist: false,
      soldOut: false,
    });
  });
});

describe('collection product line copy', () => {
  it('names every status and keeps live distinct from closed and idle', () => {
    expect(collectionStatusLabel('live')).toBe('Sale open');
    expect(collectionStatusLabel('upcoming')).toBe('Opens soon');
    expect(collectionStatusLabel('sold_out')).toBe('Sold out');
    expect(collectionStatusLabel('ended')).toBe('Ended');
    expect(collectionStatusLabel('paused')).toBe('Paused');
    expect(collectionStatusLabel('cancelled')).toBe('Cancelled');
    expect(collectionStatusTone('live')).toBe('is-live');
    expect(collectionStatusTone('sold_out')).toBe('is-closed');
    expect(collectionStatusTone('ended')).toBe('is-closed');
    expect(collectionStatusTone('cancelled')).toBe('is-closed');
    expect(collectionStatusTone('upcoming')).toBe('is-idle');
    expect(collectionStatusTone('paused')).toBe('is-idle');
  });

  it('says minted after the count, and of for screen readers', () => {
    expect(collectionMintedCountLabel(12, 100)).toBe('12/100 minted');
    expect(collectionMintedCountAccessibleLabel(12, 100)).toBe(
      '12 of 100 minted'
    );
    expect(collectionMintedCountAccessibleLabel(2, 10)).toBe('2 of 10 minted');
    expect(collectionMintedCountLabel(0, 10)).toBe('0/10 minted');
  });
});

describe('toCollectionView indexer clocks', () => {
  it('reads string start, end, and created clocks as a sale window', () => {
    const view = toCollectionView(
      variationRecord({
        start_time: '1733000000000000000',
        end_time: '1734000000000000000',
        created_at: '1732000000000000000',
      })
    );
    expect(view?.startTimeMs).toBe(1_733_000_000_000);
    expect(view?.endTimeMs).toBe(1_734_000_000_000);
    expect(view?.createdAtMs).toBe(1_732_000_000_000);
  });

  it('reads numeric chain clocks as a sale window', () => {
    const view = toCollectionView(
      variationRecord({
        start_time: 1_733_000_000,
        end_time: 1_734_000_000_000,
        created_at: 1_732_000_000_000_000_000,
      })
    );
    expect(view?.startTimeMs).toBe(1_733_000_000_000);
    expect(view?.endTimeMs).toBe(1_734_000_000_000);
    expect(view?.createdAtMs).toBeGreaterThan(0);
  });
});

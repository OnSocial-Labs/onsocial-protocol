import { describe, expect, it } from 'vitest';
import {
  filterHoldingsByMedium,
  groupHoldingsForRail,
  groupHoldingsLibrary,
  sortHoldingsLibrary,
  holdingsActionLabel,
  bookReaderSharePath,
  heldEditionBrowseHref,
  heldEditionDestination,
  heldEditionHref,
  holdingsHrefForOwned,
  holdingsReadHref,
  holdingsKindLabel,
  holdingsMatchCreator,
  holdingsMatchQuery,
  holdingsMatchSeries,
  sliceLibraryGroups,
  ownedScarceFromPeek,
  toPortfolioHoldingPeek,
  vaultHeldKindFilters,
  vaultInventoryCreators,
  vaultInventorySeries,
} from '@/lib/portfolio-holdings';
import { collectionIdFromTokenId } from '@/features/market/market-listings';

describe('collectionIdFromTokenId', () => {
  it('parses collection editions and skips post scarces', () => {
    expect(collectionIdFromTokenId('novella:3')).toBe('novella');
    expect(collectionIdFromTokenId('s:abc')).toBeNull();
    expect(collectionIdFromTokenId('solo')).toBeNull();
  });
});

describe('holdingsActionLabel', () => {
  it('maps medium kinds to use actions', () => {
    expect(holdingsActionLabel('writing')).toBe('Read');
    expect(holdingsActionLabel('book')).toBe('Read');
    expect(holdingsActionLabel('issue')).toBe('Read');
    expect(holdingsActionLabel('audio')).toBe('Play');
    expect(holdingsActionLabel('music')).toBe('Play');
    expect(holdingsActionLabel('video')).toBe('Watch');
    expect(holdingsActionLabel('ticket')).toBe('Show pass');
    expect(holdingsActionLabel('coupon')).toBe('Redeem');
    expect(holdingsActionLabel('membership')).toBe('Open pass');
    expect(holdingsActionLabel('thought')).toBe('Open');
    expect(holdingsActionLabel('art')).toBe('Open');
    expect(holdingsActionLabel(null)).toBe('Open');
  });
});

describe('holdingsKindLabel', () => {
  it('uses market medium labels', () => {
    expect(holdingsKindLabel('writing')).toBe('Writing');
    expect(holdingsKindLabel('thought')).toBe('Thought');
    expect(holdingsKindLabel('video')).toBe('Video');
    expect(holdingsKindLabel('ticket')).toBe('Ticket');
    expect(holdingsKindLabel(null)).toBe('Collectible');
  });
});

describe('toPortfolioHoldingPeek', () => {
  it('deep-links collection holdings with action copy', () => {
    const peek = toPortfolioHoldingPeek({
      tokenId: 'quiet-hours:1',
      title: 'The Quiet Hours',
      mediaUrl: 'https://cdn.example/cover.png',
      ownerId: 'alice.near',
      collectionId: 'quiet-hours',
      mediumKind: 'writing',
      listingKind: null,
    });
    expect(peek.href).toBe('/collection/quiet-hours');
    expect(peek.actionLabel).toBe('Read');
    expect(peek.kindLabel).toBe('Writing');
    expect(peek.ownerId).toBe('alice.near');
    expect(ownedScarceFromPeek(peek).ownerId).toBe('alice.near');
  });

  it('routes audio holdings to the drop; Play stays on the player link', () => {
    const peek = toPortfolioHoldingPeek({
      tokenId: 'album:1',
      title: 'Night Drive',
      ownerId: 'alice.near',
      collectionId: 'album',
      mediumKind: 'audio',
      listingKind: null,
    });
    expect(peek.href).toBe('/collection/album');
    expect(peek.actionLabel).toBe('Play');
    expect(
      heldEditionHref({
        tokenId: 'album:1',
        collectionId: 'album',
        mediumKind: 'audio',
      })
    ).toBe('/collectibles/play?c=album&t=album%3A1');
  });

  it('infers post scarces as Thought from token id', () => {
    const peek = toPortfolioHoldingPeek({
      tokenId: 's:vote-1',
      title: 'I voted!',
      ownerId: 'alice.near',
      listingKind: null,
    });
    expect(peek.kindLabel).toBe('Thought');
    expect(peek.actionLabel).toBe('History');
    expect(peek.href).toBe('');
  });

  it('falls back to Collectible for unknown kinds', () => {
    const peek = toPortfolioHoldingPeek({
      tokenId: 'lazy-fixture-1',
      title: 'Lazy Fixture NFT',
      ownerId: 'alice.near',
      listingKind: null,
    });
    expect(peek.kindLabel).toBe('Collectible');
  });

  it('keeps Thought labels on thought drop editions', () => {
    const peek = toPortfolioHoldingPeek({
      tokenId: 'lazy-fixture:1',
      title: 'Lazy Fixture NFT',
      ownerId: 'alice.near',
      collectionId: 'lazy-fixture',
      mediumKind: 'thought',
      sourcePostPath: 'alice.near/post/99',
      listingKind: null,
    });
    expect(peek.kindLabel).toBe('Thought');
  });

  it('keeps creator and edition seat on the peek', () => {
    const peek = toPortfolioHoldingPeek({
      tokenId: 'album:3',
      title: 'Night Drive',
      ownerId: 'bob.near',
      collectionId: 'album',
      creatorId: 'alice.near',
      mediumKind: 'audio',
      listingKind: null,
    });
    expect(peek.creatorId).toBe('alice.near');
    expect(peek.editionSeat).toBe(3);
  });

  it('keeps the mint time for the vault subtitle', () => {
    const peek = toPortfolioHoldingPeek({
      tokenId: 'album:3',
      title: 'Night Drive',
      ownerId: 'bob.near',
      collectionId: 'album',
      mediumKind: 'audio',
      listingKind: null,
      mintedAtMs: 1_700_000_000_000,
    });
    expect(peek.mintedAtMs).toBe(1_700_000_000_000);
  });

  it('keeps the receive time for a transferred copy', () => {
    const peek = toPortfolioHoldingPeek({
      tokenId: 'album:3',
      title: 'Night Drive',
      ownerId: 'bob.near',
      collectionId: 'album',
      mediumKind: 'audio',
      listingKind: null,
      mintedAtMs: 1_700_000_000_000,
      heldAtMs: 1_800_000_000_000,
    });
    expect(peek.heldAtMs).toBe(1_800_000_000_000);
  });

  it('surfaces listed resale state in the peek', () => {
    const peek = toPortfolioHoldingPeek({
      tokenId: 'album:1',
      title: 'Night Drive',
      ownerId: 'alice.near',
      collectionId: 'album',
      mediumKind: 'audio',
      listingKind: 'fixed',
      listedPriceNear: '2',
    });
    expect(peek.listedPriceNear).toBe('2');
    expect(peek.listingKind).toBe('fixed');
  });

  it('routes ticket holdings to Show pass on the drop page', () => {
    const peek = toPortfolioHoldingPeek({
      tokenId: 'gate:2',
      title: 'Season Two',
      ownerId: 'alice.near',
      collectionId: 'gate',
      mediumKind: 'ticket',
      listingKind: null,
    });
    expect(peek.href).toBe('/collection/gate?pass=1&t=gate%3A2');
    expect(peek.actionLabel).toBe('Show pass');
  });

  it('opens one edition on a link that can show that image', () => {
    expect(
      heldEditionHref({
        tokenId: 'quiet-hours:2',
        collectionId: 'quiet-hours',
        mediumKind: 'writing',
      })
    ).toBe('/collection/quiet-hours?t=quiet-hours%3A2');
    expect(
      heldEditionHref({
        tokenId: 'night-drive:2',
        collectionId: 'night-drive',
        mediumKind: 'audio',
      })
    ).toBe('/collectibles/play?c=night-drive&t=night-drive%3A2');
    expect(
      heldEditionHref({
        tokenId: 'gate:2',
        collectionId: 'gate',
        mediumKind: 'ticket',
      })
    ).toBe('/collection/gate?pass=1&t=gate%3A2');
    expect(
      heldEditionHref({
        tokenId: 's:abc',
        sourcePostPath: 'alice.near/post/42',
      })
    ).toBe('/@alice.near/posts/42');
  });

  it('browses the drop for a chosen copy without pass or play', () => {
    expect(
      heldEditionBrowseHref({
        tokenId: 'gate:2',
        collectionId: 'gate',
        mediumKind: 'ticket',
      })
    ).toBe('/collection/gate?t=gate%3A2');
    expect(
      heldEditionBrowseHref({
        tokenId: 'night-drive:2',
        collectionId: 'night-drive',
        mediumKind: 'audio',
      })
    ).toBe('/collection/night-drive?t=night-drive%3A2');
    expect(
      heldEditionBrowseHref({
        tokenId: 's:abc',
        sourcePostPath: 'alice.near/post/42',
      })
    ).toBe('/@alice.near/posts/42');
  });

  it('shares the book page, and the copy when one is known', () => {
    expect(bookReaderSharePath('novel', 'novel:2')).toBe(
      '/collection/novel?t=novel%3A2'
    );
    expect(bookReaderSharePath('novel', null)).toBe('/collection/novel');
    expect(bookReaderSharePath('novel', '  ')).toBe('/collection/novel');
    expect(bookReaderSharePath('  ', 'novel:2')).toBeNull();
  });

  it('follows the copy the way one holding already does', () => {
    expect(
      heldEditionDestination({
        tokenId: 'gate:2',
        collectionId: 'gate',
        mediumKind: 'ticket',
      }).type
    ).toBe('pass');
    expect(
      heldEditionDestination({
        tokenId: 'save:2',
        collectionId: 'save',
        mediumKind: 'coupon',
      }).type
    ).toBe('pass');
    expect(
      heldEditionDestination({
        tokenId: 'quiet-hours:2',
        collectionId: 'quiet-hours',
        mediumKind: 'writing',
        sourcePostPath: 'alice.testnet/post/42',
      })
    ).toEqual({
      type: 'article',
      href: holdingsReadHref({
        mediumKind: 'writing',
        sourcePostPath: 'alice.testnet/post/42',
      }),
    });
    expect(
      heldEditionDestination({
        tokenId: 'novel:2',
        collectionId: 'novel',
        mediumKind: 'book',
      }).type
    ).toBe('reader');
    expect(
      heldEditionDestination({
        tokenId: 'print:2',
        collectionId: 'print',
        mediumKind: 'art',
      })
    ).toEqual({
      type: 'href',
      href: '/collection/print?t=print%3A2',
    });
    expect(
      heldEditionDestination({
        tokenId: 'night-drive:2',
        collectionId: 'night-drive',
        mediumKind: 'audio',
      })
    ).toEqual({
      type: 'play',
      href: '/collectibles/play?c=night-drive&t=night-drive%3A2',
    });
  });

  it('sends Read for a listed essay to the article, and the cover to the drop', () => {
    expect(
      holdingsReadHref({
        mediumKind: 'writing',
        sourcePostPath: 'alice.testnet/post/42',
      })
    ).toBe('/@alice.testnet/writing/42');
    expect(
      holdingsHrefForOwned({
        tokenId: 'quiet-hours:1',
        collectionId: 'quiet-hours',
        mediumKind: 'writing',
        sourcePostPath: 'alice.testnet/post/42',
      })
    ).toBe('/collection/quiet-hours');
  });

  it('keeps book and issue Read on the page reader', () => {
    expect(
      holdingsReadHref({
        mediumKind: 'book',
        sourcePostPath: 'alice.testnet/post/42',
      })
    ).toBeNull();
    expect(
      holdingsReadHref({
        mediumKind: 'issue',
        sourcePostPath: 'alice.testnet/post/42',
      })
    ).toBeNull();
  });

  it('routes post scarces to the source post thread', () => {
    expect(
      holdingsHrefForOwned({
        tokenId: 's:abc',
        sourcePostPath: 'alice.near/post/42',
      })
    ).toBe('/@alice.near/posts/42');
  });

  it('prefers a resolved postHref for guild/personal threads', () => {
    expect(
      holdingsHrefForOwned({
        tokenId: 's:abc',
        sourcePostPath: 'alice.near/post/42',
        postHref: '/g/dao.near/posts/alice.near/42',
      })
    ).toBe('/g/dao.near/posts/alice.near/42');
  });

  it('does not link back to market when there is no destination', () => {
    expect(
      holdingsHrefForOwned({ tokenId: 's:post-1', sourcePostPath: undefined })
    ).toBeNull();
    expect(
      toPortfolioHoldingPeek({
        tokenId: 's:post-1',
        title: 'Solo',
        ownerId: 'alice.near',
        listingKind: null,
      })
    ).toMatchObject({ href: '', actionLabel: 'History' });
  });
});

describe('groupHoldingsForRail', () => {
  it('collapses editions of one collection into a single card with a count', () => {
    const album1 = toPortfolioHoldingPeek({
      tokenId: 'album:1',
      title: 'Onsocial music album #1',
      ownerId: 'alice.near',
      collectionId: 'album',
      mediumKind: 'audio',
      listingKind: null,
    });
    const album2 = toPortfolioHoldingPeek({
      tokenId: 'album:2',
      title: 'Onsocial music album #1',
      ownerId: 'alice.near',
      collectionId: 'album',
      mediumKind: 'audio',
      listingKind: null,
    });
    const solo = toPortfolioHoldingPeek({
      tokenId: 's:post-1',
      title: 'Solo',
      ownerId: 'alice.near',
      listingKind: null,
    });

    const grouped = groupHoldingsForRail([album1, solo, album2]);
    expect(grouped).toHaveLength(2);
    // First occurrence keeps its slot; later editions fold into it.
    expect(grouped[0]).toMatchObject({ tokenId: 'album:1', editionCount: 2 });
    expect(grouped[0]?.editions.map((edition) => edition.tokenId)).toEqual([
      'album:1',
      'album:2',
    ]);
    expect(grouped[1]).toMatchObject({ tokenId: 's:post-1', editionCount: 1 });
  });

  it('folds listed state from any edition in a group', () => {
    const listed = toPortfolioHoldingPeek({
      tokenId: 'album:2',
      title: 'Onsocial music album #1',
      ownerId: 'alice.near',
      collectionId: 'album',
      mediumKind: 'audio',
      listingKind: 'fixed',
      listedPriceNear: '1',
    });
    const plain = toPortfolioHoldingPeek({
      tokenId: 'album:1',
      title: 'Onsocial music album #1',
      ownerId: 'alice.near',
      collectionId: 'album',
      mediumKind: 'audio',
      listingKind: null,
    });
    const grouped = groupHoldingsForRail([plain, listed]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0]?.editionCount).toBe(2);
    expect(grouped[0]?.listedPriceNear).toBe('1');
  });

  it('keeps the oldest mint on a collapsed card', () => {
    const newer = toPortfolioHoldingPeek({
      tokenId: 'album:1',
      title: 'Album',
      ownerId: 'alice.near',
      collectionId: 'album',
      mediumKind: 'audio',
      listingKind: null,
      mintedAtMs: 2_000,
    });
    const older = toPortfolioHoldingPeek({
      tokenId: 'album:2',
      title: 'Album',
      ownerId: 'alice.near',
      collectionId: 'album',
      mediumKind: 'audio',
      listingKind: null,
      mintedAtMs: 1_000,
    });
    const grouped = groupHoldingsForRail([newer, older]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0]?.mintedAtMs).toBe(1_000);
    expect(grouped[0]?.heldAtMs).toBeUndefined();
  });

  it('never merges collectionless tokens', () => {
    const a = toPortfolioHoldingPeek({
      tokenId: 's:a',
      title: 'Same title',
      ownerId: 'alice.near',
      listingKind: null,
    });
    const b = toPortfolioHoldingPeek({
      tokenId: 's:b',
      title: 'Same title',
      ownerId: 'alice.near',
      listingKind: null,
    });
    expect(groupHoldingsForRail([a, b])).toHaveLength(2);
  });
});

describe('holdingsMatchQuery', () => {
  const item = {
    title: 'Quiet Hours',
    kindLabel: 'Writing',
    actionLabel: 'Read',
    tokenId: 'quiet-hours:1',
    creatorId: 'alice.near',
    collectionId: 'quiet-hours',
  };

  it('matches title, kind, action, token id, or creator', () => {
    expect(holdingsMatchQuery(item, '')).toBe(true);
    expect(holdingsMatchQuery(item, 'quiet')).toBe(true);
    expect(holdingsMatchQuery(item, 'writing')).toBe(true);
    expect(holdingsMatchQuery(item, 'read')).toBe(true);
    expect(holdingsMatchQuery(item, 'quiet-hours')).toBe(true);
    expect(holdingsMatchQuery(item, 'alice.near')).toBe(true);
    expect(holdingsMatchQuery(item, 'ticket')).toBe(false);
  });

  it('matches series, collection id, and facets', () => {
    const item = {
      title: 'Night Drive',
      kindLabel: 'Audio',
      actionLabel: 'Play',
      tokenId: 'night-drive:1',
      creatorId: 'alice.near',
      collectionId: 'night-drive',
      seriesId: 'night-roads',
      seriesTitle: 'Night Roads',
      facets: ['jazz'],
    };
    expect(holdingsMatchQuery(item, 'night roads')).toBe(true);
    expect(holdingsMatchQuery(item, 'night-drive')).toBe(true);
    expect(holdingsMatchQuery(item, 'jazz')).toBe(true);
    expect(holdingsMatchQuery(item, 'metal')).toBe(false);
  });

  it('matches the visible creator display name when provided', () => {
    expect(holdingsMatchQuery(item, 'ada')).toBe(false);
    expect(
      holdingsMatchQuery(item, 'ada', { creatorDisplayName: 'Ada Lovelace' })
    ).toBe(true);
  });
});

describe('groupHoldingsLibrary', () => {
  function peek(
    over: Partial<Parameters<typeof toPortfolioHoldingPeek>[0]> &
      Pick<Parameters<typeof toPortfolioHoldingPeek>[0], 'tokenId'>
  ) {
    return toPortfolioHoldingPeek({
      title: over.title ?? over.tokenId,
      ownerId: 'holder.near',
      listingKind: null,
      ...over,
    });
  }

  it('groups by creator then series and collapses editions', () => {
    const groups = groupHoldingsLibrary([
      peek({
        tokenId: 'night-drive:1',
        title: 'Night Drive',
        collectionId: 'night-drive',
        creatorId: 'alice.near',
        seriesId: 'night-roads',
        seriesTitle: 'Night Roads',
        mediumKind: 'audio',
      }),
      peek({
        tokenId: 'night-drive:2',
        title: 'Night Drive',
        collectionId: 'night-drive',
        creatorId: 'alice.near',
        seriesId: 'night-roads',
        seriesTitle: 'Night Roads',
        mediumKind: 'audio',
      }),
      peek({
        tokenId: 'dusk-run:1',
        title: 'Dusk Run',
        collectionId: 'dusk-run',
        creatorId: 'alice.near',
        seriesId: 'night-roads',
        seriesTitle: 'Night Roads',
        mediumKind: 'audio',
      }),
      peek({
        tokenId: 'chapter-one:4',
        title: 'Chapter One',
        collectionId: 'chapter-one',
        creatorId: 'alice.near',
        mediumKind: 'writing',
      }),
      peek({
        tokenId: 'gate:2',
        title: 'Gate Pass',
        collectionId: 'gate',
        creatorId: 'bob.near',
        mediumKind: 'ticket',
      }),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0]?.creatorId).toBe('alice.near');
    expect(groups[0]?.series[0]).toMatchObject({
      seriesKey: 'night-roads',
      seriesTitle: 'Night Roads',
    });
    expect(groups[0]?.series[0]?.drops).toHaveLength(2);
    expect(groups[0]?.series[0]?.drops[0]?.editionCount).toBe(2);
    expect(groups[0]?.series[1]?.seriesKey).toBeNull();
    expect(groups[0]?.series[1]?.drops[0]?.title).toBe('Chapter One');
    expect(groups[1]?.creatorId).toBe('bob.near');
    expect(groups[1]?.series[0]?.drops[0]?.title).toBe('Gate Pass');
  });

  it('slices preview rows without dropping headers', () => {
    const groups = groupHoldingsLibrary([
      peek({
        tokenId: 'a:1',
        collectionId: 'a',
        creatorId: 'alice.near',
        seriesId: 's',
        seriesTitle: 'S',
      }),
      peek({
        tokenId: 'b:1',
        collectionId: 'b',
        creatorId: 'alice.near',
        seriesId: 's',
        seriesTitle: 'S',
      }),
      peek({
        tokenId: 'c:1',
        collectionId: 'c',
        creatorId: 'bob.near',
      }),
    ]);
    const sliced = sliceLibraryGroups(groups, 2);
    expect(sliced.truncated).toBe(true);
    expect(sliced.groups).toHaveLength(1);
    expect(sliced.groups[0]?.series[0]?.drops).toHaveLength(2);
  });

  it('sorts creators A–Z by display name and keeps newest first-seen', () => {
    const groups = groupHoldingsLibrary([
      peek({
        tokenId: 'z:1',
        collectionId: 'z',
        creatorId: 'zebra.near',
        title: 'Z',
      }),
      peek({
        tokenId: 'a:1',
        collectionId: 'a',
        creatorId: 'alice.near',
        title: 'A',
      }),
    ]);
    expect(groups.map((row) => row.creatorId)).toEqual([
      'zebra.near',
      'alice.near',
    ]);
    expect(
      sortHoldingsLibrary(groups, 'newest').map((row) => row.creatorId)
    ).toEqual(['zebra.near', 'alice.near']);
    expect(
      sortHoldingsLibrary(groups, 'name').map((row) => row.creatorId)
    ).toEqual(['alice.near', 'zebra.near']);
    expect(
      sortHoldingsLibrary(
        groups,
        'name',
        new Map([
          ['alice.near', 'Zed'],
          ['zebra.near', 'Able'],
        ])
      ).map((row) => row.creatorId)
    ).toEqual(['zebra.near', 'alice.near']);
  });
});

describe('vault inventory filters', () => {
  const items = [
    toPortfolioHoldingPeek({
      tokenId: 'a:1',
      title: 'A',
      ownerId: 'holder.near',
      collectionId: 'a',
      creatorId: 'alice.near',
      seriesId: 'night-roads',
      seriesTitle: 'Night Roads',
      listingKind: null,
    }),
    toPortfolioHoldingPeek({
      tokenId: 'b:1',
      title: 'B',
      ownerId: 'holder.near',
      collectionId: 'b',
      creatorId: 'bob.near',
      listingKind: null,
    }),
  ];

  it('lists creators and series from held drops', () => {
    expect(vaultInventoryCreators(items).map((row) => row.id)).toEqual([
      'alice.near',
      'bob.near',
    ]);
    expect(vaultInventorySeries(items)).toEqual([
      { id: 'night-roads', label: 'Night Roads', count: 1 },
    ]);
  });

  it('matches creator and series filters', () => {
    expect(holdingsMatchCreator(items[0]!, 'alice.near')).toBe(true);
    expect(holdingsMatchCreator(items[1]!, 'alice.near')).toBe(false);
    expect(holdingsMatchSeries(items[0]!, 'night-roads')).toBe(true);
    expect(holdingsMatchSeries(items[1]!, 'night-roads')).toBe(false);
  });
});

describe('filterHoldingsByMedium', () => {
  const items = [
    { tokenId: 'a', mediumKind: 'writing' as string | null },
    { tokenId: 'b', mediumKind: 'music' as string | null },
    { tokenId: 'c', mediumKind: null },
    { tokenId: 'd', mediumKind: 'thought' as string | null },
    { tokenId: 'e', mediumKind: 'video' as string | null },
  ];

  it('returns all items for the All tab', () => {
    expect(filterHoldingsByMedium(items, 'all')).toHaveLength(5);
  });

  it('keeps matching kinds and drops unknown on kind tabs', () => {
    expect(
      filterHoldingsByMedium(items, 'writing').map((i) => i.tokenId)
    ).toEqual(['a']);
    expect(
      filterHoldingsByMedium(items, 'audio').map((i) => i.tokenId)
    ).toEqual(['b']);
    expect(filterHoldingsByMedium(items, 'ticket')).toEqual([]);
    expect(
      filterHoldingsByMedium(items, 'thought').map((i) => i.tokenId)
    ).toEqual(['d']);
    expect(
      filterHoldingsByMedium(items, 'video').map((i) => i.tokenId)
    ).toEqual(['e']);
  });
});

describe('vaultHeldKindFilters', () => {
  it('is All only when the vault is empty', () => {
    expect(vaultHeldKindFilters([])).toEqual(['all']);
  });

  it('keeps All plus held kinds in Market order and aliases music', () => {
    expect(
      vaultHeldKindFilters([
        { mediumKind: 'ticket' },
        { mediumKind: 'music' },
        { mediumKind: 'writing' },
        { mediumKind: null },
      ])
    ).toEqual(['all', 'writing', 'audio', 'ticket']);
  });

  it('keeps a deep-linked kind on the rail when nothing of that kind is held', () => {
    expect(
      vaultHeldKindFilters([{ mediumKind: 'audio' }], 'membership')
    ).toEqual(['all', 'audio', 'membership']);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  E2E_ARTICLES_WINDOW_COUNT,
  e2eGraphStubsAllowed,
  e2eDropCollectionRow,
  e2eDropCurrentRows,
  e2eDropsCoverCatalogRows,
  e2eEventsCatalogRows,
  e2eGuildCurrentRows,
  e2eGuildFeedStubRows,
  e2eGuildMemberRows,
  e2eHubCatalogRows,
  e2eMarketShopCatalogRows,
  e2eSeriesCatalogRows,
  e2eVaultCollectionRows,
  e2eVaultOwnedRows,
  e2eDiscoverArticleRows,
  e2eDiscoverHashtagRows,
  e2eDiscoverMovingHubAppRows,
  e2eDiscoverMovingHubStatsRows,
  e2eDiscoverMovingPostRows,
  e2eDiscoverMovingProfileRows,
  e2eDiscoverTickerRows,
  e2eWritingDropRow,
  e2eWritingReaderRows,
  e2eWritingShelfRows,
  extractGraphQuery,
  extractGraphRequest,
  isAppCatalogQuery,
  isCollectionCurrentQuery,
  isCreatorCatalogQuery,
  isE2eWritingShelfCookie,
  isGraphQueryRequest,
  isGroupFeedQuery,
  isGroupsByIdsQuery,
  isMarketShopCatalogQuery,
  isPortfolioFaceBatchQuery,
  parseE2eGraphCookie,
  resolveE2eGraphStub,
  serializeE2eGraphCookie,
} from './e2e-graph-stubs';

describe('e2eGraphStubsAllowed', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('allows stubs outside production', () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('E2E_GRAPH_STUBS', '');
    expect(e2eGraphStubsAllowed()).toBe(true);
  });

  it('blocks production without the server flag', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('E2E_GRAPH_STUBS', '');
    expect(e2eGraphStubsAllowed()).toBe(false);
  });

  it('allows production when CI sets E2E_GRAPH_STUBS=1', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('E2E_GRAPH_STUBS', '1');
    expect(e2eGraphStubsAllowed()).toBe(true);
  });
});

describe('parseE2eGraphCookie', () => {
  it('reads catalog=night-roads and catalog=empty', () => {
    expect(parseE2eGraphCookie('catalog=night-roads')).toEqual({
      catalog: 'night-roads',
    });
    expect(parseE2eGraphCookie('catalog=empty')).toEqual({ catalog: 'empty' });
  });

  it('reads vault=default and combined catalog+vault', () => {
    expect(parseE2eGraphCookie('vault=default')).toEqual({ vault: 'default' });
    expect(parseE2eGraphCookie('catalog=night-roads&vault=default')).toEqual({
      catalog: 'night-roads',
      vault: 'default',
    });
    expect(
      serializeE2eGraphCookie({ catalog: 'empty', vault: 'many-creators' })
    ).toBe('catalog=empty&vault=many-creators');
  });

  it('reads actor=delegate for permalink attribution fixtures', () => {
    expect(parseE2eGraphCookie('actor=delegate')).toEqual({
      actor: 'delegate',
    });
    expect(
      serializeE2eGraphCookie({ writing: 'reader', actor: 'delegate' })
    ).toBe('writing=reader&actor=delegate');
  });

  it('reads hub=catalog and hub=held', () => {
    expect(parseE2eGraphCookie('hub=catalog')).toEqual({ hub: 'catalog' });
    expect(parseE2eGraphCookie('hub=held')).toEqual({ hub: 'held' });
    expect(parseE2eGraphCookie('hub=approval')).toEqual({ hub: 'approval' });
  });

  it('reads drop=default and drop=held', () => {
    expect(parseE2eGraphCookie('drop=default')).toEqual({ drop: 'default' });
    expect(parseE2eGraphCookie('drop=held')).toEqual({ drop: 'held' });
    expect(serializeE2eGraphCookie({ market: 'shop', drop: 'default' })).toBe(
      'market=shop&drop=default'
    );
  });

  it('reads drops=covers', () => {
    expect(parseE2eGraphCookie('drops=covers')).toEqual({ drops: 'covers' });
    expect(serializeE2eGraphCookie({ drops: 'covers' })).toBe('drops=covers');
    expect(parseE2eGraphCookie('drops=list')).toEqual({});
  });

  it('reads discover=lists', () => {
    expect(parseE2eGraphCookie('discover=lists')).toEqual({
      discover: 'lists',
    });
    expect(serializeE2eGraphCookie({ discover: 'lists' })).toBe(
      'discover=lists'
    );
    expect(parseE2eGraphCookie('discover=live')).toEqual({});
  });

  it('reads market=shop and combined catalog+market', () => {
    expect(parseE2eGraphCookie('market=shop')).toEqual({ market: 'shop' });
    expect(parseE2eGraphCookie('market=live-first')).toEqual({
      market: 'live-first',
    });
    expect(parseE2eGraphCookie('market=dollar')).toEqual({ market: 'dollar' });
    expect(serializeE2eGraphCookie({ catalog: 'empty', market: 'shop' })).toBe(
      'catalog=empty&market=shop'
    );
  });

  it('reads guild=empty and combined hub+guild', () => {
    expect(parseE2eGraphCookie('guild=empty')).toEqual({ guild: 'empty' });
    expect(parseE2eGraphCookie('guild=owner')).toEqual({ guild: 'owner' });
    expect(parseE2eGraphCookie('hub=catalog&guild=empty')).toEqual({
      hub: 'catalog',
      guild: 'empty',
    });
    expect(serializeE2eGraphCookie({ catalog: 'empty', guild: 'member' })).toBe(
      'catalog=empty&guild=member'
    );
  });

  it('reads guildFeed=alice only as that fixture', () => {
    expect(parseE2eGraphCookie('guildFeed=alice')).toEqual({
      guildFeed: 'alice',
    });
    expect(parseE2eGraphCookie('guild=member&guildFeed=alice')).toEqual({
      guild: 'member',
      guildFeed: 'alice',
    });
    expect(parseE2eGraphCookie('guildFeed=rows')).toEqual({});
    expect(
      serializeE2eGraphCookie({ guild: 'member', guildFeed: 'alice' })
    ).toBe('guild=member&guildFeed=alice');
  });

  it('reads writing=shelf', () => {
    expect(parseE2eGraphCookie('writing=shelf')).toEqual({ writing: 'shelf' });
    expect(
      serializeE2eGraphCookie({ catalog: 'empty', writing: 'shelf' })
    ).toBe('catalog=empty&writing=shelf');
    expect(isE2eWritingShelfCookie('writing=shelf')).toBe(true);
    expect(isE2eWritingShelfCookie('writing=reader')).toBe(true);
    expect(parseE2eGraphCookie('writing=reader')).toEqual({
      writing: 'reader',
    });
    expect(parseE2eGraphCookie('writing=shelf&writingGone=print')).toEqual({
      writing: 'shelf',
      writingGone: 'print',
    });
    expect(parseE2eGraphCookie('articles=list')).toEqual({ articles: 'list' });
    expect(serializeE2eGraphCookie({ articles: 'list' })).toBe('articles=list');
    expect(isE2eWritingShelfCookie('catalog=empty')).toBe(false);
  });

  it('ignores missing or unknown values', () => {
    expect(parseE2eGraphCookie(null)).toEqual({});
    expect(parseE2eGraphCookie('catalog=vault')).toEqual({});
    expect(parseE2eGraphCookie('vault=catalog')).toEqual({});
    expect(parseE2eGraphCookie('guild=catalog')).toEqual({});
    expect(parseE2eGraphCookie('market=catalog')).toEqual({});
    expect(parseE2eGraphCookie('drop=shop')).toEqual({});
    expect(parseE2eGraphCookie('writing=vault')).toEqual({});
    expect(parseE2eGraphCookie('')).toEqual({});
  });
});

describe('resolveE2eGraphStub', () => {
  const catalogQuery = 'query ScarcesCollectionsCurrent($limit: Int!) { x }';
  const byIdsQuery =
    'query ScarcesCollectionsCurrentByIds($ids: [String!]!) { x }';

  it('returns Night Roads rows for the creator catalog query', () => {
    const stub = resolveE2eGraphStub({
      query: catalogQuery,
      cookieValue: 'catalog=night-roads',
    });
    expect(stub?.data.scarcesCollectionsCurrent).toEqual(
      e2eSeriesCatalogRows('night-roads')
    );
  });

  it('returns an empty profile feed for the links face', () => {
    expect(
      resolveE2eGraphStub({
        query: 'query PostsFeed { postsFeed { postId } }',
        cookieValue: 'profile=links',
      })
    ).toEqual({ data: { postsFeed: [] } });
  });

  it('answers the portfolio face batch from the same profile fixture', () => {
    const query = `query PortfolioFaceBatch($id: String!) {
      profilesCurrent { field value }
      postsCurrentAggregate { aggregate { count } }
      longformPosts: postsCurrent { value }
    }`;
    expect(isPortfolioFaceBatchQuery(query)).toBe(true);
    const links = resolveE2eGraphStub({
      query,
      variables: { id: 'alice.testnet' },
      cookieValue: 'profile=links',
    });
    const rows = links?.data.profilesCurrent as Array<{
      field: string;
      value: string;
    }>;
    expect(
      rows?.some((row) => row.field === 'name' && row.value === 'Link Face')
    ).toBe(true);
    expect(rows?.some((row) => row.field === 'links')).toBe(true);
    expect(
      resolveE2eGraphStub({
        query,
        variables: { id: 'alice.testnet' },
      })
    ).toBeNull();

    const signature = resolveE2eGraphStub({
      query,
      variables: { id: 'greenghost.onsocial.testnet' },
      cookieValue: 'profile=signature',
    });
    const pages = signature?.data.pagesCurrent as Array<{ value: string }>;
    expect(JSON.parse(pages?.[0]?.value ?? '{}')).toEqual({
      mood: { id: 'signature', since: 1 },
      moodUnlocks: { signature: { since: 1 } },
    });

    const writing = resolveE2eGraphStub({
      query,
      variables: { id: 'alice.testnet' },
      cookieValue: 'profile=links&writing=shelf',
    });
    const writingRows = writing?.data.profilesCurrent as Array<{
      field: string;
      value: string;
    }>;
    expect(
      writingRows?.some(
        (row) => row.field === 'name' && row.value === 'Link Face'
      )
    ).toBe(true);
    const longform = writing?.data.longformPosts as Array<{ value: string }>;
    expect(longform?.some((row) => row.value.includes('Night drive'))).toBe(
      true
    );
  });

  it('returns an empty catalog when opted in', () => {
    expect(
      resolveE2eGraphStub({
        query: catalogQuery,
        cookieValue: 'catalog=empty',
      })
    ).toEqual({ data: { scarcesCollectionsCurrent: [] } });
  });

  it('does not stub ByIds or requests without a catalog cookie', () => {
    expect(
      resolveE2eGraphStub({
        query: byIdsQuery,
        cookieValue: 'catalog=night-roads',
      })
    ).toBeNull();
    expect(
      resolveE2eGraphStub({
        query: catalogQuery,
        cookieValue: null,
      })
    ).toBeNull();
  });

  it('returns default vault owned + ByIds rows when opted in', () => {
    const ownedQuery = 'query ScarcesOwnedBy($ownerId: String!) { x }';
    expect(
      resolveE2eGraphStub({
        query: ownedQuery,
        cookieValue: 'vault=default',
      })?.data.scarcesTokenOwners
    ).toEqual(e2eVaultOwnedRows('default'));
    expect(
      resolveE2eGraphStub({
        query: byIdsQuery,
        cookieValue: 'vault=default',
      })?.data.scarcesCollectionsCurrent
    ).toEqual(e2eVaultCollectionRows('default'));
    expect(
      resolveE2eGraphStub({
        query: ownedQuery,
        cookieValue: 'catalog=night-roads',
      })
    ).toBeNull();
  });

  it('matches creator catalog operation names the same way e2e routes do', () => {
    expect(isCreatorCatalogQuery(catalogQuery)).toBe(true);
    expect(isCreatorCatalogQuery(byIdsQuery)).toBe(false);
  });

  it('extracts the query string from a JSON body', () => {
    expect(extractGraphQuery(JSON.stringify({ query: catalogQuery }))).toBe(
      catalogQuery
    );
    expect(extractGraphQuery('')).toBe('');
    expect(
      extractGraphRequest(
        JSON.stringify({ query: catalogQuery, variables: { appId: 'e2e-hub' } })
      )
    ).toEqual({
      query: catalogQuery,
      variables: { appId: 'e2e-hub' },
    });
  });

  it('returns hub catalog rows for an appId collectionsCurrent query', () => {
    expect(
      resolveE2eGraphStub({
        query: catalogQuery,
        variables: { appId: 'e2e-hub' },
        cookieValue: 'hub=catalog',
      })?.data.scarcesCollectionsCurrent
    ).toEqual(e2eHubCatalogRows('catalog'));
    expect(isAppCatalogQuery(catalogQuery, { appId: 'e2e-hub' })).toBe(true);
    expect(
      resolveE2eGraphStub({
        query: catalogQuery,
        variables: { creatorId: 'alice.near' },
        cookieValue: 'catalog=night-roads&hub=catalog',
      })?.data.scarcesCollectionsCurrent
    ).toEqual(e2eSeriesCatalogRows('night-roads'));
  });

  it('returns the hub app row when opted in', () => {
    expect(
      resolveE2eGraphStub({
        query: 'query ScarcesAppRow($appId: String!) { x }',
        cookieValue: 'hub=catalog',
      })?.data.scarcesApps
    ).toHaveLength(1);
  });

  it('returns Audit Guild rows for GroupsByIds when opted in', () => {
    const groupsQuery =
      'query GroupsByIds($ids: [String!]!, $limit: Int!) { x }';
    expect(isGroupsByIdsQuery(groupsQuery)).toBe(true);
    expect(
      resolveE2eGraphStub({
        query: groupsQuery,
        cookieValue: 'guild=empty',
      })?.data.groupsCurrent
    ).toEqual(e2eGuildCurrentRows('empty'));
    expect(
      resolveE2eGraphStub({
        query: groupsQuery,
        cookieValue: 'guild=missing',
      })
    ).toEqual({ data: { groupsCurrent: [] } });
    expect(
      resolveE2eGraphStub({
        query: groupsQuery,
        cookieValue: null,
      })
    ).toBeNull();
    expect(
      resolveE2eGraphStub({
        query: 'query GroupMembersOf($groupId: String!) { x }',
        cookieValue: 'guild=member',
      })?.data.groupMembersCurrent
    ).toEqual(e2eGuildMemberRows('member'));
  });

  it('keeps GroupFeed empty for guild=member unless guildFeed=alice is set', () => {
    const feedQuery =
      'query GroupFeed($groupId: String!) { postsCurrent { postId } }';
    expect(isGroupFeedQuery(feedQuery)).toBe(true);
    expect(
      resolveE2eGraphStub({
        query: feedQuery,
        cookieValue: 'guild=member',
      })
    ).toEqual({ data: { postsCurrent: [] } });
    expect(
      resolveE2eGraphStub({
        query: feedQuery,
        cookieValue: 'guild=member&guildFeed=alice',
      })?.data.postsCurrent
    ).toEqual(e2eGuildFeedStubRows());
    expect(
      resolveE2eGraphStub({
        query: feedQuery,
        cookieValue: 'guildFeed=alice',
      })
    ).toBeNull();
  });

  it('returns Night Drive shop rows for the market creator catalog', () => {
    const catalogQuery = 'query ScarcesCollectionsCurrent($limit: Int!) { x }';
    expect(
      isMarketShopCatalogQuery(catalogQuery, {
        creatorId: 'e2e.market.testnet',
      })
    ).toBe(true);
    expect(
      resolveE2eGraphStub({
        query: catalogQuery,
        variables: { creatorId: 'e2e.market.testnet' },
        cookieValue: 'market=shop',
      })?.data.scarcesCollectionsCurrent
    ).toEqual(e2eMarketShopCatalogRows('shop'));
    expect(
      resolveE2eGraphStub({
        query: catalogQuery,
        variables: { creatorId: 'alice.near' },
        cookieValue: 'market=shop',
      })
    ).toBeNull();
    expect(
      resolveE2eGraphStub({
        query: 'query ScarcesActiveListings($limit: Int!) { x }',
        cookieValue: 'market=shop-empty',
      })
    ).toEqual({ data: { scarcesActiveListings: [] } });
    expect(
      resolveE2eGraphStub({
        query: 'query ScarcesActiveListings($limit: Int!) { x }',
        cookieValue: 'market=live-first',
      })?.data.scarcesActiveListings
    ).toHaveLength(2);
    expect(
      resolveE2eGraphStub({
        query:
          'query ScarcesActiveListings($limit: Int!, $search: String!) { x }',
        variables: { search: '%e2e-catalog-thumb%' },
        cookieValue: 'market=live-first',
      })?.data.scarcesActiveListings
    ).toHaveLength(0);
    expect(
      resolveE2eGraphStub({
        query:
          'query ScarcesActiveListings($limit: Int!, $search: String!) { x }',
        variables: { search: '%e2e-live-first%' },
        cookieValue: 'market=live-first',
      })?.data.scarcesActiveListings
    ).toHaveLength(2);
    expect(
      resolveE2eGraphStub({
        query: 'query ScarcesActiveListings($limit: Int!) { x }',
        cookieValue: 'market=dollar',
      })?.data.scarcesActiveListings
    ).toEqual([
      expect.objectContaining({
        title: 'The Secret Life of Cats',
        usdE6: '1000000',
        price: '1',
      }),
    ]);
  });

  it('returns Night Drive for ScarcesCollectionCurrent when opted in', () => {
    const dropQuery =
      'query ScarcesCollectionCurrent($collectionId: String!) { x }';
    const catalogQuery = 'query ScarcesCollectionsCurrent($limit: Int!) { x }';
    expect(isCollectionCurrentQuery(dropQuery)).toBe(true);
    expect(isCollectionCurrentQuery(catalogQuery)).toBe(false);
    expect(
      resolveE2eGraphStub({
        query: dropQuery,
        variables: { collectionId: 'night-drive' },
        cookieValue: 'drop=default',
      })?.data.scarcesCollectionsCurrent
    ).toEqual(e2eDropCurrentRows('default', 'night-drive'));
    expect(
      resolveE2eGraphStub({
        query: dropQuery,
        variables: { collectionId: 'no-such-drop' },
        cookieValue: 'drop=default',
      })
    ).toEqual({ data: { scarcesCollectionsCurrent: [] } });
    expect(
      resolveE2eGraphStub({
        query: dropQuery,
        variables: { collectionId: 'night-drive' },
        cookieValue: null,
      })
    ).toBeNull();
    expect(
      resolveE2eGraphStub({
        query: catalogQuery,
        variables: { creatorId: 'alice.near' },
        cookieValue: 'drop=default',
      })
    ).toBeNull();
  });

  it('returns Discover ticker and hashtag rows when opted in', () => {
    expect(
      resolveE2eGraphStub({
        query: 'query TrendingTickers($limit: Int!) { tickerCounts }',
        cookieValue: 'discover=lists',
      })
    ).toEqual({ data: { tickerCounts: e2eDiscoverTickerRows() } });
    expect(
      resolveE2eGraphStub({
        query: 'query TrendingHashtags($limit: Int!) { hashtagCounts }',
        cookieValue: 'discover=lists',
      })
    ).toEqual({ data: { hashtagCounts: e2eDiscoverHashtagRows() } });
    expect(
      resolveE2eGraphStub({
        query: 'query TrendingTickers($limit: Int!) { tickerCounts }',
      })
    ).toBeNull();
    expect(
      resolveE2eGraphStub({
        query: 'query Feed { postsFeed }',
        cookieValue: 'discover=lists',
      })
    ).toEqual({ data: { postsFeed: e2eDiscoverMovingPostRows() } });
    expect(
      resolveE2eGraphStub({
        query:
          'query ProfileStatsBatch($ids: [String!]!, $limit: Int!) { profileSearch }',
        variables: { ids: ['dir-000.testnet'] },
        cookieValue: 'discover=lists',
      })
    ).toEqual({
      data: {
        profileSearch: e2eDiscoverMovingProfileRows(['dir-000.testnet']),
        profileKinds: [],
      },
    });
    expect(
      resolveE2eGraphStub({
        query: 'query MovingHubStats($limit: Int!) { scarcesAppStats }',
        cookieValue: 'discover=lists',
      })
    ).toEqual({ data: { scarcesAppStats: e2eDiscoverMovingHubStatsRows() } });
    expect(
      resolveE2eGraphStub({
        query:
          'query RankedHubApps($ids: [String!]!, $limit: Int!) { scarcesApps }',
        cookieValue: 'discover=lists',
      })
    ).toEqual({ data: { scarcesApps: e2eDiscoverMovingHubAppRows() } });
  });

  it('returns Writing shelf articles when opted in', () => {
    expect(
      resolveE2eGraphStub({
        query: 'query Posts($author: String!, $limit: Int!) { postsFeed }',
        cookieValue: 'writing=shelf',
      })
    ).toEqual({ data: { postsFeed: e2eWritingShelfRows() } });
    expect(
      resolveE2eGraphStub({
        query:
          'query PersonalPost($accountId: String!, $postId: String!) { postsCurrent }',
        variables: { accountId: 'alice.testnet', postId: 'night' },
        cookieValue: 'writing=shelf',
      })?.data.postsCurrent
    ).toEqual([e2eWritingShelfRows()[0]]);
    expect(
      resolveE2eGraphStub({
        query:
          'query PersonalPost($accountId: String!, $postId: String!) { postsCurrent }',
        variables: { accountId: 'alice.testnet', postId: 'print' },
        cookieValue: 'writing=shelf&writingGone=print',
      })?.data.postsCurrent
    ).toEqual([]);
    expect(
      resolveE2eGraphStub({
        query:
          'query PersonalPostLatestTombstone($path: String!) { dataUpdates }',
        variables: { path: 'alice.testnet/post/print' },
        cookieValue: 'writing=shelf&writingGone=print',
      })?.data.dataUpdates
    ).toEqual([{ blockHeight: 220, operation: 'remove' }]);
    expect(
      resolveE2eGraphStub({
        query:
          'query DeleteGuardPostEarliestSet($path: String!) { dataUpdates }',
        variables: { path: 'alice.testnet/post/print' },
        cookieValue: 'writing=shelf',
      })?.data.dataUpdates
    ).toEqual([{ blockHeight: 200, operation: 'set' }]);
    expect(
      resolveE2eGraphStub({
        query:
          'query DeleteGuardScarcesCollectionsByPath($sourcePostPath: String!) { scarcesCollectionsCurrent }',
        variables: { sourcePostPath: 'alice.testnet/post/print' },
        cookieValue: 'writing=shelf',
      })?.data.scarcesCollectionsCurrent
    ).toEqual([]);
    expect(
      resolveE2eGraphStub({
        query:
          'query DeleteGuardScarcesCollectionsByPath($sourcePostPath: String!) { scarcesCollectionsCurrent }',
        variables: { sourcePostPath: 'alice.testnet/post/night' },
        cookieValue: 'writing=shelf',
      })?.data.scarcesCollectionsCurrent
    ).toEqual([e2eWritingDropRow()]);
    expect(
      resolveE2eGraphStub({
        query:
          'query DeleteGuardScarcesCollectionsByCreator($creatorId: String!) { scarcesCollectionsCurrent }',
        variables: { creatorId: 'alice.testnet' },
        cookieValue: 'writing=shelf',
      })?.data.scarcesCollectionsCurrent
    ).toEqual([e2eWritingDropRow()]);
    expect(
      resolveE2eGraphStub({
        query:
          'query DeleteGuardScarcesListingsByPath($sourcePostPath: String!) { scarcesActiveListings }',
        variables: { sourcePostPath: 'alice.testnet/post/print' },
        cookieValue: 'writing=shelf',
      })?.data.scarcesActiveListings
    ).toEqual([]);
    expect(
      resolveE2eGraphStub({
        query:
          'query DeleteGuardScarcesListingsByAuthor($author: String!) { scarcesActiveListings }',
        variables: { author: 'alice.testnet' },
        cookieValue: 'writing=shelf',
      })?.data.scarcesActiveListings
    ).toEqual([]);
    expect(
      resolveE2eGraphStub({
        query: 'query Posts($author: String!, $limit: Int!) { postsFeed }',
        cookieValue: 'writing=reader',
      })?.data.postsFeed
    ).toEqual(e2eWritingReaderRows());
    expect(
      resolveE2eGraphStub({
        query: 'query DiscoverArticles { articlesSearch }',
        cookieValue: 'articles=list',
      })?.data.articlesSearch
    ).toEqual(e2eDiscoverArticleRows());
    expect(
      resolveE2eGraphStub({
        query: 'query ProfileStatsBatch { profileSearch profileKinds }',
        cookieValue: 'articles=list',
      })?.data.profileSearch
    ).toEqual([{ accountId: 'alice.testnet', name: 'Alice', avatar: null }]);
    expect(
      resolveE2eGraphStub({
        query: 'query IndexedPostsByRefs { postsCurrent }',
        cookieValue: 'articles=list',
      })?.data.postsCurrent
    ).toHaveLength(4);
    expect(
      resolveE2eGraphStub({
        query: 'query Posts($author: String!, $limit: Int!) { postsFeed }',
        cookieValue: null,
      })
    ).toBeNull();
  });

  it('paginates the Articles window fixture across the cursor', () => {
    const first = resolveE2eGraphStub({
      query: 'query DiscoverArticles { articlesSearch }',
      cookieValue: 'articles=window',
    })?.data.articlesSearch as Array<{ blockHeight: number; postId: string }>;
    expect(first).toHaveLength(25);
    expect(first[0]?.postId).toBe('e2e-win-article-1');
    const cursor = first[23]!;
    const rest = resolveE2eGraphStub({
      query: 'query DiscoverArticles { articlesSearch }',
      variables: { before: cursor.blockHeight, beforeId: cursor.postId },
      cookieValue: 'articles=window',
    })?.data.articlesSearch as Array<{ blockHeight: number; postId: string }>;
    expect(rest).toHaveLength(E2E_ARTICLES_WINDOW_COUNT - 24);
    expect(rest[0]?.postId).toBe('e2e-win-article-25');
    expect(
      resolveE2eGraphStub({
        query: 'query ProfileStatsBatch { profileSearch profileKinds }',
        cookieValue: 'articles=window',
      })?.data.profileSearch
    ).toEqual([{ accountId: 'alice.testnet', name: 'Alice', avatar: null }]);
  });

  it('returns a two-dollar ticket for the Events list', () => {
    const rows = resolveE2eGraphStub({
      query: catalogQuery,
      cookieValue: 'drops=events',
    })?.data.scarcesCollectionsCurrent as ReturnType<
      typeof e2eEventsCatalogRows
    >;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      collectionId: 'gate-pass',
      kind: 'ticket',
      mediumKind: 'ticket',
      price: '0',
      usdE6: '2000000',
      title: 'Gate Pass',
    });
    expect(rows[0]?.extraJson).toContain('lisbon');
  });

  it('returns a live coupon drop for Redeem E2E', () => {
    const row = e2eDropCollectionRow('counter-coupon');
    expect(row).toMatchObject({
      collectionId: 'counter-coupon',
      kind: 'coupon',
      mediumKind: 'coupon',
      title: 'Counter Coupon',
      maxRedeems: 1,
    });
    expect(row.extraJson).toContain('"kind":"coupon"');
  });

  it('returns audio, writing, and art rows for the Drops list', () => {
    expect(
      resolveE2eGraphStub({
        query: catalogQuery,
        cookieValue: 'drops=covers',
      })?.data.scarcesCollectionsCurrent
    ).toEqual(e2eDropsCoverCatalogRows());
    expect(
      resolveE2eGraphStub({
        query: 'query ScarcesCollectionCurrent($collectionId: String!) { x }',
        variables: { collectionId: 'chapter-one' },
        cookieValue: 'drops=covers',
      })?.data.scarcesCollectionsCurrent
    ).toEqual([
      e2eDropsCoverCatalogRows().find(
        (row) => row.collectionId === 'chapter-one'
      ),
    ]);
    expect(
      resolveE2eGraphStub({
        query: catalogQuery,
        cookieValue: null,
      })
    ).toBeNull();
  });

  it('gives a writing article its drop without a market row', () => {
    const cookieValue = 'writing=reader';
    const drop = resolveE2eGraphStub({
      query:
        'query ScarcesCollectionsCurrent { scarcesCollectionsCurrent { collectionId } }',
      variables: { sourcePostPath: 'alice.testnet/post/night' },
      cookieValue,
    });
    expect(drop?.data.scarcesCollectionsCurrent).toEqual([e2eWritingDropRow()]);
    expect(
      resolveE2eGraphStub({
        query:
          'query ScarcesCollectionCurrent { scarcesCollectionsCurrent { collectionId } }',
        variables: { collectionId: 'night-essay' },
        cookieValue,
      })?.data.scarcesCollectionsCurrent
    ).toEqual([e2eWritingDropRow()]);
    expect(
      resolveE2eGraphStub({
        query: 'query ScarcesEvents { scarcesEvents { tokenId } }',
        cookieValue,
      })?.data.scarcesEvents
    ).toEqual([]);
    expect(
      resolveE2eGraphStub({
        query:
          'query ScarcesActiveListings { scarcesActiveListings { listingId } }',
        cookieValue,
      })?.data.scarcesActiveListings
    ).toEqual([]);
  });

  it('recognizes gateway and BFF graph/query POSTs', () => {
    expect(
      isGraphQueryRequest('https://testnet.onsocial.id/graph/query', {
        method: 'POST',
      })
    ).toBe(true);
    expect(
      isGraphQueryRequest('http://localhost:3099/api/onapi/graph/query', {
        method: 'POST',
      })
    ).toBe(true);
    expect(
      isGraphQueryRequest('/api/onapi/graph/query', { method: 'GET' })
    ).toBe(false);
  });
});

describe('profile=signature page config stub', () => {
  it('seeds Signature mood and its unlock on PageConfig', () => {
    expect(parseE2eGraphCookie('profile=signature')).toEqual({
      profile: 'signature',
    });
    const stub = resolveE2eGraphStub({
      query:
        'query PageConfig($accountId: String!, $dataId: String!) { pagesCurrent { value } }',
      variables: { accountId: 'greenghost.onsocial.testnet', dataId: 'main' },
      cookieValue: 'profile=signature',
    });
    const rows = stub?.data.pagesCurrent as Array<{ value: string }>;
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]?.value ?? '{}')).toEqual({
      mood: { id: 'signature', since: 1 },
      moodUnlocks: { signature: { since: 1 } },
    });
  });
});

describe('thread=alpha reply stub', () => {
  it('returns the nested alpha reply for RepliesByPath', () => {
    const stub = resolveE2eGraphStub({
      query:
        'query RepliesByPath($parentPath: String!) { threadReplies(where: {parentPath: {_eq: $parentPath}}) { replyId } }',
      variables: { parentPath: 'alice.near/post/alpha-post' },
      cookieValue: 'thread=alpha',
    });
    const rows = stub?.data.threadReplies as Array<{ value: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.value).toContain('Nested reply opened from alpha');
    expect(
      resolveE2eGraphStub({
        query: 'query RepliesByPath { threadReplies { replyId } }',
        cookieValue: '',
      })
    ).toBeNull();
  });

  it('returns thread_page rows for the alpha cookie', () => {
    const stub = resolveE2eGraphStub({
      query:
        'query ThreadPage($anchor: String!) { threadPage(args: {anchor_path: $anchor}) { postId } }',
      variables: { anchor: 'alice.near/post/alpha-post' },
      cookieValue: 'thread=alpha',
    });
    const rows = stub?.data.threadPage as Array<{ postId: string }>;
    expect(rows.map((row) => row.postId)).toEqual([
      'alpha-post',
      'nested-reply',
    ]);
  });
});

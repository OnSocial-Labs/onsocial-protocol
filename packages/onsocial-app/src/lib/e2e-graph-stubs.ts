/**
 * Playwright GraphQL fixtures. Real production deploys never set
 * `E2E_GRAPH_STUBS`, so cookie-selected stubs stay inert there.
 * CI / local e2e set the flag at process start (not `NEXT_PUBLIC_`).
 *
 * Tests opt in with cookie `onsocial.e2e.graph`
 * (`catalog=night-roads`, `vault=default`, `hub=catalog`, `guild=empty`,
 * `market=shop`, `market=window`, `market=dollar`, `drop=default`, `drops=covers`, `drops=events`, `drops=window`, `writing=shelf`, `writing=reader`, `writingGone=print`, `articles=window`, `discover=lists`, `guildFeed=alice`, `actor=delegate`, or combined).
 * No cookie → live indexer / existing `page.route` only (SSR miss still works).
 */

export const E2E_GRAPH_COOKIE = 'onsocial.e2e.graph';
export const E2E_VAULT_OWNER = 'greenghost.onsocial.testnet';
export const E2E_HUB_ID = 'e2e-hub';
export const E2E_HUB_TITLE = 'Audit Hub';
export const E2E_HUB_OWNER = 'alice.near';
export const E2E_HUB_CREATOR_B = 'bob.near';
export const E2E_GUILD_ID = 'audit-guild';
export const E2E_GUILD_TITLE = 'Audit Guild';
/** Stored name embeds a raw id so the hero must clean it. */
export const E2E_GUILD_STORED_NAME = `${E2E_GUILD_TITLE} grp_md_perm_1779813274071_ojf237`;
export const E2E_GUILD_OWNER = 'alice.near';
export const E2E_MARKET_CREATOR = 'e2e.market.testnet';
export const E2E_MARKET_LIVE_ASK = 'e2e-live-first Live Ask';
export const E2E_MARKET_ENDED_LOT = 'e2e-live-first Ended Lot';
export const E2E_PROFILE_ACCOUNT = 'banner-e2e.testnet';
export const E2E_PROFILE_BANNER_CID =
  'bafkreihnbre4v4i7wpwxsepdmxbm6dy7zhyb5cw7dds6x6jz7fr6lin5ni';

export type E2eGraphCatalog = 'night-roads' | 'empty';
/** `unseeded` paints like a failed server chain read; the browser gets the default vault. */
export type E2eGraphVault = 'default' | 'many-creators' | 'empty' | 'unseeded';
export type E2eGraphHub = 'catalog' | 'empty' | 'held' | 'staff' | 'approval';
export type E2eGraphGuild = 'empty' | 'missing' | 'member' | 'banned' | 'owner';
export type E2eGraphMarket =
  | 'shop'
  | 'shop-empty'
  | 'live-first'
  | 'window'
  | 'dollar';
export type E2eGraphDrop = 'default' | 'held' | 'missing';
export type E2eGraphDrops = 'covers' | 'events' | 'window';
export type E2eGraphWriting = 'shelf' | 'reader' | 'empty';
export type E2eGraphArticles = 'list' | 'window';
/** Discover Topics / Tickers / Moving rows so e2e can assert the lists without a live indexer. */
export type E2eGraphDiscover = 'lists';
/** SSR profile shell fixture — `banner` carries a CDN banner image. `links` is a face with social icons. `book` pins Chapter One on that banner face. `signature` seeds Signature mood and its unlock. `cover` is avatar-as-banner cover mode. `minimal` is heroSource none. `video` is a banner video with a poster. `org` is an organization with an industry line. `signals` paints all six face stats. `signals-partial` hides zero counts. `signals-unranked` keeps reputation with no rank. `signals-zero` is the compact fallback line. */
export type E2eGraphProfile =
  | 'banner'
  | 'links'
  | 'book'
  | 'song'
  | 'dao-standing'
  | 'signature'
  | 'pin'
  | 'cover'
  | 'minimal'
  | 'video'
  | 'org'
  | 'signals'
  | 'signals-partial'
  | 'signals-unranked'
  | 'signals-zero';
export type E2eDropCollectionId =
  | 'night-drive'
  | 'chapter-one'
  | 'quiet-print'
  | 'gate-pass'
  | 'counter-coupon'
  | 'postcard-note';

export type E2eGraphCookieValue = {
  catalog?: E2eGraphCatalog;
  vault?: E2eGraphVault;
  hub?: E2eGraphHub;
  guild?: E2eGraphGuild;
  market?: E2eGraphMarket;
  drop?: E2eGraphDrop;
  drops?: E2eGraphDrops;
  writing?: E2eGraphWriting;
  /** Proven-deleted writing permalink: postsCurrent miss + tombstone remove. */
  writingGone?: string;
  articles?: E2eGraphArticles;
  discover?: E2eGraphDiscover;
  profile?: E2eGraphProfile;
  /**
   * Phone feed scroll-lock fixture. WebKit does not hand every graph POST to
   * Playwright, so the reply page has to be answered here when it reaches
   * the app (`E2E_GRAPH_STUBS=1`).
   */
  thread?: 'alpha';
  /**
   * Alice guild post on GroupFeed. Only applies together with `guild`.
   * `guild` alone keeps the empty SSR feed.
   */
  guildFeed?: 'alice';
  /** Stamp a delegate `actorId` on writing SSR rows. */
  actor?: 'delegate';
};

/** Delegate signer used by permalink attribution fixtures. */
export const E2E_DELEGATE_ACTOR = 'pat.delegate.testnet';

const TWO_NEAR_YOCTO = '2000000000000000000000000';
const ONE_NEAR_YOCTO = '1000000000000000000000000';
const SIX_TENTHS_NEAR_YOCTO = '600000000000000000000000';
const NIGHT_ROADS = { id: 'night-roads', title: 'Night Roads' };
const FIXTURE_CREATED_AT = 1_700_000_000_000;
const FIXTURE_ENDED_AT = 1_699_913_600_000;
const MANY_CREATORS = [
  'alice.near',
  'bob.near',
  'cara.near',
  'drew.near',
  'erin.near',
  'finn.near',
] as const;

export function e2eGraphStubsAllowed(): boolean {
  return (
    process.env.NODE_ENV !== 'production' || process.env.E2E_GRAPH_STUBS === '1'
  );
}

export function parseE2eGraphCookie(
  value: string | null | undefined
): E2eGraphCookieValue {
  if (!value?.trim()) return {};
  const params = new URLSearchParams(value.replace(/;/g, '&'));
  const parsed: E2eGraphCookieValue = {};
  const catalog = params.get('catalog');
  if (catalog === 'night-roads' || catalog === 'empty') {
    parsed.catalog = catalog;
  }
  const vault = params.get('vault');
  if (
    vault === 'default' ||
    vault === 'many-creators' ||
    vault === 'empty' ||
    vault === 'unseeded'
  ) {
    parsed.vault = vault;
  }
  const hub = params.get('hub');
  if (
    hub === 'catalog' ||
    hub === 'empty' ||
    hub === 'held' ||
    hub === 'staff' ||
    hub === 'approval'
  ) {
    parsed.hub = hub;
  }
  const guild = params.get('guild');
  if (
    guild === 'empty' ||
    guild === 'missing' ||
    guild === 'member' ||
    guild === 'banned' ||
    guild === 'owner'
  ) {
    parsed.guild = guild;
  }
  const market = params.get('market');
  if (
    market === 'shop' ||
    market === 'shop-empty' ||
    market === 'live-first' ||
    market === 'window' ||
    market === 'dollar'
  ) {
    parsed.market = market;
  }
  const drop = params.get('drop');
  if (drop === 'default' || drop === 'held' || drop === 'missing') {
    parsed.drop = drop;
  }
  const drops = params.get('drops');
  if (drops === 'covers' || drops === 'events' || drops === 'window') {
    parsed.drops = drops;
  }
  const writing = params.get('writing');
  if (writing === 'shelf' || writing === 'reader' || writing === 'empty') {
    parsed.writing = writing;
  }
  const writingGone = params.get('writingGone')?.trim();
  if (writingGone) parsed.writingGone = writingGone;
  const articles = params.get('articles');
  if (articles === 'list' || articles === 'window') parsed.articles = articles;
  if (params.get('discover') === 'lists') parsed.discover = 'lists';
  const profile = params.get('profile');
  if (
    profile === 'banner' ||
    profile === 'links' ||
    profile === 'book' ||
    profile === 'song' ||
    profile === 'dao-standing' ||
    profile === 'signature' ||
    profile === 'pin' ||
    profile === 'cover' ||
    profile === 'minimal' ||
    profile === 'video' ||
    profile === 'org' ||
    profile === 'signals' ||
    profile === 'signals-partial' ||
    profile === 'signals-unranked' ||
    profile === 'signals-zero'
  ) {
    parsed.profile = profile;
  }
  if (params.get('thread') === 'alpha') parsed.thread = 'alpha';
  if (params.get('guildFeed') === 'alice') parsed.guildFeed = 'alice';
  if (params.get('actor') === 'delegate') parsed.actor = 'delegate';
  return parsed;
}

export function isE2eWritingShelfCookie(
  value: string | null | undefined
): boolean {
  const writing = parseE2eGraphCookie(value).writing;
  return writing === 'shelf' || writing === 'reader' || writing === 'empty';
}

export function serializeE2eGraphCookie(opts: E2eGraphCookieValue): string {
  const params = new URLSearchParams();
  if (opts.catalog) params.set('catalog', opts.catalog);
  if (opts.vault) params.set('vault', opts.vault);
  if (opts.hub) params.set('hub', opts.hub);
  if (opts.guild) params.set('guild', opts.guild);
  if (opts.market) params.set('market', opts.market);
  if (opts.drop) params.set('drop', opts.drop);
  if (opts.drops) params.set('drops', opts.drops);
  if (opts.writing) params.set('writing', opts.writing);
  if (opts.writingGone) params.set('writingGone', opts.writingGone);
  if (opts.articles) params.set('articles', opts.articles);
  if (opts.discover) params.set('discover', opts.discover);
  if (opts.profile) params.set('profile', opts.profile);
  if (opts.thread) params.set('thread', opts.thread);
  if (opts.guildFeed) params.set('guildFeed', opts.guildFeed);
  if (opts.actor) params.set('actor', opts.actor);
  return params.toString();
}

export function isCreatorCatalogQuery(query: string): boolean {
  return (
    query.includes('ScarcesCollectionsCurrent') &&
    !query.includes('ScarcesCollectionsCurrentByIds')
  );
}

export function isCollectionsByIdsQuery(query: string): boolean {
  return query.includes('ScarcesCollectionsCurrentByIds');
}

export function isOwnedByQuery(query: string): boolean {
  return query.includes('ScarcesOwnedBy');
}

export function isActiveListingsQuery(query: string): boolean {
  return query.includes('ScarcesActiveListings');
}

export function isScarcesEventsQuery(query: string): boolean {
  return query.includes('ScarcesEvents');
}

export function isPostsFeedQuery(query: string): boolean {
  return query.includes('postsFeed');
}

export function isPostsCurrentQuery(query: string): boolean {
  return query.includes('postsCurrent') && !query.includes('postsFeed');
}

export function isCollectionCurrentQuery(query: string): boolean {
  return (
    query.includes('ScarcesCollectionCurrent') &&
    !query.includes('ScarcesCollectionsCurrent')
  );
}

export function isOwnsCollectionEditionQuery(query: string): boolean {
  return query.includes('OwnsCollectionEdition');
}

export function isAppRowQuery(query: string): boolean {
  return query.includes('ScarcesAppRow');
}

export function isAppStatsQuery(query: string): boolean {
  return query.includes('ScarcesAppStats');
}

export function isGroupsByIdsQuery(query: string): boolean {
  return query.includes('GroupsByIds');
}

export function isGroupFeedQuery(query: string): boolean {
  return query.includes('GroupFeed') || query.includes('FilteredGroupFeed');
}

/** Same card as `GUILD_E2E_FEED_ROWS`. One row so SSR and the helper cannot drift. */
export const E2E_GUILD_FEED_TEXT = 'Guild update from Alice.';

export function e2eGuildFeedStubRows() {
  return [
    {
      accountId: 'alice.testnet',
      postId: 'guild-loading',
      value: JSON.stringify({ text: E2E_GUILD_FEED_TEXT }),
      blockHeight: 1,
      blockTimestamp: 1_700_000_000_000,
      receiptId: 'guild-loading-e2e',
      isGroupContent: true,
      groupId: E2E_GUILD_ID,
      replyCount: 1,
    },
  ];
}

export function isGroupMembershipForQuery(query: string): boolean {
  return query.includes('GroupMembershipFor');
}

export function isGroupBannedOfQuery(query: string): boolean {
  return query.includes('GroupBannedOf');
}

export function isGroupMembersOfQuery(query: string): boolean {
  return query.includes('GroupMembersOf');
}

export function isGroupMemberCountsQuery(query: string): boolean {
  return query.includes('GroupMemberCounts');
}

export function isGroupPostCountQuery(query: string): boolean {
  return query.includes('GroupPostCount');
}

export function isProfileBatchQuery(query: string): boolean {
  return query.includes('ProfileStatsBatch') || query.includes('ProfileKinds');
}

export function extractGraphRequest(body: unknown): {
  query: string;
  variables: Record<string, unknown>;
} {
  if (typeof body !== 'string' || !body.trim()) {
    return { query: '', variables: {} };
  }
  try {
    const parsed = JSON.parse(body) as {
      query?: string;
      variables?: unknown;
    };
    const variables =
      parsed.variables &&
      typeof parsed.variables === 'object' &&
      !Array.isArray(parsed.variables)
        ? (parsed.variables as Record<string, unknown>)
        : {};
    return { query: String(parsed.query ?? ''), variables };
  } catch {
    return { query: body, variables: {} };
  }
}

export function extractGraphQuery(body: unknown): string {
  return extractGraphRequest(body).query;
}

export function isAppCatalogQuery(
  query: string,
  variables: Record<string, unknown> = {}
): boolean {
  return (
    isCreatorCatalogQuery(query) &&
    (typeof variables.appId === 'string' || Array.isArray(variables.appIds))
  );
}

export function isMarketShopCatalogQuery(
  query: string,
  variables: Record<string, unknown> = {}
): boolean {
  return (
    isCreatorCatalogQuery(query) &&
    !isAppCatalogQuery(query, variables) &&
    variables.creatorId === E2E_MARKET_CREATOR
  );
}

export function isGraphQueryRequest(
  input: RequestInfo | URL,
  init?: RequestInit
): boolean {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  if (!url.includes('/graph/query')) return false;
  const method = (
    init?.method ??
    (typeof input !== 'string' && !(input instanceof URL)
      ? input.method
      : 'POST')
  ).toUpperCase();
  return method === 'POST';
}

function collectionRow(opts: {
  collectionId: string;
  creatorId?: string;
  appId?: string | null;
  title: string;
  kind: string;
  /** Cover URL written into the metadata template. */
  coverMedia?: string;
  extra?: Record<string, unknown>;
  series?: { id: string; title: string };
  sourcePostPath?: string | null;
  endTime?: number | null;
  remaining?: number;
  maxRedeems?: number | null;
  /** Ask in yoctoNEAR. Dollar tickets leave this at zero. */
  price?: string;
  /** Dollar sticker in millionths. `$2` is `2000000`. */
  usdE6?: string;
}) {
  return {
    collectionId: opts.collectionId,
    creatorId: opts.creatorId ?? 'alice.near',
    appId: opts.appId ?? null,
    price: opts.price ?? TWO_NEAR_YOCTO,
    ...(opts.usdE6 ? { usdE6: opts.usdE6 } : {}),
    allowlistPrice: null,
    totalSupply: 10,
    mintedCount: 2,
    remaining: opts.remaining ?? 8,
    startTime: null,
    endTime: opts.endTime ?? null,
    createdAt: FIXTURE_CREATED_AT,
    mintMode: null,
    maxPerWallet: null,
    paused: false,
    cancelled: false,
    banned: false,
    transferable: true,
    renewable: false,
    maxRedeems: opts.maxRedeems ?? null,
    randomAssignment: false,
    uncancellable: false,
    appCommissionBps: null,
    title: opts.title,
    media: null,
    description: null,
    kind: opts.kind,
    mediumKind: opts.kind,
    sourcePostPath: opts.sourcePostPath ?? null,
    metadataTemplate: JSON.stringify({
      title: opts.title,
      ...(opts.coverMedia ? { media: opts.coverMedia } : {}),
      extra: JSON.stringify({ kind: opts.kind, ...opts.extra }),
    }),
    metadata: opts.series ? JSON.stringify({ series: opts.series }) : null,
    extraJson: JSON.stringify({
      kind: opts.kind,
      ...opts.extra,
      ...(opts.series ? { series: opts.series } : {}),
    }),
    royaltyJson: null,
    createdBlockHeight: 1,
    createdBlockTimestamp: 1,
    updatedBlockHeight: 1,
    updatedBlockTimestamp: 1,
  };
}

function ownedRow(opts: {
  tokenId: string;
  collectionId: string;
  updatedBlockTimestamp: number;
  appId?: string | null;
}) {
  return {
    tokenId: opts.tokenId,
    ownerId: E2E_VAULT_OWNER,
    burned: false,
    collectionId: opts.collectionId,
    appId: opts.appId ?? null,
    mintedBlockTimestamp: 1,
    updatedBlockTimestamp: opts.updatedBlockTimestamp,
  };
}

/** Creator catalog rows for `ScarcesCollectionsCurrent` (not ByIds). */
export function e2eSeriesCatalogRows(
  catalog: E2eGraphCatalog
): ReturnType<typeof collectionRow>[] {
  if (catalog === 'empty') return [];
  return [
    collectionRow({
      collectionId: 'night-drive',
      title: 'Night Drive',
      kind: 'audio',
      extra: { audioFormat: 'album' },
      series: NIGHT_ROADS,
    }),
    collectionRow({
      collectionId: 'quiet-print',
      title: 'Quiet Print',
      kind: 'art',
      series: NIGHT_ROADS,
      endTime: FIXTURE_ENDED_AT,
    }),
  ];
}

export function e2eVaultOwnedRows(vault: E2eGraphVault) {
  if (vault === 'empty') return [];
  if (vault === 'many-creators') {
    return MANY_CREATORS.map((creatorId, index) =>
      ownedRow({
        tokenId: `drop-${index}:1`,
        collectionId: `drop-${index}`,
        updatedBlockTimestamp: index + 1,
      })
    );
  }
  return [
    ownedRow({
      tokenId: 'night-drive:3',
      collectionId: 'night-drive',
      updatedBlockTimestamp: 3,
    }),
    ownedRow({
      tokenId: 'night-drive:1',
      collectionId: 'night-drive',
      updatedBlockTimestamp: 2,
    }),
    ownedRow({
      tokenId: 'chapter-one:4',
      collectionId: 'chapter-one',
      updatedBlockTimestamp: 1,
    }),
    ownedRow({
      tokenId: 'dusk-run:1',
      collectionId: 'dusk-run',
      updatedBlockTimestamp: 4,
    }),
    ownedRow({
      tokenId: 'gate-pass:2',
      collectionId: 'gate-pass',
      updatedBlockTimestamp: 5,
    }),
  ];
}

export function e2eVaultCollectionRows(vault: E2eGraphVault) {
  if (vault === 'empty') return [];
  if (vault === 'many-creators') {
    return MANY_CREATORS.map((creatorId, index) =>
      collectionRow({
        collectionId: `drop-${index}`,
        creatorId,
        title: `Drop ${index + 1}`,
        kind: 'audio',
        extra: { audioFormat: 'single' },
      })
    );
  }
  return [
    collectionRow({
      collectionId: 'night-drive',
      title: 'Night Drive',
      kind: 'audio',
      extra: { audioFormat: 'album' },
      series: NIGHT_ROADS,
      coverMedia:
        "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='4'%3E%3Crect width='4' height='4' fill='%23{seat_number}{seat_number}{seat_number}'/%3E%3C/svg%3E",
    }),
    collectionRow({
      collectionId: 'dusk-run',
      title: 'Dusk Run',
      kind: 'audio',
      extra: { audioFormat: 'single' },
      series: NIGHT_ROADS,
    }),
    collectionRow({
      collectionId: 'chapter-one',
      title: 'Chapter One',
      kind: 'writing',
    }),
    collectionRow({
      collectionId: 'gate-pass',
      creatorId: 'bob.near',
      title: 'Gate Pass',
      kind: 'ticket',
    }),
  ];
}

export function e2eVaultListingRows(vault: E2eGraphVault) {
  if (vault !== 'default' && vault !== 'unseeded') return [];
  return [
    {
      listingKey: 'native:night-drive:3',
      kind: 'native',
      listingId: null,
      tokenId: 'night-drive:3',
      sellerId: E2E_VAULT_OWNER,
      creatorId: 'alice.near',
      appId: null,
      price: TWO_NEAR_YOCTO,
      priceNumeric: TWO_NEAR_YOCTO,
      reservePrice: null,
      buyNowPrice: null,
      highestBid: null,
      bidCount: 0,
      copies: 1,
      remaining: 1,
      mintedCount: 1,
      expiresAt: null,
      title: 'Night Drive',
      media: null,
      sourcePostPath: null,
      cardBg: null,
      extraJson: null,
      mediumKind: 'audio',
      audioFormat: 'album',
      facets: [],
      listedBlockHeight: 1,
      listedBlockTimestamp: 1,
      updatedBlockHeight: 1,
      updatedBlockTimestamp: 1,
    },
  ];
}

export function e2eHubAppRow(hub: E2eGraphHub) {
  return {
    appId: E2E_HUB_ID,
    ownerId: hub === 'staff' ? E2E_VAULT_OWNER : E2E_HUB_OWNER,
    primarySaleBps: 250,
    creatorAccess: hub === 'approval' ? 'approval' : 'open',
    metadata: JSON.stringify({
      name: E2E_HUB_TITLE,
      description: 'A stub hub for e2e.',
    }),
    createdBlockTimestamp: 1,
    updatedBlockTimestamp: 1,
  };
}

export function e2eHubStatsRow() {
  return {
    appId: E2E_HUB_ID,
    dropsTotal: 4,
    mintedTotal: 12,
    uniqueHolders: 6,
    salesCount: 3,
    salesVolume: '4000000000000000000000000',
    liveListings: 2,
    lastActivityTimestamp: FIXTURE_CREATED_AT * 1_000_000,
  };
}

export function e2eHubCatalogRows(hub: E2eGraphHub) {
  if (hub === 'empty') return [];
  return [
    collectionRow({
      collectionId: 'night-drive',
      appId: E2E_HUB_ID,
      title: 'Night Drive',
      kind: 'audio',
      extra: { audioFormat: 'album' },
    }),
    collectionRow({
      collectionId: 'quiet-print',
      appId: E2E_HUB_ID,
      title: 'Quiet Print',
      kind: 'art',
      creatorId: E2E_HUB_CREATOR_B,
      endTime: FIXTURE_ENDED_AT,
    }),
    collectionRow({
      collectionId: 'dusk-run',
      appId: E2E_HUB_ID,
      title: 'Dusk Run',
      kind: 'audio',
      extra: { audioFormat: 'single' },
    }),
  ];
}

export function e2eHubOwnedRows(hub: E2eGraphHub) {
  if (hub !== 'held') return [];
  return [
    ownedRow({
      tokenId: 'night-drive:3',
      collectionId: 'night-drive',
      updatedBlockTimestamp: 3,
      appId: E2E_HUB_ID,
    }),
    ownedRow({
      tokenId: 'dusk-run:1',
      collectionId: 'dusk-run',
      updatedBlockTimestamp: 4,
      appId: E2E_HUB_ID,
    }),
  ];
}

export function e2eHubHeldCollectionRows() {
  return [
    collectionRow({
      collectionId: 'night-drive',
      appId: E2E_HUB_ID,
      title: 'Night Drive',
      kind: 'audio',
      extra: { audioFormat: 'album' },
    }),
    collectionRow({
      collectionId: 'dusk-run',
      appId: E2E_HUB_ID,
      title: 'Dusk Run',
      kind: 'audio',
      extra: { audioFormat: 'single' },
    }),
  ];
}

function e2eGuildOwnerId(guild: E2eGraphGuild): string {
  return guild === 'owner' ? E2E_VAULT_OWNER : E2E_GUILD_OWNER;
}

function e2eGuildMemberRow(opts: {
  memberId: string;
  isOwner?: boolean;
  isAdmin?: boolean;
  canModerate?: boolean;
}) {
  return {
    groupId: E2E_GUILD_ID,
    memberId: opts.memberId,
    role: opts.isOwner ? 'owner' : opts.isAdmin ? 'admin' : 'member',
    level: opts.isOwner ? 3 : opts.isAdmin ? 2 : 1,
    isOwner: Boolean(opts.isOwner),
    isAdmin: Boolean(opts.isAdmin),
    canModerate: Boolean(opts.canModerate || opts.isOwner || opts.isAdmin),
    blockHeight: 1,
    blockTimestamp: 1,
  };
}

export function e2eGuildCurrentRows(
  guild: E2eGraphGuild,
  opts?: {
    isPublic?: boolean;
    bannerCid?: string | null;
    badgeCid?: string | null;
  }
) {
  if (guild === 'missing') return [];
  return [
    {
      groupId: E2E_GUILD_ID,
      ownerId: e2eGuildOwnerId(guild),
      groupName: E2E_GUILD_STORED_NAME,
      groupDescription: 'A stub guild for e2e.',
      groupBannerCid: opts?.bannerCid ?? null,
      groupBadgeCid: opts?.badgeCid ?? null,
      isPublic: opts?.isPublic ?? true,
      isMemberDriven: false,
      groupTopics: ['builders'],
      blockHeight: 1,
      blockTimestamp: 1,
    },
  ];
}

/**
 * `profilesCurrent` field rows for the banner profile fixture — enough for
 * `rowsToProfile` to materialise name + banner (image kind via ipfs://).
 */
/** Enough Discover Tickers rows to paint the list and scroll the shared body. */
export function e2eDiscoverTickerRows() {
  return Array.from({ length: 24 }, (_, index) => ({
    ticker: index === 0 ? 'social' : `tick${index}`,
    postCount: 24 - index,
    lastBlock: 24 - index,
  }));
}

/** Enough Discover Topics rows to paint the list and scroll the shared body. */
export function e2eDiscoverHashtagRows() {
  return Array.from({ length: 24 }, (_, index) => ({
    hashtag: index === 0 ? 'onsocial' : `topic${index}`,
    postCount: 24 - index,
    lastBlock: 24 - index,
  }));
}

/** Moving posts with distinct authors so Active and Hot posts can paint. */
export function e2eDiscoverMovingPostRows() {
  return Array.from({ length: 24 }, (_, index) => ({
    accountId: `dir-${String(index).padStart(3, '0')}.testnet`,
    postId: `moving-${index}`,
    value: JSON.stringify({ v: 1, text: `Moving row ${index}` }),
    blockHeight: 240 - index,
    blockTimestamp: 1_700_000_000_000 - index,
    receiptId: `receipt-moving-${index}`,
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: 'post',
    audiences: '',
    groupId: '',
    isGroupContent: false,
    authorName: `Directory ${index}`,
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 2,
  }));
}

export function e2eDiscoverMovingProfileRows(ids: readonly string[]) {
  return ids.map((accountId) => ({
    accountId,
    name: accountId.replace(/\.testnet$/, ''),
    bio: null,
    avatar: null,
  }));
}

export function e2eDiscoverMovingHubStatsRows() {
  return [
    {
      appId: 'night-market',
      lastActivityTimestamp: 1_700_000_000_000,
    },
  ];
}

export function e2eDiscoverMovingHubAppRows() {
  return [
    {
      appId: 'night-market',
      metadata: JSON.stringify({ name: 'Night Market' }),
    },
  ];
}

/** Face with social icons and a long bio, so the links sit on the pill. */
export function e2eProfileLinkRows(accountId: string) {
  const row = (field: string, value: string) => ({
    accountId,
    field,
    value,
    blockHeight: 1,
    blockTimestamp: 1,
    operation: 'add' as const,
  });
  return [
    row('name', 'Link Face'),
    row('avatar', `ipfs://${E2E_PROFILE_BANNER_CID}`),
    row('bio', 'A line of the face above the social links. '.repeat(8)),
    row(
      'links',
      JSON.stringify({
        github: 'onsocial',
        twitter: 'onsocial',
        telegram: 'onsocial',
      })
    ),
  ];
}

/** Cover face — avatar is the hero, and the identity circle stays hidden. */
export function e2eProfileCoverRows(accountId: string) {
  const row = (field: string, value: string) => ({
    accountId,
    field,
    value,
    blockHeight: 1,
    blockTimestamp: 1,
    operation: 'add' as const,
  });
  return [
    row('name', 'Cover Face'),
    row('avatar', `ipfs://${E2E_PROFILE_BANNER_CID}`),
  ];
}

/** Banner face with `page/main.face.songId` so the dock Play mark can open. */
export function e2eProfileSongRows(accountId: string) {
  const row = (field: string, value: string) => ({
    accountId,
    field,
    value,
    blockHeight: 1,
    blockTimestamp: 1,
    operation: 'add' as const,
  });
  return [
    row('name', 'Song Face'),
    row('banner', `ipfs://${E2E_PROFILE_BANNER_CID}`),
  ];
}

/** Banner face with `page/main.face.bookId` so the dock book mark can open. */
export function e2eProfileBookRows(accountId: string) {
  const row = (field: string, value: string) => ({
    accountId,
    field,
    value,
    blockHeight: 1,
    blockTimestamp: 1,
    operation: 'add' as const,
  });
  return [
    row('name', 'Book Face'),
    row('banner', `ipfs://${E2E_PROFILE_BANNER_CID}`),
  ];
}

export const E2E_PIN_ACCOUNT = 'alice.near';
export const E2E_PINNED_POST_ID = 'older';

export function e2eProfilePinRows(accountId: string) {
  const row = (field: string, value: string) => ({
    accountId,
    field,
    value,
    blockHeight: 1,
    blockTimestamp: 1,
    operation: 'add' as const,
  });
  return [row('name', 'Alice'), row('pinnedPost', E2E_PINNED_POST_ID)];
}

export function e2eProfilePinPostRows(accountId: string) {
  const row = (postId: string, blockHeight: number) => ({
    accountId,
    postId,
    value: JSON.stringify({ v: 1, text: `Post ${postId}` }),
    blockHeight,
    blockTimestamp: 1_700_000_000_000 - blockHeight,
    receiptId: `receipt-${postId}`,
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: 'post',
    audiences: '',
    groupId: '',
    isGroupContent: false,
    authorName: 'Alice',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  });
  return [row('newer', 20), row('older', 10)];
}

function e2eProfileFaceRow(accountId: string, field: string, value: string) {
  return {
    accountId,
    field,
    value,
    blockHeight: 1,
    blockTimestamp: 1,
    operation: 'add' as const,
  };
}

export function e2eProfileMinimalRows(accountId = E2E_PROFILE_ACCOUNT) {
  return [
    e2eProfileFaceRow(accountId, 'name', 'Minimal Face'),
    e2eProfileFaceRow(accountId, 'avatar', `ipfs://${E2E_PROFILE_BANNER_CID}`),
  ];
}

export function e2eProfileVideoRows(accountId = E2E_PROFILE_ACCOUNT) {
  return [
    e2eProfileFaceRow(accountId, 'name', 'Video Face'),
    e2eProfileFaceRow(
      accountId,
      'banner',
      JSON.stringify({
        cid: E2E_PROFILE_BANNER_CID,
        mime: 'video/mp4',
        poster: `ipfs://${E2E_PROFILE_BANNER_CID}`,
      })
    ),
  ];
}

export function e2eProfileOrgRows(accountId = E2E_PROFILE_ACCOUNT) {
  return [
    e2eProfileFaceRow(accountId, 'name', 'Org Face'),
    e2eProfileFaceRow(accountId, 'kind', 'org'),
    e2eProfileFaceRow(accountId, 'industry', 'Design'),
    e2eProfileFaceRow(accountId, 'avatar', `ipfs://${E2E_PROFILE_BANNER_CID}`),
  ];
}

export function e2eProfileBannerRows() {
  return [
    {
      accountId: E2E_PROFILE_ACCOUNT,
      field: 'name',
      value: 'Banner E2E',
      blockHeight: 1,
      blockTimestamp: 1,
      operation: 'add',
    },
    {
      accountId: E2E_PROFILE_ACCOUNT,
      field: 'banner',
      value: `ipfs://${E2E_PROFILE_BANNER_CID}`,
      blockHeight: 1,
      blockTimestamp: 1,
      operation: 'add',
    },
    {
      accountId: E2E_PROFILE_ACCOUNT,
      field: 'avatar',
      value: `ipfs://${E2E_PROFILE_BANNER_CID}`,
      blockHeight: 1,
      blockTimestamp: 1,
      operation: 'add',
    },
  ];
}

/** Single-account shell read (`os.profiles.get`) — not the batch variants. */
export function isProfileGetQuery(query: string): boolean {
  return query.includes('query Profile(');
}

/** One-shot portfolio face read used by SSR shell, signals, and page config. */
export function isPortfolioFaceBatchQuery(query: string): boolean {
  return query.includes('query PortfolioFaceBatch(');
}

export function e2eGuildMemberRows(guild: E2eGraphGuild) {
  if (guild === 'missing') return [];
  const ownerId = e2eGuildOwnerId(guild);
  return [
    e2eGuildMemberRow({
      memberId: ownerId,
      isOwner: true,
      isAdmin: true,
      canModerate: true,
    }),
    ...(guild === 'member'
      ? [e2eGuildMemberRow({ memberId: E2E_VAULT_OWNER })]
      : []),
  ];
}

export function e2eGuildMembershipRows(
  guild: E2eGraphGuild,
  viewerId?: string
) {
  if (guild === 'missing' || guild === 'banned') return [];
  const ownerId = e2eGuildOwnerId(guild);
  const memberId = viewerId?.trim() || '';
  if (memberId && memberId === ownerId) {
    return [
      e2eGuildMemberRow({
        memberId,
        isOwner: true,
        isAdmin: true,
        canModerate: true,
      }),
    ];
  }
  if (guild === 'member' && memberId === E2E_VAULT_OWNER) {
    return [e2eGuildMemberRow({ memberId })];
  }
  return [];
}

export function e2eGuildBannedRows(guild: E2eGraphGuild) {
  if (guild !== 'banned') return [];
  return [
    {
      groupId: E2E_GUILD_ID,
      memberId: E2E_VAULT_OWNER,
      blockHeight: 1,
      blockTimestamp: 1,
    },
  ];
}

export function e2eGuildMemberCountRows(guild: E2eGraphGuild) {
  if (guild === 'missing') return [];
  return [
    {
      groupId: E2E_GUILD_ID,
      memberCount: guild === 'member' ? 2 : 1,
    },
  ];
}

export function e2eMarketShopCatalogRows(market: E2eGraphMarket) {
  if (market !== 'shop') return [];
  return [
    collectionRow({
      collectionId: 'night-drive',
      creatorId: E2E_MARKET_CREATOR,
      title: 'Night Drive',
      kind: 'audio',
      extra: { audioFormat: 'album' },
    }),
    collectionRow({
      collectionId: 'quiet-print',
      creatorId: E2E_MARKET_CREATOR,
      title: 'Quiet Print',
      kind: 'art',
      endTime: FIXTURE_ENDED_AT,
    }),
  ];
}

/** Mirror indexer `activeListings` ilike search on title / seller / creator. */
export function filterE2eActiveListingRows<
  T extends {
    title?: string | null;
    sellerId?: string | null;
    creatorId?: string | null;
  },
>(rows: readonly T[], variables: Record<string, unknown>): T[] {
  const raw = variables.search;
  if (typeof raw !== 'string' || !raw.trim()) return [...rows];
  const needle = raw
    .replace(/^%+|%+$/g, '')
    .trim()
    .toLowerCase();
  if (!needle) return [...rows];
  return rows.filter((row) => {
    const title = (row.title ?? '').toLowerCase();
    const seller = (row.sellerId ?? '').toLowerCase();
    const creator = (row.creatorId ?? '').toLowerCase();
    return (
      title.includes(needle) ||
      seller.includes(needle) ||
      creator.includes(needle)
    );
  });
}

/** Signed-out buy-sheet fixture — $1 sticker over a 1 yocto dust ask. */
export const E2E_DOLLAR_LISTING_TITLE = 'The Secret Life of Cats';
export const E2E_DOLLAR_LISTING_TOKEN_ID = 'the-secret-life-of-cats-e2e:1';

export function e2eDollarMarketListingRow() {
  const now = Date.now();
  return {
    listingKey: `native:${E2E_DOLLAR_LISTING_TOKEN_ID}`,
    kind: 'native',
    listingId: null,
    tokenId: E2E_DOLLAR_LISTING_TOKEN_ID,
    sellerId: 'greenghost.onsocial.testnet',
    creatorId: 'test03.onsocial.testnet',
    appId: null,
    price: '1',
    priceNumeric: '1',
    usdE6: '1000000',
    reservePrice: null,
    buyNowPrice: null,
    highestBid: null,
    bidCount: 0,
    copies: 1,
    remaining: 1,
    mintedCount: 1,
    expiresAt: null,
    title: E2E_DOLLAR_LISTING_TITLE,
    media: null,
    sourcePostPath: null,
    cardBg: null,
    extraJson: null,
    mediumKind: 'writing',
    audioFormat: null,
    facets: [],
    listedBlockHeight: 1,
    listedBlockTimestamp: now,
    updatedBlockHeight: 1,
    updatedBlockTimestamp: now,
  };
}

export function e2eMarketListingRows(market: E2eGraphMarket) {
  if (market === 'window') return e2eMarketWindowRows();
  if (market === 'dollar') return [e2eDollarMarketListingRow()];
  if (market !== 'live-first') return [];
  const now = Date.now();
  return [
    {
      listingKey: 'auction:e2e-ended',
      kind: 'auction',
      listingId: null,
      tokenId: 'e2e-ended:1',
      sellerId: E2E_MARKET_CREATOR,
      creatorId: E2E_MARKET_CREATOR,
      appId: null,
      price: SIX_TENTHS_NEAR_YOCTO,
      priceNumeric: SIX_TENTHS_NEAR_YOCTO,
      reservePrice: SIX_TENTHS_NEAR_YOCTO,
      buyNowPrice: null,
      highestBid: SIX_TENTHS_NEAR_YOCTO,
      bidCount: 1,
      copies: 1,
      remaining: 1,
      mintedCount: 1,
      expiresAt: now - 3_600_000,
      title: E2E_MARKET_ENDED_LOT,
      media: null,
      sourcePostPath: null,
      cardBg: null,
      extraJson: null,
      mediumKind: 'art',
      audioFormat: null,
      facets: [],
      listedBlockHeight: 1,
      listedBlockTimestamp: now,
      updatedBlockHeight: 1,
      updatedBlockTimestamp: now,
    },
    {
      listingKey: 'native:e2e-live',
      kind: 'native',
      listingId: null,
      tokenId: 'e2e-live:1',
      sellerId: E2E_MARKET_CREATOR,
      creatorId: E2E_MARKET_CREATOR,
      appId: null,
      price: ONE_NEAR_YOCTO,
      priceNumeric: ONE_NEAR_YOCTO,
      reservePrice: null,
      buyNowPrice: null,
      highestBid: null,
      bidCount: 0,
      copies: 1,
      remaining: 1,
      mintedCount: 1,
      expiresAt: null,
      title: E2E_MARKET_LIVE_ASK,
      media: null,
      sourcePostPath: null,
      cardBg: null,
      extraJson: null,
      mediumKind: 'art',
      audioFormat: null,
      facets: [],
      listedBlockHeight: 1,
      listedBlockTimestamp: now - 86_400_000,
      updatedBlockHeight: 1,
      updatedBlockTimestamp: now - 86_400_000,
    },
  ];
}

/**
 * Windowing fixture — 44 live + 44 ended rows cross the 30-row feed-window
 * threshold so the stacked Market lists collapse into spacers.
 */
export const E2E_MARKET_WINDOW_COUNT = 44;

function e2eMarketWindowRows() {
  const now = Date.now();
  const shared = {
    sellerId: E2E_MARKET_CREATOR,
    creatorId: E2E_MARKET_CREATOR,
    appId: null,
    copies: 1,
    remaining: 1,
    mintedCount: 1,
    media: null,
    sourcePostPath: null,
    cardBg: null,
    extraJson: null,
    mediumKind: 'art',
    audioFormat: null,
    facets: [],
    listedBlockHeight: 1,
    updatedBlockHeight: 1,
  };
  const live = Array.from({ length: E2E_MARKET_WINDOW_COUNT }, (_, index) => ({
    ...shared,
    listingKey: `native:e2e-win-live:${index}`,
    kind: 'native',
    listingId: null,
    tokenId: `e2e-win-live:${index}`,
    price: TWO_NEAR_YOCTO,
    priceNumeric: TWO_NEAR_YOCTO,
    reservePrice: null,
    buyNowPrice: null,
    highestBid: null,
    bidCount: 0,
    expiresAt: null,
    title: `Window Live Ask ${String(index).padStart(2, '0')}`,
    listedBlockTimestamp: now - index * 1000,
    updatedBlockTimestamp: now - index * 1000,
  }));
  const ended = Array.from({ length: E2E_MARKET_WINDOW_COUNT }, (_, index) => ({
    ...shared,
    listingKey: `auction:e2e-win-ended:${index}`,
    kind: 'auction',
    listingId: null,
    tokenId: `e2e-win-ended:${index}`,
    price: SIX_TENTHS_NEAR_YOCTO,
    priceNumeric: SIX_TENTHS_NEAR_YOCTO,
    reservePrice: SIX_TENTHS_NEAR_YOCTO,
    buyNowPrice: null,
    highestBid: SIX_TENTHS_NEAR_YOCTO,
    bidCount: 1,
    expiresAt: now - 3_600_000 - index * 1000,
    title: `Window Ended Lot ${String(index).padStart(2, '0')}`,
    listedBlockTimestamp: now + index * 1000,
    updatedBlockTimestamp: now + index * 1000,
  }));
  return [...ended, ...live];
}

/** Track Two's pinned lyrics; e2e routes `/api/ipfs/<cid>` to an LRC body. */
export const E2E_TRACK_TWO_LYRICS_CID = 'bafkreie2etracktwolyricsaaaaaaaaa';

function dropExtra(kind: 'audio' | 'writing' | 'art' | 'ticket' | 'postcard') {
  if (kind === 'postcard') {
    return {
      kind: 'postcard',
      playable: [
        {
          cid: 'bafypostcardaudioaaaaaaaaaaaaaa',
          mime: 'audio/mpeg',
          title: 'Note',
        },
      ],
    };
  }
  if (kind === 'audio') {
    return {
      kind: 'audio',
      audioFormat: 'album',
      playable: [
        {
          cid: 'bafytrackoneaaaaaaaaaaaaaaaaaaaa',
          mime: 'audio/mpeg',
          title: 'One',
        },
        {
          cid: 'bafytracktwoaaaaaaaaaaaaaaaaaaaa',
          mime: 'audio/mpeg',
          title: 'Two',
          lyricsCid: E2E_TRACK_TWO_LYRICS_CID,
        },
      ],
    };
  }
  if (kind === 'writing') {
    return {
      kind: 'writing',
      writingFormat: 'issue',
      readable: [
        {
          cid: 'bafymd1aaaaaaaaaaaaaaaaaaaaaaaa',
          mime: 'text/markdown',
          title: 'Chapter',
        },
      ],
    };
  }
  if (kind === 'ticket') {
    return { kind: 'ticket' };
  }
  return { kind: 'art' };
}

export function e2eDropCollectionRow(
  collectionId: E2eDropCollectionId,
  opts?: { ended?: boolean }
) {
  const ended =
    opts?.ended === true ||
    collectionId === 'quiet-print' ||
    collectionId === 'gate-pass';
  const kind =
    collectionId === 'night-drive'
      ? 'audio'
      : collectionId === 'chapter-one'
        ? 'writing'
        : collectionId === 'gate-pass'
          ? 'ticket'
          : collectionId === 'counter-coupon'
            ? 'coupon'
            : collectionId === 'postcard-note'
              ? 'postcard'
              : 'art';
  const title =
    collectionId === 'night-drive'
      ? 'Night Drive'
      : collectionId === 'chapter-one'
        ? 'Chapter One'
        : collectionId === 'gate-pass'
          ? 'Gate Pass'
          : collectionId === 'counter-coupon'
            ? 'Counter Coupon'
            : collectionId === 'postcard-note'
              ? 'Postcard Note'
              : 'Quiet Print';
  const passDrop = kind === 'ticket' || kind === 'coupon';
  return collectionRow({
    collectionId,
    title,
    kind,
    extra:
      kind === 'coupon'
        ? { kind: 'coupon' }
        : dropExtra(
            kind as 'audio' | 'writing' | 'art' | 'ticket' | 'postcard'
          ),
    remaining: ended ? 0 : 8,
    endTime: ended ? FIXTURE_ENDED_AT : null,
    maxRedeems: passDrop ? 1 : null,
    ...(passDrop || kind === 'postcard'
      ? {
          coverMedia:
            collectionId === 'gate-pass'
              ? GATE_PASS_COVER_MEDIA
              : DROPS_COVER_MEDIA,
        }
      : {}),
  });
}

export function e2eDropCurrentRows(
  drop: E2eGraphDrop,
  collectionId: string
): ReturnType<typeof collectionRow>[] {
  if (drop === 'missing') return [];
  if (
    collectionId !== 'night-drive' &&
    collectionId !== 'chapter-one' &&
    collectionId !== 'quiet-print' &&
    collectionId !== 'gate-pass' &&
    collectionId !== 'counter-coupon' &&
    collectionId !== 'postcard-note'
  ) {
    return [];
  }
  return [e2eDropCollectionRow(collectionId, { ended: drop === 'held' })];
}

const DROPS_COVER_MEDIA = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><rect width="1200" height="1200" fill="#1c1c1c"/><circle cx="600" cy="600" r="210" fill="#f4f4f4"/></svg>'
)}`;
/** Portrait ticket cover — enlarge must keep this 3:4 shape. */
const GATE_PASS_COVER_MEDIA =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAAECAIAAADETxJQAAAAEElEQVR4nGM44eAAQQx4WQA6Fw9h4QWd/QAAAABJRU5ErkJggg==';

/** Live Drops list — audio listens, writing reads, art opens large. */
export function e2eDropsCoverCatalogRows(): ReturnType<typeof collectionRow>[] {
  return [
    collectionRow({
      collectionId: 'night-drive',
      title: 'Night Drive',
      kind: 'audio',
      extra: dropExtra('audio'),
      coverMedia: DROPS_COVER_MEDIA,
    }),
    collectionRow({
      collectionId: 'chapter-one',
      title: 'Chapter One',
      kind: 'writing',
      extra: dropExtra('writing'),
      coverMedia: DROPS_COVER_MEDIA,
    }),
    collectionRow({
      collectionId: 'quiet-print',
      title: 'Quiet Print',
      kind: 'art',
      extra: dropExtra('art'),
      coverMedia: DROPS_COVER_MEDIA,
    }),
  ];
}

/** One $2 ticket. NEAR ask stays 0, the same way a dollar ticket is stored. */
export function e2eEventsCatalogRows(): ReturnType<typeof collectionRow>[] {
  const start = Date.now() + 2 * 60 * 60 * 1000;
  return [
    collectionRow({
      collectionId: 'gate-pass',
      title: 'Gate Pass',
      kind: 'ticket',
      price: '0',
      usdE6: '2000000',
      extra: {
        kind: 'ticket',
        place: 'lisbon',
        eventStartsAt: start,
        eventEndsAt: start + 3 * 60 * 60 * 1000,
      },
      maxRedeems: 1,
      coverMedia: GATE_PASS_COVER_MEDIA,
    }),
  ];
}

/** Windowing fixture — 44 art drops cross the 30-row feed-window threshold. */
function e2eDropsWindowCatalogRows(): ReturnType<typeof collectionRow>[] {
  return Array.from({ length: E2E_MARKET_WINDOW_COUNT }, (_, index) =>
    collectionRow({
      collectionId: `e2e-win-drop-${index}`,
      title: `Window Drop ${String(index).padStart(2, '0')}`,
      kind: 'art',
      extra: dropExtra('art'),
    })
  );
}

function e2eDropsListRows(
  drops: E2eGraphDrops
): ReturnType<typeof collectionRow>[] {
  if (drops === 'window') return e2eDropsWindowCatalogRows();
  return drops === 'events'
    ? e2eEventsCatalogRows()
    : e2eDropsCoverCatalogRows();
}

export const E2E_WRITING_ACCOUNT = 'alice.testnet';

function e2eWritingArticleRow(opts: {
  postId: string;
  title: string;
  text: string;
  blockTimestamp: number;
}) {
  return {
    accountId: E2E_WRITING_ACCOUNT,
    postId: opts.postId,
    value: JSON.stringify({
      v: 1,
      text: opts.text,
      x: { onsocial: { article: { title: opts.title } } },
    }),
    blockHeight: 200,
    blockTimestamp: opts.blockTimestamp,
    receiptId: `receipt-${opts.postId}`,
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: 'post',
    audiences: '',
    groupId: '',
    isGroupContent: false,
    authorName: 'Alice',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  };
}

function e2eWritingRows(writing: E2eGraphWriting | undefined) {
  if (writing === 'reader') return e2eWritingReaderRows();
  if (writing === 'shelf') return e2eWritingShelfRows();
  if (writing === 'empty') return [];
  return null;
}

/**
 * Reader fixture — Night drive is long enough to scroll, and two extra
 * essays make the More chip reveal the rest in the reader.
 */
export function e2eWritingReaderRows() {
  const shelf = e2eWritingShelfRows();
  const night = shelf[0];
  const payload = JSON.parse(night.value) as { text: string };
  payload.text = 'A river in Lisbon after dark. '.repeat(40);
  return [
    { ...night, value: JSON.stringify(payload) },
    ...shelf.slice(1),
    e2eWritingArticleRow({
      postId: 'harbor',
      title: 'Harbor light',
      text: 'Boats at dawn.',
      blockTimestamp: FIXTURE_CREATED_AT - 259_200_000,
    }),
    e2eWritingArticleRow({
      postId: 'paper',
      title: 'Paper boats',
      text: 'Folded on the kitchen table.',
      blockTimestamp: FIXTURE_CREATED_AT - 345_600_000,
    }),
  ];
}

/** Night drive is a live writing drop so the reader can mint it in place. */
export function e2eWritingDropRow() {
  return collectionRow({
    collectionId: 'night-essay',
    creatorId: E2E_WRITING_ACCOUNT,
    appId: 'alice-press',
    title: 'Night drive',
    kind: 'writing',
    series: { id: 'night-roads', title: 'Night roads' },
    sourcePostPath: `${E2E_WRITING_ACCOUNT}/post/night`,
  });
}

/** Writing shelf fixture — distinct titles so fast search can miss on purpose. */
export function e2eWritingShelfRows() {
  return [
    e2eWritingArticleRow({
      postId: 'night',
      title: 'Night drive',
      text: 'A river in Lisbon after dark.',
      blockTimestamp: FIXTURE_CREATED_AT,
    }),
    e2eWritingArticleRow({
      postId: 'print',
      title: 'Quiet print',
      text: 'Walking the Tagus.',
      blockTimestamp: FIXTURE_CREATED_AT - 86_400_000,
    }),
    e2eWritingArticleRow({
      postId: 'tokyo',
      title: 'Tokyo lights',
      text: 'Neon after rain.',
      blockTimestamp: FIXTURE_CREATED_AT - 172_800_000,
    }),
  ];
}

const E2E_DISCOVER_ARTICLES = [
  { postId: 'night', title: 'Night drive', blockHeight: 40 },
  { postId: 'print', title: 'Quiet print', blockHeight: 30 },
  { postId: 'tokyo', title: 'Tokyo lights', blockHeight: 20 },
  { postId: 'harbor', title: 'Harbor light', blockHeight: 10 },
] as const;

function e2eDiscoverArticleValue(title: string): string {
  return JSON.stringify({
    v: 1,
    text: 'A river in Lisbon after dark.',
    x: { onsocial: { article: { title } } },
  });
}

export function e2eDiscoverArticleRows() {
  return E2E_DISCOVER_ARTICLES.map((row) => ({
    accountId: E2E_WRITING_ACCOUNT,
    postId: row.postId,
    title: row.title,
    blockHeight: row.blockHeight,
    blockTimestamp: 1_700_000_000_000,
  }));
}

/** Enough rows to cross the 30-row window floor in the Articles sheet. */
export const E2E_ARTICLES_WINDOW_COUNT = 44;

function e2eArticlesWindowRows() {
  return Array.from({ length: E2E_ARTICLES_WINDOW_COUNT }, (_, index) => ({
    accountId: E2E_WRITING_ACCOUNT,
    postId: `e2e-win-article-${index + 1}`,
    title: `Window article ${index + 1}`,
    blockHeight: 1000 - index,
    blockTimestamp: 1_700_000_000_000,
  }));
}

/**
 * Mirror the indexed-search pagination: the first call gets one look-ahead
 * page (25 → 24 shown + hasMore), the cursor call gets the rest (20 → end).
 */
function e2eArticlesWindowPage(variables: Record<string, unknown>) {
  const rows = e2eArticlesWindowRows();
  const before = typeof variables.before === 'number' ? variables.before : null;
  if (before == null) return rows.slice(0, 25);
  return rows.filter((row) => row.blockHeight < before);
}

function e2eDiscoverArticlePost(postId: string) {
  const row =
    E2E_DISCOVER_ARTICLES.find((item) => item.postId === postId) ??
    E2E_DISCOVER_ARTICLES[0];
  return {
    accountId: E2E_WRITING_ACCOUNT,
    postId: row.postId,
    value: e2eDiscoverArticleValue(row.title),
    blockHeight: row.blockHeight,
    blockTimestamp: 1_700_000_000_000,
    receiptId: `receipt-${row.postId}`,
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: 'longform',
    audiences: '',
    groupId: '',
    isGroupContent: false,
  };
}

export function resolveE2eGraphStub(opts: {
  query: string;
  variables?: Record<string, unknown>;
  cookieValue?: string | null;
}): { data: Record<string, unknown> } | null {
  const parsed = parseE2eGraphCookie(opts.cookieValue);
  const variables = opts.variables ?? {};

  // The face batch query also names postsCurrent. Answer it before a writing
  // or pin fixture treats that substring as a posts read.
  if (isPortfolioFaceBatchQuery(opts.query)) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id.trim()
        : E2E_PROFILE_ACCOUNT;
    const profileStub = resolveE2eGraphStub({
      query: 'query Profile($id: String!) { profilesCurrent { field value } }',
      variables: { ...variables, id },
      cookieValue: opts.cookieValue,
    });
    const pageStub = resolveE2eGraphStub({
      query:
        'query PageConfig($accountId: String!, $dataId: String!) { pagesCurrent { value } }',
      variables: { accountId: id, dataId: 'main' },
      cookieValue: opts.cookieValue,
    });
    const lookupStub = resolveE2eGraphStub({
      query:
        'query ProfileLookup($id: String!) { profileSearch { accountId } }',
      variables: { id },
      cookieValue: opts.cookieValue,
    });
    if (!profileStub && !pageStub && !lookupStub) return null;
    // A page-config-only fixture still needs the live face. Answering the
    // batch with empty profile rows would paint a blank shell.
    if (!profileStub) return null;
    const writingRows = e2eWritingRows(parsed.writing) ?? [];
    return {
      data: {
        profilesCurrent: profileStub.data.profilesCurrent ?? [],
        pagesCurrent: pageStub?.data.pagesCurrent ?? [],
        profileSearch: lookupStub?.data.profileSearch ?? [],
        reputationScores: e2eSignalsReputationRows(parsed.profile),
        postsCurrentAggregate: {
          aggregate: {
            count:
              parsed.profile === 'signals-zero' ? 2 : writingRows.length,
          },
        },
        longformPosts: writingRows.map((row) => ({ value: row.value })),
      },
    };
  }

  if (
    parsed.thread === 'alpha' &&
    (opts.query.includes('ThreadPage') || opts.query.includes('threadPage'))
  ) {
    const anchor =
      typeof variables.anchor === 'string' && variables.anchor
        ? variables.anchor
        : 'alice.near/post/alpha-post';
    const postId = anchor.includes('/post/')
      ? anchor.slice(anchor.lastIndexOf('/post/') + 6)
      : 'alpha-post';
    const root = {
      accountId: postId === 'beta-post' ? 'bob.near' : 'alice.near',
      postId,
      value: JSON.stringify({
        v: 1,
        text:
          postId === 'beta-post'
            ? 'Beta feed post opened after back'
            : 'Alpha feed post for the scroll lock',
      }),
      blockHeight: postId === 'beta-post' ? 399 : 400,
      blockTimestamp: 1_700_000_000,
      receiptId: `receipt-${postId}`,
      parentPath: '',
      parentAuthor: '',
      parentType: '',
      refPath: '',
      refAuthor: '',
      refType: '',
      channel: '',
      kind: 'post',
      audiences: '',
      groupId: '',
      isGroupContent: false,
    };
    const rows =
      postId === 'alpha-post'
        ? [
            root,
            {
              ...root,
              accountId: 'cara.near',
              postId: 'nested-reply',
              value: JSON.stringify({
                v: 1,
                text: 'Nested reply opened from alpha',
              }),
              parentPath: 'alice.near/post/alpha-post',
              parentAuthor: 'alice.near',
              parentType: 'post',
              blockHeight: 180,
            },
          ]
        : [root];
    return { data: { threadPage: rows } };
  }

  if (parsed.thread === 'alpha' && opts.query.includes('RepliesByPath')) {
    const parentPath =
      typeof variables.parentPath === 'string' && variables.parentPath
        ? variables.parentPath
        : 'alice.near/post/alpha-post';
    return {
      data: {
        threadReplies: [
          {
            replyAuthor: 'cara.near',
            replyId: 'nested-reply',
            value: JSON.stringify({
              v: 1,
              text: 'Nested reply opened from alpha',
            }),
            blockHeight: 180,
            blockTimestamp: 1_700_000_100,
            groupId: '',
            parentAuthor: parentPath.split('/')[0] || 'alice.near',
            parentPath,
            parentType: 'post',
          },
        ],
      },
    };
  }

  if (parsed.articles === 'list' && opts.query.includes('articlesSearch')) {
    return { data: { articlesSearch: e2eDiscoverArticleRows() } };
  }
  if (parsed.articles === 'list' && isProfileBatchQuery(opts.query)) {
    return {
      data: {
        profileSearch: [
          {
            accountId: E2E_WRITING_ACCOUNT,
            name: 'Alice',
            avatar: null,
          },
        ],
        profileKinds: [],
      },
    };
  }
  if (
    parsed.articles === 'list' &&
    opts.query.includes('ViewerPostReactions')
  ) {
    return { data: { reactionsCurrent: [] } };
  }
  if (parsed.articles === 'list' && opts.query.includes('PostReactionCounts')) {
    return {
      data: {
        reactionCounts: [
          {
            postOwner: E2E_WRITING_ACCOUNT,
            postPath: 'post/night',
            reactionKind: 'like',
            reactionCount: 12,
          },
        ],
      },
    };
  }
  if (parsed.articles === 'list' && opts.query.includes('SocialSpendEvents')) {
    return { data: { socialSpendEvents: [] } };
  }
  if (
    parsed.articles === 'list' &&
    opts.query.includes('ThreadCountsByPaths')
  ) {
    return {
      data: {
        threadReplyCounts: [],
        quoteCounts: [],
        repostCounts: [],
      },
    };
  }
  if (parsed.articles === 'list' && opts.query.includes('IndexedPostsByRefs')) {
    return {
      data: {
        postsCurrent: E2E_DISCOVER_ARTICLES.map((row) =>
          e2eDiscoverArticlePost(row.postId)
        ),
      },
    };
  }
  if (parsed.articles === 'list' && opts.query.includes('PersonalPost')) {
    const postId =
      typeof variables.postId === 'string' ? variables.postId : 'night';
    return { data: { postsCurrent: [e2eDiscoverArticlePost(postId)] } };
  }

  if (parsed.articles === 'window' && opts.query.includes('articlesSearch')) {
    return { data: { articlesSearch: e2eArticlesWindowPage(variables) } };
  }
  if (parsed.articles === 'window' && isProfileBatchQuery(opts.query)) {
    return {
      data: {
        profileSearch: [
          {
            accountId: E2E_WRITING_ACCOUNT,
            name: 'Alice',
            avatar: null,
          },
        ],
        profileKinds: [],
      },
    };
  }
  if (
    parsed.articles === 'window' &&
    opts.query.includes('IndexedPostsByRefs')
  ) {
    return { data: { postsCurrent: [] } };
  }
  if (
    parsed.articles === 'window' &&
    (opts.query.includes('ViewerPostReactions') ||
      opts.query.includes('SocialSpendEvents'))
  ) {
    return { data: { reactionsCurrent: [], socialSpendEvents: [] } };
  }
  if (
    parsed.articles === 'window' &&
    opts.query.includes('PostReactionCounts')
  ) {
    return { data: { reactionCounts: [] } };
  }
  if (
    parsed.articles === 'window' &&
    opts.query.includes('ThreadCountsByPaths')
  ) {
    return {
      data: {
        threadReplyCounts: [],
        quoteCounts: [],
        repostCounts: [],
      },
    };
  }

  const writingRows = e2eWritingRows(parsed.writing);
  const goneId = parsed.writingGone?.trim() ?? '';
  const visibleWritingRows =
    writingRows && goneId
      ? writingRows.filter((row) => row.postId !== goneId)
      : writingRows;
  const attributedWritingRows =
    visibleWritingRows && parsed.actor === 'delegate'
      ? visibleWritingRows.map((row) => ({ ...row, actorId: E2E_DELEGATE_ACTOR }))
      : visibleWritingRows;
  if (attributedWritingRows && isPostsFeedQuery(opts.query)) {
    return { data: { postsFeed: attributedWritingRows } };
  }
  if (attributedWritingRows && isPostsCurrentQuery(opts.query)) {
    const postId =
      typeof variables.postId === 'string' ? variables.postId.trim() : '';
    return {
      data: {
        postsCurrent: postId
          ? attributedWritingRows.filter((row) => row.postId === postId)
          : attributedWritingRows,
      },
    };
  }
  if (writingRows && opts.query.includes('DeleteGuardPostEarliestSet')) {
    return {
      data: {
        dataUpdates: [{ blockHeight: 200, operation: 'set' }],
      },
    };
  }
  if (
    writingRows &&
    opts.query.includes('DeleteGuardScarcesCollectionsByPath')
  ) {
    const sourcePostPath =
      typeof variables.sourcePostPath === 'string'
        ? variables.sourcePostPath.trim()
        : '';
    const nightPath = `${E2E_WRITING_ACCOUNT}/post/night`;
    return {
      data: {
        scarcesCollectionsCurrent:
          sourcePostPath === nightPath ? [e2eWritingDropRow()] : [],
      },
    };
  }
  if (
    writingRows &&
    opts.query.includes('DeleteGuardScarcesCollectionsByCreator')
  ) {
    return { data: { scarcesCollectionsCurrent: [e2eWritingDropRow()] } };
  }
  if (
    writingRows &&
    (opts.query.includes('DeleteGuardScarcesListingsByPath') ||
      opts.query.includes('DeleteGuardScarcesListingsByAuthor'))
  ) {
    return { data: { scarcesActiveListings: [] } };
  }
  if (goneId && opts.query.includes('PersonalPostLatestTombstone')) {
    const path =
      typeof variables.path === 'string' ? variables.path.trim() : '';
    const gonePath = `${E2E_WRITING_ACCOUNT}/post/${goneId}`;
    return {
      data: {
        dataUpdates:
          !path || path === gonePath
            ? [{ blockHeight: 220, operation: 'remove' }]
            : [],
      },
    };
  }
  if (writingRows && isScarcesEventsQuery(opts.query)) {
    return { data: { scarcesEvents: [] } };
  }
  if (writingRows && isActiveListingsQuery(opts.query)) {
    return { data: { scarcesActiveListings: [] } };
  }
  if (writingRows && isCreatorCatalogQuery(opts.query)) {
    return { data: { scarcesCollectionsCurrent: [e2eWritingDropRow()] } };
  }
  if (writingRows && isCollectionCurrentQuery(opts.query)) {
    const collectionId =
      typeof variables.collectionId === 'string' ? variables.collectionId : '';
    return {
      data: {
        scarcesCollectionsCurrent:
          collectionId === 'night-essay' ? [e2eWritingDropRow()] : [],
      },
    };
  }

  if (parsed.hub && isAppRowQuery(opts.query)) {
    return { data: { scarcesApps: [e2eHubAppRow(parsed.hub)] } };
  }
  if (parsed.hub && isAppStatsQuery(opts.query)) {
    return { data: { scarcesAppStats: [e2eHubStatsRow()] } };
  }
  if (parsed.hub && isOwnedByQuery(opts.query)) {
    return { data: { scarcesTokenOwners: e2eHubOwnedRows(parsed.hub) } };
  }
  if (parsed.hub === 'held' && isCollectionsByIdsQuery(opts.query)) {
    return {
      data: { scarcesCollectionsCurrent: e2eHubHeldCollectionRows() },
    };
  }
  if (parsed.hub && isAppCatalogQuery(opts.query, variables)) {
    return {
      data: { scarcesCollectionsCurrent: e2eHubCatalogRows(parsed.hub) },
    };
  }

  if (parsed.discover === 'lists' && opts.query.includes('tickerCounts')) {
    return { data: { tickerCounts: e2eDiscoverTickerRows() } };
  }
  if (parsed.discover === 'lists' && opts.query.includes('hashtagCounts')) {
    return { data: { hashtagCounts: e2eDiscoverHashtagRows() } };
  }
  if (parsed.discover === 'lists' && isPostsFeedQuery(opts.query)) {
    return { data: { postsFeed: e2eDiscoverMovingPostRows() } };
  }
  if (parsed.discover === 'lists' && isProfileBatchQuery(opts.query)) {
    const ids = Array.isArray(variables.ids)
      ? variables.ids.filter((id): id is string => typeof id === 'string')
      : e2eDiscoverMovingPostRows().map((row) => row.accountId);
    return {
      data: {
        profileSearch: e2eDiscoverMovingProfileRows(ids),
        profileKinds: [],
      },
    };
  }
  if (parsed.discover === 'lists' && opts.query.includes('scarcesAppStats')) {
    return { data: { scarcesAppStats: e2eDiscoverMovingHubStatsRows() } };
  }
  if (parsed.discover === 'lists' && opts.query.includes('RankedHubApps')) {
    return { data: { scarcesApps: e2eDiscoverMovingHubAppRows() } };
  }

  if (parsed.profile === 'banner' && isProfileGetQuery(opts.query)) {
    return { data: { profilesCurrent: e2eProfileBannerRows() } };
  }
  if (
    parsed.profile === 'banner' &&
    opts.query.includes('query StandingCounts(')
  ) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        standingCounts: [
          {
            accountId: id,
            standingWithCount: 6,
            lastStandingBlock: 1,
          },
        ],
        standingOutCounts: [],
      },
    };
  }
  if (
    parsed.profile === 'banner' &&
    opts.query.includes('query ProfileLookup(')
  ) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        profileSearch: [
          {
            accountId: id,
            name: 'Banner E2E',
            bio: null,
            avatar: null,
            banner: `ipfs://${E2E_PROFILE_BANNER_CID}`,
            standingCount: 6,
            standingWithCount: 0,
            mutualStandingCount: 0,
            endorsementsReceivedCount: 0,
            endorsementsGivenCount: 0,
            firstProfileTimestamp: 1_700_000_000_000,
            lastProfileBlock: 1,
            lastProfileTimestamp: 1_700_000_000_000,
            lastActivityBlock: 1,
          },
        ],
        profileKinds: [],
      },
    };
  }
  if (
    parsed.profile === 'banner' &&
    opts.query.includes('query ProfileMutualCount(')
  ) {
    return {
      data: {
        profileSearch: [{ mutualStandingCount: 0 }],
      },
    };
  }
  if (parsed.profile === 'cover' && isProfileGetQuery(opts.query)) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return { data: { profilesCurrent: e2eProfileCoverRows(id) } };
  }
  if (parsed.profile === 'cover' && opts.query.includes('query PageConfig(')) {
    const id =
      typeof variables.accountId === 'string' && variables.accountId.trim()
        ? variables.accountId
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        pagesCurrent: [
          {
            accountId: id,
            dataId: 'main',
            value: JSON.stringify({
              template: 'creator',
              face: { avatarMode: 'cover', heroSource: 'avatar' },
            }),
            blockHeight: 1,
            blockTimestamp: 1,
            operation: 'set',
          },
        ],
      },
    };
  }
  if (parsed.profile === 'minimal' && isProfileGetQuery(opts.query)) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return { data: { profilesCurrent: e2eProfileMinimalRows(id) } };
  }
  if (
    parsed.profile === 'minimal' &&
    opts.query.includes('query PageConfig(')
  ) {
    const id =
      typeof variables.accountId === 'string' && variables.accountId.trim()
        ? variables.accountId
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        pagesCurrent: [
          {
            accountId: id,
            dataId: 'main',
            value: JSON.stringify({
              face: { heroSource: 'none' },
            }),
            blockHeight: 1,
            blockTimestamp: 1,
            operation: 'set',
          },
        ],
      },
    };
  }
  if (parsed.profile === 'video' && isProfileGetQuery(opts.query)) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return { data: { profilesCurrent: e2eProfileVideoRows(id) } };
  }
  if (parsed.profile === 'org' && isProfileGetQuery(opts.query)) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return { data: { profilesCurrent: e2eProfileOrgRows(id) } };
  }
  if (parsed.profile === 'pin' && isProfileGetQuery(opts.query)) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PIN_ACCOUNT;
    return { data: { profilesCurrent: e2eProfilePinRows(id) } };
  }
  if (parsed.profile === 'pin' && isPostsFeedQuery(opts.query)) {
    const author =
      typeof variables.author === 'string' && variables.author.trim()
        ? variables.author
        : E2E_PIN_ACCOUNT;
    return { data: { postsFeed: e2eProfilePinPostRows(author) } };
  }
  if (parsed.profile === 'pin' && isPostsCurrentQuery(opts.query)) {
    const author =
      typeof variables.accountId === 'string' && variables.accountId.trim()
        ? variables.accountId
        : E2E_PIN_ACCOUNT;
    const postId =
      typeof variables.postId === 'string' ? variables.postId.trim() : '';
    const rows = e2eProfilePinPostRows(author);
    return {
      data: {
        postsCurrent: postId
          ? rows.filter((entry) => entry.postId === postId)
          : rows,
      },
    };
  }
  if (parsed.profile === 'book' && isProfileGetQuery(opts.query)) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return { data: { profilesCurrent: e2eProfileBookRows(id) } };
  }
  if (parsed.profile === 'book' && opts.query.includes('query PageConfig(')) {
    const id =
      typeof variables.accountId === 'string' && variables.accountId.trim()
        ? variables.accountId
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        pagesCurrent: [
          {
            accountId: id,
            dataId: 'main',
            value: JSON.stringify({
              template: 'creator',
              face: { bookId: 'chapter-one', heroSource: 'banner' },
            }),
            blockHeight: 1,
            blockTimestamp: 1,
            operation: 'set',
          },
        ],
      },
    };
  }
  if (parsed.profile === 'book' && isCollectionCurrentQuery(opts.query)) {
    const collectionId =
      typeof variables.collectionId === 'string' ? variables.collectionId : '';
    if (collectionId !== 'chapter-one') {
      return { data: { scarcesCollectionsCurrent: [] } };
    }
    return {
      data: {
        scarcesCollectionsCurrent: [
          {
            ...e2eDropCollectionRow('chapter-one'),
            creatorId: E2E_PROFILE_ACCOUNT,
          },
        ],
      },
    };
  }
  if (parsed.profile === 'song' && isProfileGetQuery(opts.query)) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return { data: { profilesCurrent: e2eProfileSongRows(id) } };
  }
  if (parsed.profile === 'song' && opts.query.includes('query PageConfig(')) {
    const id =
      typeof variables.accountId === 'string' && variables.accountId.trim()
        ? variables.accountId
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        pagesCurrent: [
          {
            accountId: id,
            dataId: 'main',
            value: JSON.stringify({
              template: 'creator',
              face: { songId: 'night-drive', heroSource: 'banner' },
            }),
            blockHeight: 1,
            blockTimestamp: 1,
            operation: 'set',
          },
        ],
      },
    };
  }
  if (parsed.profile === 'song' && isCollectionCurrentQuery(opts.query)) {
    const collectionId =
      typeof variables.collectionId === 'string' ? variables.collectionId : '';
    if (collectionId !== 'night-drive') {
      return { data: { scarcesCollectionsCurrent: [] } };
    }
    return {
      data: {
        scarcesCollectionsCurrent: [
          {
            ...e2eDropCollectionRow('night-drive'),
            creatorId: E2E_PROFILE_ACCOUNT,
          },
        ],
      },
    };
  }
  if (parsed.profile === 'links' && isPostsFeedQuery(opts.query)) {
    return { data: { postsFeed: [] } };
  }
  if (parsed.profile === 'links' && isProfileGetQuery(opts.query)) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return { data: { profilesCurrent: e2eProfileLinkRows(id) } };
  }
  if (parsed.profile === 'links' && opts.query.includes('query PageConfig(')) {
    return { data: { pagesCurrent: [] } };
  }
  if (parsed.profile === 'signature' && isProfileGetQuery(opts.query)) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        profilesCurrent: [
          e2eProfileFaceRow(id, 'name', 'Signature Face'),
          e2eProfileFaceRow(id, 'avatar', `ipfs://${E2E_PROFILE_BANNER_CID}`),
        ],
      },
    };
  }
  if (
    parsed.profile === 'signature' &&
    opts.query.includes('query PageConfig(')
  ) {
    const id =
      typeof variables.accountId === 'string' && variables.accountId.trim()
        ? variables.accountId
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        pagesCurrent: [
          {
            accountId: id,
            dataId: 'main',
            value: JSON.stringify({
              mood: { id: 'signature', since: 1 },
              moodUnlocks: { signature: { since: 1 } },
            }),
            blockHeight: 1,
            blockTimestamp: 1,
            operation: 'set',
          },
        ],
      },
    };
  }
  if (
    parsed.profile === 'links' &&
    opts.query.includes('query StandingCounts(')
  ) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        standingCounts: [
          {
            accountId: id,
            standingWithCount: 12,
            lastStandingBlock: 1,
          },
        ],
        standingOutCounts: [
          {
            accountId: id,
            standingWithOthersCount: 4,
            lastStandingBlock: 1,
          },
        ],
      },
    };
  }
  if (
    parsed.profile === 'links' &&
    opts.query.includes('query ProfileLookup(')
  ) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        profileSearch: [
          {
            accountId: id,
            name: 'Link Face',
            bio: 'A line of the face above the social links.',
            avatar: null,
            banner: null,
            standingCount: 12,
            standingWithCount: 4,
            mutualStandingCount: 2,
            endorsementsReceivedCount: 3,
            endorsementsGivenCount: 1,
            firstProfileTimestamp: 1_700_000_000_000,
            lastProfileBlock: 1,
            lastProfileTimestamp: 1_700_000_000_000,
            lastActivityBlock: 1,
          },
        ],
        profileKinds: [],
      },
    };
  }
  if (
    parsed.profile === 'dao-standing' &&
    opts.query.includes('query StandingCounts(')
  ) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        standingCounts: [
          {
            accountId: id,
            standingWithCount: 2,
            lastStandingBlock: 1,
          },
        ],
        standingOutCounts: [],
      },
    };
  }
  if (
    parsed.profile === 'dao-standing' &&
    opts.query.includes('query ProfileMutualCount(')
  ) {
    return {
      data: {
        profileSearch: [{ mutualStandingCount: 0 }],
      },
    };
  }

  if (parsed.guild && isGroupsByIdsQuery(opts.query)) {
    return { data: { groupsCurrent: e2eGuildCurrentRows(parsed.guild) } };
  }
  if (parsed.guild && isGroupFeedQuery(opts.query)) {
    return {
      data: {
        postsCurrent:
          parsed.guildFeed === 'alice' ? e2eGuildFeedStubRows() : [],
      },
    };
  }
  if (parsed.guild && isGroupMembershipForQuery(opts.query)) {
    const viewerId =
      typeof variables.memberId === 'string' ? variables.memberId : '';
    return {
      data: {
        groupMembersCurrent: e2eGuildMembershipRows(parsed.guild, viewerId),
      },
    };
  }
  if (parsed.guild && isGroupBannedOfQuery(opts.query)) {
    return {
      data: { groupBlacklistCurrent: e2eGuildBannedRows(parsed.guild) },
    };
  }
  if (parsed.guild && isGroupMembersOfQuery(opts.query)) {
    return {
      data: { groupMembersCurrent: e2eGuildMemberRows(parsed.guild) },
    };
  }
  if (parsed.guild && isGroupMemberCountsQuery(opts.query)) {
    return {
      data: { groupMemberCounts: e2eGuildMemberCountRows(parsed.guild) },
    };
  }
  if (parsed.guild && isGroupPostCountQuery(opts.query)) {
    return {
      data: { postsCurrentAggregate: { aggregate: { count: 0 } } },
    };
  }
  if (parsed.guild && isProfileBatchQuery(opts.query)) {
    return { data: { profileSearch: [], profileKinds: [] } };
  }

  if (
    parsed.market &&
    (parsed.market === 'shop' || parsed.market === 'shop-empty') &&
    isMarketShopCatalogQuery(opts.query, variables)
  ) {
    return {
      data: {
        scarcesCollectionsCurrent: e2eMarketShopCatalogRows(parsed.market),
      },
    };
  }
  if (parsed.market && isActiveListingsQuery(opts.query)) {
    return {
      data: {
        scarcesActiveListings: filterE2eActiveListingRows(
          e2eMarketListingRows(parsed.market),
          variables
        ),
      },
    };
  }
  if (parsed.market && isScarcesEventsQuery(opts.query)) {
    return { data: { scarcesEvents: [] } };
  }
  if (parsed.market && isProfileBatchQuery(opts.query)) {
    return { data: { profileSearch: [], profileKinds: [] } };
  }

  if (parsed.drop && isCollectionCurrentQuery(opts.query)) {
    const collectionId =
      typeof variables.collectionId === 'string' ? variables.collectionId : '';
    return {
      data: {
        scarcesCollectionsCurrent: e2eDropCurrentRows(
          parsed.drop,
          collectionId
        ),
      },
    };
  }
  if (parsed.drop === 'held' && isOwnsCollectionEditionQuery(opts.query)) {
    const collectionId =
      typeof variables.collectionId === 'string' ? variables.collectionId : '';
    return {
      data: {
        scarcesTokenOwners: collectionId
          ? [{ tokenId: `${collectionId}:3` }]
          : [],
      },
    };
  }
  if (parsed.drop && isScarcesEventsQuery(opts.query)) {
    return { data: { scarcesEvents: [] } };
  }

  if (parsed.vault && isOwnedByQuery(opts.query)) {
    return { data: { scarcesTokenOwners: e2eVaultOwnedRows(parsed.vault) } };
  }
  if (parsed.vault && isCollectionsByIdsQuery(opts.query)) {
    return {
      data: { scarcesCollectionsCurrent: e2eVaultCollectionRows(parsed.vault) },
    };
  }
  if (parsed.vault && isActiveListingsQuery(opts.query)) {
    return {
      data: { scarcesActiveListings: e2eVaultListingRows(parsed.vault) },
    };
  }
  if (
    parsed.drops &&
    isCreatorCatalogQuery(opts.query) &&
    !isAppCatalogQuery(opts.query, variables)
  ) {
    return {
      data: { scarcesCollectionsCurrent: e2eDropsListRows(parsed.drops) },
    };
  }
  if (parsed.drops && isCollectionCurrentQuery(opts.query)) {
    const collectionId =
      typeof variables.collectionId === 'string' ? variables.collectionId : '';
    const row =
      e2eDropsListRows(parsed.drops).find(
        (entry) => entry.collectionId === collectionId
      ) ?? null;
    return {
      data: { scarcesCollectionsCurrent: row ? [row] : [] },
    };
  }
  if (parsed.drops && opts.query.includes('query Profiles(')) {
    return { data: { profilesCurrent: [] } };
  }
  if (parsed.drops && isProfileBatchQuery(opts.query)) {
    return {
      data: {
        profileSearch: [
          { accountId: 'alice.near', name: 'Alice', avatar: null },
        ],
        profileKinds: [],
      },
    };
  }
  if (parsed.drops && opts.query.includes('LoveFan')) {
    return {
      data: {
        scarceAlbumLoveFans: [],
        scarceAlbumLoveFanIds: [],
        scarceDropLoveFans: [],
        scarceDropLoveFanIds: [],
        scarceCollectionLoveFans: [],
        scarceCollectionLoveFanIds: [],
      },
    };
  }

  if (
    parsed.catalog &&
    isCreatorCatalogQuery(opts.query) &&
    !isAppCatalogQuery(opts.query, variables)
  ) {
    return {
      data: { scarcesCollectionsCurrent: e2eSeriesCatalogRows(parsed.catalog) },
    };
  }
  if (isSignalsProfile(parsed.profile) && isProfileGetQuery(opts.query)) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        profilesCurrent: [
          e2eProfileFaceRow(id, 'name', e2eSignalsFaceName(parsed.profile)),
        ],
      },
    };
  }
  if (
    isSignalsProfile(parsed.profile) &&
    opts.query.includes('query ProfileLookup(')
  ) {
    const id =
      typeof variables.id === 'string' && variables.id.trim()
        ? variables.id
        : E2E_PROFILE_ACCOUNT;
    return {
      data: {
        profileSearch: [e2eSignalsLookupRow(id, parsed.profile)],
        profileKinds: [],
      },
    };
  }
  if (
    isSignalsProfile(parsed.profile) &&
    opts.query.includes('query PageConfig(')
  ) {
    return { data: { pagesCurrent: [] } };
  }
  if (isSignalsProfile(parsed.profile) && isPostsFeedQuery(opts.query)) {
    return { data: { postsFeed: [] } };
  }
  return null;
}

function isSignalsProfile(
  profile: E2eGraphProfile | undefined
): profile is
  | 'signals'
  | 'signals-partial'
  | 'signals-unranked'
  | 'signals-zero' {
  return (
    profile === 'signals' ||
    profile === 'signals-partial' ||
    profile === 'signals-unranked' ||
    profile === 'signals-zero'
  );
}

function e2eSignalsFaceName(
  profile: E2eGraphProfile | undefined
): string {
  if (profile === 'signals-partial') return 'Partial Face';
  if (profile === 'signals-unranked') return 'Unranked Face';
  if (profile === 'signals-zero') return 'Quiet Face';
  return 'Signals Face';
}

function e2eSignalsLookupRow(
  accountId: string,
  profile: E2eGraphProfile | undefined
) {
  const counts =
    profile === 'signals-partial'
      ? {
          standingCount: 4,
          standingWithCount: 0,
          mutualStandingCount: 0,
          endorsementsReceivedCount: 0,
          endorsementsGivenCount: 2,
        }
      : profile === 'signals-zero'
        ? {
            standingCount: 0,
            standingWithCount: 0,
            mutualStandingCount: 0,
            endorsementsReceivedCount: 0,
            endorsementsGivenCount: 0,
          }
        : {
            standingCount: 14,
            standingWithCount: 17,
            mutualStandingCount: 3,
            endorsementsReceivedCount: 5,
            endorsementsGivenCount: 4,
          };
  return {
    accountId,
    name: e2eSignalsFaceName(profile),
    bio: null,
    avatar: null,
    banner: null,
    ...counts,
    firstProfileTimestamp: 1_700_000_000_000,
    lastProfileBlock: 1,
    lastProfileTimestamp: 1_700_000_000_000,
    lastActivityBlock: 1,
  };
}

function e2eSignalsReputationRows(profile: E2eGraphProfile | undefined) {
  if (profile === 'signals-zero' || profile === 'signals-partial') return [];
  if (profile === 'signals-unranked') {
    return [
      {
        reputation: '13.6',
        rank: 0,
        socialScore: '1',
        commitmentScore: '1',
        qualityScore: '1',
        consistencyScore: '1',
        scarcesScore: '1',
        confidenceScore: '0.9',
        totalPosts: 4,
        paidSupportSpenders: 1,
        uniqueInboundPeers: 1,
        uniqueScarceFans: 0,
        amplifyEvents: 0,
        lockMonths: 1,
      },
    ];
  }
  if (profile === 'signals') {
    return [
      {
        reputation: '13.6',
        rank: 5,
        socialScore: '1',
        commitmentScore: '1',
        qualityScore: '1',
        consistencyScore: '1',
        scarcesScore: '1',
        confidenceScore: '0.9',
        totalPosts: 4,
        paidSupportSpenders: 1,
        uniqueInboundPeers: 1,
        uniqueScarceFans: 0,
        amplifyEvents: 0,
        lockMonths: 1,
      },
    ];
  }
  return [];
}

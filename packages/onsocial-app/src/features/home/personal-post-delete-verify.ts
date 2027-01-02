import type { OnSocial } from '@onsocial/sdk';
import {
  parseDropPaintSnapshot,
  parsePostCollectionEmbed,
  parsePostTokenEmbed,
} from '@/lib/post-display';

const EVENT_PAGE = 50;
const COLLECTION_PAGE = 40;
const LISTING_PAGE = 40;
/** Stop before an unbounded walk; hitting this without exhaustion fails closed. */
const EVENT_SAFETY_CAP = 2000;
const COLLECTION_SAFETY_CAP = 800;
const LISTING_SAFETY_CAP = 800;

type ScarceEventLite = {
  id?: string | null;
  eventType?: string | null;
  operation?: string | null;
  tokenId?: string | null;
  collectionId?: string | null;
  extraData?: string | null;
  blockHeight?: number | string | null;
};

/** Unscoped walk (no post height): keep the historical fail-closed cap. */
const TOKEN_READ_CAP = 32;
/** Post-creation ids-only mints only; still bounded. */
const POST_CREATION_TOKEN_READ_CAP = 128;
const TOKEN_READ_CONCURRENCY = 8;

type CollectionLite = {
  collectionId?: string | null;
  sourcePostPath?: string | null;
  extraJson?: string | null;
  metadataTemplate?: string | null;
  metadata?: string | null;
};

type ListingLite = {
  listingKey?: string | null;
  sourcePostPath?: string | null;
  extraJson?: string | null;
};

function parseJsonObject(value: unknown): Record<string, unknown> | null {
  if (!value) return null;
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function jsonString(
  obj: Record<string, unknown>,
  key: string
): string | undefined {
  const value = obj[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * Positive integer height from a number, digit string, or bigint.
 * Zero, negative, fractional, and junk values are invalid.
 */
function parsePositiveBlockHeight(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value > 0n ? value : null;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value <= 0) return null;
    return BigInt(value);
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return null;
  try {
    const height = BigInt(trimmed);
    return height > 0n ? height : null;
  } catch {
    return null;
  }
}

function isScarceBurnEvent(row: ScarceEventLite, tokenId: string): boolean {
  // scarces-onsocial emits SCARCE_UPDATE/burn (plus NEP-171 nft_burn);
  // scarces_events indexes eventType SCARCE_UPDATE and operation burn.
  return (
    row.eventType === 'SCARCE_UPDATE' &&
    row.operation === 'burn' &&
    row.tokenId?.trim() === tokenId
  );
}

function tokenBurnProven(events: ScarceEventLite[], tokenId: string): boolean {
  return events.some((row) => isScarceBurnEvent(row, tokenId));
}

/**
 * Same unwrap as the indexer `event_extra_blob`: `extra` first (object or
 * JSON string), else `metadata` then `metadata.extra`.
 */
function eventExtraBlob(
  data: Record<string, unknown>
): Record<string, unknown> | null {
  if (data.extra !== undefined && data.extra !== null) {
    return parseJsonObject(data.extra);
  }
  const metadata = parseJsonObject(data.metadata);
  if (!metadata) return null;
  return parseJsonObject(metadata.extra);
}

/** Mirrors indexer `source_post_path_from_extra`. */
function sourcePostFromExtra(extra: Record<string, unknown>): {
  author?: string;
  postId?: string;
  path?: string;
} | null {
  const direct =
    jsonString(extra, 'postPath') ?? jsonString(extra, 'sourcePostPath');
  if (direct) return { path: direct };
  const nested = parseJsonObject(extra.sourcePost);
  if (!nested) return null;
  const path = jsonString(nested, 'path');
  if (path) return { path };
  const author = jsonString(nested, 'author');
  const postId = jsonString(nested, 'postId');
  if (!author && !postId) return null;
  return { author, postId };
}

function sourcePostFromUnknown(value: unknown): {
  author?: string;
  postId?: string;
  path?: string;
} | null {
  const obj = parseJsonObject(value);
  if (!obj) return null;
  const extra = eventExtraBlob(obj);
  if (extra) return sourcePostFromExtra(extra);
  return sourcePostFromExtra(obj);
}

function sourcePostMatches(
  source: { author?: string; postId?: string; path?: string } | null,
  author: string,
  postId: string,
  wantPath: string
): boolean {
  if (!source) return false;
  if (source.path && source.path === wantPath) return true;
  return source.author === author && source.postId === postId;
}

function rowSourcesPost(
  sourcePostPath: string | null | undefined,
  blobs: unknown[],
  author: string,
  postId: string,
  wantPath: string
): boolean {
  if (sourcePostPath?.trim() === wantPath) return true;
  return blobs.some((blob) =>
    sourcePostMatches(sourcePostFromUnknown(blob), author, postId, wantPath)
  );
}

/** True when post JSON names a drop, scarce, collection, or token product. */
export function postValueHasScarceMarker(value: string): boolean {
  if (parsePostCollectionEmbed(value)) return true;
  if (parsePostTokenEmbed(value)) return true;
  if (parseDropPaintSnapshot(value)) return true;
  const parsed = parseJsonObject(value);
  if (!parsed) return false;
  const onsocial = parseJsonObject(parseJsonObject(parsed.x)?.onsocial);
  if (onsocial?.drop) return true;
  if (parsed.scarce || parsed.collection || parsed.token) return true;
  if (Array.isArray(parsed.embeds)) {
    for (const entry of parsed.embeds) {
      const embed = parseJsonObject(entry);
      const kind = typeof embed?.kind === 'string' ? embed.kind : '';
      if (kind === 'collection' || kind === 'token' || kind === 'scarce') {
        return true;
      }
    }
  }
  return false;
}

async function graphqlData<T>(
  client: OnSocial,
  query: string,
  variables: Record<string, unknown>
): Promise<T> {
  const res = await client.query.graphql<T>({ query, variables });
  if (res.errors?.length || res.data == null) {
    throw new Error('Scarce indexer lookup failed.');
  }
  return res.data;
}

/**
 * Earliest `set` height for this post path. `posts_current.block_height` is
 * overwritten on every later `set`, so it cannot be the scarce lower bound.
 * data_updates.path is `${accountId}/post/${postId}`; block_height is BIGINT.
 */
async function earliestPostSetHeight(
  client: OnSocial,
  path: string
): Promise<bigint | null> {
  const data = await graphqlData<{
    dataUpdates: Array<{ blockHeight?: number | string | null }>;
  }>(
    client,
    `query DeleteGuardPostEarliestSet($path: String!) {
        dataUpdates(
          where: {
            _and: [
              { path: { _eq: $path } },
              { operation: { _eq: "set" } }
            ]
          },
          orderBy: [{ blockHeight: ASC }],
          limit: 1
        ) {
          blockHeight
        }
      }`,
    { path }
  );
  if (!Array.isArray(data.dataUpdates)) {
    throw new Error('Post creation lookup returned no data.');
  }
  const row = data.dataUpdates[0];
  if (!row) return null;
  return parsePositiveBlockHeight(row.blockHeight);
}

function scarceMinBlockHeight(
  earliestSetHeight: bigint | null,
  postBlockHeight: unknown
): bigint | null {
  if (earliestSetHeight == null) return null;
  const postHeight = parsePositiveBlockHeight(postBlockHeight);
  if (postHeight != null && postHeight < earliestSetHeight) return postHeight;
  return earliestSetHeight;
}

async function paginateEvents(
  client: OnSocial,
  author: string,
  minBlockHeight: bigint | null
): Promise<ScarceEventLite[]> {
  const rows: ScarceEventLite[] = [];
  let offset = 0;
  const fromBlock = minBlockHeight != null;
  // scarces_events.block_height is Postgres BIGINT; Hasura scalar is bigint.
  const query = fromBlock
    ? `query DeleteGuardScarcesEventsFromBlock($author: String!, $limit: Int!, $offset: Int!, $minBlockHeight: bigint!) {
        scarcesEvents(
          where: {
            author: { _eq: $author },
            blockHeight: { _gte: $minBlockHeight }
          },
          limit: $limit,
          offset: $offset,
          orderBy: [{blockHeight: DESC}, {id: DESC}]
        ) {
          id
          eventType
          operation
          tokenId
          collectionId
          extraData
          blockHeight
        }
      }`
    : `query DeleteGuardScarcesEvents($author: String!, $limit: Int!, $offset: Int!) {
        scarcesEvents(
          where: { author: { _eq: $author } },
          limit: $limit,
          offset: $offset,
          orderBy: [{blockHeight: DESC}, {id: DESC}]
        ) {
          id
          eventType
          operation
          tokenId
          collectionId
          extraData
          blockHeight
        }
      }`;
  while (offset < EVENT_SAFETY_CAP) {
    const data = await graphqlData<{ scarcesEvents: ScarceEventLite[] }>(
      client,
      query,
      fromBlock
        ? {
            author,
            limit: EVENT_PAGE,
            offset,
            minBlockHeight: minBlockHeight.toString(),
          }
        : { author, limit: EVENT_PAGE, offset }
    );
    const page = data.scarcesEvents;
    if (!Array.isArray(page)) {
      throw new Error('Scarce event lookup returned no data.');
    }
    rows.push(...page);
    if (page.length < EVENT_PAGE) return rows;
    offset += EVENT_PAGE;
  }
  throw new Error('Scarce event lookup hit the safety cap.');
}

async function paginateCollections(
  client: OnSocial,
  opts: { creatorId?: string; sourcePostPath?: string }
): Promise<CollectionLite[]> {
  const rows: CollectionLite[] = [];
  let offset = 0;
  const byPath = Boolean(opts.sourcePostPath);
  const query = byPath
    ? `query DeleteGuardScarcesCollectionsByPath($limit: Int!, $offset: Int!, $sourcePostPath: String!) {
        scarcesCollectionsCurrent(
          where: { sourcePostPath: { _eq: $sourcePostPath } },
          limit: $limit,
          offset: $offset,
          orderBy: [{collectionId: ASC}]
        ) {
          collectionId
          sourcePostPath
          extraJson
          metadataTemplate
          metadata
        }
      }`
    : `query DeleteGuardScarcesCollectionsByCreator($limit: Int!, $offset: Int!, $creatorId: String!) {
        scarcesCollectionsCurrent(
          where: { creatorId: { _eq: $creatorId } },
          limit: $limit,
          offset: $offset,
          orderBy: [{collectionId: ASC}]
        ) {
          collectionId
          sourcePostPath
          extraJson
          metadataTemplate
          metadata
        }
      }`;
  while (offset < COLLECTION_SAFETY_CAP) {
    const data = await graphqlData<{
      scarcesCollectionsCurrent: CollectionLite[];
    }>(
      client,
      query,
      byPath
        ? {
            limit: COLLECTION_PAGE,
            offset,
            sourcePostPath: opts.sourcePostPath,
          }
        : {
            limit: COLLECTION_PAGE,
            offset,
            creatorId: opts.creatorId,
          }
    );
    const page = data.scarcesCollectionsCurrent;
    if (!Array.isArray(page)) {
      throw new Error('Scarce collection lookup returned no data.');
    }
    rows.push(...page);
    if (page.length < COLLECTION_PAGE) return rows;
    offset += COLLECTION_PAGE;
  }
  throw new Error('Scarce collection lookup hit the safety cap.');
}

function eventOmitsProvenance(extraData: string | null | undefined): boolean {
  const obj = parseJsonObject(extraData);
  if (!obj) return true;
  const hasExtra =
    obj.extra !== undefined && obj.extra !== null && obj.extra !== '';
  const hasMetadata =
    obj.metadata !== undefined && obj.metadata !== null && obj.metadata !== '';
  return !hasExtra && !hasMetadata;
}

function idsOnlyQuickMintOnOrAfter(
  row: ScarceEventLite,
  minBlockHeight: bigint | null
): boolean {
  if (
    row.eventType !== 'SCARCE_UPDATE' ||
    row.operation !== 'quick_mint' ||
    !row.tokenId?.trim() ||
    !eventOmitsProvenance(row.extraData)
  ) {
    return false;
  }
  if (minBlockHeight == null) return true;
  const eventHeight = parsePositiveBlockHeight(row.blockHeight);
  // Filtering requires a valid event height; missing/invalid stays in the walk.
  if (eventHeight == null) return true;
  return eventHeight >= minBlockHeight;
}

async function idsOnlyQuickMintBlocks(
  client: OnSocial,
  events: ScarceEventLite[],
  author: string,
  postId: string,
  wantPath: string,
  minBlockHeight: bigint | null
): Promise<boolean> {
  const tokenIds = [
    ...new Set(
      events
        .filter((row) => idsOnlyQuickMintOnOrAfter(row, minBlockHeight))
        .map((row) => row.tokenId!.trim())
    ),
  ];
  const cap =
    minBlockHeight != null ? POST_CREATION_TOKEN_READ_CAP : TOKEN_READ_CAP;
  if (tokenIds.length > cap) {
    throw new Error('Scarce token lookup hit the safety cap.');
  }
  if (tokenIds.length === 0) return false;

  let next = 0;
  let blocked = false;
  const workers = Array.from(
    { length: Math.min(TOKEN_READ_CONCURRENCY, tokenIds.length) },
    async () => {
      while (!blocked) {
        const index = next++;
        if (index >= tokenIds.length) return;
        const tokenId = tokenIds[index]!;
        const token = await client.scarces.tokens.get(tokenId);
        if (!token) {
          if (tokenBurnProven(events, tokenId)) continue;
          throw new Error('Scarce token lookup returned no token.');
        }
        if (
          sourcePostMatches(
            sourcePostFromUnknown(token.metadata ?? token),
            author,
            postId,
            wantPath
          )
        ) {
          blocked = true;
          return;
        }
      }
    }
  );
  await Promise.all(workers);
  return blocked;
}

async function paginateListings(
  client: OnSocial,
  opts: { author?: string; sourcePostPath?: string }
): Promise<ListingLite[]> {
  const rows: ListingLite[] = [];
  let offset = 0;
  const byPath = Boolean(opts.sourcePostPath);
  const query = byPath
    ? `query DeleteGuardScarcesListingsByPath($limit: Int!, $offset: Int!, $sourcePostPath: String!) {
        scarcesActiveListings(
          where: { sourcePostPath: { _eq: $sourcePostPath } },
          limit: $limit,
          offset: $offset,
          orderBy: [{listingKey: ASC}]
        ) {
          listingKey
          sourcePostPath
          extraJson
        }
      }`
    : `query DeleteGuardScarcesListingsByAuthor($limit: Int!, $offset: Int!, $author: String!) {
        scarcesActiveListings(
          where: {
            _or: [
              { creatorId: { _eq: $author } },
              { sellerId: { _eq: $author } }
            ]
          },
          limit: $limit,
          offset: $offset,
          orderBy: [{listingKey: ASC}]
        ) {
          listingKey
          sourcePostPath
          extraJson
        }
      }`;
  while (offset < LISTING_SAFETY_CAP) {
    const data = await graphqlData<{
      scarcesActiveListings: ListingLite[];
    }>(
      client,
      query,
      byPath
        ? {
            limit: LISTING_PAGE,
            offset,
            sourcePostPath: opts.sourcePostPath,
          }
        : {
            limit: LISTING_PAGE,
            offset,
            author: opts.author,
          }
    );
    const page = data.scarcesActiveListings;
    if (!Array.isArray(page)) {
      throw new Error('Scarce listing lookup returned no data.');
    }
    rows.push(...page);
    if (page.length < LISTING_PAGE) return rows;
    offset += LISTING_PAGE;
  }
  throw new Error('Scarce listing lookup hit the safety cap.');
}

/**
 * Fail-closed scarce / collection / listing check for personal post delete.
 * Any query error or incomplete walk means the post is not eligible.
 * Reads Hasura-exposed dataUpdates plus scarces tables.
 */
export async function verifyPersonalPostScarceClear(
  client: OnSocial,
  post: {
    accountId: string;
    postId: string;
    value: string;
    blockHeight?: number | string | null;
    groupId?: string | null;
  }
): Promise<boolean> {
  if (postValueHasScarceMarker(post.value)) return false;
  const author = post.accountId.trim();
  const postId = post.postId.trim();
  if (!author || !postId) return false;
  const groupId = post.groupId?.trim() ?? '';
  const wantPath = groupId
    ? `${author}/groups/${groupId}/content/post/${postId}`
    : `${author}/post/${postId}`;

  try {
    // Earliest set is the creation height. posts_current.block_height moves
    // on overwrite, and Post Edit must keep using that original set height.
    const minBlockHeight = scarceMinBlockHeight(
      await earliestPostSetHeight(client, wantPath),
      post.blockHeight
    );
    const events = await paginateEvents(client, author, minBlockHeight);
    if (
      events.some((row) =>
        rowSourcesPost(null, [row.extraData], author, postId, wantPath)
      )
    ) {
      return false;
    }

    const byPath = await paginateCollections(client, {
      sourcePostPath: wantPath,
    });
    if (
      byPath.some((row) =>
        rowSourcesPost(
          row.sourcePostPath,
          [row.extraJson, row.metadataTemplate],
          author,
          postId,
          wantPath
        )
      )
    ) {
      return false;
    }

    const byCreator = await paginateCollections(client, { creatorId: author });
    if (
      byCreator.some((row) =>
        rowSourcesPost(
          row.sourcePostPath,
          [row.extraJson, row.metadataTemplate],
          author,
          postId,
          wantPath
        )
      )
    ) {
      return false;
    }

    const listingsByAuthor = await paginateListings(client, { author });
    const listingsByPath = await paginateListings(client, {
      sourcePostPath: wantPath,
    });
    if (
      [...listingsByAuthor, ...listingsByPath].some((row) =>
        rowSourcesPost(
          row.sourcePostPath,
          [row.extraJson],
          author,
          postId,
          wantPath
        )
      )
    ) {
      return false;
    }
    if (
      await idsOnlyQuickMintBlocks(
        client,
        events,
        author,
        postId,
        wantPath,
        minBlockHeight
      )
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

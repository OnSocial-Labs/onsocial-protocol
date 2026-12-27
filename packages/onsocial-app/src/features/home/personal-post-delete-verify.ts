import type { OnSocial } from '@onsocial/sdk';
import {
  parseDropPaintSnapshot,
  parsePostCollectionEmbed,
  parsePostTokenEmbed,
} from '@/lib/post-display';

const EVENT_PAGE = 50;
const COLLECTION_PAGE = 40;
/** Stop before an unbounded walk; hitting this without exhaustion fails closed. */
const EVENT_SAFETY_CAP = 2000;
const COLLECTION_SAFETY_CAP = 800;

type ScarceEventLite = {
  tokenId?: string | null;
  collectionId?: string | null;
  extraData?: string | null;
};

type CollectionLite = {
  collectionId?: string | null;
  sourcePostPath?: string | null;
  extraJson?: string | null;
  metadataTemplate?: string | null;
  metadata?: string | null;
};

type TokenLite = {
  tokenId?: string | null;
  metadata?: string | null;
  sourcePostPath?: string | null;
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

function sourcePostFromUnknown(value: unknown): {
  author?: string;
  postId?: string;
  path?: string;
} | null {
  const obj = parseJsonObject(value);
  if (!obj) return null;
  const nested = parseJsonObject(obj.sourcePost) ?? obj;
  const author =
    typeof nested.author === 'string'
      ? nested.author
      : typeof nested.postAuthor === 'string'
        ? nested.postAuthor
        : undefined;
  const postId = typeof nested.postId === 'string' ? nested.postId : undefined;
  const path =
    typeof nested.path === 'string'
      ? nested.path
      : typeof nested.postPath === 'string'
        ? nested.postPath
        : undefined;
  if (!author && !postId && !path) return null;
  return { author, postId, path };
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

async function paginateEvents(
  client: OnSocial,
  author: string
): Promise<ScarceEventLite[]> {
  const rows: ScarceEventLite[] = [];
  let offset = 0;
  while (offset < EVENT_SAFETY_CAP) {
    const data = await graphqlData<{ scarcesEvents: ScarceEventLite[] }>(
      client,
      `query DeleteGuardScarcesEvents($author: String!, $limit: Int!, $offset: Int!) {
        scarcesEvents(
          where: { author: { _eq: $author } },
          limit: $limit,
          offset: $offset,
          orderBy: [{blockHeight: DESC}]
        ) {
          tokenId
          collectionId
          extraData
        }
      }`,
      { author, limit: EVENT_PAGE, offset }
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
  while (offset < COLLECTION_SAFETY_CAP) {
    const where = opts.sourcePostPath
      ? 'sourcePostPath: { _eq: $sourcePostPath }'
      : 'creatorId: { _eq: $creatorId }';
    const data = await graphqlData<{
      scarcesCollectionsCurrent: CollectionLite[];
    }>(
      client,
      `query DeleteGuardScarcesCollections($limit: Int!, $offset: Int!, $creatorId: String, $sourcePostPath: String) {
        scarcesCollectionsCurrent(
          where: { ${where} },
          limit: $limit,
          offset: $offset
        ) {
          collectionId
          sourcePostPath
          extraJson
          metadataTemplate
          metadata
        }
      }`,
      {
        limit: COLLECTION_PAGE,
        offset,
        creatorId: opts.creatorId ?? null,
        sourcePostPath: opts.sourcePostPath ?? null,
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

async function tokensByIds(
  client: OnSocial,
  tokenIds: string[]
): Promise<TokenLite[]> {
  if (tokenIds.length === 0) return [];
  const data = await graphqlData<{ scarcesTokensCurrent: TokenLite[] }>(
    client,
    `query DeleteGuardTokens($ids: [String!]!) {
      scarcesTokensCurrent(where: { tokenId: { _in: $ids } }) {
        tokenId
        metadata
        sourcePostPath
      }
    }`,
    { ids: tokenIds }
  );
  if (!Array.isArray(data.scarcesTokensCurrent)) {
    throw new Error('Scarce token lookup returned no data.');
  }
  return data.scarcesTokensCurrent;
}

/**
 * Fail-closed scarce / collection / token check for personal post delete.
 * Any query error or incomplete walk means the post is not eligible.
 */
export async function verifyPersonalPostScarceClear(
  client: OnSocial,
  post: { accountId: string; postId: string; value: string }
): Promise<boolean> {
  if (postValueHasScarceMarker(post.value)) return false;
  const author = post.accountId.trim();
  const postId = post.postId.trim();
  if (!author || !postId) return false;
  const wantPath = `${author}/post/${postId}`;

  try {
    const events = await paginateEvents(client, author);
    if (
      events.some((row) =>
        sourcePostMatches(
          sourcePostFromUnknown(row.extraData),
          author,
          postId,
          wantPath
        )
      )
    ) {
      return false;
    }

    const byPath = await paginateCollections(client, {
      sourcePostPath: wantPath,
    });
    if (
      byPath.some(
        (row) =>
          row.sourcePostPath === wantPath ||
          sourcePostMatches(
            sourcePostFromUnknown(row.extraJson) ??
              sourcePostFromUnknown(row.metadataTemplate) ??
              sourcePostFromUnknown(row.metadata),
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
      byCreator.some(
        (row) =>
          row.sourcePostPath === wantPath ||
          sourcePostMatches(
            sourcePostFromUnknown(row.extraJson) ??
              sourcePostFromUnknown(row.metadataTemplate) ??
              sourcePostFromUnknown(row.metadata),
            author,
            postId,
            wantPath
          )
      )
    ) {
      return false;
    }

    const tokenIds = [
      ...new Set(
        events
          .map((row) => row.tokenId?.trim())
          .filter((id): id is string => Boolean(id))
      ),
    ];
    const tokens = await tokensByIds(client, tokenIds);
    if (
      tokens.some(
        (token) =>
          token.sourcePostPath === wantPath ||
          sourcePostMatches(
            sourcePostFromUnknown(token.metadata),
            author,
            postId,
            wantPath
          )
      )
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

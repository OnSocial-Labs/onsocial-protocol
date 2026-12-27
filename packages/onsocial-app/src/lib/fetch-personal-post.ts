import type { OnSocial, PostRow } from '@onsocial/sdk';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';

const POST_ROW_SELECTION = `
  accountId postId value blockHeight blockTimestamp receiptId
  parentPath parentAuthor parentType refPath refAuthor refType channel kind audiences
  groupId isGroupContent actorId
`;

const POST_ROW_SELECTION_WITHOUT_ACTOR = `
  accountId postId value blockHeight blockTimestamp receiptId
  parentPath parentAuthor parentType refPath refAuthor refType channel kind audiences
  groupId isGroupContent
`;

/** Downgrade window after a schema miss before retrying the full query. */
const ACTOR_ID_FALLBACK_TTL_MS = 5 * 60 * 1000;
let actorIdUnavailableUntil = 0;

function actorIdFallbackActive(): boolean {
  return Date.now() < actorIdUnavailableUntil;
}

function tripActorIdFallback(): void {
  actorIdUnavailableUntil = Date.now() + ACTOR_ID_FALLBACK_TTL_MS;
}

function clearActorIdFallback(): void {
  actorIdUnavailableUntil = 0;
}

/** Test-only: drop the schema-miss latch between cases. */
export function resetPersonalPostActorIdFallback(): void {
  clearActorIdFallback();
}

function isActorIdUnavailableError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const extra =
    'errors' in err && Array.isArray((err as { errors?: unknown }).errors)
      ? (err as { errors: Array<{ message?: string }> }).errors
          .map((entry) => entry.message ?? '')
          .join(' ')
      : '';
  const hay = `${err.name} ${err.message} ${extra}`.toLowerCase();
  return hay.includes('actorid') || hay.includes('actor_id');
}

function selectionForQuery(): string {
  return actorIdFallbackActive()
    ? POST_ROW_SELECTION_WITHOUT_ACTOR
    : POST_ROW_SELECTION;
}

async function graphqlPostsCurrent<T extends { postsCurrent: PostRow[] }>(
  client: OnSocial,
  queryFor: (selection: string) => string,
  variables: Record<string, unknown>
): Promise<T | undefined> {
  const selection = selectionForQuery();
  try {
    const res = await client.query.graphql<T>({
      query: queryFor(selection),
      variables,
    });
    if (selection.includes('actorId')) clearActorIdFallback();
    return res.data;
  } catch (err) {
    if (selection.includes('actorId') && isActorIdUnavailableError(err)) {
      tripActorIdFallback();
      const res = await client.query.graphql<T>({
        query: queryFor(POST_ROW_SELECTION_WITHOUT_ACTOR),
        variables,
      });
      return res.data;
    }
    throw err;
  }
}

/** Indexed personal post by author + id (`isGroupContent: false`). */
export async function fetchPersonalPost(
  ref: {
    author: string;
    postId: string;
  },
  /** Inject `createServerOnSocialClient()` on SSR; browser default is OnAPI proxy. */
  client: OnSocial = createReadOnlyOnSocialClient()
): Promise<PostRow | null> {
  const data = await graphqlPostsCurrent<{ postsCurrent: PostRow[] }>(
    client,
    (selection) => `query PersonalPost($accountId: String!, $postId: String!) {
      postsCurrent(
        where: {
          accountId: {_eq: $accountId},
          postId: {_eq: $postId},
          isGroupContent: {_eq: false}
        },
        limit: 1,
        orderBy: [{blockHeight: DESC}]
      ) {
        ${selection}
      }
    }`,
    {
      accountId: ref.author,
      postId: ref.postId,
    }
  );
  return data?.postsCurrent?.[0] ?? null;
}

/** Indexed post by author + id — personal or guild. */
export async function fetchIndexedPost(
  ref: {
    author: string;
    postId: string;
  },
  client: OnSocial = createReadOnlyOnSocialClient()
): Promise<PostRow | null> {
  const data = await graphqlPostsCurrent<{ postsCurrent: PostRow[] }>(
    client,
    (selection) => `query IndexedPost($accountId: String!, $postId: String!) {
      postsCurrent(
        where: {
          accountId: {_eq: $accountId},
          postId: {_eq: $postId}
        },
        limit: 1,
        orderBy: [{blockHeight: DESC}]
      ) {
        ${selection}
      }
    }`,
    {
      accountId: ref.author,
      postId: ref.postId,
    }
  );
  return data?.postsCurrent?.[0] ?? null;
}

function postRefKey(author: string, postId: string): string {
  return `${author}\0${postId}`;
}

/** Map key used by fetchIndexedPostsByRefs results. */
export function indexedPostRefKey(author: string, postId: string): string {
  return postRefKey(author, postId);
}

/**
 * Batch-load indexed posts for many (author, postId) pairs in one GraphQL round-trip.
 * Map keys are `${author}\\0${postId}`.
 */
export async function fetchIndexedPostsByRefs(
  refs: Array<{ author: string; postId: string }>,
  client: OnSocial = createReadOnlyOnSocialClient()
): Promise<Map<string, PostRow>> {
  const unique = new Map<string, { author: string; postId: string }>();
  for (const ref of refs) {
    const author = ref.author.trim();
    const postId = ref.postId.trim();
    if (!author || !postId) continue;
    unique.set(postRefKey(author, postId), { author, postId });
  }
  if (unique.size === 0) return new Map();

  const list = [...unique.values()];
  const data = await graphqlPostsCurrent<{ postsCurrent: PostRow[] }>(
    client,
    (
      selection
    ) => `query IndexedPostsByRefs($or: [PostsCurrentBoolExp!]!, $limit: Int!) {
      postsCurrent(
        where: { _or: $or },
        limit: $limit,
        orderBy: [{blockHeight: DESC}]
      ) {
        ${selection}
      }
    }`,
    {
      or: list.map((ref) => ({
        accountId: { _eq: ref.author },
        postId: { _eq: ref.postId },
      })),
      limit: list.length,
    }
  );

  const out = new Map<string, PostRow>();
  for (const row of data?.postsCurrent ?? []) {
    const key = postRefKey(row.accountId, row.postId);
    if (!out.has(key)) out.set(key, row);
  }
  return out;
}

function groupPostRefKey(
  author: string,
  groupId: string,
  postId: string
): string {
  return `${author}\0${groupId}\0${postId}`;
}

/** Map key used by {@link fetchIndexedGroupPostsByRefs} results. */
export function indexedGroupPostRefKey(
  author: string,
  groupId: string,
  postId: string
): string {
  return groupPostRefKey(author, groupId, postId);
}

/**
 * Batch-load guild posts for many (author, groupId, postId) pairs in one
 * GraphQL round-trip — parity with {@link fetchIndexedPostsByRefs}.
 */
export async function fetchIndexedGroupPostsByRefs(
  refs: Array<{ author: string; groupId: string; postId: string }>,
  client: OnSocial = createReadOnlyOnSocialClient()
): Promise<Map<string, PostRow>> {
  const unique = new Map<
    string,
    { author: string; groupId: string; postId: string }
  >();
  for (const ref of refs) {
    const author = ref.author.trim();
    const groupId = ref.groupId.trim();
    const postId = ref.postId.trim();
    if (!author || !groupId || !postId) continue;
    unique.set(groupPostRefKey(author, groupId, postId), {
      author,
      groupId,
      postId,
    });
  }
  if (unique.size === 0) return new Map();

  const list = [...unique.values()];
  const data = await graphqlPostsCurrent<{ postsCurrent: PostRow[] }>(
    client,
    (
      selection
    ) => `query IndexedGroupPostsByRefs($or: [PostsCurrentBoolExp!]!, $limit: Int!) {
      postsCurrent(
        where: {
          isGroupContent: {_eq: true},
          _or: $or
        },
        limit: $limit,
        orderBy: [{blockHeight: DESC}]
      ) {
        ${selection}
      }
    }`,
    {
      or: list.map((ref) => ({
        accountId: { _eq: ref.author },
        groupId: { _eq: ref.groupId },
        postId: { _eq: ref.postId },
      })),
      limit: list.length,
    }
  );

  const out = new Map<string, PostRow>();
  for (const row of data?.postsCurrent ?? []) {
    const groupId = row.groupId?.trim();
    if (!groupId) continue;
    const key = groupPostRefKey(row.accountId, groupId, row.postId);
    if (!out.has(key)) out.set(key, row);
  }
  return out;
}

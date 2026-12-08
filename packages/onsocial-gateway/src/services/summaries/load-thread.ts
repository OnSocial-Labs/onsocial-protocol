import { config } from '../../config/index.js';
import { getProfileName } from '../compose/profileLookup.js';
import {
  THREAD_SUMMARY_REPLY_CAP,
  contentPostPath,
  isMemberReadableThreadPost,
  isPublicThreadPost,
  parseContentPostPath,
  postTextFromValue,
  summaryAuthorNameForPrompt,
  type LoadedThread,
  type SummarySourcePost,
} from './thread-summary.js';

type ThreadVisibility = (post: SummarySourcePost) => boolean;

const ANCESTOR_LIMIT = 8;

interface HasuraPostRow {
  accountId?: string | null;
  postId?: string | null;
  value?: string | null;
  blockHeight?: number | string | null;
  parentPath?: string | null;
  groupId?: string | null;
  isGroupContent?: boolean | null;
  audiences?: string | null;
}

interface HasuraReplyRow {
  replyAuthor?: string | null;
  replyId?: string | null;
  value?: string | null;
  blockHeight?: number | string | null;
  parentPath?: string | null;
  groupId?: string | null;
}

function heightOf(value: number | string | null | undefined): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function hasura<T>(
  query: string,
  variables: Record<string, unknown>
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.hasuraAdminSecret) {
    headers['x-hasura-admin-secret'] = config.hasuraAdminSecret;
  }
  const response = await fetch(config.hasuraUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    throw new Error(`Hasura request failed (${response.status})`);
  }
  const body = (await response.json()) as {
    data?: T;
    errors?: Array<{ message?: string }>;
  };
  if (!body.data || body.errors?.length) {
    throw new Error('Hasura query failed');
  }
  return body.data;
}

async function loadPost(
  accountId: string,
  postId: string
): Promise<HasuraPostRow | null> {
  const data = await hasura<{ postsCurrent?: HasuraPostRow[] }>(
    `query SummaryPost($accountId: String!, $postId: String!) {
      postsCurrent(
        where: { accountId: { _eq: $accountId }, postId: { _eq: $postId } }
        limit: 1
      ) {
        accountId
        postId
        value
        blockHeight
        parentPath
        groupId
        isGroupContent
        audiences
      }
    }`,
    { accountId, postId }
  );
  return data.postsCurrent?.[0] ?? null;
}

async function loadReplyVisibility(
  replies: readonly SummarySourcePost[]
): Promise<Map<string, HasuraPostRow>> {
  const ids = [...new Set(replies.map((reply) => reply.replyId))];
  const found = new Map<string, HasuraPostRow>();
  if (ids.length === 0) return found;
  const data = await hasura<{ postsCurrent?: HasuraPostRow[] }>(
    `query SummaryReplyPosts($ids: [String!]!) {
      postsCurrent(where: { postId: { _in: $ids } }) {
        accountId
        postId
        parentPath
        groupId
        isGroupContent
        audiences
      }
    }`,
    { ids }
  );
  for (const row of data.postsCurrent ?? []) {
    const accountId = row.accountId?.trim() ?? '';
    const postId = row.postId?.trim() ?? '';
    if (!accountId || !postId) continue;
    found.set(`${accountId}\0${postId}`, row);
  }
  return found;
}

/**
 * Direct replies of `opened`, then replies to those, until `limit`.
 * Newest first. A reply is not fetched twice.
 */
async function loadDescendantReplyRows(
  openedAuthor: string,
  openedPostId: string,
  openedGroupId: string | null | undefined,
  limit: number
): Promise<HasuraReplyRow[]> {
  const seen = new Set<string>();
  const collected: HasuraReplyRow[] = [];
  let frontier = [contentPostPath(openedAuthor, openedPostId, openedGroupId)];
  while (frontier.length > 0 && collected.length < limit) {
    const room = limit - collected.length;
    const data = await hasura<{ threadReplies?: HasuraReplyRow[] }>(
      `query SummaryReplies($parents: [String!]!, $limit: Int!) {
        threadReplies(
          where: { parentPath: { _in: $parents } }
          orderBy: [
            { blockHeight: DESC }
            { replyAuthor: DESC }
            { replyId: DESC }
          ]
          limit: $limit
        ) {
          replyAuthor
          replyId
          value
          blockHeight
          parentPath
          groupId
        }
      }`,
      { parents: frontier, limit: room }
    );
    const page = (data.threadReplies ?? []).slice(0, room);
    const next: string[] = [];
    for (const row of page) {
      const replyId = row.replyId?.trim() ?? '';
      const replyAuthor = row.replyAuthor?.trim() ?? '';
      if (!replyId || !replyAuthor) continue;
      const key = `${replyAuthor}\0${replyId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push(row);
      next.push(contentPostPath(replyAuthor, replyId, row.groupId));
      if (collected.length >= limit) break;
    }
    if (next.length === 0) break;
    frontier = next;
  }
  collected.sort((left, right) => {
    const height = heightOf(right.blockHeight) - heightOf(left.blockHeight);
    if (height !== 0) return height;
    const author = (right.replyAuthor ?? '').localeCompare(
      left.replyAuthor ?? ''
    );
    if (author !== 0) return author;
    return (right.replyId ?? '').localeCompare(left.replyId ?? '');
  });
  return collected;
}

function toSource(row: HasuraPostRow): SummarySourcePost {
  return {
    replyId: row.postId?.trim() ?? '',
    author: row.accountId?.trim() ?? '',
    text: postTextFromValue(row.value),
    blockHeight: heightOf(row.blockHeight),
    isGroupContent: row.isGroupContent,
    groupId: row.groupId,
    audiences: row.audiences,
    parentPath: row.parentPath,
  };
}

/** Soft-fill authorName for the model — never blocks Catch me up on lookup miss. */
async function withAuthorNames(
  posts: readonly SummarySourcePost[]
): Promise<SummarySourcePost[]> {
  const authors = [
    ...new Set(posts.map((post) => post.author.trim()).filter(Boolean)),
  ];
  if (authors.length === 0) return [...posts];
  const names = new Map<string, string>();
  await Promise.all(
    authors.map(async (author) => {
      try {
        const label = summaryAuthorNameForPrompt(
          author,
          await getProfileName(author)
        );
        if (label) names.set(author, label);
      } catch {
        // Soft miss — model still gets author id.
      }
    })
  );
  if (names.size === 0) return [...posts];
  return posts.map((post) => {
    const authorName = names.get(post.author);
    return authorName ? { ...post, authorName } : post;
  });
}

async function isGroupMember(
  groupId: string,
  memberId: string
): Promise<boolean> {
  const data = await hasura<{
    groupMembersCurrent?: Array<{ memberId?: string | null }>;
  }>(
    `query SummaryGroupMember($groupId: String!, $memberId: String!) {
      groupMembersCurrent(
        where: {
          groupId: { _eq: $groupId }
          memberId: { _eq: $memberId }
        }
        limit: 1
      ) {
        memberId
      }
    }`,
    { groupId, memberId }
  );
  const row = data.groupMembersCurrent?.[0];
  return Boolean(row?.memberId?.trim());
}

/**
 * Load the opened post for Catch me up.
 * Public threads: no viewer required.
 * Guild `|members|` threads: trusted viewer must be a group member.
 */
export async function loadSummaryThread(
  author: string,
  postId: string,
  viewer: string | null
): Promise<LoadedThread> {
  const rootRow = await loadPost(author, postId);
  if (!rootRow?.postId || !rootRow.accountId) return { kind: 'missing' };
  const root = toSource(rootRow);

  const rootPublic = isPublicThreadPost(root);
  const rootMemberReadable = isMemberReadableThreadPost(root);
  if (!rootPublic && !rootMemberReadable) return { kind: 'not_public' };

  let cachePartition = 'public';
  let visible: ThreadVisibility = isPublicThreadPost;

  if (!rootPublic) {
    const groupId = root.groupId?.trim() ?? '';
    const member = viewer?.trim().toLowerCase() ?? '';
    if (!groupId || !member) return { kind: 'not_public' };
    if (!(await isGroupMember(groupId, member))) return { kind: 'not_public' };
    cachePartition = `member:${member}`;
    visible = isMemberReadableThreadPost;
  }

  const rootPath = contentPostPath(author, postId, root.groupId);
  const seen = new Set<string>([rootPath]);
  let parentPath = root.parentPath?.trim() ?? '';
  for (let depth = 0; parentPath && depth < ANCESTOR_LIMIT; depth += 1) {
    if (seen.has(parentPath)) return { kind: 'not_public' };
    seen.add(parentPath);
    const ref = parseContentPostPath(parentPath);
    if (!ref) return { kind: 'not_public' };
    const ancestor = await loadPost(ref.accountId, ref.postId);
    if (!ancestor) return { kind: 'not_public' };
    const source = toSource(ancestor);
    if (!visible(source)) return { kind: 'not_public' };
    parentPath = source.parentPath?.trim() ?? '';
  }
  if (parentPath) return { kind: 'not_public' };

  // One past the cap so a full page means the thread is longer than the cap.
  // Descendants of the opened post: its replies, then replies to those.
  const limit =
    (config.threadSummaryMaxReplies || THREAD_SUMMARY_REPLY_CAP) + 1;
  const replyRows = await loadDescendantReplyRows(
    author,
    postId,
    root.groupId,
    limit
  );

  const candidates: SummarySourcePost[] = [];
  for (const row of replyRows) {
    const replyId = row.replyId?.trim() ?? '';
    const replyAuthor = row.replyAuthor?.trim() ?? '';
    if (!replyId || !replyAuthor) continue;
    candidates.push({
      replyId,
      author: replyAuthor,
      text: postTextFromValue(row.value),
      blockHeight: heightOf(row.blockHeight),
      groupId: row.groupId,
      parentPath: row.parentPath,
    });
  }

  const visibility = await loadReplyVisibility(candidates);
  const replies: SummarySourcePost[] = [];
  for (const reply of candidates) {
    const row = visibility.get(`${reply.author}\0${reply.replyId}`);
    if (!row) continue;
    const checked: SummarySourcePost = {
      ...reply,
      isGroupContent: row.isGroupContent,
      groupId: row.groupId ?? reply.groupId,
      audiences: row.audiences,
      parentPath: row.parentPath ?? reply.parentPath,
    };
    if (!visible(checked)) continue;
    replies.push(checked);
  }

  const [namedRoot, ...namedReplies] = await withAuthorNames([
    root,
    ...replies,
  ]);
  return {
    kind: 'ok',
    root: namedRoot ?? root,
    replies: namedReplies,
    cachePartition,
  };
}

/** Public-only load (no viewer). Prefer {@link loadSummaryThread}. */
export async function loadPublicThread(
  author: string,
  postId: string
): Promise<LoadedThread> {
  return loadSummaryThread(author, postId, null);
}

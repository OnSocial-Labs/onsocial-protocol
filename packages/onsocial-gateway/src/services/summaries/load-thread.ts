import { config } from '../../config/index.js';
import {
  THREAD_SUMMARY_REPLY_CAP,
  isPublicPersonalPost,
  parsePersonalPostPath,
  personalPostPath,
  postTextFromValue,
  type LoadedThread,
  type SummarySourcePost,
} from './thread-summary.js';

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

/**
 * Load the opened post and prove the chain is a public personal thread.
 * Replies are the newest page, newest first. Non-public replies are dropped.
 */
export async function loadPublicThread(
  author: string,
  postId: string
): Promise<LoadedThread> {
  const rootRow = await loadPost(author, postId);
  if (!rootRow?.postId || !rootRow.accountId) return { kind: 'missing' };
  const root = toSource(rootRow);
  if (!isPublicPersonalPost(root)) return { kind: 'not_public' };

  const seen = new Set<string>([personalPostPath(author, postId)]);
  let parentPath = root.parentPath?.trim() ?? '';
  for (let depth = 0; parentPath && depth < ANCESTOR_LIMIT; depth += 1) {
    if (seen.has(parentPath)) return { kind: 'not_public' };
    seen.add(parentPath);
    const ref = parsePersonalPostPath(parentPath);
    if (!ref) return { kind: 'not_public' };
    const ancestor = await loadPost(ref.accountId, ref.postId);
    if (!ancestor) return { kind: 'not_public' };
    const source = toSource(ancestor);
    if (!isPublicPersonalPost(source)) return { kind: 'not_public' };
    parentPath = source.parentPath?.trim() ?? '';
  }
  if (parentPath) return { kind: 'not_public' };

  // One past the cap so a full page means the thread is longer than the cap.
  // rootPath includes replies to replies; parentPath alone is only the first level.
  const limit =
    (config.threadSummaryMaxReplies || THREAD_SUMMARY_REPLY_CAP) + 1;
  const data = await hasura<{ threadReplies?: HasuraReplyRow[] }>(
    `query SummaryReplies($rootAuthor: String!, $rootPath: String!, $limit: Int!) {
      threadReplies(
        where: {
          rootAuthor: { _eq: $rootAuthor }
          rootPath: { _eq: $rootPath }
        }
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
    {
      rootAuthor: author,
      rootPath: personalPostPath(author, postId),
      limit,
    }
  );

  const candidates: SummarySourcePost[] = [];
  for (const row of data.threadReplies ?? []) {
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
    if (!isPublicPersonalPost(checked)) continue;
    replies.push(checked);
  }

  return { kind: 'ok', root, replies };
}

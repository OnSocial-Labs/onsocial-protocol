/**
 * @vitest-environment jsdom
 */
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import type { GuildPostPageData } from '@/lib/load-guild-post-page';

const groupsPost = vi.hoisted(() => vi.fn());
const threads = vi.hoisted(() => ({
  pageByPath: vi.fn(),
  repliesByPath: vi.fn(),
  visibleReplies: vi.fn(),
  repliesUnder: vi.fn(),
  repliesByAuthorInThread: vi.fn(),
  newestRepliesByPath: vi.fn(),
  findReply: vi.fn(),
}));
const statesByIds = vi.hoisted(() => vi.fn());

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      threads,
      feed: { statesByIds },
    },
  }),
}));

vi.mock('@/features/home/home-feed-page-client', () => ({
  loadFeedPaint: async () => ({ quoted: {}, tallies: {}, memberships: {} }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import { clearThreadSessionCache } from '@/lib/thread-session-cache';
import { clearThreadFirstPageCache } from '@/lib/thread-first-page';
import {
  THREAD_REPLY_SORT_STORAGE_KEY,
  writeThreadReplySort,
} from '@/lib/thread-reply-sort';
import {
  useThreadData,
  type ThreadDataSource,
} from '@/features/home/use-thread-data';
import { THREAD_REPLY_FIRST_PAGE } from '@/lib/thread-page';

const ROOT = 'alice.near/groups/dao/content/post/p1';
const source: ThreadDataSource = {
  author: 'alice.near',
  postId: 'p1',
  groupId: 'dao',
  rootPath: ROOT,
  fetchRoot: () => groupsPost(),
};
const engagementRef = { current: null };
type Result = ReturnType<typeof useThreadData>;

function reply(postId: string, overrides: Partial<PostRow> = {}): PostRow {
  return {
    accountId: 'bob.near',
    postId,
    groupId: 'dao',
    value: '{}',
    blockHeight: 300,
    blockTimestamp: 1_700_000_000_000_000_000,
    parentPath: ROOT,
    parentAuthor: 'alice.near',
    replyCount: 0,
    ...overrides,
  } as PostRow;
}

function fullPage(): PostRow[] {
  return Array.from({ length: THREAD_REPLY_FIRST_PAGE }, (_, i) =>
    reply(`r${i}`, { blockHeight: 300 + i })
  );
}

function indexedRow(overrides: Partial<PostRow> = {}): PostRow {
  return {
    accountId: 'alice.near',
    postId: 'p1',
    groupId: 'dao',
    value: JSON.stringify({ v: 1, text: 'from the row' }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000_000,
    receiptId: 'receipt-row',
    authorName: 'Ada Lovelace',
    replyCount: 4,
    quoteCount: 1,
    quotedPost: { postId: 'quoted-1', value: '{"text":"quoted body"}' },
    isGroupContent: true,
    ...overrides,
  } as PostRow;
}

function fetchedRow(overrides: Partial<PostRow> = {}): PostRow {
  return {
    accountId: 'alice.near',
    postId: 'p1',
    groupId: 'dao',
    value: JSON.stringify({ v: 1, text: 'from the refetch' }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000_000,
    receiptId: 'receipt-row',
    isGroupContent: true,
    ...overrides,
  } as PostRow;
}

function seed(root: PostRow, ssr = false): GuildPostPageData {
  return {
    root,
    replies: [],
    quotes: [],
    replyTree: [],
    hasMoreReplies: false,
    ...(ssr ? { directRepliesResolved: true } : {}),
    guildName: 'Dao',
    engagement: {},
    scarceEmbeds: {},
  };
}

function Probe({
  initial,
  viewer,
  onResult,
}: {
  initial: GuildPostPageData | null;
  viewer: string | null;
  onResult: (result: Result) => void;
}) {
  const data = useThreadData({ source, initial, viewer, engagementRef });
  useEffect(() => {
    onResult(data);
  });
  return null;
}

describe('useThreadData', () => {
  let host: HTMLDivElement;
  let root: Root;
  let latest: Result;

  beforeEach(() => {
    clearThreadSessionCache();
    clearThreadFirstPageCache();
    window.localStorage.removeItem(THREAD_REPLY_SORT_STORAGE_KEY);
    groupsPost.mockReset();
    groupsPost.mockResolvedValue(fetchedRow());
    for (const read of Object.values(threads)) {
      read.mockReset();
      read.mockResolvedValue([]);
    }
    threads.pageByPath.mockResolvedValue(null);
    threads.findReply.mockResolvedValue(null);
    statesByIds.mockReset();
    statesByIds.mockResolvedValue([]);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  async function settle(run?: () => void) {
    await act(async () => {
      run?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  async function paint(
    initial: GuildPostPageData | null,
    viewer: string | null = null
  ) {
    const onResult = (result: typeof latest) => {
      latest = result;
    };
    await act(async () => {
      root.unmount();
    });
    root = createRoot(host);
    await act(async () => {
      root.render(createElement(Probe, { initial, viewer, onResult }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it('keeps the delegate signer when a cold client load replaces the root', async () => {
    const anchor = fetchedRow({ replyCount: 0 });
    groupsPost.mockResolvedValue(
      fetchedRow({ replyCount: 0, actorId: 'delegate.near' })
    );
    threads.pageByPath.mockResolvedValue({
      anchor,
      ancestors: [],
      replies: [],
      hasMore: false,
      next: null,
    });
    await paint(null);
    expect(latest.loadState).toBe('ready');
    expect(latest.root?.actorId).toBe('delegate.near');
    expect(latest.root?.value).toContain('from the refetch');
    // `thread_page` now carries the root, so the next cold load copies
    // `actorId` onto that anchor and must keep it when the page replaces.
    await paint(null);
    expect(latest.loadState).toBe('ready');
    expect(latest.root?.actorId).toBe('delegate.near');
  });

  it('keeps the feed row object after the background read', async () => {
    const painted = indexedRow();
    groupsPost.mockResolvedValue(
      fetchedRow({ blockHeight: 240, receiptId: 'receipt-next' })
    );
    await paint(seed(painted));
    expect(latest.root).toBe(painted);
    expect(latest.root?.authorName).toBe('Ada Lovelace');
    expect(latest.root?.replyCount).toBe(4);
    expect(latest.root?.quotedPost).toEqual({
      postId: 'quoted-1',
      value: '{"text":"quoted body"}',
    });
    expect(latest.root?.value).toContain('from the row');
    expect(latest.root?.value).not.toContain('from the refetch');
    expect(latest.rootRevision).toBe('edited');
  });

  it('reopens with the saved post when the tapped row is a shell', async () => {
    await paint(seed(indexedRow()));
    await paint(seed(indexedRow({ value: '', blockHeight: 0 })));
    expect(latest.root?.value).toContain('from the row');
    expect(latest.loadState).toBe('ready');
    expect(groupsPost).toHaveBeenCalledTimes(1);
  });

  it('fills fields the opened row was missing', async () => {
    groupsPost.mockResolvedValue(fetchedRow({ channel: 'general' }));
    await paint(seed(indexedRow()));
    expect(latest.root?.channel).toBe('general');
    expect(latest.root?.value).toContain('from the row');
  });

  it('marks an empty indexed read as Deleted and a thrown read as nothing', async () => {
    const painted = indexedRow();
    groupsPost.mockResolvedValue(null);
    await paint(seed(painted));
    expect(latest.root).toBe(painted);
    expect(latest.rootRevision).toBe('deleted');

    groupsPost.mockRejectedValue(new Error('timeout'));
    await paint(seed(indexedRow()));
    expect(latest.root?.value).toContain('from the row');
    expect(latest.rootRevision).toBeNull();
    expect(latest.loadState).toBe('ready');
  });

  it('replaces the root when an unresolved SSR open refetches', async () => {
    const painted = indexedRow({
      authorName: undefined,
      replyCount: undefined,
      quotedPost: undefined,
    });
    const next = fetchedRow({
      blockHeight: 240,
      value: JSON.stringify({ v: 1, text: 'from the refetch' }),
    });
    groupsPost.mockResolvedValue(next);
    await paint({ ...seed(painted, true), directRepliesResolved: false });
    expect(latest.root).toEqual(next);
    expect(latest.rootRevision).toBeNull();
    expect(latest.root?.value).toContain('from the refetch');
  });

  it('appends a later page and keeps nested replies', async () => {
    const child = reply('child', {
      parentPath: 'bob.near/groups/dao/content/post/r0',
    });
    threads.repliesByPath.mockResolvedValueOnce(fullPage());
    threads.visibleReplies.mockResolvedValueOnce([child]);
    await paint(seed(indexedRow()));
    expect(latest.hasMoreReplies).toBe(true);
    threads.repliesByPath.mockResolvedValueOnce([
      reply('r0'),
      reply('later', { blockHeight: 400 }),
    ]);
    await settle(() => latest.loadMore());
    expect(latest.replyTree).toHaveLength(THREAD_REPLY_FIRST_PAGE + 1);
    expect(latest.replyTree[0]?.replies[0]?.post.postId).toBe('child');
    expect(latest.hasMoreReplies).toBe(false);
  });

  it('opens the next thread on the last chosen sort', async () => {
    writeThreadReplySort('newest');
    threads.newestRepliesByPath.mockResolvedValue([reply('newest')]);
    await paint(seed(indexedRow()));
    await settle();
    expect(latest.replySort).toBe('newest');
    expect(latest.replyTree.map((node) => node.post.postId)).toEqual([
      'newest',
    ]);
  });

  it('keeps painted replies while the last chosen sort loads', async () => {
    writeThreadReplySort('newest');
    let release: (rows: PostRow[]) => void = () => {};
    threads.newestRepliesByPath.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const painted = reply('r0');
    await paint({
      ...seed(indexedRow(), true),
      replies: [painted],
      replyTree: [
        {
          post: painted,
          path: 'bob.near/groups/dao/content/post/r0',
          edge: 'reply',
          depth: 1,
          replies: [],
          quotes: [],
        },
      ],
    });
    expect(latest.replySort).toBe('newest');
    expect(latest.replyTree.map((node) => node.post.postId)).toEqual(['r0']);
    expect(latest.repliesResolved).toBe(true);
    await settle(() => release([reply('newest')]));
    expect(latest.replyTree.map((node) => node.post.postId)).toEqual([
      'newest',
    ]);
  });

  it('drops a late page after the sort changes', async () => {
    threads.repliesByPath.mockResolvedValueOnce(fullPage());
    await paint(seed(indexedRow()));
    let release: (rows: PostRow[]) => void = () => {};
    threads.repliesByPath.mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve))
    );
    await settle(() => latest.loadMore());
    threads.newestRepliesByPath.mockResolvedValueOnce([reply('newest')]);
    await settle(() => latest.changeSort('newest'));
    await settle(() => release([reply('late')]));
    expect(latest.replySort).toBe('newest');
    expect(latest.replyTree.map((node) => node.post.postId)).toEqual([
      'newest',
    ]);
    expect(latest.loadingMore).toBe(false);
  });

  it('reports a failed later page', async () => {
    threads.repliesByPath.mockResolvedValueOnce(fullPage());
    await paint(seed(indexedRow()));
    threads.repliesByPath.mockRejectedValueOnce(new Error('down'));
    await settle(() => latest.loadMore());
    expect(latest.loadMoreError).toBe("Couldn't load more replies.");
    expect(latest.hasMoreReplies).toBe(true);
  });

  it('only inserts replies that belong to this thread', async () => {
    await paint(seed(indexedRow()));
    const mine = reply('mine', { accountId: 'me.near', blockHeight: 0 });
    const foreign = reply('foreign', {
      parentPath: 'cara.near/post/other',
    });
    let results: boolean[] = [];
    await settle(() => {
      results = [
        latest.insertConfirmedReply(foreign),
        latest.insertConfirmedReply(mine),
        latest.insertConfirmedReply(mine),
      ];
    });
    expect(results).toEqual([false, true, false]);
    expect(latest.replyTree.map((node) => node.post.postId)).toEqual(['mine']);
  });

  it('finds a linked reply beyond the loaded rows', async () => {
    threads.repliesByPath.mockResolvedValueOnce([reply('r0')]);
    await paint(seed(indexedRow()));
    const parent = reply('far');
    const far = reply('linked', {
      accountId: 'cara.near',
      parentPath: 'bob.near/groups/dao/content/post/far',
    });
    threads.findReply.mockResolvedValueOnce(far);
    statesByIds.mockResolvedValueOnce([parent]);
    let found = '';
    await settle(() => {
      void latest.findReply('linked').then((result) => (found = result));
    });
    expect(found).toBe('found');
    expect(threads.findReply).toHaveBeenCalledWith(ROOT, 'linked');
    expect(latest.replyTree[1]?.replies[0]?.post.postId).toBe('linked');
    expect(latest.pinned.has('cara.near/groups/dao/content/post/linked')).toBe(
      true
    );
  });

  it('reloads the open thread when the viewer changes and keeps the post', async () => {
    const painted = indexedRow();
    await paint(seed(painted), 'me.near');
    expect(latest.root).toBe(painted);
    const readsBefore = threads.pageByPath.mock.calls.length;
    const onResult = (result: typeof latest) => {
      latest = result;
    };
    await act(async () => {
      root.render(
        createElement(Probe, {
          initial: seed(painted),
          viewer: 'other.near',
          onResult,
        })
      );
    });
    await settle();
    expect(latest.root?.postId).toBe('p1');
    expect(latest.replyViewer).toBe('other.near');
    expect(threads.pageByPath.mock.calls.length).toBeGreaterThan(readsBefore);
  });

  it('leaves a painted page alone when it was read without the viewer', async () => {
    const branch = reply('r0', { replyCount: 1 });
    const path = 'bob.near/groups/dao/content/post/r0';
    threads.repliesByAuthorInThread.mockResolvedValueOnce([
      reply('mine', { accountId: 'me.near', parentPath: path }),
    ]);
    await paint(
      {
        ...seed(indexedRow(), true),
        replies: [branch],
        replyTree: [
          {
            post: branch,
            path,
            edge: 'reply',
            depth: 1,
            replies: [],
            quotes: [],
          },
        ],
        treeResolved: true,
      },
      'me.near'
    );
    expect(threads.repliesByAuthorInThread).not.toHaveBeenCalled();
    expect(latest.replyTree[0]?.replies).toHaveLength(0);
    expect(latest.replyViewer).toBeNull();
  });
});

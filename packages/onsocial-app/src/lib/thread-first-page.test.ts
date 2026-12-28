import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';

const repliesByPath = vi.fn();
const visibleReplies = vi.fn();

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: { threads: { repliesByPath, visibleReplies } },
  }),
}));

import {
  clearThreadFirstPageCache,
  directRepliesToTree,
  invalidateThreadFirstPage,
  invalidateThreadOpenCaches,
  quoteLoadMoreCursor,
  reposterLoadMoreCursor,
  scheduleThreadIdle,
  shouldReplacePaginatedList,
  startThreadFirstPage,
  threadContentPath,
} from '@/lib/thread-first-page';
import { clearViewerAppCaches } from '@/lib/app-cache';
import { bindWriteDockDraftViewer } from '@/lib/os-write-dock';

const ROOT = 'alice.near/post/root';

function held() {
  let release: (rows: PostRow[]) => void = () => {};
  repliesByPath.mockImplementationOnce(
    () =>
      new Promise<PostRow[]>((resolve) => {
        release = resolve;
      })
  );
  return (rows: PostRow[]) => release(rows);
}

function reply(postId: string): PostRow {
  return {
    accountId: 'bob.near',
    postId,
    value: '{}',
    blockHeight: 1,
    blockTimestamp: 1,
    receiptId: `r-${postId}`,
    parentPath: 'alice.near/post/root',
    parentAuthor: 'alice.near',
    parentType: 'post',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: 'post',
    audiences: '',
    groupId: '',
    isGroupContent: false,
  } as PostRow;
}

describe('thread first page', () => {
  beforeEach(() => {
    clearThreadFirstPageCache();
    bindWriteDockDraftViewer(null);
    repliesByPath.mockReset();
    visibleReplies.mockReset();
    visibleReplies.mockResolvedValue([]);
  });

  it('keeps load-mored quotes/reposters across soft refresh', () => {
    expect(
      shouldReplacePaginatedList({ background: true, paginated: true })
    ).toBe(false);
    expect(
      shouldReplacePaginatedList({ background: true, paginated: false })
    ).toBe(true);
    expect(
      shouldReplacePaginatedList({ background: false, paginated: true })
    ).toBe(true);
  });

  it('builds leaf nodes from the direct page', () => {
    const tree = directRepliesToTree([reply('one')]);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.path).toBe('bob.near/post/one');
    expect(tree[0]?.replies).toEqual([]);
  });

  it('uses the group content path for a guild post', () => {
    expect(
      threadContentPath({
        accountId: 'alice.near',
        postId: 'p1',
        groupId: 'dao',
      })
    ).toBe('alice.near/groups/dao/content/post/p1');
  });

  it('shares one request across the tap and the sheet', async () => {
    const release = held();
    const first = startThreadFirstPage(ROOT);
    const second = startThreadFirstPage(ROOT);
    await vi.waitFor(() => expect(repliesByPath).toHaveBeenCalledTimes(1));
    release([reply('one')]);
    const page = await first;
    expect(page.replies.map((node) => node.post.postId)).toEqual(['one']);
    expect(page.hasMore).toBe(false);
    await expect(second).resolves.toEqual(page);
    await startThreadFirstPage(ROOT);
    expect(repliesByPath).toHaveBeenCalledTimes(1);
  });

  it('carries the nested lines with the first page', async () => {
    repliesByPath.mockResolvedValue([reply('one')]);
    visibleReplies.mockResolvedValue([
      { ...reply('line'), parentPath: 'bob.near/post/one' },
    ]);
    const page = await startThreadFirstPage(ROOT);
    expect(page.replies[0]?.replies[0]?.post.postId).toBe('line');
    expect(visibleReplies).toHaveBeenCalledWith(['bob.near/post/one']);
  });

  it('reads with the viewer known at the tap', async () => {
    repliesByPath.mockResolvedValue([reply('one')]);
    bindWriteDockDraftViewer('cara.near');
    expect((await startThreadFirstPage(ROOT)).viewer).toBe('cara.near');
    clearViewerAppCaches();
    bindWriteDockDraftViewer('dan.near');
    expect((await startThreadFirstPage(ROOT)).viewer).toBe('dan.near');
  });

  it('retries after a failed read', async () => {
    repliesByPath.mockRejectedValueOnce(new Error('down'));
    await expect(startThreadFirstPage(ROOT)).rejects.toThrow('down');
    repliesByPath.mockResolvedValue([reply('one')]);
    await expect(startThreadFirstPage(ROOT)).resolves.toMatchObject({
      hasMore: false,
    });
  });

  it('refetches after invalidate drops the settled page', async () => {
    repliesByPath.mockResolvedValue([reply('one')]);
    await startThreadFirstPage(ROOT);
    expect(repliesByPath).toHaveBeenCalledTimes(1);
    invalidateThreadFirstPage(ROOT);
    await startThreadFirstPage(ROOT);
    expect(repliesByPath).toHaveBeenCalledTimes(2);
    invalidateThreadOpenCaches(ROOT);
    await startThreadFirstPage(ROOT);
    expect(repliesByPath).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['clear', () => clearThreadFirstPageCache()],
    ['invalidate', () => invalidateThreadFirstPage(ROOT)],
  ])('refetches after a stale first page settles past %s', async (_, drop) => {
    const release = held();
    const stale = startThreadFirstPage(ROOT);
    await vi.waitFor(() => expect(repliesByPath).toHaveBeenCalledTimes(1));
    drop();
    repliesByPath.mockResolvedValue([reply('fresh')]);
    release([reply('stale')]);
    await stale;
    const next = await startThreadFirstPage(ROOT);
    expect(repliesByPath).toHaveBeenCalledTimes(2);
    expect(next.replies[0]?.post.postId).toBe('fresh');
  });

  it('does not reuse a stale in-flight first page after clear', async () => {
    const release = held();
    const stale = startThreadFirstPage(ROOT);
    await vi.waitFor(() => expect(repliesByPath).toHaveBeenCalledTimes(1));
    clearThreadFirstPageCache();
    repliesByPath.mockResolvedValue([reply('fresh')]);
    const next = startThreadFirstPage(ROOT);
    await vi.waitFor(() => expect(repliesByPath).toHaveBeenCalledTimes(2));
    release([reply('stale')]);
    await stale;
    expect((await next).replies[0]?.post.postId).toBe('fresh');
  });
});

describe('quoteLoadMoreCursor / reposterLoadMoreCursor', () => {
  it('pages descending quotes older than the last painted composite tip', () => {
    expect(
      quoteLoadMoreCursor([
        { ...reply('q1'), blockHeight: 50 },
        { ...reply('q2'), blockHeight: 40 },
      ])
    ).toEqual({
      beforeBlockHeight: 40,
      beforeAccountId: 'bob.near',
      beforePostId: 'q2',
    });
  });

  it('pages descending reposters older than the last timestamp', () => {
    expect(
      reposterLoadMoreCursor([
        { blockTimestamp: 90 },
        { blockTimestamp: 80 },
        { blockTimestamp: 0 },
      ])
    ).toEqual({ beforeBlockTimestamp: 80 });
    expect(reposterLoadMoreCursor([])).toEqual({ offset: 0 });
  });
});

describe('scheduleThreadIdle', () => {
  it('runs immediately in non-browser environments', () => {
    const run = vi.fn();
    const stop = scheduleThreadIdle(run, 1000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(() => stop()).not.toThrow();
  });
});

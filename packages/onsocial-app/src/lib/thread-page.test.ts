import { describe, expect, it, vi } from 'vitest';
import type { OnSocial, PostRow } from '@onsocial/sdk';
import {
  directReplyPageHasMore,
  findThreadNode,
  graftThreadChildren,
  loadThreadPage,
  loadThreadWithRoot,
  missingAncestorFromChain,
  refreshThreadTreePosts,
  threadPageCarriesRoot,
  threadPageData,
  THREAD_REPLY_FIRST_PAGE,
  withAnsweredPosts,
  withoutAnswered,
} from './thread-page';

const ROOT = 'alice.near/post/root';

function row(
  accountId: string,
  postId: string,
  extra: Partial<PostRow> = {}
): PostRow {
  return {
    accountId,
    postId,
    value: '{}',
    blockHeight: 10,
    blockTimestamp: 10,
    parentPath: ROOT,
    parentAuthor: 'alice.near',
    ...extra,
  };
}

function client(threads: Record<string, unknown>, states: PostRow[] = []) {
  return {
    query: {
      threads,
      feed: { statesByIds: vi.fn(async () => states) },
    },
  } as unknown as OnSocial;
}

describe('loadThreadPage', () => {
  it('uses the single read when the indexer has it', async () => {
    const page = {
      anchor: row('alice.near', 'root'),
      ancestors: [],
      replies: [],
      hasMore: false,
      next: null,
    };
    const pageByPath = vi.fn(async () => page);
    const repliesByPath = vi.fn();
    const loaded = await loadThreadPage(
      client({ pageByPath, repliesByPath }),
      ROOT,
      { sort: 'top', viewer: 'bob.near' }
    );
    expect(loaded).toEqual({ ...page, viewer: 'bob.near' });
    expect(pageByPath).toHaveBeenCalledWith(ROOT, {
      sort: 'top',
      limit: THREAD_REPLY_FIRST_PAGE,
      cursor: null,
      viewer: 'bob.near',
      withAncestors: true,
    });
    expect(repliesByPath).not.toHaveBeenCalled();
    expect(threadPageCarriesRoot()).toBe(true);
  });

  it('keeps the more flag and cursor of the fetched page', async () => {
    const rows = Array.from({ length: THREAD_REPLY_FIRST_PAGE }, (_, i) =>
      row('bob.near', `r${i}`, { blockHeight: 10 + i })
    );
    const own = row('alice.near', 'own', { blockHeight: 500 });
    const loaded = await loadThreadPage(
      client({
        pageByPath: async () => null,
        repliesByPath: async () => rows,
        repliesUnder: async (paths: string[]) =>
          paths[0] === ROOT ? [own] : [],
      }),
      ROOT
    );
    expect(loaded.hasMore).toBe(true);
    expect(loaded.next).toEqual({
      blockHeight: 21,
      path: 'bob.near/post/r11',
      offset: THREAD_REPLY_FIRST_PAGE,
    });
    expect(loaded.replies[0]?.post.postId).toBe('own');
    expect(threadPageCarriesRoot()).toBe(false);
  });

  it('brings the viewer replies under the lines in one read', async () => {
    const under = (accountId: string, postId: string, parentPath: string) =>
      row(accountId, postId, { parentPath, rootPath: ROOT });
    const repliesByAuthorInThread = vi.fn(async () => [
      under('me.near', 'mine', 'alice.near/post/line'),
      under('me.near', 'again', 'me.near/post/mine'),
      under('me.near', 'elsewhere', 'zed.near/post/other'),
    ]);
    const loaded = await loadThreadPage(
      client({
        repliesByPath: async () => [row('bob.near', 'one', { rootPath: ROOT })],
        visibleReplies: async () => [
          under('alice.near', 'line', 'bob.near/post/one'),
        ],
        repliesByAuthorInThread,
      }),
      ROOT,
      { viewer: 'me.near' }
    );
    expect(repliesByAuthorInThread).toHaveBeenCalledWith(ROOT, 'me.near');
    expect(findThreadNode(loaded.replies, 'me.near/post/again')).not.toBeNull();
    expect(findThreadNode(loaded.replies, 'me.near/post/elsewhere')).toBeNull();
  });

  it('pages after the cursor and fills feed fields', async () => {
    const repliesByPath = vi.fn(async () => [row('bob.near', 'next')]);
    const loaded = await loadThreadPage(
      client({ repliesByPath }, [
        row('bob.near', 'next', { replyCount: 2, authorName: 'Bob' }),
      ]),
      ROOT,
      {
        limit: 20,
        cursor: { blockHeight: 21, path: 'bob.near/post/r11', offset: 12 },
      }
    );
    expect(repliesByPath).toHaveBeenCalledWith(ROOT, {
      limit: 20,
      afterBlockHeight: 21,
      afterAccountId: 'bob.near',
      afterPostId: 'r11',
    });
    expect(loaded.replies[0]?.post.authorName).toBe('Bob');
  });

  it('reads ranked sorts from their own queries', async () => {
    const newestRepliesByPath = vi.fn(async () => [row('bob.near', 'n')]);
    const topRepliesByPath = vi.fn(async () => [row('bob.near', 't')]);
    const os = client({ newestRepliesByPath, topRepliesByPath });
    await loadThreadPage(os, ROOT, { sort: 'newest' });
    await loadThreadPage(os, ROOT, {
      sort: 'top',
      cursor: { offset: 12 },
    });
    expect(newestRepliesByPath).toHaveBeenCalledWith(ROOT, {
      limit: 12,
      offset: 0,
    });
    expect(topRepliesByPath).toHaveBeenCalledWith(ROOT, {
      limit: 12,
      offset: 12,
    });
  });

  it('keeps a thread on the reads that served its first page', async () => {
    const pageByPath = vi.fn(async () => null);
    const os = client({
      pageByPath,
      repliesByPath: async () => [row('bob.near', 'one')],
    });
    const first = await loadThreadPage(os, ROOT);
    expect(first.legacy).toBe(true);
    expect(threadPageData(row('alice.near', 'root'), first).legacyReplies).toBe(
      true
    );
    await loadThreadPage(os, ROOT, { cursor: { offset: 1 }, legacy: true });
    expect(pageByPath).toHaveBeenCalledTimes(1);
  });

  it('fails when the replies cannot be read', async () => {
    await expect(
      loadThreadPage(
        client({
          repliesByPath: async () => {
            throw new Error('down');
          },
        }),
        ROOT
      )
    ).rejects.toThrow('down');
  });

  it('treats a full page as more replies', () => {
    expect(directReplyPageHasMore(THREAD_REPLY_FIRST_PAGE - 1)).toBe(false);
    expect(directReplyPageHasMore(THREAD_REPLY_FIRST_PAGE)).toBe(true);
  });
});

describe('loadThreadWithRoot', () => {
  it('skips the separate post read when the page carries it', async () => {
    const anchor = row('alice.near', 'root', { actorId: 'alice.near' });
    const fetchRoot = vi.fn();
    const result = await loadThreadWithRoot(
      client({
        pageByPath: async () => ({
          anchor,
          ancestors: [],
          replies: [],
          hasMore: false,
          next: null,
        }),
      }),
      ROOT,
      fetchRoot
    );
    expect(fetchRoot).not.toHaveBeenCalled();
    expect(threadPageData(anchor, result.page).ancestors).toEqual([]);
  });

  it('copies actorId from the post read when the page omits it', async () => {
    const anchor = row('alice.near', 'root');
    const fetchRoot = vi.fn(async () =>
      row('alice.near', 'root', { actorId: 'delegate.near' })
    );
    const result = await loadThreadWithRoot(
      client({
        pageByPath: async () => ({
          anchor,
          ancestors: [],
          replies: [],
          hasMore: false,
          next: null,
        }),
      }),
      ROOT,
      fetchRoot
    );
    expect(fetchRoot).toHaveBeenCalledTimes(1);
    expect(result.root?.actorId).toBe('delegate.near');
  });

  it('leaves replies unresolved when only they fail', async () => {
    const root = row('alice.near', 'root');
    const result = await loadThreadWithRoot(
      client({
        repliesByPath: async () => {
          throw new Error('down');
        },
      }),
      ROOT,
      async () => root
    );
    expect(result.root).toBe(root);
    expect(threadPageData(root, result.page).directRepliesResolved).toBe(false);
  });
});

describe('missingAncestorFromChain', () => {
  it('marks a deleted parent and leaves a truncated chain alone', () => {
    expect(
      missingAncestorFromChain({ parentPath: 'alice.near/post/gone' }, [])
    ).toBe(true);
    expect(
      missingAncestorFromChain({ parentPath: 'alice.near/post/gone' }, [
        { parentPath: 'top.near/post/top' },
      ])
    ).toBe(true);
    expect(
      missingAncestorFromChain({ parentPath: 'alice.near/post/parent' }, [
        { parentPath: '' },
      ])
    ).toBe(false);
    expect(
      missingAncestorFromChain(
        { parentPath: 'alice.near/post/parent' },
        Array.from({ length: 12 }, () => ({ parentPath: 'up' }))
      )
    ).toBe(false);
    expect(missingAncestorFromChain({ parentPath: '' }, [])).toBe(false);
    expect(
      missingAncestorFromChain({ parentPath: 'alice.near/post/parent' }, null)
    ).toBe(false);
  });
});

describe('thread tree edits', () => {
  it('grafts a chain under its parents and refreshes rows in place', async () => {
    const loaded = await loadThreadPage(
      client({ repliesByPath: async () => [row('bob.near', 'one')] }),
      ROOT
    );
    const child = row('cara.near', 'two', { parentPath: 'bob.near/post/one' });
    const grand = row('dan.near', 'three', {
      parentPath: 'cara.near/post/two',
    });
    const tree = graftThreadChildren(loaded.replies, [grand, child]);
    expect(findThreadNode(tree, 'dan.near/post/three')?.depth).toBe(3);
    expect(graftThreadChildren(tree, [child])).toBe(tree);
    const fresh = { ...child, value: '{"v":2}' };
    const next = refreshThreadTreePosts(tree, [fresh]);
    expect(findThreadNode(next, 'cara.near/post/two')?.post).toBe(fresh);
    expect(findThreadNode(next, 'dan.near/post/three')).not.toBeNull();
  });
});

describe('withAnsweredPosts', () => {
  it('fills rows and attaches the answered post in one read', async () => {
    const parent = row('alice.near', 'root', {
      parentPath: undefined,
      parentAuthor: undefined,
      replyCount: 3,
    });
    const reply = row('bob.near', 'r1');
    const os = client({}, [parent, { ...reply, replyCount: 1 }]);
    const [hydrated] = await withAnsweredPosts(os, [reply]);
    expect(os.query.feed.statesByIds).toHaveBeenCalledTimes(1);
    expect(hydrated?.replyCount).toBe(1);
    expect(hydrated?.answered).toBe(parent);
    expect(withoutAnswered(hydrated!)).not.toHaveProperty('answered');
  });

  it('keeps the rows when the read fails', async () => {
    const reply = row('bob.near', 'r1');
    const os = {
      query: {
        feed: {
          statesByIds: async () => {
            throw new Error('down');
          },
        },
      },
    } as unknown as OnSocial;
    await expect(withAnsweredPosts(os, [reply])).resolves.toEqual([reply]);
  });
});

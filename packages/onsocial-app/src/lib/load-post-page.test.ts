import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import { THREAD_REPLY_FIRST_PAGE } from '@/lib/thread-page';

const mocks = vi.hoisted(() => ({
  repliesByPath: vi.fn(),
  visibleReplies: vi.fn(),
  pageByPath: vi.fn(),
  quotes: vi.fn(),
  fetchPersonalPost: vi.fn(),
  groupsPost: vi.fn(),
  groupsByIds: vi.fn(),
  loadPostEngagementMap: vi.fn(async () => ({})),
  hydrateScarceEmbedsForPosts: vi.fn(async () => ({})),
  hydrateQuotedFeedPaint: vi.fn(async () => ({
    scarceEmbeds: {},
    tallies: {},
  })),
}));

vi.mock('@/lib/create-server-onsocial-client', () => ({
  createServerOnSocialClient: () => ({
    query: {
      threads: {
        repliesByPath: mocks.repliesByPath,
        visibleReplies: mocks.visibleReplies,
        pageByPath: mocks.pageByPath,
        quotes: mocks.quotes,
      },
      groups: {
        post: mocks.groupsPost,
        byIds: mocks.groupsByIds,
      },
    },
  }),
}));

vi.mock('@/lib/fetch-personal-post', () => ({
  fetchPersonalPost: mocks.fetchPersonalPost,
}));

vi.mock('@/lib/feed-paint-hydrate', () => ({
  loadPostEngagementMap: mocks.loadPostEngagementMap,
  hydrateScarceEmbedsForPosts: mocks.hydrateScarceEmbedsForPosts,
  hydrateQuotedFeedPaint: mocks.hydrateQuotedFeedPaint,
}));

vi.mock('@/lib/fetch-page-drawer-meta', () => ({
  resolveDaoMembershipsForAccounts: async () => ({}),
}));

import { loadGuildPostPageData } from '@/lib/load-guild-post-page';
import { loadPersonalPostPageData } from '@/lib/load-personal-post-page';

function post(postId: string, extra: Partial<PostRow> = {}): PostRow {
  return {
    accountId: 'bob.near',
    postId,
    value: '{}',
    blockHeight: 1,
    blockTimestamp: 1,
    ...extra,
  };
}

describe('permalink first page', () => {
  beforeEach(() => {
    mocks.repliesByPath.mockReset();
    mocks.visibleReplies.mockReset();
    mocks.visibleReplies.mockResolvedValue([]);
    mocks.pageByPath.mockReset();
    mocks.pageByPath.mockResolvedValue(null);
    mocks.quotes.mockReset();
    mocks.fetchPersonalPost.mockReset();
    mocks.groupsPost.mockReset();
    mocks.groupsByIds.mockReset();
    mocks.loadPostEngagementMap.mockClear();
    mocks.hydrateScarceEmbedsForPosts.mockClear();
    mocks.quotes.mockResolvedValue([]);
    mocks.groupsByIds.mockResolvedValue([
      {
        groupName: ' Audit Guild ',
        isMemberDriven: true,
        isPublic: false,
      },
    ]);
  });

  it('sends a personal post with the direct replies that fit', async () => {
    mocks.fetchPersonalPost.mockResolvedValue(
      post('root', { accountId: 'alice.near' })
    );
    mocks.repliesByPath.mockResolvedValue([post('one')]);
    mocks.visibleReplies.mockResolvedValue([
      post('line', {
        accountId: 'alice.near',
        parentPath: 'bob.near/post/one',
      }),
    ]);

    const page = await loadPersonalPostPageData('alice.near', 'personal-fit');

    expect(mocks.repliesByPath).toHaveBeenCalledWith(
      'alice.near/post/personal-fit',
      { limit: THREAD_REPLY_FIRST_PAGE }
    );
    expect(page?.treeResolved).toBe(true);
    expect(page?.paint).toBeDefined();
    expect(page?.replies.map((row) => row.postId)).toEqual(['one']);
    expect(page?.replyTree[0]?.path).toBe('bob.near/post/one');
    expect(page?.replyTree[0]?.replies[0]?.post.postId).toBe('line');
    expect(mocks.visibleReplies).toHaveBeenCalledWith(['bob.near/post/one']);
    expect(page?.hasMoreReplies).toBe(false);
    expect(page?.directRepliesResolved).toBe(true);
    expect(page?.quotes).toEqual([]);
    expect(mocks.quotes).not.toHaveBeenCalled();
    expect(mocks.loadPostEngagementMap).toHaveBeenCalledWith(
      expect.anything(),
      expect.arrayContaining([expect.objectContaining({ postId: 'one' })])
    );
  });

  it('marks a full personal page as having more replies', async () => {
    mocks.fetchPersonalPost.mockResolvedValue(post('root'));
    mocks.repliesByPath.mockResolvedValue(
      Array.from({ length: THREAD_REPLY_FIRST_PAGE }, (_, index) =>
        post(`r${index}`)
      )
    );

    const page = await loadPersonalPostPageData('alice.near', 'personal-full');

    expect(page?.hasMoreReplies).toBe(true);
    expect(page?.replyCursor?.offset).toBe(THREAD_REPLY_FIRST_PAGE);
    expect(page?.directRepliesResolved).toBe(true);
  });

  it('keeps a failed personal reply query unresolved', async () => {
    mocks.fetchPersonalPost.mockResolvedValue(post('root'));
    mocks.repliesByPath.mockRejectedValue(new Error('indexer'));

    const page = await loadPersonalPostPageData('alice.near', 'personal-fail');

    expect(page?.replies).toEqual([]);
    expect(page?.directRepliesResolved).toBe(false);
    expect(page?.root.postId).toBe('root');
    expect(mocks.visibleReplies).not.toHaveBeenCalled();
  });

  it('sends a guild post with the direct replies that fit', async () => {
    mocks.groupsPost.mockResolvedValue(
      post('root', { accountId: 'alice.near', groupId: 'dao' })
    );
    mocks.repliesByPath.mockResolvedValue([post('one', { groupId: 'dao' })]);

    const page = await loadGuildPostPageData('dao', 'alice.near', 'guild-fit');

    expect(mocks.repliesByPath).toHaveBeenCalledWith(
      'alice.near/groups/dao/content/post/guild-fit',
      { limit: THREAD_REPLY_FIRST_PAGE }
    );
    expect(page?.replyTree[0]?.path).toBe(
      'bob.near/groups/dao/content/post/one'
    );
    expect(page?.replyTree[0]?.replies).toEqual([]);
    expect(page?.directRepliesResolved).toBe(true);
    expect(page?.quotes).toEqual([]);
    expect(mocks.quotes).not.toHaveBeenCalled();
    expect(page?.guildName).toBe('Audit Guild');
  });

  it('keeps a failed guild reply query unresolved', async () => {
    mocks.groupsPost.mockResolvedValue(post('root', { groupId: 'dao' }));
    mocks.repliesByPath.mockRejectedValue(new Error('indexer'));

    const page = await loadGuildPostPageData('dao', 'alice.near', 'guild-fail');

    expect(page?.replies).toEqual([]);
    expect(page?.directRepliesResolved).toBe(false);
  });

  it('reads the post and its replies in one call when available', async () => {
    const anchor = post('single', {
      accountId: 'alice.near',
      actorId: 'alice.near',
    });
    const parent = post('parent', { accountId: 'cara.near' });
    mocks.pageByPath.mockResolvedValue({
      anchor,
      ancestors: [parent],
      replies: [],
      hasMore: false,
      next: null,
    });

    const page = await loadPersonalPostPageData('alice.near', 'single');

    expect(page?.root).toBe(anchor);
    expect(page?.ancestors).toEqual([parent]);
    expect(mocks.fetchPersonalPost).not.toHaveBeenCalled();
    expect(mocks.repliesByPath).not.toHaveBeenCalled();
  });

  it('fills actorId from the post read when thread_page omits it', async () => {
    const anchor = post('single', { accountId: 'alice.near' });
    mocks.pageByPath.mockResolvedValue({
      anchor,
      ancestors: [],
      replies: [],
      hasMore: false,
      next: null,
    });
    mocks.fetchPersonalPost.mockResolvedValue(
      post('single', { accountId: 'alice.near', actorId: 'delegate.near' })
    );

    const page = await loadPersonalPostPageData('alice.near', 'single');

    expect(page?.root.actorId).toBe('delegate.near');
    expect(mocks.fetchPersonalPost).toHaveBeenCalled();
    expect(mocks.repliesByPath).not.toHaveBeenCalled();
  });
});

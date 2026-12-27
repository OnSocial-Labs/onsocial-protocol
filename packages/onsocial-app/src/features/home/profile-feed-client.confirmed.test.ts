// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';

const seedState = {
  current: null as null | {
    status: 'pending' | 'ready' | 'error';
    accountId?: string;
    posts?: PostRow[];
    hasMore?: boolean;
  },
};

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: 'alice.near',
    isConnected: true,
    isLoading: false,
    connect: async () => undefined,
  }),
}));

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useAppTransactionFeedback: () => ({
    setTxResult: () => undefined,
  }),
}));

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({
    getClient: async () => ({
      client: { profiles: { update: async () => ({}) } },
      accountId: 'alice.near',
    }),
  }),
}));

vi.mock('@/lib/fetch-personal-post', () => ({
  fetchPersonalPost: async () => null,
}));

vi.mock('@/contexts/page-content-drawer-context', () => ({
  usePageContentDrawer: () => ({
    scrollNode: null,
  }),
}));

vi.mock('@/contexts/portfolio-posts-seed-context', () => ({
  useOptionalPortfolioPostsSeed: () => seedState.current,
}));

vi.mock('@/features/home/post-thread-layer', () => ({
  usePlaceDepth: () => 0,
  usePostThreadLayer: () => ({
    openPostThread: () => undefined,
  }),
}));

vi.mock('@/features/home/use-personal-composer', () => ({
  usePersonalComposer: () => ({
    openPost: () => undefined,
    openReply: () => undefined,
    openFullReply: () => undefined,
    openQuote: () => undefined,
    openRepost: async () => undefined,
    openUndoRepost: async () => undefined,
    sheet: null,
  }),
}));

vi.mock('@/features/home/personal-feed-list', async () => {
  const actual = await vi.importActual<
    typeof import('@/features/home/personal-feed-list')
  >('@/features/home/personal-feed-list');
  return {
    ...actual,
    PersonalFeedList: ({ posts }: { posts: PostRow[] }) =>
      createElement(
        'ul',
        { 'data-testid': 'profile-posts' },
        posts.map((post) =>
          createElement(
            'li',
            { key: `${post.accountId}:${post.postId}` },
            post.postId
          )
        )
      ),
  };
});

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    profiles: {
      get: async () => ({ extra: {} }),
    },
    query: {
      feed: {
        recent: async () => ({ items: [] }),
      },
    },
  }),
}));

vi.mock('@/components/app/os-page-body-appear', () => ({
  OsPageBodyAppear: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

import { ProfileFeedClient } from '@/features/home/profile-feed-client';
import {
  clearPersonalPostConfirmedBuffer,
  dispatchPersonalPostConfirmed,
} from '@/features/scarces/drop-compose-host';

function row(
  accountId: string,
  postId: string,
  extra: Partial<PostRow> = {}
): PostRow {
  return {
    accountId,
    postId,
    value: JSON.stringify({ text: postId }),
    blockHeight: 10,
    blockTimestamp: 1,
    ...extra,
  };
}

function listedIds(): string[] {
  return screen
    .queryAllByRole('listitem')
    .map((node) => node.textContent ?? '');
}

beforeEach(() => {
  seedState.current = null;
  clearPersonalPostConfirmedBuffer();
});

afterEach(() => {
  cleanup();
  clearPersonalPostConfirmedBuffer();
});

describe('ProfileFeedClient confirmed personal posts', () => {
  it('puts a confirmed matching root at the top of Posts without a reload', () => {
    render(
      createElement(ProfileFeedClient, {
        accountId: 'alice.near',
        posts: [row('alice.near', 'older')],
        tab: 'posts',
      })
    );

    expect(listedIds()).toEqual(['older']);

    act(() => {
      dispatchPersonalPostConfirmed(row('alice.near', 'fresh'));
    });

    expect(listedIds()).toEqual(['fresh', 'older']);
  });

  it('puts a confirmed matching quote at the top of Posts', () => {
    render(
      createElement(ProfileFeedClient, {
        accountId: 'alice.near',
        posts: [row('alice.near', 'older')],
        tab: 'posts',
      })
    );

    act(() => {
      dispatchPersonalPostConfirmed(
        row('alice.near', 'cite', {
          refType: 'post',
          refPath: 'bob.near/post/src',
        })
      );
    });

    expect(listedIds()).toEqual(['cite', 'older']);
  });

  it('ignores replies, reposts, and other accounts', () => {
    render(
      createElement(ProfileFeedClient, {
        accountId: 'alice.near',
        posts: [row('alice.near', 'older')],
        tab: 'posts',
      })
    );

    act(() => {
      dispatchPersonalPostConfirmed(
        row('alice.near', 'reply', { parentPath: 'bob.near/post/x' })
      );
      dispatchPersonalPostConfirmed(
        row('alice.near', 'share', { refType: 'repost' })
      );
      dispatchPersonalPostConfirmed(row('bob.near', 'theirs'));
    });

    expect(listedIds()).toEqual(['older']);
  });

  it('replays a post confirmed before ProfileFeedClient first mounts', () => {
    dispatchPersonalPostConfirmed(row('alice.near', 'early'));

    render(
      createElement(ProfileFeedClient, {
        accountId: 'alice.near',
        posts: [row('alice.near', 'older')],
        tab: 'posts',
      })
    );

    expect(listedIds()).toEqual(['early', 'older']);
  });

  it('keeps a freshly confirmed post when readySeed hydrates without it', () => {
    seedState.current = { status: 'pending' };
    const view = render(
      createElement(ProfileFeedClient, {
        accountId: 'alice.near',
        posts: [],
        postCount: 1,
        tab: 'posts',
      })
    );

    act(() => {
      dispatchPersonalPostConfirmed(row('alice.near', 'fresh'));
    });
    expect(listedIds()).toEqual(['fresh']);

    seedState.current = {
      status: 'ready',
      accountId: 'alice.near',
      posts: [row('alice.near', 'seed-a')],
      hasMore: false,
    };
    view.rerender(
      createElement(ProfileFeedClient, {
        accountId: 'alice.near',
        posts: [],
        postCount: 1,
        tab: 'posts',
      })
    );

    expect(listedIds()).toEqual(['fresh', 'seed-a']);
  });

  it('does not duplicate a confirmed post already inserted by the local composer path', () => {
    render(
      createElement(ProfileFeedClient, {
        accountId: 'alice.near',
        posts: [row('alice.near', 'fresh'), row('alice.near', 'older')],
        tab: 'posts',
      })
    );

    act(() => {
      dispatchPersonalPostConfirmed(row('alice.near', 'fresh'));
    });

    expect(listedIds()).toEqual(['fresh', 'older']);
    expect(listedIds().filter((id) => id === 'fresh')).toHaveLength(1);
  });
});

// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';

const seedState = {
  current: null as null | {
    status: 'pending' | 'ready' | 'error';
    accountId?: string;
    posts?: PostRow[];
    hasMore?: boolean;
    pinnedPost?: string | null;
  },
};

const fetchPersonalPost = vi.fn();
const profilesGet = vi.fn();
const walletState = {
  accountId: 'alice.near' as string | null,
  isConnected: true,
};

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: walletState.accountId,
    isConnected: walletState.isConnected,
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
      accountId: walletState.accountId,
    }),
  }),
}));

vi.mock('@/lib/fetch-personal-post', () => ({
  fetchPersonalPost: (...args: unknown[]) => fetchPersonalPost(...args),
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
      get: (...args: unknown[]) => profilesGet(...args),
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
  if (typeof globalThis.IntersectionObserver === 'undefined') {
    globalThis.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;
  }
  seedState.current = null;
  walletState.accountId = 'alice.near';
  walletState.isConnected = true;
  fetchPersonalPost.mockReset();
  fetchPersonalPost.mockResolvedValue(null);
  profilesGet.mockReset();
  profilesGet.mockResolvedValue({ extra: {} });
  clearPersonalPostConfirmedBuffer();
});

afterEach(() => {
  cleanup();
  clearPersonalPostConfirmedBuffer();
});

describe('ProfileFeedClient pinned posts', () => {
  it('promotes the seed pin to index 0, dedupes it, and shows Pinned', async () => {
    seedState.current = {
      status: 'ready',
      accountId: 'alice.near',
      posts: [
        row('alice.near', 'newer'),
        row('alice.near', 'pinned'),
        row('alice.near', 'older'),
      ],
      hasMore: false,
      pinnedPost: 'pinned',
    };

    render(
      createElement(ProfileFeedClient, {
        accountId: 'alice.near',
        posts: [],
        postCount: 3,
        tab: 'posts',
      })
    );

    expect(listedIds()).toEqual(['pinned', 'newer', 'older']);
    expect(listedIds().filter((id) => id === 'pinned')).toHaveLength(1);
    expect(screen.getByText('Pinned')).toBeTruthy();
  });

  it('keeps the pin at index 0 after readySeed hydration and an optimistic insert', async () => {
    seedState.current = { status: 'pending' };
    const view = render(
      createElement(ProfileFeedClient, {
        accountId: 'alice.near',
        posts: [row('alice.near', 'pinned'), row('alice.near', 'older')],
        postCount: 2,
        tab: 'posts',
      })
    );

    seedState.current = {
      status: 'ready',
      accountId: 'alice.near',
      posts: [row('alice.near', 'newer'), row('alice.near', 'pinned')],
      hasMore: false,
      pinnedPost: 'pinned',
    };
    view.rerender(
      createElement(ProfileFeedClient, {
        accountId: 'alice.near',
        posts: [row('alice.near', 'pinned'), row('alice.near', 'older')],
        postCount: 2,
        tab: 'posts',
      })
    );

    expect(listedIds()[0]).toBe('pinned');

    act(() => {
      dispatchPersonalPostConfirmed(row('alice.near', 'fresh'));
    });

    expect(listedIds()[0]).toBe('pinned');
    expect(listedIds()).toContain('fresh');
    expect(listedIds().filter((id) => id === 'pinned')).toHaveLength(1);
  });

  it('fetches an off-page-1 pin with fetchPersonalPost', async () => {
    fetchPersonalPost.mockResolvedValue(row('alice.near', 'buried'));
    seedState.current = {
      status: 'ready',
      accountId: 'alice.near',
      posts: [row('alice.near', 'newer'), row('alice.near', 'older')],
      hasMore: false,
      pinnedPost: 'buried',
    };

    render(
      createElement(ProfileFeedClient, {
        accountId: 'alice.near',
        posts: [],
        postCount: 3,
        tab: 'posts',
      })
    );

    await waitFor(() => {
      expect(fetchPersonalPost).toHaveBeenCalledWith({
        author: 'alice.near',
        postId: 'buried',
      });
      expect(listedIds()[0]).toBe('buried');
    });
    expect(screen.getByText('Pinned')).toBeTruthy();
  });

  it('degrades to the chronological list when the pin is missing', async () => {
    fetchPersonalPost.mockResolvedValue(null);
    seedState.current = {
      status: 'ready',
      accountId: 'alice.near',
      posts: [row('alice.near', 'newer'), row('alice.near', 'older')],
      hasMore: false,
      pinnedPost: 'gone',
    };

    render(
      createElement(ProfileFeedClient, {
        accountId: 'alice.near',
        posts: [],
        postCount: 2,
        tab: 'posts',
      })
    );

    await waitFor(() => {
      expect(fetchPersonalPost).toHaveBeenCalled();
    });
    expect(listedIds()).toEqual(['newer', 'older']);
    expect(screen.queryByText('Pinned')).toBeNull();
  });
});

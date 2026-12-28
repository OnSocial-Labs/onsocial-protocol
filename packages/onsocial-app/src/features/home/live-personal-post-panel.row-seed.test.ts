/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import type { PersonalPostPageData } from '@/lib/load-personal-post-page';

const fetchPersonalPostMock = vi.hoisted(() => vi.fn());
const groupsPost = vi.hoisted(() => vi.fn());
const threadReads = vi.hoisted(() => ({
  failReplies: false,
  hangReplies: false,
}));
const nav = vi.hoisted(() => ({
  router: {
    push: () => undefined,
    replace: () => undefined,
    prefetch: () => undefined,
  },
  params: new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => '/@alice.near/posts/p1',
  useSearchParams: () => nav.params,
}));

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useAppTransactionFeedback: () => ({
    txResult: null,
    setTxResult: () => undefined,
    clearTxResult: () => undefined,
    trackTransaction: async () => false,
  }),
}));

vi.mock('@/lib/fetch-personal-post', () => ({
  fetchPersonalPost: (...args: unknown[]) => fetchPersonalPostMock(...args),
  fetchIndexedPost: async () => null,
  fetchIndexedPostsByRefs: async () => new Map(),
}));

function resolvedPage(): unknown {
  const rows: unknown[] = [];
  return Promise.resolve(
    new Proxy(rows, {
      get(target, prop) {
        if (prop === 'items' || prop === 'replies') return [];
        const value = Reflect.get(target, prop);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    })
  );
}

function clientStub(): unknown {
  const call = () => resolvedPage();
  return new Proxy(call, {
    get(_target, prop) {
      if (prop === 'then') return undefined;
      if (prop === 'post') return groupsPost;
      if (prop === 'repliesByPath') {
        return () => {
          if (threadReads.hangReplies) return new Promise(() => undefined);
          return threadReads.failReplies
            ? Promise.reject(new Error('replies down'))
            : resolvedPage();
        };
      }
      return clientStub();
    },
    apply() {
      return resolvedPage();
    },
  });
}

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => clientStub(),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import { LivePersonalPostPanel } from '@/features/home/live-personal-post-panel';
import { clearThreadSessionCache } from '@/lib/thread-session-cache';
import { clearThreadFirstPageCache } from '@/lib/thread-first-page';

function indexedRow(overrides: Partial<PostRow> = {}): PostRow {
  return {
    accountId: 'alice.near',
    postId: 'p1',
    value: JSON.stringify({ v: 1, text: 'from the row' }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000_000,
    receiptId: 'receipt-row',
    authorName: 'Ada Lovelace',
    authorAvatar: null,
    replyCount: 4,
    quoteCount: 2,
    repostCount: 1,
    reactionCount: 3,
    quotedPost: { postId: 'quoted-1', value: '{"text":"quoted body"}' },
    ...overrides,
  } as PostRow;
}

function fetched(overrides: Partial<PostRow> = {}): PostRow {
  return {
    accountId: 'alice.near',
    postId: 'p1',
    value: JSON.stringify({ v: 1, text: 'from the refetch' }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000_000,
    receiptId: 'receipt-row',
    ...overrides,
  } as PostRow;
}

function page(root: PostRow, ssr = false): PersonalPostPageData {
  return {
    root,
    replies: [],
    quotes: [],
    replyTree: [],
    hasMoreReplies: false,
    ...(ssr ? { directRepliesResolved: true } : {}),
    engagement: {},
    scarceEmbeds: {},
  };
}

describe('personal post row seed', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    clearThreadSessionCache();
    clearThreadFirstPageCache();
    fetchPersonalPostMock.mockReset();
    groupsPost.mockReset();
    threadReads.failReplies = false;
    threadReads.hangReplies = false;
    groupsPost.mockResolvedValue(null);
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      }
    );
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  async function paint(initial: PersonalPostPageData | null) {
    await act(async () => {
      root.unmount();
    });
    root = createRoot(host);
    await act(async () => {
      root.render(
        createElement(LivePersonalPostPanel, {
          author: 'alice.near',
          postId: 'p1',
          initial,
        })
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it('keeps the row text and marks a newer block Edited', async () => {
    fetchPersonalPostMock.mockResolvedValue(
      fetched({ blockHeight: 260, receiptId: 'receipt-next' })
    );
    await paint(page(indexedRow()));
    const html = host.innerHTML;
    expect(html).toContain('from the row');
    expect(html).not.toContain('from the refetch');
    expect(html).toContain('Ada Lovelace');
    expect(html).toContain('post-card-detail-revision');
    expect(html).toContain('Edited');
    expect(html).not.toContain('Deleted');
  });

  it('marks an empty indexed read Deleted and a thrown read as nothing', async () => {
    fetchPersonalPostMock.mockResolvedValue(null);
    await paint(page(indexedRow()));
    expect(host.innerHTML).toContain('from the row');
    expect(host.innerHTML).toContain('Deleted');
    expect(host.innerHTML).not.toContain('Edited');
    expect(host.querySelector('.thread-list-alert')).toBeNull();

    fetchPersonalPostMock.mockRejectedValue(new Error('network down'));
    await paint(page(indexedRow()));
    expect(host.innerHTML).toContain('from the row');
    expect(host.innerHTML).not.toContain('Deleted');
    expect(host.innerHTML).not.toContain('post-card-detail-revision');
  });

  it('does not refetch a resolved SSR open', async () => {
    fetchPersonalPostMock.mockResolvedValue(fetched({ blockHeight: 260 }));
    await paint(
      page(
        indexedRow({
          value: JSON.stringify({ v: 1, text: 'from the server' }),
          authorName: undefined,
        }),
        true
      )
    );
    expect(fetchPersonalPostMock).not.toHaveBeenCalled();
    expect(host.innerHTML).toContain('from the server');
    expect(host.innerHTML).not.toContain('Edited');
    expect(host.innerHTML).not.toContain('Deleted');
  });

  it('swaps the root when an unresolved SSR open refetches', async () => {
    fetchPersonalPostMock.mockResolvedValue(fetched({ blockHeight: 260 }));
    await paint({
      ...page(
        indexedRow({
          value: JSON.stringify({ v: 1, text: 'from the server' }),
          authorName: undefined,
        }),
        true
      ),
      directRepliesResolved: false,
    });
    expect(host.innerHTML).toContain('from the refetch');
    expect(host.innerHTML).not.toContain('from the server');
    expect(host.innerHTML).not.toContain('Edited');
    expect(host.innerHTML).not.toContain('Deleted');
  });

  it('reopens a fresh thread without another read', async () => {
    fetchPersonalPostMock.mockResolvedValue(fetched());
    await paint(page(indexedRow()));
    expect(fetchPersonalPostMock).toHaveBeenCalledTimes(1);
    await paint(page(indexedRow()));
    expect(fetchPersonalPostMock).toHaveBeenCalledTimes(1);
    expect(host.innerHTML).toContain('from the row');
  });

  it('does not mark a live guild root Deleted from the personal miss', async () => {
    const painted = indexedRow({
      groupId: 'dao',
      isGroupContent: true,
      value: JSON.stringify({ v: 1, text: 'from the guild row' }),
    });
    fetchPersonalPostMock.mockResolvedValue(null);
    groupsPost.mockResolvedValue(
      fetched({
        groupId: 'dao',
        isGroupContent: true,
        blockHeight: 200,
        receiptId: 'receipt-row',
        value: JSON.stringify({ v: 1, text: 'from the refetch' }),
      })
    );
    await paint(page(painted));
    expect(groupsPost).toHaveBeenCalledWith({
      author: 'alice.near',
      groupId: 'dao',
      postId: 'p1',
    });
    expect(host.innerHTML).toContain('from the guild row');
    expect(host.innerHTML).not.toContain('from the refetch');
    expect(host.innerHTML).not.toContain('Deleted');
    expect(host.innerHTML).not.toContain('Edited');

    clearThreadSessionCache();
    clearThreadFirstPageCache();
    groupsPost.mockResolvedValue(
      fetched({
        groupId: 'dao',
        isGroupContent: true,
        blockHeight: 260,
        receiptId: 'receipt-next',
        value: JSON.stringify({ v: 1, text: 'from the refetch' }),
      })
    );
    await paint(page(painted));
    expect(host.innerHTML).toContain('from the guild row');
    expect(host.innerHTML).toContain('Edited');
    expect(host.innerHTML).not.toContain('Deleted');
  });

  it('leaves a guild root unlabeled when the group read throws', async () => {
    fetchPersonalPostMock.mockResolvedValue(null);
    groupsPost.mockRejectedValue(new Error('timeout'));
    await paint(page(indexedRow({ groupId: 'dao', isGroupContent: true })));
    expect(host.innerHTML).toContain('from the row');
    expect(host.innerHTML).not.toContain('Deleted');
    expect(host.innerHTML).not.toContain('post-card-detail-revision');
  });

  it('clears reply placeholders when the feed refresh misses the reply page', async () => {
    threadReads.failReplies = true;
    fetchPersonalPostMock.mockResolvedValue(null);
    await paint(page(indexedRow()));
    expect(host.innerHTML).toContain('from the row');
    expect(host.innerHTML).toContain('Deleted');
    expect(
      host.querySelector('.guild-connected-stack .post-row-skeleton-divider')
    ).toBeNull();
    expect(host.querySelector('.thread-reply-footer')?.textContent).toContain(
      "Couldn't load replies."
    );
    expect(host.querySelector('.thread-discover-peek')).toBeNull();
  });

  it('clears reply placeholders when the feed refresh throws', async () => {
    threadReads.failReplies = true;
    fetchPersonalPostMock.mockRejectedValue(new Error('network down'));
    await paint(page(indexedRow()));
    expect(host.innerHTML).toContain('from the row');
    expect(host.innerHTML).not.toContain('Deleted');
    expect(
      host.querySelector('.guild-connected-stack .post-row-skeleton-divider')
    ).toBeNull();
    expect(host.querySelector('.thread-reply-footer')?.textContent).toContain(
      "Couldn't load replies."
    );
    expect(host.querySelector('.thread-discover-peek')).toBeNull();
  });

  it('retries failed replies in place', async () => {
    threadReads.failReplies = true;
    fetchPersonalPostMock.mockResolvedValue(
      fetched({ quoteCount: 0, repostCount: 0 })
    );
    await paint(page(indexedRow({ quoteCount: 0, repostCount: 0 })));
    expect(host.querySelector('.thread-controls-row')).toBeNull();
    const retry = host.querySelector<HTMLButtonElement>(
      '.thread-reply-footer button'
    );
    expect(retry?.textContent).toContain('Try again');
    threadReads.failReplies = false;
    await act(async () => {
      retry?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.querySelector('.thread-reply-footer')).toBeNull();
  });

  it('keeps one More from seat while an empty thread waits on replies', async () => {
    threadReads.hangReplies = true;
    fetchPersonalPostMock.mockResolvedValue(
      fetched({ replyCount: 0, quoteCount: 0, repostCount: 0 })
    );
    await paint(
      page(
        indexedRow({
          replyCount: 0,
          quoteCount: 0,
          repostCount: 0,
        })
      )
    );
    expect(host.querySelectorAll('.thread-discover-peek')).toHaveLength(1);
    expect(
      host.querySelector('.guild-connected-stack .post-row-skeleton-divider')
    ).toBeNull();
    expect(
      host.querySelectorAll('.guild-connected-stack .post-card--skeleton')
    ).toHaveLength(1);
  });

  it('keeps one More from seat when the reply count has not arrived', async () => {
    threadReads.hangReplies = true;
    fetchPersonalPostMock.mockResolvedValue(
      fetched({ quoteCount: 0, repostCount: 0 })
    );
    await paint(
      page(
        indexedRow({
          replyCount: undefined,
          quoteCount: 0,
          repostCount: 0,
        })
      )
    );
    expect(host.querySelectorAll('.thread-discover-peek')).toHaveLength(1);
    expect(
      host.querySelector('.guild-connected-stack .post-row-skeleton-divider')
    ).toBeNull();
  });

  it('reserves one reply skeleton when the post has one reply', async () => {
    threadReads.hangReplies = true;
    fetchPersonalPostMock.mockResolvedValue(
      fetched({ replyCount: 1, quoteCount: 0, repostCount: 0 })
    );
    await paint(
      page(indexedRow({ replyCount: 1, quoteCount: 0, repostCount: 0 }))
    );
    expect(host.querySelector('.thread-discover-peek')).toBeNull();
    expect(
      host.querySelectorAll('.guild-connected-stack .post-card--skeleton')
    ).toHaveLength(1);
    expect(
      host.querySelector('.guild-connected-stack .post-row-skeleton-divider')
    ).toBeNull();
  });

  it('keeps reply skeletons while a thread that has replies is still loading', async () => {
    threadReads.hangReplies = true;
    fetchPersonalPostMock.mockResolvedValue(fetched({ replyCount: 4 }));
    await paint(
      page(indexedRow({ replyCount: 4, quoteCount: 0, repostCount: 0 }))
    );
    expect(host.querySelector('.thread-discover-peek')).toBeNull();
    expect(
      host.querySelector('.guild-connected-stack .post-row-skeleton-divider')
    ).not.toBeNull();
  });
});

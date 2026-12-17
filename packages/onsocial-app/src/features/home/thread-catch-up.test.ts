// @vitest-environment jsdom
import { createElement } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  CATCH_UP_POST_SUMMARY_MIN_CHARS,
  REPLY_PAGE_ERROR,
  REPLY_UNAVAILABLE,
  REPLY_UNREACHABLE,
  THREAD_CATCH_UP_ERROR,
  THREAD_CATCH_UP_LOADING,
  THREAD_CATCH_UP_PIECE_SCOPE,
  THREAD_CATCH_UP_POST_SCOPE,
  catchUpAudienceSource,
  catchUpChipVisible,
  catchUpCoverageLabel,
  catchUpMentionAccountIds,
  catchUpPieceChipVisible,
  catchUpRootTextLength,
  catchUpScopeLabel,
  catchUpUsesPostSummary,
  citeNeedsPaging,
  expandRepliesToTarget,
  isCatchUpEligibleRoot,
  isPieceSummaryPayload,
  readCatchUpBullets,
  requestThreadSummary,
  type CatchUpSummaryScope,
  type ThreadCatchUpBullet,
} from '@/features/home/thread-catch-up';
import {
  THREAD_CATCH_UP_CHIP_CLASS,
  CatchUpBulletText,
  ThreadCatchUpChip,
  ThreadCatchUpHeaderHost,
  ThreadCatchUpHeaderSlot,
  ThreadCatchUpPanel,
  isCatchUpSwipeUp,
  useThreadCatchUp,
} from '@/features/home/thread-catch-up-panel';

type RequestThreadSummary = (
  author: string,
  postId: string,
  signal: AbortSignal,
  viewerAccountId?: string | null,
  scope?: CatchUpSummaryScope
) => Promise<
  | { ok: true; bullets: ThreadCatchUpBullet[]; replyCount: number | null }
  | { ok: false }
>;

const {
  requestThreadSummaryState,
  openPersonPeek,
  ensureAppGatewayAuthMock,
  cachedSession,
} = vi.hoisted(() => ({
  requestThreadSummaryState: {
    actual: null as null | RequestThreadSummary,
  },
  openPersonPeek: vi.fn(),
    ensureAppGatewayAuthMock: vi.fn(
      async (_input: unknown): Promise<string> => {
        throw new Error('no session');
      }
    ),
  cachedSession: {
    current: null as null | {
      key: { publicKey: string; sign: () => Promise<Uint8Array> };
    },
  },
}));

vi.mock('@/lib/app-gateway-auth', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/app-gateway-auth')>();
  return {
    ...actual,
    ensureAppGatewayAuth: (
      input: Parameters<typeof actual.ensureAppGatewayAuth>[0]
    ) => ensureAppGatewayAuthMock(input),
  };
});

vi.mock('@/lib/app-social-session-cache', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/app-social-session-cache')>();
  return {
    ...actual,
    getCachedAppSocialSession: (accountId: string) =>
      cachedSession.current ?? actual.getCachedAppSocialSession(accountId),
  };
});

vi.mock('@/features/home/thread-catch-up', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/home/thread-catch-up')>();
  requestThreadSummaryState.actual = actual.requestThreadSummary;
  return {
    ...actual,
    requestThreadSummary: vi.fn(actual.requestThreadSummary),
  };
});

vi.mock('@/hooks/use-post-author-profiles', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/hooks/use-post-author-profiles')>();
  return {
    ...actual,
    prefetchPostAuthorProfiles: vi.fn(() => Promise.resolve()),
    usePostAuthorProfiles: () => ({}),
  };
});

vi.mock('@/components/profile/person-peek-host', () => ({
  usePersonPeek: () => ({
    openPersonPeek,
    closePersonPeek: () => undefined,
  }),
  usePersonPeekPress: () => ({}),
  PersonPeekHost: ({ children }: { children: unknown }) => children,
}));

const publicPost = {
  isGroupContent: false,
  groupId: '',
  audiences: '',
  parentPath: '',
};

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('reduce'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia;
  Element.prototype.scrollIntoView = () => undefined;
  cachedSession.current = null;
  ensureAppGatewayAuthMock.mockReset();
  ensureAppGatewayAuthMock.mockImplementation(async () => {
    throw new Error('no session');
  });
  const actual = requestThreadSummaryState.actual;
  if (actual) {
    vi.mocked(requestThreadSummary).mockReset();
    vi.mocked(requestThreadSummary).mockImplementation(actual);
  }
});

afterEach(() => {
  cleanup();
});

describe('catch up visibility', () => {
  it('hides members guild Catch me up until the viewer is a member', () => {
    const membersRoom = {
      audiences: '|members|',
      groupId: 'social-rebels-1',
      isGroupContent: true,
    };
    expect(isCatchUpEligibleRoot(membersRoom)).toBe(false);
    expect(isCatchUpEligibleRoot(membersRoom, { guildMember: true })).toBe(
      true
    );
    expect(
      isCatchUpEligibleRoot({
        audiences: '',
        groupId: 'social-rebels-1',
        isGroupContent: true,
      })
    ).toBe(false);
    expect(
      isCatchUpEligibleRoot({
        audiences: null as unknown as string,
        groupId: 'social-rebels-1',
        isGroupContent: true,
      })
    ).toBe(false);
    expect(
      isCatchUpEligibleRoot({
        audiences: '|public|',
        groupId: 'social-rebels-1',
        isGroupContent: true,
      })
    ).toBe(true);
    const midWithMembersTip = catchUpAudienceSource(
      {
        audiences: '',
        groupId: 'social-rebels-1',
        isGroupContent: true,
      },
      [membersRoom]
    );
    expect(midWithMembersTip?.audiences).toBe('|members|');
    expect(
      catchUpChipVisible({
        mediaDrawer: false,
        ready: true,
        post: midWithMembersTip,
        textBearingReplyCount: 2,
        rootTextLength: 0,
      })
    ).toBe(false);
    expect(
      catchUpChipVisible({
        mediaDrawer: false,
        ready: true,
        post: midWithMembersTip,
        textBearingReplyCount: 2,
        rootTextLength: 0,
        guildMember: true,
      })
    ).toBe(true);
  });

  it('shows the chip for public personal and guild threads with text', () => {
    expect(
      catchUpChipVisible({
        mediaDrawer: false,
        ready: true,
        post: publicPost,
        textBearingReplyCount: 2,
        rootTextLength: 0,
      })
    ).toBe(true);
    expect(
      catchUpChipVisible({
        mediaDrawer: true,
        ready: true,
        post: publicPost,
        textBearingReplyCount: 2,
        rootTextLength: 0,
      })
    ).toBe(false);
    expect(
      catchUpChipVisible({
        mediaDrawer: false,
        ready: true,
        post: publicPost,
        textBearingReplyCount: 0,
        rootTextLength: 0,
      })
    ).toBe(false);
    expect(
      catchUpChipVisible({
        mediaDrawer: false,
        ready: false,
        post: publicPost,
        textBearingReplyCount: 2,
        rootTextLength: 0,
      })
    ).toBe(false);
    expect(
      catchUpChipVisible({
        mediaDrawer: false,
        ready: true,
        post: { ...publicPost, audiences: '|standing|' },
        textBearingReplyCount: 2,
        rootTextLength: 0,
      })
    ).toBe(false);
    expect(
      catchUpChipVisible({
        mediaDrawer: false,
        ready: true,
        post: { audiences: '|public|' },
        textBearingReplyCount: 2,
        rootTextLength: 0,
      })
    ).toBe(true);
    expect(
      catchUpChipVisible({
        mediaDrawer: false,
        ready: true,
        post: null,
        textBearingReplyCount: 2,
        rootTextLength: 0,
      })
    ).toBe(false);
    expect(
      catchUpChipVisible({
        mediaDrawer: false,
        ready: true,
        post: publicPost,
        textBearingReplyCount: 0,
        rootTextLength: CATCH_UP_POST_SUMMARY_MIN_CHARS,
      })
    ).toBe(true);
  });

  it('offers post TL;DR for a long root with no text replies', () => {
    expect(
      catchUpUsesPostSummary({
        textBearingReplyCount: 0,
        rootTextLength: CATCH_UP_POST_SUMMARY_MIN_CHARS,
      })
    ).toBe(true);
    expect(
      catchUpUsesPostSummary({
        textBearingReplyCount: 1,
        rootTextLength: CATCH_UP_POST_SUMMARY_MIN_CHARS,
      })
    ).toBe(false);
    expect(catchUpScopeLabel({ replyCount: 2 })).toBe(catchUpCoverageLabel(2));
    expect(catchUpScopeLabel({ replyCount: 0, postOnly: true })).toBe(
      THREAD_CATCH_UP_POST_SCOPE
    );
  });

  it('offers reader piece Catch me up from article body length', () => {
    const body = 'x'.repeat(CATCH_UP_POST_SUMMARY_MIN_CHARS);
    expect(
      catchUpRootTextLength(
        JSON.stringify({
          x: { onsocial: { article: { title: 'Essay', body } } },
        })
      )
    ).toBe(CATCH_UP_POST_SUMMARY_MIN_CHARS);
    expect(
      catchUpPieceChipVisible({
        ready: true,
        post: publicPost,
        rootTextLength: CATCH_UP_POST_SUMMARY_MIN_CHARS,
      })
    ).toBe(true);
    expect(
      catchUpPieceChipVisible({
        ready: true,
        post: publicPost,
        rootTextLength: CATCH_UP_POST_SUMMARY_MIN_CHARS - 1,
      })
    ).toBe(false);
    expect(catchUpScopeLabel({ replyCount: 9, piece: true })).toBe(
      THREAD_CATCH_UP_PIECE_SCOPE
    );
  });

  it('reads at most three server bullets and drops incomplete ones', () => {
    expect(
      readCatchUpBullets({
        bullets: [
          { text: 'One', replyId: 'a', author: 'mira.near' },
          { text: 'Two', replyId: 'b', author: 'bob.near' },
          { text: '', replyId: 'c', author: 'cara.near' },
          { text: 'Four', replyId: 'd', author: 'dee.near' },
          { text: 'Five', replyId: 'e', author: 'eve.near' },
        ],
      })
    ).toEqual([
      { text: 'One', replyId: 'a', author: 'mira.near' },
      { text: 'Two', replyId: 'b', author: 'bob.near' },
      { text: 'Four', replyId: 'd', author: 'dee.near' },
    ]);
    expect(readCatchUpBullets({ code: 'summary_unavailable' })).toBeNull();
  });

  it('asks the gateway with only the post id', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ bullets: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const result = await requestThreadSummary(
        'alice.near',
        'root-post',
        new AbortController().signal
      );
      expect(result).toEqual({ ok: true, bullets: [], replyCount: null });
      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, init] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(url).toBe('/api/onapi/summaries/thread');
      expect(JSON.parse(String(init.body))).toEqual({
        author: 'alice.near',
        postId: 'root-post',
      });
      expect(init.headers).not.toHaveProperty('X-OnSocial-Viewer');
      expect(init.headers).not.toHaveProperty('Authorization');
      expect(ensureAppGatewayAuthMock).not.toHaveBeenCalled();
      fetchMock.mockClear();
      await requestThreadSummary(
        'alice.near',
        'root-post',
        new AbortController().signal,
        null,
        'piece'
      );
      const [, pieceInit] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(JSON.parse(String(pieceInit.body))).toEqual({
        author: 'alice.near',
        postId: 'root-post',
        scope: 'piece',
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('asks for a silent viewer JWT before the summary and never sends the account', async () => {
    const session = {
      key: {
        publicKey: 'ed25519:abc',
        sign: async () => new Uint8Array(64),
      },
    };
    cachedSession.current = session;
    const order: string[] = [];
    ensureAppGatewayAuthMock.mockImplementation(async () => {
      order.push('auth');
      return 'signed.jwt.token';
    });
    const fetchMock = vi.fn(async () => {
      order.push('fetch');
      return new Response(
        JSON.stringify({
          bullets: [
            { text: 'Ship Friday.', replyId: 'r1', author: 'bob.near' },
          ],
          replyCount: 1,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const result = await requestThreadSummary(
        'alice.near',
        'root-post',
        new AbortController().signal,
        'Alice.near'
      );
      expect(result.ok).toBe(true);
      expect(order).toEqual(['auth', 'fetch']);
      expect(ensureAppGatewayAuthMock).toHaveBeenCalledWith({
        accountId: 'Alice.near',
        session,
        allowWalletFallback: false,
      });
      const [, init] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(init.headers).toMatchObject({
        Authorization: 'Bearer signed.jwt.token',
      });
      expect(init.headers).not.toHaveProperty('X-OnSocial-Viewer');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sends the public summary when silent auth cannot get a token', async () => {
    ensureAppGatewayAuthMock.mockRejectedValue(new Error('no session'));
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            bullets: [{ text: 'Public.', replyId: 'r1', author: 'bob.near' }],
            replyCount: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const result = await requestThreadSummary(
        'alice.near',
        'root-post',
        new AbortController().signal,
        'alice.near'
      );
      expect(result.ok).toBe(true);
      expect(ensureAppGatewayAuthMock).toHaveBeenCalledWith(
        expect.objectContaining({ allowWalletFallback: false })
      );
      const [, init] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(init.headers).not.toHaveProperty('Authorization');
      expect(init.headers).not.toHaveProperty('X-OnSocial-Viewer');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps piece payloads writing-only', () => {
    expect(
      isPieceSummaryPayload({
        postId: 'root-post',
        replyCount: 0,
        bullets: [
          {
            text: 'The essay argues for a Friday ship.',
            replyId: 'root-post',
            author: 'alice.near',
          },
        ],
      })
    ).toBe(true);
    expect(
      isPieceSummaryPayload({
        postId: 'root-post',
        replyCount: 2,
        bullets: [
          {
            text: 'The essay argues for a Friday ship.',
            replyId: 'root-post',
            author: 'alice.near',
          },
        ],
      })
    ).toBe(false);
    expect(
      isPieceSummaryPayload({
        postId: 'root-post',
        replyCount: 0,
        bullets: [
          {
            text: 'Green greets the thread with hi.',
            replyId: 'reply-1',
            author: 'bob.near',
          },
        ],
      })
    ).toBe(false);
  });

  it('rejects a thread-shaped body when asking for piece scope', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            replyCount: 2,
            bullets: [
              {
                text: 'Test shares a fairy tale.',
                replyId: 'root-post',
                author: 'alice.near',
              },
              {
                text: 'Green greets the thread with hi.',
                replyId: 'reply-1',
                author: 'bob.near',
              },
            ],
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(
        requestThreadSummary(
          'alice.near',
          'root-post',
          new AbortController().signal,
          null,
          'piece'
        )
      ).resolves.toEqual({ ok: false });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

function reply(postId: string, blockHeight: number): PostRow {
  return {
    accountId: 'bob.near',
    postId,
    value: '{}',
    blockHeight,
    blockTimestamp: 1,
  };
}

describe('citeNeedsPaging', () => {
  it('focuses the opened post without paging', () => {
    expect(
      citeNeedsPaging({
        replyId: 'root',
        openedPostId: 'root',
        paintedReplyIds: ['r1'],
      })
    ).toBe(false);
    expect(
      citeNeedsPaging({
        replyId: 'r9',
        openedPostId: 'root',
        paintedReplyIds: ['r1'],
      })
    ).toBe(true);
  });
});

describe('expandRepliesToTarget', () => {
  it('focuses a reply that is already loaded without another page', async () => {
    const fetchPage = vi.fn(async () => []);
    const result = await expandRepliesToTarget({
      replyId: 'r1',
      loaded: [reply('r1', 2)],
      pageSize: 2,
      fetchPage,
    });
    expect(result.status).toBe('present');
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it('loads the later page that contains an unloaded reply', async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce([reply('r2', 3), reply('r3', 4)])
      .mockResolvedValueOnce([reply('r4', 5)]);
    const result = await expandRepliesToTarget({
      replyId: 'r4',
      loaded: [reply('r1', 2)],
      pageSize: 2,
      fetchPage,
    });
    expect(result.status).toBe('expanded');
    expect(result.replies.map((post) => post.postId)).toEqual([
      'r1',
      'r2',
      'r3',
      'r4',
    ]);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage.mock.calls[0]?.[0]).toMatchObject({
      afterBlockHeight: 2,
      afterPostId: 'r1',
    });
  });

  it('reports a missing reply when the thread ends without it', async () => {
    const fetchPage = vi.fn(async () => [reply('r2', 3)]);
    const result = await expandRepliesToTarget({
      replyId: 'gone',
      loaded: [reply('r1', 2)],
      pageSize: 2,
      fetchPage,
    });
    expect(result.status).toBe('missing');
    expect(result.replies.map((post) => post.postId)).toEqual(['r1', 'r2']);
  });

  it('reports a page failure instead of a missing reply', async () => {
    const fetchPage = vi.fn(async () => {
      throw new Error('indexer down');
    });
    const result = await expandRepliesToTarget({
      replyId: 'r2',
      loaded: [reply('r1', 2)],
      pageSize: 2,
      fetchPage,
    });
    expect(result.status).toBe('error');
  });

  it('stops after the page budget without calling the reply gone', async () => {
    const fetchPage = vi.fn(async () => [reply('r2', 3), reply('r3', 4)]);
    const result = await expandRepliesToTarget({
      replyId: 'r9',
      loaded: [reply('r1', 2)],
      pageSize: 2,
      maxPages: 1,
      fetchPage,
    });
    expect(result.status).toBe('unreachable');
    expect(fetchPage).toHaveBeenCalledOnce();
  });
});

describe('ThreadCatchUpPanel', () => {
  it('exposes the chip as an expanded disclosure', () => {
    const onToggle = vi.fn();
    render(createElement(ThreadCatchUpChip, { expanded: true, onToggle }));
    const chip = screen.getByRole('button', { name: 'Catch me up' });
    expect(chip.getAttribute('aria-expanded')).toBe('true');
    expect(chip.getAttribute('aria-controls')).toBe('thread-catch-up');
    expect(chip.classList.contains('os-sheet-action--primary')).toBe(true);
    expect(chip.classList.contains('is-ready')).toBe(true);
    expect(chip.closest('.os-header-commit')).toBeTruthy();
    expect(chip.closest('.guild-composer-header-post')).toBeTruthy();
    fireEvent.click(chip);
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('uses the publish pending dots and stays quiet when disabled', () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      createElement(ThreadCatchUpChip, {
        expanded: false,
        pending: true,
        onToggle,
      })
    );
    const pending = screen.getByRole('button');
    expect(pending.getAttribute('aria-busy')).toBe('true');
    expect(pending.hasAttribute('disabled')).toBe(true);
    expect(pending.querySelector('.os-sheet-action__pending')).toBeTruthy();
    fireEvent.click(pending);
    expect(onToggle).not.toHaveBeenCalled();
    rerender(
      createElement(ThreadCatchUpChip, {
        expanded: false,
        disabled: true,
        onToggle,
      })
    );
    const disabled = screen.getByRole('button', { name: 'Catch me up' });
    expect(disabled.hasAttribute('disabled')).toBe(true);
    expect(disabled.classList.contains('is-ready')).toBe(false);
    fireEvent.click(disabled);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('portals the chip into the sheet header host', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onToggle = vi.fn();
    render(
      createElement(
        ThreadCatchUpHeaderHost,
        { host },
        createElement(
          ThreadCatchUpHeaderSlot,
          null,
          createElement(ThreadCatchUpChip, { expanded: false, onToggle })
        )
      )
    );
    const chip = screen.getByRole('button', { name: 'Catch me up' });
    expect(host.contains(chip)).toBe(true);
    expect(chip.closest('.os-header-commit')).toBeTruthy();
    expect(
      THREAD_CATCH_UP_CHIP_CLASS.split(' ').every((name) =>
        chip.closest(`.${name}`)
      )
    ).toBe(true);
    fireEvent.click(chip);
    expect(onToggle).toHaveBeenCalledOnce();
    host.remove();
  });

  it('loads with shimmer and an AT-only status, not a third visible line', () => {
    const onCollapse = vi.fn();
    const { container } = render(
      createElement(ThreadCatchUpPanel, {
        phase: 'loading',
        bullets: [],
        onCollapse,
        onCite: () => undefined,
      })
    );
    const region = screen.getByRole('region', { name: 'Catch me up' });
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(container.querySelectorAll('.standing-row-shimmer')).toHaveLength(3);
    expect(container.querySelector('.thread-catch-up-shimmer')).toBeTruthy();
    const status = screen.getByRole('status');
    expect(status.textContent).toBe(THREAD_CATCH_UP_LOADING);
    expect(status.classList.contains('sr-only')).toBe(true);
    expect(status.classList.contains('thread-catch-up-status')).toBe(false);
    expect(screen.getByRole('heading', { name: 'Catch up' })).toBeTruthy();
    expect(container.querySelector('.thread-catch-up-main')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close catch up' }));
    expect(onCollapse).toHaveBeenCalledOnce();
  });

  it('toasts and closes when summarize fails', async () => {
    const onError = vi.fn();
    vi.mocked(requestThreadSummary).mockImplementation(async () => ({
      ok: false as const,
    }));
    const { result } = renderHook(() =>
      useThreadCatchUp({
        author: 'alice.near',
        postId: 'p1',
        enabled: true,
        onError,
      })
    );
    await act(async () => {
      result.current.toggle();
    });
    expect(onError).toHaveBeenCalledWith(THREAD_CATCH_UP_ERROR);
    expect(result.current.open).toBe(false);
  });

  it('shows a note when the cited reply is gone', () => {
    render(
      createElement(ThreadCatchUpPanel, {
        phase: 'ready',
        bullets: [{ text: 'A point.', replyId: 'gone', author: 'bob.near' }],
        onCollapse: () => undefined,
        onCite: () => undefined,
        citeNote: 'unavailable',
      })
    );
    expect(screen.getByText(REPLY_UNAVAILABLE)).toBeTruthy();
  });

  it('shows a retry when paging fails and a different note when the walk stops', () => {
    const onCiteRetry = vi.fn();
    const { rerender } = render(
      createElement(ThreadCatchUpPanel, {
        phase: 'ready',
        bullets: [{ text: 'A point.', replyId: 'r2', author: 'bob.near' }],
        onCollapse: () => undefined,
        onCite: () => undefined,
        citeNote: 'error',
        onCiteRetry,
      })
    );
    expect(screen.getByText(REPLY_PAGE_ERROR)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onCiteRetry).toHaveBeenCalledOnce();
    rerender(
      createElement(ThreadCatchUpPanel, {
        phase: 'ready',
        bullets: [{ text: 'A point.', replyId: 'r2', author: 'bob.near' }],
        onCollapse: () => undefined,
        onCite: () => undefined,
        citeNote: 'unreachable',
      })
    );
    expect(screen.getByText(REPLY_UNREACHABLE)).toBeTruthy();
    expect(screen.queryByText(REPLY_UNAVAILABLE)).toBeNull();
  });

  it('shows a spinner on the bullet while its page is loading', () => {
    render(
      createElement(ThreadCatchUpPanel, {
        phase: 'ready',
        bullets: [{ text: 'A point.', replyId: 'r2', author: 'bob.near' }],
        onCollapse: () => undefined,
        onCite: () => undefined,
        pendingReplyId: 'r2',
      })
    );
    expect(screen.getByRole('button', { name: 'Opening reply' })).toBeTruthy();
  });

  it('toasts and closes when the model returns no bullets', async () => {
    const onError = vi.fn();
    vi.mocked(requestThreadSummary).mockResolvedValueOnce({
      ok: true,
      bullets: [],
      replyCount: 2,
    });
    const { result } = renderHook(() =>
      useThreadCatchUp({
        author: 'alice.near',
        postId: 'p1',
        enabled: true,
        onError,
      })
    );
    await act(async () => {
      result.current.toggle();
    });
    expect(onError).toHaveBeenCalledWith(THREAD_CATCH_UP_ERROR);
    expect(result.current.open).toBe(false);
    expect(result.current.phase).toBe('loading');
  });

  it('collects @mention account ids from bullet prose', () => {
    expect(
      catchUpMentionAccountIds([
        'Green agreed with @bob.near on Friday.',
        '@bob.near and @cara.near disagreed.',
        'No handles here.',
      ])
    ).toEqual(['bob.near', 'cara.near']);
  });

  it('renders bullet @mentions as display names with id fallback', () => {
    render(
      createElement(CatchUpBulletText, {
        text: '@bob.near pushed back on @mira.near today.',
        profiles: {
          'bob.near': { displayName: 'Robert' },
        },
      })
    );
    expect(screen.getByRole('button', { name: 'Robert' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mira' })).toBeTruthy();
  });

  it('opens PersonPeek when a bullet @mention is tapped', () => {
    openPersonPeek.mockClear();
    render(
      createElement(CatchUpBulletText, {
        text: '@bob.near pushed back.',
        profiles: {
          'bob.near': {
            displayName: 'Robert',
            avatarUrl: 'https://cdn.example/bob.png',
          },
        },
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Robert' }));
    expect(openPersonPeek).toHaveBeenCalledWith({
      accountId: 'bob.near',
      name: 'Robert',
      avatarUrl: 'https://cdn.example/bob.png',
      kind: null,
      bio: null,
      industry: null,
    });
  });

  it('renders at most three bullets with an avatar, name, and @id', () => {
    const onCite = vi.fn();
    const { container } = render(
      createElement(ThreadCatchUpPanel, {
        phase: 'ready',
        replyCount: 2,
        profiles: {
          'bob.near': {
            displayName: 'Robert',
            avatarUrl: 'https://cdn.example/bob.png',
          },
        },
        bullets: [
          {
            text: 'They agreed to ship Friday.',
            replyId: 'r1',
            author: 'bob.near',
          },
          {
            text: 'The scope is still open.',
            replyId: 'r2',
            author: 'cara.near',
          },
          {
            text: 'A note landed just now.',
            replyId: 'r3',
            author: 'mira.near',
          },
          {
            text: 'This fourth bullet stays off the page.',
            replyId: 'r4',
            author: 'dee.near',
          },
        ],
        onCollapse: () => undefined,
        onCite,
      })
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(
      screen.queryByText('This fourth bullet stays off the page.')
    ).toBeNull();
    expect(screen.getByRole('heading', { name: 'Catch up' })).toBeTruthy();
    expect(screen.getByText('Robert')).toBeTruthy();
    expect(screen.getByText('Cara')).toBeTruthy();
    expect(screen.getByText('from 2 replies')).toBeTruthy();
    expect(screen.getByText('AI-written')).toBeTruthy();
    expect(catchUpCoverageLabel(1)).toBe('from 1 reply');
  });

  it('labels a post-only AI summary scope', () => {
    render(
      createElement(ThreadCatchUpPanel, {
        phase: 'ready',
        postOnly: true,
        replyCount: 0,
        bullets: [
          {
            text: 'The article argues for a Friday ship.',
            replyId: 'root',
            author: 'mira.near',
          },
        ],
        onCollapse: () => undefined,
        onCite: () => undefined,
      })
    );
    expect(screen.getByText(THREAD_CATCH_UP_POST_SCOPE)).toBeTruthy();
    expect(screen.getByText('AI-written')).toBeTruthy();
  });

  it('renders piece takeaways as plain bullets without cite bylines', () => {
    const { container } = render(
      createElement(ThreadCatchUpPanel, {
        phase: 'ready',
        piece: true,
        replyCount: 0,
        bullets: [
          {
            text: 'The essay argues for a careful Friday ship.',
            replyId: 'root',
            author: 'mira.near',
          },
          {
            text: 'A second claim is that reviews should stay short.',
            replyId: 'root',
            author: 'mira.near',
          },
        ],
        onCollapse: () => undefined,
      })
    );
    expect(screen.getByText(THREAD_CATCH_UP_PIECE_SCOPE)).toBeTruthy();
    expect(screen.getByText('AI-written')).toBeTruthy();
    expect(
      screen.getByText('The essay argues for a careful Friday ship.')
    ).toBeTruthy();
    expect(
      container.querySelector('.thread-catch-up-list.is-piece')
    ).toBeTruthy();
    expect(
      container.querySelector('.thread-catch-up-item--piece')
    ).toBeTruthy();
    expect(container.querySelector('.thread-catch-up-byline')).toBeNull();
    expect(screen.queryByRole('button', { name: '@mira.near' })).toBeNull();
  });

  it('keeps the reader Catch me up seat while the panel is open', () => {
    const { container, rerender } = render(
      createElement(ThreadCatchUpChip, {
        expanded: false,
        onToggle: () => undefined,
      })
    );
    expect(
      container.querySelector('.thread-catch-up-chip.is-reader-open')
    ).toBeNull();
    rerender(
      createElement(ThreadCatchUpChip, {
        expanded: true,
        hidden: true,
        onToggle: () => undefined,
      })
    );
    const chip = container.querySelector(
      '.thread-catch-up-chip.is-reader-open'
    );
    expect(chip).toBeTruthy();
    expect(chip?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('button', { hidden: true })).toBeTruthy();
  });

  it('cites from the whole takeaway row; @id stays plain text', () => {
    const onCite = vi.fn();
    const { container } = render(
      createElement(ThreadCatchUpPanel, {
        phase: 'ready',
        replyCount: 2,
        profiles: {
          'bob.near': {
            displayName: 'Robert',
            avatarUrl: 'https://cdn.example/bob.png',
          },
        },
        bullets: [
          {
            text: 'They agreed to ship Friday.',
            replyId: 'r1',
            author: 'bob.near',
          },
        ],
        onCollapse: () => undefined,
        onCite,
      })
    );
    expect(catchUpCoverageLabel(1)).toBe('from 1 reply');
    const cite = screen.getByRole('button', {
      name: 'Open reply from @bob.near',
    });
    expect(cite.className).toContain('thread-catch-up-cite');
    const point = cite.closest('li');
    expect(point?.querySelector('.profile-avatar')).toBeTruthy();
    expect(
      point?.querySelector('.profile-avatar img')?.getAttribute('alt')
    ).toBe('');
    expect(cite.textContent?.startsWith('Robert')).toBe(true);
    const byline = cite.querySelector('.thread-catch-up-byline');
    const author = cite.querySelector('.post-identity-handle');
    const name = cite.querySelector('.post-identity-name');
    const sentence = cite.querySelector('.thread-catch-up-text');
    expect(byline?.querySelector('.post-identity-inline-cluster')).toBeTruthy();
    expect(name?.textContent).toBe('Robert');
    expect(name?.tagName).toBe('SPAN');
    expect(author?.textContent).toBe('@bob.near');
    expect(author?.tagName).toBe('SPAN');
    expect(cite.querySelector('a.post-identity-name')).toBeNull();
    expect(cite.querySelector('a.post-identity-handle')).toBeNull();
    expect(
      container.querySelector('.os-surface-chip.thread-catch-up-author')
    ).toBeNull();
    expect(sentence?.textContent).toBe('They agreed to ship Friday.');
    expect(byline?.nextElementSibling).toBe(sentence);
    expect(sentence?.contains(author)).toBe(false);
    fireEvent.click(cite);
    expect(onCite).toHaveBeenCalledWith({
      text: 'They agreed to ship Friday.',
      replyId: 'r1',
      author: 'bob.near',
    });
  });

  it('collapses when the panel is swiped up', () => {
    expect(isCatchUpSwipeUp({ x: 40, y: 200 }, { x: 42, y: 120 })).toBe(true);
    expect(isCatchUpSwipeUp({ x: 40, y: 200 }, { x: 140, y: 120 })).toBe(false);
    const onCollapse = vi.fn();
    render(
      createElement(ThreadCatchUpPanel, {
        phase: 'ready',
        bullets: [{ text: 'A point.', replyId: 'r1', author: 'bob.near' }],
        onCollapse,
        onCite: () => undefined,
      })
    );
    const region = screen.getByRole('region', { name: 'Catch me up' });
    region.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        clientX: 40,
        clientY: 200,
        button: 0,
      })
    );
    region.dispatchEvent(
      new MouseEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        clientX: 42,
        clientY: 120,
        button: 0,
      })
    );
    expect(onCollapse).toHaveBeenCalledOnce();
  });
});

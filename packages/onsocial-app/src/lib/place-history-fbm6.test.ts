/**
 * @vitest-environment jsdom
 *
 * FBM-6: product-path Back evidence through PostThreadLayerProvider.
 * Gatekeeper rejects greps, helper-only calls, and history-op scripts that
 * never invoke closePlaceEntry / closePostThread / card Reply.
 */
import {
  act,
  createElement,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import type { FeedReadFace } from '@/features/home/feed-read-face';
import { personalPostPath } from '@/lib/post-routes';

const nav = vi.hoisted(() => ({ pathname: '/discover' }));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({
    push: () => undefined,
    replace: () => undefined,
    prefetch: () => undefined,
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    onClick,
    onNavigate,
    scroll: _scroll,
    ...rest
  }: {
    children?: ReactNode;
    href?: string;
    onClick?: (event: {
      preventDefault(): void;
      stopPropagation(): void;
      button?: number;
      metaKey?: boolean;
      ctrlKey?: boolean;
      shiftKey?: boolean;
      altKey?: boolean;
    }) => void;
    onNavigate?: (event: { preventDefault(): void }) => void;
    scroll?: boolean;
  }) =>
    createElement(
      'a',
      {
        href,
        ...rest,
        onClick: (event: MouseEvent) => {
          onClick?.({
            preventDefault: () => event.preventDefault(),
            stopPropagation: () => event.stopPropagation(),
            button: event.button,
            metaKey: event.metaKey,
            ctrlKey: event.ctrlKey,
            shiftKey: event.shiftKey,
            altKey: event.altKey,
          });
          onNavigate?.({ preventDefault: () => event.preventDefault() });
        },
      },
      children
    ),
}));

vi.mock('next/dynamic', () => ({
  default: () =>
    function DynamicStub() {
      return null;
    },
}));

vi.mock('@/hooks/use-viewer-dock-mood', () => ({
  useViewerDockMood: () => ({ moodId: null, style: undefined }),
}));

vi.mock('@/contexts/compose-launcher-context', () => ({
  useWriteDockPinned: () => false,
}));

vi.mock('@/contexts/dock-chrome-context', () => ({
  DockScrollHoldProvider: ({ children }: { children: ReactNode }) => children,
  useClaimDropSheetDockBack: () => undefined,
  useRegisterDockBack: () => undefined,
  useRegisterHeaderOwnsConnect: () => undefined,
  useRegisterDockScrollRoot: () => undefined,
  useDockBack: () => null,
}));

vi.mock('@/components/app/os-app-screen', () => ({
  OsAppScreen: ({ children }: { children?: ReactNode }) =>
    createElement('div', { 'data-testid': 'os-app-screen' }, children),
}));

vi.mock('@/components/app/os-route-settle', () => ({
  OsRouteSettle: ({ children }: { children?: ReactNode }) =>
    children ?? null,
}));

vi.mock('@/features/home/place-layer-dock-claim', () => ({
  PlaceLayerDockClaim: () => null,
}));

vi.mock('@/lib/thread-first-page', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/thread-first-page')>();
  return {
    ...actual,
    ensurePostPanelChunk: () => Promise.resolve(null),
    warmFeedOpenChunks: () => undefined,
    warmThreadOpen: () => Promise.resolve(null),
    warmDropPanel: () => Promise.resolve(null),
    warmQuotesOpen: () => Promise.resolve(null),
  };
});

vi.mock('@/hooks/use-post-author-profiles', () => ({
  seedPostAuthorProfilesFromFeed: () => undefined,
}));

vi.mock('@/hooks/use-guild-display-names', () => ({
  seedGuildDisplayNamesFromFeed: () => undefined,
  guildNameForThreadSeed: () => null,
}));

vi.mock('@/lib/guild-channel-titles', () => ({
  warmGuildChannelTitles: () => undefined,
}));

vi.mock('@/lib/media-face-session', () => ({
  bumpMediaFaceCover: () => undefined,
  onDismissReplyDrawers: () => () => undefined,
  requestCloseMediaFaces: () => undefined,
  requestCloseTopOsMediaFace: () => false,
  setMediaFacesHeld: () => undefined,
  setMediaFacesYielded: () => undefined,
}));

vi.mock('@/lib/sheet-z', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/sheet-z')>();
  return {
    ...actual,
    isOsMediaFaceOpen: () => false,
    setOsDropSheetOpen: () => undefined,
  };
});

vi.mock('@onsocial/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@onsocial/ui')>();
  return {
    ...actual,
    OsPageSheet: function OsPageSheet({
      open,
      onClosed,
      children,
    }: {
      open: boolean;
      onClosed?: () => void;
      children?: ReactNode;
    }) {
      useEffect(() => {
        if (!open) onClosed?.();
      }, [open, onClosed]);
      return open
        ? createElement('div', { 'data-testid': 'os-page-sheet' }, children)
        : null;
    },
  };
});

vi.mock('@/features/discover/discover-articles-list', () => ({
  DiscoverArticlesList: function DiscoverArticlesList({
    open,
    onClosed,
    query,
  }: {
    open: boolean;
    onClosed?: () => void;
    query: string;
  }) {
    useEffect(() => {
      if (!open) onClosed?.();
    }, [open, onClosed]);
    return open
      ? createElement('div', {
          'data-testid': 'articles-drawer',
          'data-query': query,
        })
      : null;
  },
}));

vi.mock('@/features/home/feed-read-layer', () => ({
  FeedReadLayerScreen: function FeedReadLayerScreen({
    open,
    onClosed,
  }: {
    open: boolean;
    onClosed?: () => void;
  }) {
    useEffect(() => {
      if (!open) onClosed?.();
    }, [open, onClosed]);
    return open
      ? createElement('div', { 'data-testid': 'feed-read-drawer' })
      : null;
  },
}));

vi.mock('@/features/scarces/scarce-writing-read-sheet', () => ({
  WritingReadSheet: () => null,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import {
  PostThreadLayerProvider,
  usePlaceDepth,
  usePostThreadLayer,
} from '@/features/home/post-thread-layer';
import { ThreadFoldLink } from '@/features/home/thread-fold-button';
import {
  getPlaceHistoryGuard,
  nativeHistoryReplaceState,
  noteHistorySeatKind,
  readHistorySeatKind,
  setPlaceHistoryTop,
} from '@/lib/place-history';
import { postKey } from '@/lib/post-display';

function samplePost(id: string): PostRow {
  return {
    accountId: 'alice.near',
    postId: id,
    value: JSON.stringify({ v: 1, text: `Post ${id}` }),
    blockHeight: 20,
    blockTimestamp: 1_700_000_000_000,
    receiptId: `r-${id}`,
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    kind: 'post',
  } as PostRow;
}

function feedFace(post: PostRow): FeedReadFace {
  return {
    post,
    body: post,
    holding: false,
    documentTitle: null,
    book: null,
  };
}

type LayerApi = ReturnType<typeof usePostThreadLayer> & { depth: number };

function LayerProbe({ apiRef }: { apiRef: { current: LayerApi | null } }) {
  const layer = usePostThreadLayer();
  const depth = usePlaceDepth();
  useEffect(() => {
    apiRef.current = { ...layer, depth };
  }, [apiRef, layer, depth]);
  return createElement(
    'div',
    { 'data-testid': 'layer-probe' },
    createElement('span', { 'data-testid': 'place-depth' }, String(depth))
  );
}

/** Mirrors post-card Read then Reply onto the place trail. */
function CardReplyProbe({ post }: { post: PostRow }) {
  const { openFeedRead, openPostThread, feedReadOpen } = usePostThreadLayer();
  const href = personalPostPath(post.accountId, post.postId);
  const [replyError, setReplyError] = useState<string | null>(null);
  return createElement(
    'article',
    { 'data-testid': 'post-card-probe', className: 'post-card' },
    createElement(
      'button',
      {
        type: 'button',
        'data-testid': 'card-read',
        onClick: () => {
          openFeedRead(feedFace(post));
        },
      },
      'Read'
    ),
    createElement(
      'button',
      {
        type: 'button',
        'data-testid': 'card-reply',
        onClick: () => {
          try {
            openPostThread({ href, root: post });
          } catch (error) {
            setReplyError(
              error instanceof Error ? error.message : String(error)
            );
          }
        },
      },
      'Reply'
    ),
    createElement(ThreadFoldLink, {
      href,
      root: post,
      children: createElement(
        'span',
        { 'data-testid': 'card-fold' },
        'Open thread'
      ),
    }),
    createElement(
      'span',
      { 'data-testid': 'card-read-open' },
      feedReadOpen(`${post.accountId}:${post.postId}`) ? 'yes' : 'no'
    ),
    replyError
      ? createElement('span', { 'data-testid': 'card-reply-error' }, replyError)
      : null
  );
}

function currentHref() {
  return `${window.location.pathname}${window.location.search}`;
}

function firePop(state: object | null) {
  window.dispatchEvent(new PopStateEvent('popstate', { state }));
}

function resetPlaceGuard() {
  const guard = getPlaceHistoryGuard();
  if (guard.jumpTimer) {
    clearTimeout(guard.jumpTimer);
    guard.jumpTimer = null;
  }
  guard.depth = 0;
  guard.topHref = null;
  guard.suppressPops = 0;
  guard.issuedDelta = 0;
  guard.consumedDelta = 0;
  guard.wantedDelta = 0;
  guard.afterJump = null;
  guard.writesAfterJump = [];
  guard.onPop = () => {};
  guard.closeTop = () => false;
  setPlaceHistoryTop(null, 0);
}

describe('FBM-6 place Back behaviour', () => {
  let host: HTMLDivElement;
  let root: Root;
  let go: ReturnType<typeof vi.spyOn>;
  let back: ReturnType<typeof vi.spyOn>;
  let lengthStub: PropertyDescriptor | undefined;

  beforeEach(() => {
    nav.pathname = '/discover';
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);

    // Session room for buried go(-2) ceiling.
    lengthStub = Object.getOwnPropertyDescriptor(window.history, 'length');
    Object.defineProperty(window.history, 'length', {
      configurable: true,
      get: () => 8,
    });

    window.history.replaceState({ __NA: true }, '', '/discover?q=night');
    resetPlaceGuard();

    go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    go.mockRestore();
    back.mockRestore();
    if (lengthStub) {
      Object.defineProperty(window.history, 'length', lengthStub);
    } else {
      delete (window.history as { length?: number }).length;
    }
    resetPlaceGuard();
    vi.clearAllMocks();
  });

  async function mountLayer(extra?: ReactNode) {
    const apiRef: { current: LayerApi | null } = { current: null };
    await act(async () => {
      root.render(
        createElement(
          PostThreadLayerProvider,
          null,
          createElement(LayerProbe, { apiRef }),
          extra ?? null
        )
      );
    });
    expect(apiRef.current).toBeTruthy();
    return apiRef as { current: LayerApi };
  }

  function softNavHarbor() {
    // Catalog soft-nav on the place seat — foreign replace, place keys may remain.
    const state =
      window.history.state && typeof window.history.state === 'object'
        ? { ...(window.history.state as object) }
        : { __NA: true };
    window.history.replaceState(state, '', '/discover?q=harbor');
  }

  it('closePlaceEntry buried path jumps after reclaim even when depth is 0', async () => {
    const apiRef = await mountLayer();
    const post = samplePost('essay');

    await act(async () => {
      expect(apiRef.current.openDiscoverArticles('night')).toBe(true);
    });
    await act(async () => {
      expect(apiRef.current.openFeedRead(feedFace(post))).toBe(true);
    });
    expect(apiRef.current.depth).toBe(2);
    expect(getPlaceHistoryGuard().depth).toBe(2);
    expect(host.querySelector('[data-testid="articles-drawer"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="feed-read-drawer"]')).toBeTruthy();

    await act(async () => {
      softNavHarbor();
    });
    expect(getPlaceHistoryGuard().depth).toBe(0);
    expect(readHistorySeatKind()).toBe('place');

    go.mockClear();
    await act(async () => {
      // Product path: closeDiscoverArticles → closePlaceEntry (buried).
      apiRef.current.closeDiscoverArticles('harbor');
    });
    expect(go).toHaveBeenCalledWith(-2);

    await act(async () => {
      firePop({ __NA: true });
    });

    expect(apiRef.current.depth).toBe(1);
    expect(host.querySelector('[data-testid="articles-drawer"]')).toBeNull();
    expect(host.querySelector('[data-testid="feed-read-drawer"]')).toBeTruthy();
    expect(currentHref()).toBe('/discover?q=harbor');
  });

  it('catalog abandon then closePostThread peels the place seat and repairs to harbor', async () => {
    const apiRef = await mountLayer();

    await act(async () => {
      expect(apiRef.current.openDiscoverArticles('night')).toBe(true);
    });
    expect(apiRef.current.depth).toBe(1);
    expect(getPlaceHistoryGuard().depth).toBe(1);
    expect(host.querySelector('[data-testid="articles-drawer"]')).toBeTruthy();

    await act(async () => {
      softNavHarbor();
    });
    expect(getPlaceHistoryGuard().depth).toBe(0);
    expect(readHistorySeatKind()).toBe('place');

    back.mockClear();
    await act(async () => {
      // Top sheet → closePlaceEntry → closePostThread last-sheet peel.
      apiRef.current.closeDiscoverArticles('harbor');
    });
    expect(back).toHaveBeenCalledTimes(1);

    // Landing is the prior discover entry (no place keys). Keep peeled kind
    // as 'place' — a patched replaceState would sync to underlay and skip onPop.
    window.history.replaceState({ __NA: true }, '', '/discover?q=night');
    noteHistorySeatKind('place');
    await act(async () => {
      firePop({ __NA: true });
    });

    expect(currentHref()).toBe('/discover?q=harbor');
    expect(apiRef.current.depth).toBe(0);
    expect(host.querySelector('[data-testid="articles-drawer"]')).toBeNull();
    expect(readHistorySeatKind()).not.toBe('place');
  });

  it('Next-bound instance replaceState syncs kind like prototype', async () => {
    window.history.replaceState(
      {
        __NA: true,
        onsocialPostLayer: true,
        onsocialPostLayerDepth: 1,
      },
      '',
      '/home'
    );
    const { pushPlaceLayer } = await import('@/lib/place-history');
    pushPlaceLayer('/@a.near/posts/1');
    setPlaceHistoryTop(null, 0);
    expect(readHistorySeatKind()).toBe('underlay');
    const replaceSpy = vi.spyOn(window.history, 'replaceState');
    window.history.replaceState({ __NA: true }, '', '/discover');
    expect(replaceSpy).toHaveBeenCalled();
    expect(window.location.pathname).toBe('/discover');
    expect(readHistorySeatKind()).toBe('underlay');
    replaceSpy.mockRestore();
  });

  it('card-driven Read Reply opens a post on the place trail without max-update-depth', async () => {
    nav.pathname = '/home';
    window.history.replaceState({ __NA: true }, '', '/home');
    const post = samplePost('p1');
    const apiRef: { current: LayerApi | null } = { current: null };

    await act(async () => {
      root.render(
        createElement(
          PostThreadLayerProvider,
          null,
          createElement(LayerProbe, { apiRef }),
          createElement(CardReplyProbe, { post })
        )
      );
    });

    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      await act(async () => {
        host
          .querySelector<HTMLButtonElement>('[data-testid="card-read"]')!
          .click();
      });
      expect(apiRef.current?.depth).toBe(1);
      expect(host.querySelector('[data-testid="feed-read-drawer"]')).toBeTruthy();
      expect(apiRef.current?.feedReadOpen(postKey(post))).toBe(true);

      await act(async () => {
        host
          .querySelector<HTMLButtonElement>('[data-testid="card-reply"]')!
          .click();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(host.querySelector('[data-testid="card-reply-error"]')).toBeNull();
      expect(apiRef.current?.depth).toBe(2);
      expect(host.querySelector('[data-testid="feed-read-drawer"]')).toBeTruthy();
      expect(
        host.querySelector('[data-testid="os-page-sheet"], [data-testid="os-app-screen"]')
      ).toBeTruthy();
      expect(
        consoleError.mock.calls.some((args) =>
          args.some(
            (arg) =>
              typeof arg === 'string' &&
              arg.includes('Maximum update depth exceeded')
          )
        )
      ).toBe(false);
    } finally {
      consoleError.mockRestore();
    }
  });

  it('Read → post → post: two product Backs leave the Read seat, drawer, and URL', async () => {
    nav.pathname = '/home';
    window.history.replaceState({ __NA: true }, '', '/home');
    const apiRef = await mountLayer();
    const readPost = samplePost('read');
    const p1 = samplePost('1');
    const p2 = samplePost('2');

    await act(async () => {
      expect(apiRef.current.openFeedRead(feedFace(readPost))).toBe(true);
    });
    expect(apiRef.current.depth).toBe(1);
    expect(host.querySelector('[data-testid="feed-read-drawer"]')).toBeTruthy();

    await act(async () => {
      expect(
        apiRef.current.openPostThread({
          href: personalPostPath(p1.accountId, p1.postId),
          root: p1,
        })
      ).toBe(true);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(apiRef.current.depth).toBe(2);

    await act(async () => {
      expect(
        apiRef.current.openPostThread({
          href: personalPostPath(p2.accountId, p2.postId),
          root: p2,
        })
      ).toBe(true);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(apiRef.current.depth).toBe(3);
    expect(getPlaceHistoryGuard().depth).toBe(3);

    // Product Back: closePostThread → history.back → onPop peels one screen.
    const post1Href = personalPostPath(p1.accountId, p1.postId);
    back.mockClear();
    await act(async () => {
      apiRef.current.closePostThread();
    });
    expect(back).toHaveBeenCalledTimes(1);
    expect(apiRef.current.depth).toBe(3);
    // Browser lands on the post-1 seat (write-depth bypass so reclaim stays quiet).
    nativeHistoryReplaceState(
      {
        __NA: true,
        onsocialPostLayer: true,
        onsocialPostLayerDepth: 2,
      },
      post1Href
    );
    noteHistorySeatKind('place');
    await act(async () => {
      firePop({
        __NA: true,
        onsocialPostLayer: true,
        onsocialPostLayerDepth: 2,
      });
    });
    expect(apiRef.current.depth).toBe(2);
    expect(getPlaceHistoryGuard().depth).toBe(2);
    expect(currentHref()).toBe(post1Href);
    expect(host.querySelector('[data-testid="feed-read-drawer"]')).toBeTruthy();

    back.mockClear();
    await act(async () => {
      apiRef.current.closePostThread();
    });
    expect(back).toHaveBeenCalledTimes(1);
    nativeHistoryReplaceState(
      {
        __NA: true,
        onsocialPostLayer: true,
        onsocialPostLayerDepth: 1,
      },
      '/home'
    );
    noteHistorySeatKind('place');
    await act(async () => {
      firePop({
        __NA: true,
        onsocialPostLayer: true,
        onsocialPostLayerDepth: 1,
      });
    });
    expect(apiRef.current.depth).toBe(1);
    expect(getPlaceHistoryGuard().depth).toBe(1);
    expect(host.querySelector('[data-testid="feed-read-drawer"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="os-page-sheet"]')).toBeNull();
    expect(currentHref()).toBe('/home');
  });
});

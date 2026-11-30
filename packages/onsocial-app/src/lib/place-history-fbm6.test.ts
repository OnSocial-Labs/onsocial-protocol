/**
 * @vitest-environment jsdom
 *
 * FBM-6: product-path Back evidence through PostThreadLayerProvider.
 * Gatekeeper requires real PostCard Read Reply (#185 / publishFeedReadBridge),
 * closePlaceEntry / closePostThread product closes, and Back URLs from the
 * browser pop — not greps, probes, or hand-written landing hrefs.
 */
import {
  act,
  createElement,
  useEffect,
  type ReactNode,
} from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import type { FeedReadFace } from '@/features/home/feed-read-face';
import { personalPostPath } from '@/lib/post-routes';

const nav = vi.hoisted(() => ({ pathname: '/discover' }));

/** Dynamic panels that mount a detailLayout PostCard (the #185 reply path). */
const dynamicPanel = vi.hoisted(() => ({
  render: null as null | ((props: Record<string, unknown>) => ReactNode),
}));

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
    prefetch: _prefetch,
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
    prefetch?: boolean;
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

vi.mock('@/components/profile/account-avatar', () => ({
  AccountAvatar: () => createElement('span', { 'data-testid': 'avatar' }),
}));

vi.mock('next/dynamic', () => ({
  default: () =>
    function DynamicPanel(props: Record<string, unknown>) {
      return dynamicPanel.render?.(props) ?? null;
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

vi.mock('@/features/home/place-layer-dock-claim', () => ({
  PlaceLayerDockClaim: () => null,
  usePublishReadThread: () => undefined,
}));

vi.mock('@/components/app/os-app-screen', () => ({
  OsAppScreen: ({ children }: { children?: ReactNode }) =>
    createElement('div', { 'data-testid': 'os-app-screen' }, children),
}));

vi.mock('@/components/app/os-route-settle', () => ({
  OsRouteSettle: ({ children }: { children?: ReactNode }) => children ?? null,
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
  seedPostAuthorProfiles: () => undefined,
  peekPostAuthorKind: () => undefined,
  usePostAuthorProfiles: () => ({}),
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
    GlassSheet: function GlassSheet({
      children,
    }: {
      children?: ReactNode;
    }) {
      return createElement(
        'div',
        { 'data-testid': 'glass-sheet' },
        children
      );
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

/**
 * Lightweight ArticleReadOverlay stand-in. Keep FeedArticleReadScreen real so
 * Reply → FeedFaceThreadPane → detailLayout stays the product path.
 */
vi.mock('@/components/portfolio/article-read-screen', () => ({
  ArticleReadOverlay: function ArticleReadOverlay({
    open,
    onClosed,
    footer,
    pane,
  }: {
    open: boolean;
    onClosed?: () => void;
    footer?: ReactNode;
    pane?: ReactNode;
  }) {
    useEffect(() => {
      if (!open) onClosed?.();
    }, [open, onClosed]);
    return open
      ? createElement(
          'div',
          { 'data-testid': 'feed-read-drawer' },
          footer,
          pane
        )
      : null;
  },
}));

vi.mock('@/features/home/use-feed-thread-band', () => ({
  useFeedThreadBand: () => ({
    band: 0.55,
    dragging: false,
    gripHandlers: {
      onPointerDown: () => undefined,
      onPointerMove: () => undefined,
      onPointerUp: () => undefined,
      onPointerCancel: () => undefined,
      onKeyDown: () => undefined,
    },
  }),
}));

vi.mock('@/features/scarces/scarce-writing-read-sheet', () => ({
  WritingReadSheet: () => null,
  WritingReadDocument: () => null,
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: null,
    isConnected: false,
    connect: () => undefined,
    disconnect: () => undefined,
  }),
}));

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useAppTransactionFeedback: () => ({
    txResult: null,
    setTxResult: () => undefined,
    clearTxResult: () => undefined,
    trackTransaction: async () => false,
  }),
}));

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({
    getClient: () => ({
      query: {},
    }),
  }),
}));

vi.mock('@/hooks/use-viewer-safe-mode', () => ({
  useViewerSafeMode: () => false,
}));

vi.mock('@/features/scarces/use-post-collection-embed', () => ({
  usePostCollectionEmbed: () => ({
    rootRef: { current: null },
    embed: null,
    playables: [],
    readables: [],
    writingFormat: null,
    sourcePostPath: null,
    writingMetaSettled: true,
    status: 'idle',
    bookPdf: null,
    dropTitle: null,
    retry: () => undefined,
  }),
}));

vi.mock('@/features/scarces/use-post-scarce-embed', () => ({
  usePostScarceEmbed: () => ({
    rootRef: { current: null },
    embed: null,
    status: 'idle',
    retry: () => undefined,
  }),
}));

vi.mock('@/features/scarces/use-post-token-embed', () => ({
  usePostTokenEmbed: () => ({
    rootRef: { current: null },
    embed: null,
    dropTitle: null,
    retry: () => undefined,
  }),
}));

vi.mock('@/features/home/post-amplify-sheet', () => ({
  PostAmplifySheet: () => null,
}));

vi.mock('@/features/scarces/scarce-bid-sheet', () => ({
  ScarceBidSheet: () => null,
}));
vi.mock('@/features/scarces/scarce-buy-sheet', () => ({
  ScarceBuySheet: () => null,
}));
vi.mock('@/features/scarces/scarce-list-sheet', () => ({
  ScarceListSheet: () => null,
}));
vi.mock('@/features/scarces/scarce-sell-sheet', () => ({
  ScarceSellSheet: () => null,
}));
vi.mock('@/features/scarces/scarce-transfer-sheet', () => ({
  ScarceTransferSheet: () => null,
}));

vi.mock('@/features/home/feed-photo-enlarge-screen', () => ({
  FeedPhotoEnlargeScreen: () => null,
}));

vi.mock('@/lib/fetch-personal-post', () => ({
  fetchPersonalPost: async () => null,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

import {
  PostThreadLayerProvider,
  usePlaceDepth,
  usePostThreadLayer,
} from '@/features/home/post-thread-layer';
import { PostCard } from '@/features/home/post-card';
import {
  readFeedReadBridge,
  readOpenFeedReadKey,
} from '@/features/home/feed-read-bridge';
import {
  getPlaceHistoryGuard,
  historyHasPlaceLayer,
  nativeHistoryReplaceState,
  readHistorySeatKind,
  setPlaceHistoryTop,
} from '@/lib/place-history';
import {
  EMPTY_POST_ENGAGEMENT,
  type PostEngagement as Engagement,
} from '@/lib/post-engagement-model';
import { postKey } from '@/lib/post-display';

function samplePost(id: string, value?: string): PostRow {
  return {
    accountId: 'alice.near',
    postId: id,
    value:
      value ??
      JSON.stringify({
        x: { onsocial: { article: { title: `Essay ${id}`, excerpt: 'Body' } } },
      }),
    blockHeight: 20,
    blockTimestamp: 1_700_000_000_000,
    receiptId: `r-${id}`,
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    kind: 'post',
  } as PostRow;
}

function emptyEngagement(): Engagement {
  return { ...EMPTY_POST_ENGAGEMENT, replyCount: 1, viewerFlagsReady: true };
}

type SessionEntry = { url: string; state: object | null };

const historySession: {
  entries: SessionEntry[];
  index: number;
  protoWrapped: boolean;
} = {
  entries: [],
  index: 0,
  protoWrapped: false,
};

/**
 * jsdom 25 does not move the URL or fire popstate on back/go. Shim a session
 * stack so product history.back()/go() behave like a browser: land on the
 * prior pushed entry (URL from the product push, not a test-authored href).
 */
function installHistorySession(startUrl: string) {
  function readUrl() {
    return `${window.location.pathname}${window.location.search}`;
  }

  function snapshotState(): object {
    return window.history.state && typeof window.history.state === 'object'
      ? { ...(window.history.state as object) }
      : { __NA: true };
  }

  function applyEntry(entry: SessionEntry, firePop: boolean) {
    nativeHistoryReplaceState(
      entry.state && typeof entry.state === 'object' ? entry.state : { __NA: true },
      entry.url
    );
    if (firePop) {
      window.dispatchEvent(
        new PopStateEvent('popstate', { state: window.history.state })
      );
    }
  }

  if (!historySession.protoWrapped) {
    historySession.protoWrapped = true;
    const proto = History.prototype;
    const prevPush = proto.pushState;
    const prevReplace = proto.replaceState;
    proto.pushState = function patchedSessionPush(
      data: object,
      title: string,
      url?: string | URL | null
    ) {
      const result = prevPush.call(this, data, title, url);
      historySession.entries.splice(historySession.index + 1);
      historySession.entries.push({ url: readUrl(), state: snapshotState() });
      historySession.index = historySession.entries.length - 1;
      return result;
    };
    proto.replaceState = function patchedSessionReplace(
      data: object,
      title: string,
      url?: string | URL | null
    ) {
      const result = prevReplace.call(this, data, title, url);
      historySession.entries[historySession.index] = {
        url: readUrl(),
        state: snapshotState(),
      };
      return result;
    };
  }

  historySession.entries = [];
  for (let i = 0; i < 5; i += 1) {
    historySession.entries.push({
      url: `/pad/${i}`,
      state: { __NA: true, pad: i },
    });
  }
  historySession.entries.push({ url: startUrl, state: { __NA: true } });
  historySession.index = historySession.entries.length - 1;
  applyEntry(historySession.entries[historySession.index]!, false);

  const go = vi.fn((delta: number) => {
    const next = historySession.index + delta;
    if (next < 0 || next >= historySession.entries.length) return;
    historySession.index = next;
    applyEntry(historySession.entries[historySession.index]!, true);
  });
  const back = vi.fn(() => {
    go(-1);
  });
  window.history.go = go as History['go'];
  window.history.back = back as History['back'];
  Object.defineProperty(window.history, 'length', {
    configurable: true,
    get: () => historySession.entries.length,
  });

  return { go, back };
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

function currentHref() {
  return `${window.location.pathname}${window.location.search}`;
}

function maxUpdateDepthSeen(
  consoleError: ReturnType<typeof vi.spyOn>
): boolean {
  return consoleError.mock.calls.some((args) =>
    args.some(
      (arg) =>
        (typeof arg === 'string' &&
          arg.includes('Maximum update depth exceeded')) ||
        (arg instanceof Error &&
          arg.message.includes('Maximum update depth exceeded'))
    )
  );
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
  let go: ReturnType<typeof vi.fn>;
  let back: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    nav.pathname = '/discover';
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);

    const session = installHistorySession('/discover?q=night');
    go = session.go;
    back = session.back;
    // Place ownership must wrap the session shim (install before first guard).
    resetPlaceGuard();

    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }));
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    resetPlaceGuard();
    dynamicPanel.render = null;
    vi.clearAllMocks();
    vi.unstubAllGlobals();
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
    // Layout effect publishes apiRef.
    await act(async () => {
      await Promise.resolve();
    });
    expect(apiRef.current).toBeTruthy();
    return apiRef as { current: LayerApi };
  }

  function softNavHarbor() {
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

    await act(async () => {
      softNavHarbor();
    });
    expect(getPlaceHistoryGuard().depth).toBe(0);
    expect(readHistorySeatKind()).toBe('place');

    go.mockClear();
    await act(async () => {
      apiRef.current.closeDiscoverArticles('harbor');
    });
    expect(go).toHaveBeenCalledWith(-2);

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
    expect(host.querySelector('[data-testid="articles-drawer"]')).toBeTruthy();

    await act(async () => {
      softNavHarbor();
    });
    expect(getPlaceHistoryGuard().depth).toBe(0);
    expect(readHistorySeatKind()).toBe('place');

    back.mockClear();
    await act(async () => {
      apiRef.current.closeDiscoverArticles('harbor');
    });
    expect(back).toHaveBeenCalled();

    expect(currentHref()).toBe('/discover?q=harbor');
    expect(apiRef.current.depth).toBe(0);
    expect(host.querySelector('[data-testid="articles-drawer"]')).toBeNull();
  });

  it('foreign instance replaceState syncs seat kind and Back still peels place', async () => {
    nav.pathname = '/home';
    const session = installHistorySession('/home');
    go = session.go;
    back = session.back;
    resetPlaceGuard();
    const apiRef = await mountLayer();

    await act(async () => {
      expect(apiRef.current.openFeedRead(feedFace(samplePost('sync')))).toBe(
        true
      );
    });
    expect(readHistorySeatKind()).toBe('place');
    expect(getPlaceHistoryGuard().depth).toBe(1);

    // Next-style replace on the same place seat (keys wiped, URL kept).
    const href = currentHref();
    expect(href).toBe('/home');
    expect(getPlaceHistoryGuard().topHref).toBe('/home');
    window.history.replaceState({ __NA: true }, '', href);
    // Ownership reclaim restamps place keys so Back still peels.
    expect(historyHasPlaceLayer()).toBe(true);
    expect(getPlaceHistoryGuard().depth).toBeGreaterThan(0);
    expect(readHistorySeatKind()).toBe('place');

    back.mockClear();
    await act(async () => {
      apiRef.current.closePostThread();
    });
    expect(back).toHaveBeenCalled();
    expect(apiRef.current.depth).toBe(0);
    expect(host.querySelector('[data-testid="feed-read-drawer"]')).toBeNull();
  });

  it('card-driven Read Reply publishes the bridge, mounts detailLayout, and avoids max-update-depth', async () => {
    nav.pathname = '/home';
    const session = installHistorySession('/home');
    go = session.go;
    back = session.back;
    resetPlaceGuard();

    const post = samplePost('p1');
    dynamicPanel.render = (props) => {
      const initial = props.initial as { root?: PostRow } | null | undefined;
      const rootPost =
        initial?.root ??
        samplePost(String(props.postId ?? 'p1'), post.value);
      return createElement(
        'div',
        { 'data-testid': 'detail-thread-panel' },
        createElement(PostCard, {
          post: rootPost,
          detailLayout: true,
          actionHref: personalPostPath(rootPost.accountId, rootPost.postId),
          engagement: emptyEngagement(),
        })
      );
    };

    const apiRef: { current: LayerApi | null } = { current: null };
    await act(async () => {
      root.render(
        createElement(
          PostThreadLayerProvider,
          null,
          createElement(LayerProbe, { apiRef }),
          createElement(PostCard, {
            post,
            actionHref: personalPostPath(post.accountId, post.postId),
            engagement: emptyEngagement(),
            onToggleReaction: () => undefined,
          })
        )
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      const readMore = host.querySelector<HTMLButtonElement>(
        'button[aria-label="Read more"]'
      );
      expect(readMore).toBeTruthy();
      await act(async () => {
        readMore!.click();
      });

      expect(apiRef.current?.depth).toBe(1);
      expect(host.querySelector('[data-testid="feed-read-drawer"]')).toBeTruthy();
      expect(readOpenFeedReadKey()).toBe(postKey(post));
      expect(readFeedReadBridge()?.key).toBe(postKey(post));
      expect(host.querySelector('.post-card')).toBeTruthy();

      const reply = host.querySelector<HTMLButtonElement>(
        '[data-testid="feed-read-drawer"] button[aria-label="Reply to this post"]'
      );
      expect(reply).toBeTruthy();
      await act(async () => {
        reply!.dispatchEvent(
          new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            button: 0,
          })
        );
      });

      // FeedFaceThreadPane → dynamic panel → detailLayout PostCard (#185 path).
      expect(
        host.querySelector('[data-testid="feed-read-drawer"]')
      ).toBeTruthy();
      expect(host.querySelector('.feed-face-thread-pane')).toBeTruthy();
      expect(
        host.querySelector('[data-testid="detail-thread-panel"]')
      ).toBeTruthy();
      expect(host.querySelector('.post-card--detail')).toBeTruthy();
      expect(readFeedReadBridge()?.key).toBe(postKey(post));
      expect(maxUpdateDepthSeen(consoleError)).toBe(false);
    } finally {
      consoleError.mockRestore();
    }
  });

  it('Read → post → post: two product Backs leave the Read seat, drawer, and URL', async () => {
    nav.pathname = '/home';
    const session = installHistorySession('/home');
    go = session.go;
    back = session.back;
    resetPlaceGuard();
    const apiRef = await mountLayer();
    const readPost = samplePost('read');
    const p1 = samplePost('1');
    const p2 = samplePost('2');
    const post1Href = personalPostPath(p1.accountId, p1.postId);
    const post2Href = personalPostPath(p2.accountId, p2.postId);

    await act(async () => {
      expect(apiRef.current.openFeedRead(feedFace(readPost))).toBe(true);
    });
    expect(apiRef.current.depth).toBe(1);
    expect(currentHref()).toBe('/home');

    await act(async () => {
      expect(
        apiRef.current.openPostThread({
          href: post1Href,
          root: p1,
        })
      ).toBe(true);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(apiRef.current.depth).toBe(2);
    expect(currentHref()).toBe(post1Href);

    await act(async () => {
      expect(
        apiRef.current.openPostThread({
          href: post2Href,
          root: p2,
        })
      ).toBe(true);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(apiRef.current.depth).toBe(3);
    expect(currentHref()).toBe(post2Href);
    expect(getPlaceHistoryGuard().depth).toBe(3);

    // Product Back ×2 — real history.back() lands the prior place URL.
    back.mockClear();
    await act(async () => {
      apiRef.current.closePostThread();
    });
    expect(back).toHaveBeenCalled();
    expect(apiRef.current.depth).toBe(2);
    expect(getPlaceHistoryGuard().depth).toBe(2);
    expect(currentHref()).toBe(post1Href);
    expect(host.querySelector('[data-testid="feed-read-drawer"]')).toBeTruthy();

    back.mockClear();
    await act(async () => {
      apiRef.current.closePostThread();
    });
    expect(back).toHaveBeenCalled();
    expect(apiRef.current.depth).toBe(1);
    expect(getPlaceHistoryGuard().depth).toBe(1);
    expect(currentHref()).toBe('/home');
    expect(host.querySelector('[data-testid="feed-read-drawer"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="os-page-sheet"]')).toBeNull();
  });
});

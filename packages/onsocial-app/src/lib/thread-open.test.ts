import { describe, expect, it, vi } from 'vitest';
import { registerAppLenis } from './app-lenis-registry';
import {
  armThreadReconcile,
  backgroundRefreshReplySeat,
  threadTailReplySkeletonRows,
  compensateOpenedPostAboveShift,
  openedPostInUnderHeaderBand,
  planThreadLoad,
  REPLY_REVEAL_MARGIN_PX,
  scrollOpenedPostAboveWriteDock,
  scrollOpenedPostUnderHeader,
  THREAD_LAND_SPACER_LABEL_MIN_PX,
  threadContentInset,
  threadCoverReady,
} from './thread-open';

describe('THREAD_LAND_SPACER_LABEL_MIN_PX', () => {
  it('labels only tall focus-land pads', () => {
    expect(THREAD_LAND_SPACER_LABEL_MIN_PX).toBe(160);
  });
});

describe('REPLY_REVEAL_MARGIN_PX', () => {
  it('is the shared dock gap for compose land and keyboard reveal', () => {
    expect(REPLY_REVEAL_MARGIN_PX).toBe(12);
  });
});

describe('openedPostInUnderHeaderBand', () => {
  it('is true when the post top already sits on the under-header seat', () => {
    const scroller = {
      scrollTop: 120,
      getBoundingClientRect: () => ({ top: 80 }),
    };
    const post = {
      closest: () => scroller,
      getBoundingClientRect: () => ({ top: 80 }),
    };
    expect(openedPostInUnderHeaderBand(post as unknown as HTMLElement)).toBe(
      true
    );
  });

  it('is false when the post is below the under-header seat', () => {
    const scroller = {
      scrollTop: 0,
      getBoundingClientRect: () => ({ top: 80 }),
    };
    const post = {
      closest: () => scroller,
      getBoundingClientRect: () => ({ top: 640 }),
    };
    expect(openedPostInUnderHeaderBand(post as unknown as HTMLElement)).toBe(
      false
    );
  });
});

describe('scrollOpenedPostAboveWriteDock', () => {
  it('returns false when the write dock is not mounted', () => {
    const post = {
      getBoundingClientRect: () => ({ bottom: 800 }),
      closest: () => null,
    };
    expect(
      scrollOpenedPostAboveWriteDock(post as unknown as HTMLElement)
    ).toBe(false);
  });
});

describe('scheduleOpenedPostAboveWriteDock', () => {
  it('is exported for keyboard reply + compose share', async () => {
    const { scheduleOpenedPostAboveWriteDock } = await import('./thread-open');
    expect(typeof scheduleOpenedPostAboveWriteDock).toBe('function');
  });
});

describe('threadCoverReady', () => {
  it('holds the cover until the first reply page resolves with the root', () => {
    expect(
      threadCoverReady({
        loadState: 'ready',
        hasRoot: true,
        repliesResolved: false,
      })
    ).toBe(false);
    expect(
      threadCoverReady({
        loadState: 'ready',
        hasRoot: true,
        repliesResolved: true,
      })
    ).toBe(true);
  });

  it('lifts immediately for a feed-row seed while directs are still in flight', () => {
    expect(
      threadCoverReady({
        loadState: 'ready',
        hasRoot: true,
        repliesResolved: false,
        rootFromFeed: true,
      })
    ).toBe(true);
  });

  it('keeps the cover when a cold load has no root', () => {
    expect(
      threadCoverReady({
        loadState: 'loading',
        hasRoot: false,
        repliesResolved: false,
      })
    ).toBe(false);
  });

  it('lifts the cover for a finished miss or error', () => {
    expect(threadCoverReady({ loadState: 'missing', hasRoot: false })).toBe(
      true
    );
    expect(threadCoverReady({ loadState: 'error', hasRoot: false })).toBe(true);
  });
});

describe('backgroundRefreshReplySeat', () => {
  it('settles a missed reply page and whispers', () => {
    expect(
      backgroundRefreshReplySeat({
        replyPageFailed: true,
        rootThrew: false,
      })
    ).toEqual({
      repliesResolved: true,
      shareTailReady: true,
      whisper: true,
    });
  });

  it('settles a thrown root read and whispers', () => {
    expect(
      backgroundRefreshReplySeat({
        replyPageFailed: false,
        rootThrew: true,
      }).whisper
    ).toBe(true);
  });

  it('settles an empty indexed read without a false error', () => {
    expect(
      backgroundRefreshReplySeat({
        replyPageFailed: false,
        rootThrew: false,
      })
    ).toEqual({
      repliesResolved: true,
      shareTailReady: true,
      whisper: false,
    });
  });
});

describe('threadTailReplySkeletonRows', () => {
  it('keeps the More from seat when the post has no replies or the count is missing', () => {
    expect(threadTailReplySkeletonRows(false, 0)).toBe(0);
    expect(threadTailReplySkeletonRows(false, '0')).toBe(0);
    expect(threadTailReplySkeletonRows(false, undefined)).toBe(0);
    expect(threadTailReplySkeletonRows(false, null)).toBe(0);
    expect(threadTailReplySkeletonRows(true, 0)).toBe(0);
  });

  it('reserves one row for one reply and two rows once the count is higher', () => {
    expect(threadTailReplySkeletonRows(false, 1)).toBe(1);
    expect(threadTailReplySkeletonRows(false, '1')).toBe(1);
    expect(threadTailReplySkeletonRows(false, 2)).toBe(2);
    expect(threadTailReplySkeletonRows(false, 3)).toBe(2);
    expect(threadTailReplySkeletonRows(false, '3')).toBe(2);
    expect(threadTailReplySkeletonRows(true, 3)).toBe(0);
  });
});

describe('armThreadReconcile', () => {
  it('replaces timers that have not fired', () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    const timers: number[] = [];
    const run = vi.fn();
    armThreadReconcile(timers, [2_000, 5_000], run);
    armThreadReconcile(timers, [2_000, 5_000], run);
    expect(timers).toHaveLength(2);
    vi.advanceTimersByTime(5_000);
    expect(run).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});

describe('planThreadLoad', () => {
  it('keeps a seeded thread in the background, including a second setup', () => {
    const key = 'alice.near/post/1';
    const first = planThreadLoad(key, key);
    expect(first.background).toBe(true);
    const again = planThreadLoad(first.paintedKey, key);
    expect(again.background).toBe(true);
  });

  it('marks a cold thread as not yet painted, then keeps it painted', () => {
    const key = 'alice.near/post/2';
    const first = planThreadLoad(null, key);
    expect(first.background).toBe(false);
    const again = planThreadLoad(first.paintedKey, key);
    expect(again.background).toBe(true);
  });

  it('starts a new post in front when that post is not painted yet', () => {
    const first = planThreadLoad('alice.near/post/1', 'alice.near/post/2');
    expect(first).toEqual({
      background: false,
      paintedKey: 'alice.near/post/2',
    });
  });
});

describe('scrollOpenedPostUnderHeader', () => {
  it('scrolls so the post top sits under the header', () => {
    const scroller = {
      scrollTop: 0,
      getBoundingClientRect: () => ({ top: 80 }),
    };
    const post = {
      closest: () => scroller,
      getBoundingClientRect: () => ({ top: 640 }),
    };
    expect(scrollOpenedPostUnderHeader(post as unknown as HTMLElement)).toBe(
      true
    );
    expect(scroller.scrollTop).toBe(560);
  });

  it('does nothing when the post is outside a thread scroller', () => {
    const post = {
      closest: () => null,
      getBoundingClientRect: () => ({ top: 0 }),
    };
    expect(scrollOpenedPostUnderHeader(post as unknown as HTMLElement)).toBe(
      false
    );
  });

  it('adopts Lenis with stop/start before sticking the post', () => {
    const calls: number[] = [];
    const scroller = {
      scrollTop: 0,
      getBoundingClientRect: () => ({ top: 80 }),
    };
    const lenis = {
      limit: Number.POSITIVE_INFINITY,
      scroll: 0,
      stop: vi.fn(),
      start: vi.fn(),
      resize() {
        this.scroll = scroller.scrollTop;
      },
      scrollTo(target: number) {
        calls.push(target);
        this.scroll = target;
      },
    };
    registerAppLenis(scroller as unknown as HTMLElement, lenis);
    const post = {
      closest: () => scroller,
      getBoundingClientRect: () => ({ top: 640 }),
    };
    expect(scrollOpenedPostUnderHeader(post as unknown as HTMLElement)).toBe(
      true
    );
    expect(lenis.stop).toHaveBeenCalledOnce();
    expect(calls).toEqual([560]);
    expect(lenis.start).toHaveBeenCalledOnce();
    expect(scroller.scrollTop).toBe(560);
  });

  it('leaves the scroll alone when the post top is already under the header', () => {
    const scroller = {
      scrollTop: 120,
      getBoundingClientRect: () => ({ top: 80 }),
    };
    const post = {
      closest: () => scroller,
      getBoundingClientRect: () => ({ top: 80 }),
    };
    expect(scrollOpenedPostUnderHeader(post as unknown as HTMLElement)).toBe(
      true
    );
    expect(scroller.scrollTop).toBe(120);
  });

  it('pins post top, ignoring avatar offset below the card', () => {
    const scroller = {
      scrollTop: 0,
      getBoundingClientRect: () => ({ top: 80 }),
    };
    const page = {
      getBoundingClientRect: () => ({ top: 80 }),
    };
    const face = {
      getBoundingClientRect: () => ({ top: 200 }),
    };
    const post = {
      closest: (selector: string) => {
        if (selector === '.os-app-screen-body') return scroller;
        if (selector === '.os-app-chrome-page') return page;
        return null;
      },
      querySelector: () => face,
      getBoundingClientRect: () => ({ top: 160 }),
    };
    const previous = globalThis.getComputedStyle;
    globalThis.getComputedStyle = (() =>
      ({ paddingTop: '0px' }) as CSSStyleDeclaration) as typeof getComputedStyle;
    try {
      expect(scrollOpenedPostUnderHeader(post as unknown as HTMLElement)).toBe(
        true
      );
      // post 160 − (scroller 80 + page inset 0) = 80
      expect(scroller.scrollTop).toBe(80);
    } finally {
      globalThis.getComputedStyle = previous;
    }
  });
});

describe('compensateOpenedPostAboveShift', () => {
  it('bumps scroll by above-growth so a long ancestor does not shove the post', () => {
    let scrollTop = 200;
    const scroller = {
      get scrollTop() {
        return scrollTop;
      },
      set scrollTop(value: number) {
        scrollTop = value;
      },
      getBoundingClientRect: () => ({ top: 80 }),
    };
    const post = {
      closest: () => scroller,
      getBoundingClientRect: () => ({ top: 120 }),
    };
    compensateOpenedPostAboveShift(
      post as unknown as HTMLElement,
      scroller as unknown as HTMLElement,
      200
    );
    expect(scrollTop).toBe(240);
  });
});

describe('threadContentInset', () => {
  it('uses live page geometry so root and reply share one seat', () => {
    const scroller = {
      scrollTop: 40,
      getBoundingClientRect: () => ({ top: 100 }),
    };
    const page = {
      getBoundingClientRect: () => ({ top: 180 }),
    };
    const post = {
      closest: (selector: string) =>
        selector === '.os-app-chrome-page' ? page : scroller,
    };
    const previous = globalThis.getComputedStyle;
    globalThis.getComputedStyle = (() =>
      ({
        paddingTop: '8px',
      }) as CSSStyleDeclaration) as typeof getComputedStyle;
    try {
      expect(
        threadContentInset(
          scroller as unknown as HTMLElement,
          post as unknown as HTMLElement
        )
      ).toBe(180 - 100 + 40 + 8);
    } finally {
      globalThis.getComputedStyle = previous;
    }
  });
});

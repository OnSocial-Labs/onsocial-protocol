import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  captureVisibleFeedAnchor,
  DM_ANCHOR_QUERY,
  feedListMutationNeedsScrollAnchor,
  NOTIFICATION_ANCHOR_QUERY,
  STANDING_ANCHOR_QUERY,
  restoreFeedAnchor,
  THREAD_ANCHOR_QUERY,
} from './home-feed-scroll-anchor';
import * as smoothScroll from '@/lib/app-lenis-registry';

type FakeBlock = {
  top: number;
  height: number;
  key: string;
};

function fakeBlock({ top, height, key }: FakeBlock) {
  return {
    getBoundingClientRect: () => ({ top, bottom: top + height }),
    dataset: { feedKey: key },
  };
}

function fakeRoot(rootTop: number, blocks: ReturnType<typeof fakeBlock>[]) {
  const root = {
    scrollTop: 0,
    dataset: {} as { overflowAnchor?: string },
    getBoundingClientRect: () => ({ top: rootTop }),
    querySelectorAll: (selector: string) =>
      selector === '.home-feed-block[data-feed-key]' ? blocks : [],
    querySelector: vi.fn((selector: string) => {
      const match = /\[data-feed-key="([^"]+)"\]/.exec(selector);
      return blocks.find((b) => b.dataset.feedKey === match?.[1]) ?? null;
    }),
  };
  return root as unknown as HTMLElement & {
    scrollTop: number;
    querySelector: ReturnType<typeof vi.fn>;
  };
}

beforeEach(() => {
  // Node has no CSS global; keys in these tests need no escaping.
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  // Home's scroller sets overflow-anchor: none. Other windowed roots stay auto.
  vi.stubGlobal(
    'getComputedStyle',
    (el: { dataset?: { overflowAnchor?: string } }) => ({
      overflowAnchor: el?.dataset?.overflowAnchor ?? 'none',
    })
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('feedListMutationNeedsScrollAnchor', () => {
  it('is true for reorder, head drop, remove, or update', () => {
    expect(feedListMutationNeedsScrollAnchor({ reordered: true })).toBe(true);
    expect(feedListMutationNeedsScrollAnchor({ droppedHead: true })).toBe(true);
    expect(feedListMutationNeedsScrollAnchor({ removedKeys: ['a/1'] })).toBe(
      true
    );
    expect(feedListMutationNeedsScrollAnchor({ updatedKeys: ['a/1'] })).toBe(
      true
    );
  });

  it('is false for a no-op mutation', () => {
    expect(feedListMutationNeedsScrollAnchor({})).toBe(false);
    expect(
      feedListMutationNeedsScrollAnchor({
        removedKeys: [],
        updatedKeys: [],
        reordered: false,
        droppedHead: false,
      })
    ).toBe(false);
  });
});

describe('captureVisibleFeedAnchor', () => {
  it('returns null without a root or when every block is above the fold', () => {
    expect(captureVisibleFeedAnchor(null)).toBeNull();
    const root = fakeRoot(100, [
      fakeBlock({ top: 0, height: 40, key: 'a/1' }),
      fakeBlock({ top: 40, height: 50, key: 'a/2' }),
    ]);
    expect(captureVisibleFeedAnchor(root)).toBeNull();
  });

  it('anchors the first block still visible under the chrome', () => {
    const root = fakeRoot(100, [
      fakeBlock({ top: -300, height: 200, key: 'a/1' }), // fully above
      fakeBlock({ top: -40, height: 200, key: 'a/2' }), // partially visible
      fakeBlock({ top: 160, height: 200, key: 'a/3' }),
    ]);
    expect(captureVisibleFeedAnchor(root)).toEqual({
      key: 'a/2',
      top: -140,
      scrollTop: 0,
    });
  });

  it('skips blocks whose bottom edge sits exactly at the root top', () => {
    const root = fakeRoot(100, [
      fakeBlock({ top: -60, height: 159, key: 'a/1' }), // bottom = 99 < 101
      fakeBlock({ top: 99, height: 10, key: 'a/2' }),
    ]);
    expect(captureVisibleFeedAnchor(root)?.key).toBe('a/2');
  });

  it('finds the reading row without measuring every mounted block', () => {
    let reads = 0;
    const blocks = Array.from({ length: 24 }, (_, i) => {
      const block = fakeBlock({
        top: 100 + (i - 12) * 80,
        height: 80,
        key: `a/${i}`,
      });
      const read = block.getBoundingClientRect;
      block.getBoundingClientRect = () => {
        reads += 1;
        return read();
      };
      return block;
    });
    const root = fakeRoot(100, blocks);
    // Rows 0–11 sit above the fold; row 12 is the first still visible.
    expect(captureVisibleFeedAnchor(root)?.key).toBe('a/12');
    expect(reads).toBeLessThan(12);
  });

  it('still finds the reading row when mounted blocks are out of order', () => {
    const root = fakeRoot(100, [
      fakeBlock({ top: 160, height: 80, key: 'a/3' }),
      fakeBlock({ top: -300, height: 200, key: 'a/1' }),
      fakeBlock({ top: -40, height: 200, key: 'a/2' }),
    ]);
    expect(captureVisibleFeedAnchor(root)?.key).toBe('a/3');
  });
});

describe('restoreFeedAnchor', () => {
  it('scrolls by the distance the anchored row moved', () => {
    const root = fakeRoot(100, [
      fakeBlock({ top: 300, height: 200, key: 'a/2' }),
    ]);
    // Captured at viewport offset -140; now at 200 → row moved down 340.
    restoreFeedAnchor(root, { key: 'a/2', top: -140 });
    expect(root.scrollTop).toBe(340);
  });

  it('ignores sub-pixel drift and missing rows', () => {
    const steady = fakeRoot(100, [
      fakeBlock({ top: -39.5, height: 200, key: 'a/2' }),
    ]);
    expect(restoreFeedAnchor(steady, { key: 'a/2', top: -140 })).toBe(true);
    expect(steady.scrollTop).toBe(0);

    const gone = fakeRoot(100, [fakeBlock({ top: 0, height: 10, key: 'a/9' })]);
    expect(restoreFeedAnchor(gone, { key: 'a/2', top: -140 })).toBe(false);
    expect(gone.scrollTop).toBe(0);
  });

  it('looks the row up by its feed key', () => {
    const root = fakeRoot(100, [
      fakeBlock({ top: 60, height: 200, key: 'a/2' }),
    ]);
    restoreFeedAnchor(root, { key: 'a/2', top: -140 });
    expect(root.querySelector).toHaveBeenCalledWith(
      '.home-feed-block[data-feed-key="a/2"]'
    );
  });

  it('leaves the smooth-scroll layer untouched when it is off', () => {
    const root = fakeRoot(100, [
      fakeBlock({ top: 300, height: 200, key: 'a/2' }),
    ]);
    const scrollTo = vi.fn();
    restoreFeedAnchor(root, { key: 'a/2', top: -140 });
    expect(root.scrollTop).toBe(340);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('does not shift again when the browser already anchored the growth', () => {
    // Non-home windowed root (notifications, messages, market, drops, …).
    // overflow-anchor stays auto, so a row above the viewport growing by 80
    // moves scrollTop by 80 and leaves the anchored row where it was.
    // Restore must not apply that scroll as a second shift.
    const root = fakeRoot(100, [
      fakeBlock({ top: 100 + 40, height: 200, key: 'n-2' }),
    ]);
    root.dataset.overflowAnchor = 'auto';
    root.scrollTop = 480;
    const scrollTo = vi.fn();
    root.scrollTo = scrollTo as HTMLElement['scrollTo'];
    restoreFeedAnchor(root, { key: 'n-2', top: 40, scrollTop: 400 });
    expect(root.scrollTop).toBe(480);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('does not rewind an intervening scroll', () => {
    // Home scroller (overflow-anchor: none). Captured at the bottom
    // (scrollTop 3904, row 40px under the root). The reader then scrolls
    // up to 2080, which moves that row down by 1824. Restore must leave
    // the new scroll alone. Lenis still holds the bottom.
    const root = fakeRoot(100, [
      fakeBlock({ top: 100 + 40 + 1824, height: 93, key: 'a/2' }),
    ]);
    root.scrollTop = 2080;
    const scrollTo = vi.fn((options: { top?: number } | number) => {
      const top = typeof options === 'number' ? options : options.top;
      if (typeof top === 'number') root.scrollTop = top;
    });
    root.scrollTo = scrollTo as HTMLElement['scrollTo'];
    smoothScroll.registerAppLenis(root, {
      limit: 3904,
      scroll: 3904,
      animatedScroll: 3904,
      targetScroll: 3904,
      resize: vi.fn(),
      scrollTo,
    });
    restoreFeedAnchor(root, { key: 'a/2', top: 40, scrollTop: 3904 });
    expect(root.scrollTop).toBe(2080);
    expect(scrollTo).not.toHaveBeenCalled();
    smoothScroll.unregisterAppLenis(root);
  });

  it('still lands a layout shift when scroll has not moved', () => {
    // Home re-rank, profile trim, guild trim, and window restore all capture
    // scrollTop and restore before paint. A row that moved under a still
    // reader must be put back.
    const root = fakeRoot(100, [
      fakeBlock({ top: 100 + 60, height: 200, key: 'a/2' }),
    ]);
    root.scrollTop = 3904;
    restoreFeedAnchor(root, { key: 'a/2', top: 40, scrollTop: 3904 });
    expect(root.scrollTop).toBe(3924);
  });

  it('back-nav anchor without scrollTop still lands the row', () => {
    // Session restore builds { key, top } only. The scroller is not yet on
    // the saved line, so the whole row move is the landing.
    const root = fakeRoot(100, [
      fakeBlock({ top: 300, height: 200, key: 'a/2' }),
    ]);
    restoreFeedAnchor(root, { key: 'a/2', top: -140 });
    expect(root.scrollTop).toBe(340);
  });

  it('does not sync the smooth-scroll layer for sub-pixel drift', () => {
    const steady = fakeRoot(100, [
      fakeBlock({ top: -39.5, height: 200, key: 'a/2' }),
    ]);
    const scrollTo = vi.fn();
    smoothScroll.registerAppLenis(steady, {
      limit: 5000,
      scroll: 0,
      resize: vi.fn(),
      scrollTo,
    });
    restoreFeedAnchor(steady, { key: 'a/2', top: -140 });
    expect(steady.scrollTop).toBe(0);
    expect(scrollTo).not.toHaveBeenCalled();
    smoothScroll.unregisterAppLenis(steady);
  });
});

type FakeThreadRow = {
  top: number;
  height: number;
  key?: string;
};

function fakeThreadRow({ top, height, key }: FakeThreadRow) {
  return {
    getBoundingClientRect: () => ({ top, bottom: top + height }),
    dataset: key === undefined ? {} : { threadFocusKey: key },
  };
}

function fakeThreadRoot(
  rootTop: number,
  rows: ReturnType<typeof fakeThreadRow>[]
) {
  const root = {
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: rootTop }),
    querySelectorAll: (selector: string) =>
      selector === '[data-thread-focus-key]' ? rows : [],
    querySelector: vi.fn((selector: string) => {
      const match = /\[data-thread-focus-key="([^"]+)"\]/.exec(selector);
      return rows.find((r) => r.dataset.threadFocusKey === match?.[1]) ?? null;
    }),
  };
  return root as unknown as HTMLElement & {
    scrollTop: number;
    querySelector: ReturnType<typeof vi.fn>;
  };
}

describe('custom anchor queries (thread rows)', () => {
  it('captures the first visible thread row by its focus key', () => {
    const root = fakeThreadRoot(100, [
      fakeThreadRow({ top: -300, height: 200, key: 'a.near:p1' }), // above
      fakeThreadRow({ top: -40, height: 200, key: 'a.near:p2' }),
    ]);
    expect(captureVisibleFeedAnchor(root, THREAD_ANCHOR_QUERY)).toEqual({
      key: 'a.near:p2',
      top: -140,
      scrollTop: 0,
    });
  });

  it('skips rows without a key instead of anchoring on them', () => {
    const root = fakeThreadRoot(100, [
      fakeThreadRow({ top: -40, height: 200 }), // visible but keyless
      fakeThreadRow({ top: 160, height: 200, key: 'a.near:p3' }),
    ]);
    expect(captureVisibleFeedAnchor(root, THREAD_ANCHOR_QUERY)?.key).toBe(
      'a.near:p3'
    );
  });

  it('restores via the focus-key lookup selector', () => {
    const root = fakeThreadRoot(100, [
      fakeThreadRow({ top: 300, height: 200, key: 'a.near:p2' }),
    ]);
    restoreFeedAnchor(
      root,
      { key: 'a.near:p2', top: -140 },
      THREAD_ANCHOR_QUERY
    );
    expect(root.querySelector).toHaveBeenCalledWith(
      '[data-thread-focus-key="a.near:p2"]'
    );
    expect(root.scrollTop).toBe(340);
  });
});

type FakeNotificationRow = {
  top: number;
  height: number;
  key?: string;
};

function fakeNotificationRow({ top, height, key }: FakeNotificationRow) {
  return {
    getBoundingClientRect: () => ({ top, bottom: top + height }),
    dataset: key === undefined ? {} : { notificationKey: key },
  };
}

function fakeNotificationRoot(
  rootTop: number,
  rows: ReturnType<typeof fakeNotificationRow>[]
) {
  const root = {
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: rootTop }),
    querySelectorAll: (selector: string) =>
      selector === '[data-notification-key]' ? rows : [],
    querySelector: vi.fn((selector: string) => {
      const match = /\[data-notification-key="([^"]+)"\]/.exec(selector);
      return rows.find((r) => r.dataset.notificationKey === match?.[1]) ?? null;
    }),
  };
  return root as unknown as HTMLElement & {
    scrollTop: number;
    querySelector: ReturnType<typeof vi.fn>;
  };
}

describe('custom anchor queries (notification rows)', () => {
  it('captures the first visible row by its notification key', () => {
    const root = fakeNotificationRoot(100, [
      fakeNotificationRow({ top: -300, height: 80, key: 'day:2026-08-25' }), // above
      fakeNotificationRow({ top: 40, height: 80, key: 'n-2' }), // bottom 120
    ]);
    expect(captureVisibleFeedAnchor(root, NOTIFICATION_ANCHOR_QUERY)).toEqual({
      key: 'n-2',
      top: -60,
      scrollTop: 0,
    });
  });

  it('skips rows without a key instead of anchoring on them', () => {
    const root = fakeNotificationRoot(100, [
      fakeNotificationRow({ top: -40, height: 80 }), // visible but keyless
      fakeNotificationRow({ top: 160, height: 80, key: 'n-3' }),
    ]);
    expect(captureVisibleFeedAnchor(root, NOTIFICATION_ANCHOR_QUERY)?.key).toBe(
      'n-3'
    );
  });

  it('restores via the notification-key lookup selector', () => {
    const root = fakeNotificationRoot(100, [
      fakeNotificationRow({ top: 300, height: 80, key: 'n-2' }),
    ]);
    restoreFeedAnchor(
      root,
      { key: 'n-2', top: -140 },
      NOTIFICATION_ANCHOR_QUERY
    );
    expect(root.querySelector).toHaveBeenCalledWith(
      '[data-notification-key="n-2"]'
    );
    expect(root.scrollTop).toBe(340);
  });
});

type FakeDmRow = {
  top: number;
  height: number;
  key?: string;
};

function fakeDmRow({ top, height, key }: FakeDmRow) {
  return {
    getBoundingClientRect: () => ({ top, bottom: top + height }),
    dataset: key === undefined ? {} : { dmRowKey: key },
  };
}

function fakeDmRoot(rootTop: number, rows: ReturnType<typeof fakeDmRow>[]) {
  const root = {
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: rootTop }),
    querySelectorAll: (selector: string) =>
      selector === '[data-dm-row-key]' ? rows : [],
    querySelector: vi.fn((selector: string) => {
      const match = /\[data-dm-row-key="([^"]+)"\]/.exec(selector);
      return rows.find((r) => r.dataset.dmRowKey === match?.[1]) ?? null;
    }),
  };
  return root as unknown as HTMLElement & {
    scrollTop: number;
    querySelector: ReturnType<typeof vi.fn>;
  };
}

describe('custom anchor queries (DM thread rows)', () => {
  it('captures the first visible bubble by its row key', () => {
    const root = fakeDmRoot(100, [
      fakeDmRow({ top: -300, height: 64, key: 'msg-1' }), // above
      fakeDmRow({ top: 40, height: 64, key: 'msg-2' }), // bottom 104
    ]);
    expect(captureVisibleFeedAnchor(root, DM_ANCHOR_QUERY)).toEqual({
      key: 'msg-2',
      top: -60,
      scrollTop: 0,
    });
  });

  it('captures day rules alongside bubbles', () => {
    const root = fakeDmRoot(100, [
      fakeDmRow({ top: -40, height: 30 }), // visible but keyless
      fakeDmRow({ top: 120, height: 30, key: 'day:2026-08-25' }),
    ]);
    expect(captureVisibleFeedAnchor(root, DM_ANCHOR_QUERY)?.key).toBe(
      'day:2026-08-25'
    );
  });

  it('restores via the dm-row-key lookup selector', () => {
    const root = fakeDmRoot(100, [
      fakeDmRow({ top: 300, height: 64, key: 'msg-2' }),
    ]);
    restoreFeedAnchor(root, { key: 'msg-2', top: -140 }, DM_ANCHOR_QUERY);
    expect(root.querySelector).toHaveBeenCalledWith(
      '[data-dm-row-key="msg-2"]'
    );
    expect(root.scrollTop).toBe(340);
  });
});

type FakeStandingRow = {
  top: number;
  height: number;
  key?: string;
};

function fakeStandingRow({ top, height, key }: FakeStandingRow) {
  return {
    getBoundingClientRect: () => ({ top, bottom: top + height }),
    dataset: key === undefined ? {} : { standingKey: key },
  };
}

function fakeStandingRoot(
  rootTop: number,
  rows: ReturnType<typeof fakeStandingRow>[]
) {
  const root = {
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: rootTop }),
    querySelectorAll: (selector: string) =>
      selector === '[data-standing-key]' ? rows : [],
    querySelector: vi.fn((selector: string) => {
      const match = /\[data-standing-key="([^"]+)"\]/.exec(selector);
      return rows.find((r) => r.dataset.standingKey === match?.[1]) ?? null;
    }),
  };
  return root as unknown as HTMLElement & {
    scrollTop: number;
    querySelector: ReturnType<typeof vi.fn>;
  };
}

describe('custom anchor queries (standing rows)', () => {
  it('captures the first visible standing row by its account key', () => {
    const root = fakeStandingRoot(100, [
      fakeStandingRow({ top: -300, height: 76, key: 'a.testnet' }), // above
      fakeStandingRow({ top: 40, height: 76, key: 'b.testnet' }), // bottom 116
    ]);
    expect(captureVisibleFeedAnchor(root, STANDING_ANCHOR_QUERY)).toEqual({
      key: 'b.testnet',
      top: -60,
      scrollTop: 0,
    });
  });

  it('skips rows without a key instead of anchoring on them', () => {
    const root = fakeStandingRoot(100, [
      fakeStandingRow({ top: -40, height: 76 }), // visible but keyless
      fakeStandingRow({ top: 160, height: 76, key: 'c.testnet' }),
    ]);
    expect(captureVisibleFeedAnchor(root, STANDING_ANCHOR_QUERY)?.key).toBe(
      'c.testnet'
    );
  });

  it('restores via the standing-key lookup selector', () => {
    const root = fakeStandingRoot(100, [
      fakeStandingRow({ top: 300, height: 76, key: 'b.testnet' }),
    ]);
    restoreFeedAnchor(
      root,
      { key: 'b.testnet', top: -140 },
      STANDING_ANCHOR_QUERY
    );
    expect(root.querySelector).toHaveBeenCalledWith(
      '[data-standing-key="b.testnet"]'
    );
    expect(root.scrollTop).toBe(340);
  });
});

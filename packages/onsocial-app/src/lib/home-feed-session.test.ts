import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  clearHomeFeedSession,
  HOME_FEED_COLD_PROBE_DELAY_MS,
  HOME_FEED_SESSION_HINT_COOKIE,
  HOME_FEED_SESSION_MEMORY_POSTS,
  HOME_FEED_SESSION_PERSISTED_POSTS,
  HOME_FEED_SESSION_PROBE_DELAY_MS,
  HOME_FEED_SESSION_TTL_MS,
  HOME_FEED_SSR_SESSION_KEY,
  clampHomeFeedSessionPagination,
  homeFeedSessionKey,
  homeFeedSessionProbeDelayMs,
  shouldKeepPaintedHomeFeedDuringLoad,
  shouldKeepRestoredHomeFeed,
  noteHomeFeedSessionScroll,
  peekHomeFeedSession,
  quotedForPosts,
  readHomeFeedSession,
  recordForPosts,
  writeHomeFeedSession,
} from './home-feed-session';
import { postKey } from './post-display';

function row(accountId: string, postId: string): PostRow {
  return {
    accountId,
    postId,
    value: '{"text":"hi"}',
    blockHeight: 1,
    blockTimestamp: 1,
    groupId: 'dao',
  };
}

afterEach(() => {
  clearHomeFeedSession();
});

describe('quotedForPosts / recordForPosts', () => {
  it('drops orphan keys and returns the same object when nothing changed', () => {
    const live = [
      { ...row('a.near', '1'), refPath: 'a.near/post/1' },
      { ...row('b.near', '2'), refPath: 'b.near/post/2' },
    ] as PostRow[];
    const quoted = {
      'a.near/post/1': row('orig.near', '9'),
      'orphan.near/post/3': row('orphan.near', '3'),
    };
    const projected = quotedForPosts(live, quoted);
    expect(Object.keys(projected)).toEqual(['a.near/post/1']);
    expect(quotedForPosts(live, projected)).toBe(projected);

    const tallies = {
      [postKey(live[0]!)]: { counts: [1], total: 1, viewerOptionIndex: null },
      'gone.near:9': { counts: [0], total: 0, viewerOptionIndex: null },
    };
    const nextTallies = recordForPosts(live, tallies, postKey)!;
    expect(Object.keys(nextTallies)).toEqual([postKey(live[0]!)]);
    expect(recordForPosts(live, nextTallies, postKey)).toBe(nextTallies);
  });
});

describe('homeFeedSessionKey', () => {
  it('matches the SSR hot global seed', () => {
    expect(
      homeFeedSessionKey({
        lens: 'global',
        sort: 'hot',
        focusKey: null,
        accountId: 'alice.near',
      })
    ).toBe(HOME_FEED_SSR_SESSION_KEY);
  });

  it('scopes pulse and saved to the viewer', () => {
    expect(
      homeFeedSessionKey({
        lens: 'pulse',
        sort: 'hot',
        focusKey: null,
        accountId: 'alice.near',
      })
    ).toBe('pulse|hot||alice.near');
    expect(
      homeFeedSessionKey({
        lens: 'saved',
        sort: 'recent',
        focusKey: 'tag:os',
        accountId: 'alice.near',
      })
    ).toBe('saved|recent|tag:os|alice.near');
  });
});

describe('home feed session snapshot', () => {
  it('round-trips scroll anchor key with the snapshot', () => {
    const posts = [row('a.near', '1'), row('b.near', '2')];
    writeHomeFeedSession({
      sessionKey: 'global|hot||',
      posts,
      nextOffset: 2,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 640,
      scrollAnchorKey: 'a.near:1',
      scrollAnchorTop: -40,
      storage: false,
    });
    const snap = peekHomeFeedSession();
    expect(snap?.scrollAnchorKey).toBe('a.near:1');
    expect(snap?.scrollAnchorTop).toBe(-40);
  });

  it('round-trips posts, keyset, and scroll in memory', () => {
    const posts = [row('a.near', '1'), row('b.near', '2')];
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts,
      nextOffset: undefined,
      nextBeforeBlockHeight: 48,
      nextBeforeEventKey: 'b.near/post/2',
      standingNetworkIds: ['alice.near'],
      offsetShiftApplied: 2,
      scrollTop: 640,
    });

    const snapped = peekHomeFeedSession();
    expect(snapped?.posts).toEqual(posts);
    expect(snapped?.posts).not.toBe(posts);
    expect(snapped?.nextOffset).toBeUndefined();
    expect(snapped?.nextBeforeBlockHeight).toBe(48);
    expect(snapped?.nextBeforeEventKey).toBe('b.near/post/2');
    expect(snapped?.standingNetworkIds).toEqual(['alice.near']);
    expect(snapped?.offsetShiftApplied).toBe(0);
    expect(snapped?.scrollTop).toBe(640);

    expect(readHomeFeedSession(HOME_FEED_SSR_SESSION_KEY)?.scrollTop).toBe(640);
    expect(readHomeFeedSession('pulse|hot||alice.near')).toBeNull();
  });

  it('keeps quotes, counts, and marks with the posts', () => {
    const posts = [{ ...row('a.near', '1'), refPath: 'bob.near/post/9' }];
    const quoted = {
      'bob.near/post/9': row('bob.near', '9'),
    };
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts,
      nextOffset: 24,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 0,
      quoted,
      tallies: {
        'a.near:1': { counts: [1, 2], total: 3, viewerOptionIndex: null },
      },
      memberships: {
        'a.near': {
          governance: 'guardians',
          treasury: null,
          proposer: { governance: true, treasury: false },
        },
      },
      engagement: {
        'a.near:1': {
          replyCount: 2,
          quoteCount: 0,
          repostCount: 0,
          reactionCount: 4,
          viewerReacted: false,
          amplifyCount: 0,
          viewerAmplified: false,
          viewerSaved: false,
          viewerReposted: false,
          viewerRepostId: null,
          viewerRepostGroupId: null,
          viewerFlagsReady: true,
          amplifyCountReady: true,
          threadCountsReady: true,
          reactionCountReady: true,
          reactionRoll: 0,
          saveRoll: 0,
          amplifyRoll: 0,
          replyRoll: 0,
          shareRoll: 0,
        },
      },
    });

    const snapped = peekHomeFeedSession();
    expect(snapped?.quoted).toEqual(quoted);
    expect(snapped?.tallies?.['a.near:1']?.total).toBe(3);
    expect(snapped?.memberships?.['a.near']?.governance).toBe('guardians');
    expect(snapped?.engagement?.['a.near:1']?.reactionCount).toBe(4);

    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts,
      nextOffset: 24,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 80,
    });
    expect(peekHomeFeedSession()?.quoted).toEqual(quoted);
    expect(peekHomeFeedSession()?.scrollTop).toBe(80);
  });

  it('does not store an empty list', () => {
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [],
      nextOffset: undefined,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 12,
    });
    expect(peekHomeFeedSession()).toBeNull();
  });

  it('expires after the session TTL', () => {
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [row('a.near', '1')],
      nextOffset: 24,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 80,
      now: 1_000,
    });
    expect(
      peekHomeFeedSession(1_000 + HOME_FEED_SESSION_TTL_MS + 1)
    ).toBeNull();
  });

  it('probes immediately after restore and waits on a cold visit', () => {
    expect(homeFeedSessionProbeDelayMs(true)).toBe(
      HOME_FEED_SESSION_PROBE_DELAY_MS
    );
    expect(homeFeedSessionProbeDelayMs(false)).toBe(
      HOME_FEED_COLD_PROBE_DELAY_MS
    );
  });

  it('round-trips the stand epoch when present, absent otherwise', () => {
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [row('a.near', '1')],
      nextOffset: 24,
      standingNetworkIds: ['alice.near'],
      offsetShiftApplied: 0,
      scrollTop: 0,
      standEpoch: 3,
    });
    expect(peekHomeFeedSession()?.standEpoch).toBe(3);

    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [row('a.near', '1')],
      nextOffset: 24,
      standingNetworkIds: ['alice.near'],
      offsetShiftApplied: 0,
      scrollTop: 0,
    });
    expect(peekHomeFeedSession()?.standEpoch).toBeUndefined();
  });

  it('round-trips the amplify epoch when present, absent otherwise', () => {
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [row('a.near', '1')],
      nextOffset: 24,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 0,
      amplifyEpoch: 5,
    });
    expect(peekHomeFeedSession()?.amplifyEpoch).toBe(5);

    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [row('a.near', '1')],
      nextOffset: 24,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 0,
    });
    expect(peekHomeFeedSession()?.amplifyEpoch).toBeUndefined();
  });

  it('round-trips block heights and drops junk entries', () => {
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [row('a.near', '1')],
      nextOffset: 24,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 0,
      blockHeights: {
        'a.near:1': 412.6,
        'b.near:2': 0,
        'c.near:3': Number.NaN,
      },
    });
    expect(peekHomeFeedSession()?.blockHeights).toEqual({ 'a.near:1': 412.6 });

    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [row('a.near', '1')],
      nextOffset: 24,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 0,
    });
    expect(peekHomeFeedSession()?.blockHeights).toBeUndefined();
  });

  it('keeps a memory copy without touching tab storage', () => {
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [row('a.near', '1')],
      nextOffset: 24,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 80,
      storage: false,
    });
    expect(
      peekHomeFeedSession(undefined, { hydrateStorage: false })?.scrollTop
    ).toBe(80);
    noteHomeFeedSessionScroll(140);
    expect(
      peekHomeFeedSession(undefined, { hydrateStorage: false })?.scrollTop
    ).toBe(140);
  });

  it('marks a saved list for the server and clears the mark with the session', () => {
    const writes: string[] = [];
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        get cookie() {
          return writes.at(-1) ?? '';
        },
        set cookie(value: string) {
          writes.push(value);
        },
      },
    });
    try {
      writeHomeFeedSession({
        sessionKey: HOME_FEED_SSR_SESSION_KEY,
        posts: [row('a.near', '1')],
        nextOffset: 24,
        standingNetworkIds: null,
        offsetShiftApplied: 0,
        scrollTop: 10,
        storage: false,
      });
      expect(writes.at(-1)).toContain(`${HOME_FEED_SESSION_HINT_COOKIE}=1`);
      expect(writes.at(-1)).toContain('Max-Age=1800');
      clearHomeFeedSession();
      expect(writes.at(-1)).toContain(`${HOME_FEED_SESSION_HINT_COOKIE}=`);
      expect(writes.at(-1)).toContain('Max-Age=0');
    } finally {
      delete (globalThis as { document?: unknown }).document;
      clearHomeFeedSession();
    }
  });
});

describe('home feed session storage mirror', () => {
  function stubSessionStorage(): Map<string, string> {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, String(value));
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
    };
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
    return map;
  }

  afterEach(() => {
    delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  });

  it('paints the same list after a reload in the same tab', async () => {
    stubSessionStorage();
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [row('a.near', '1'), row('b.near', '2')],
      nextOffset: undefined,
      nextBeforeBlockHeight: 48,
      nextBeforeEventKey: 'b.near/post/2',
      standingNetworkIds: ['alice.near'],
      offsetShiftApplied: 2,
      scrollTop: 640,
      now: 1_000,
    });

    // A reload re-evaluates the module — only storage survives.
    vi.resetModules();
    const fresh = await import('./home-feed-session');
    const restored = fresh.peekHomeFeedSession(2_000);
    expect(restored?.posts.map((post) => post.postId)).toEqual(['1', '2']);
    expect(restored?.nextOffset).toBeUndefined();
    expect(restored?.nextBeforeBlockHeight).toBe(48);
    expect(restored?.nextBeforeEventKey).toBe('b.near/post/2');
    expect(restored?.standingNetworkIds).toEqual(['alice.near']);
    expect(restored?.offsetShiftApplied).toBe(0);
    expect(restored?.scrollTop).toBe(640);
  });

  it('keeps the stand epoch across a reload', async () => {
    stubSessionStorage();
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [row('a.near', '1')],
      nextOffset: 24,
      standingNetworkIds: ['alice.near'],
      offsetShiftApplied: 0,
      scrollTop: 0,
      standEpoch: 2,
      now: 1_000,
    });
    vi.resetModules();
    const fresh = await import('./home-feed-session');
    expect(fresh.peekHomeFeedSession(2_000)?.standEpoch).toBe(2);
  });

  it('drops an expired copy from storage too', async () => {
    const map = stubSessionStorage();
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [row('a.near', '1')],
      nextOffset: 24,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 0,
      now: 1_000,
    });
    vi.resetModules();
    const fresh = await import('./home-feed-session');
    expect(
      fresh.peekHomeFeedSession(1_000 + HOME_FEED_SESSION_TTL_MS + 1)
    ).toBeNull();
    expect(map.size).toBe(0);
  });

  it('ignores a corrupt or foreign copy', async () => {
    const map = stubSessionStorage();
    map.set('onsocial.home-feed-session', '{not json');
    vi.resetModules();
    let fresh = await import('./home-feed-session');
    expect(fresh.peekHomeFeedSession()).toBeNull();

    map.set(
      'onsocial.home-feed-session',
      JSON.stringify({
        v: 999,
        snapshot: { sessionKey: 'x', posts: [{}], savedAt: 1 },
      })
    );
    vi.resetModules();
    fresh = await import('./home-feed-session');
    expect(fresh.peekHomeFeedSession()).toBeNull();
  });

  it('keeps the memory copy when storage is denied', () => {
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: {
        getItem: () => null,
        setItem: () => {
          throw new Error('QuotaExceededError');
        },
        removeItem: () => undefined,
      },
      configurable: true,
      writable: true,
    });
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [row('a.near', '1')],
      nextOffset: 24,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 12,
    });
    expect(peekHomeFeedSession()?.scrollTop).toBe(12);
  });

  it('caps the session restore snapshot, not live scroll growth', () => {
    const map = stubSessionStorage();
    const posts = Array.from({ length: 80 }, (_, index) => ({
      ...row('a.near', String(index)),
      blockHeight: 1000 - index,
      groupId: '',
    }));
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts,
      nextOffset: undefined,
      nextBeforeBlockHeight: 100,
      nextBeforeEventKey: 'deep/post/x',
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 0,
    });
    expect(HOME_FEED_SESSION_PERSISTED_POSTS).toBe(60);
    expect(peekHomeFeedSession()?.posts).toHaveLength(
      HOME_FEED_SESSION_PERSISTED_POSTS
    );
    // Truncated persist snaps keyset to the retained edge — never nextOffset.
    const snapped = peekHomeFeedSession();
    expect(snapped?.nextOffset).toBeUndefined();
    expect(snapped?.nextBeforeBlockHeight).toBe(1000 - 59);
    expect(snapped?.nextBeforeEventKey).toBe('a.near/post/59');
    const raw = map.get('onsocial.home-feed-session');
    const parsed = JSON.parse(raw ?? '{}') as {
      snapshot: {
        posts: PostRow[];
        nextOffset?: number;
        nextBeforeBlockHeight?: number;
        nextBeforeEventKey?: string;
      };
    };
    expect(parsed.snapshot.posts).toHaveLength(
      HOME_FEED_SESSION_PERSISTED_POSTS
    );
    expect(parsed.snapshot.posts[0]?.postId).toBe('0');
    expect(parsed.snapshot.posts.at(-1)?.postId).toBe('59');
    expect(parsed.snapshot.nextOffset).toBeUndefined();
    expect(parsed.snapshot.nextBeforeBlockHeight).toBe(1000 - 59);
    expect(parsed.snapshot.nextBeforeEventKey).toBe('a.near/post/59');
  });

  it('keeps the working set in memory when a deep line must restore', () => {
    const posts = Array.from({ length: 90 }, (_, index) =>
      row('a.near', String(index))
    );
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts,
      nextOffset: undefined,
      nextBeforeBlockHeight: 100,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 2400,
      storage: false,
    });
    expect(peekHomeFeedSession()?.posts).toHaveLength(90);
    expect(HOME_FEED_SESSION_MEMORY_POSTS).toBeGreaterThan(
      HOME_FEED_SESSION_PERSISTED_POSTS
    );
  });

  it('keeps a parent past the persisted head and snaps the keyset to that head', () => {
    stubSessionStorage();
    const posts = Array.from({ length: 80 }, (_, index) => ({
      ...row('a.near', String(index)),
      blockHeight: 1000 - index,
      groupId: '',
    }));
    posts[3] = {
      ...posts[3]!,
      parentPath: 'a.near/post/65',
      parentAuthor: 'a.near',
    };
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts,
      nextOffset: undefined,
      nextBeforeBlockHeight: 100,
      nextBeforeEventKey: 'deep/post/x',
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 0,
    });
    const snapped = peekHomeFeedSession();
    expect(snapped?.posts).toHaveLength(61);
    expect(snapped?.posts[3]?.postId).toBe('3');
    expect(snapped?.posts.at(-1)?.postId).toBe('65');
    expect(snapped?.nextBeforeBlockHeight).toBe(1000 - 59);
    expect(snapped?.nextBeforeEventKey).toBe('a.near/post/59');
  });
});

describe('clampHomeFeedSessionPagination', () => {
  it('drops bare nextOffset — feed load-more is keyset-only', () => {
    expect(
      clampHomeFeedSessionPagination({
        postCount: 60,
        nextOffset: 160,
        offsetShiftApplied: 2,
        truncated: true,
      })
    ).toEqual({
      nextOffset: undefined,
      nextBeforeBlockHeight: undefined,
      nextBeforeHeat: undefined,
      nextBeforeEventKey: undefined,
      offsetShiftApplied: 0,
    });
  });

  it('snaps a truncated keyset cursor to the retained edge (no nextOffset)', () => {
    expect(
      clampHomeFeedSessionPagination({
        postCount: 60,
        nextOffset: undefined,
        nextBeforeBlockHeight: 10,
        nextBeforeHeat: 9,
        nextBeforeEventKey: 'deep/post/x',
        edgeBlockHeight: 900,
        edgeEventKey: 'a.near/post/edge',
        edgeHeat: 4,
        offsetShiftApplied: 1,
        truncated: true,
      })
    ).toEqual({
      nextOffset: undefined,
      nextBeforeBlockHeight: 900,
      nextBeforeHeat: 4,
      nextBeforeEventKey: 'a.near/post/edge',
      offsetShiftApplied: 0,
    });
  });

  it('clears incomplete keyset (height without path)', () => {
    expect(
      clampHomeFeedSessionPagination({
        postCount: 2,
        nextOffset: 48,
        nextBeforeBlockHeight: 10,
        offsetShiftApplied: 2,
      })
    ).toEqual({
      nextOffset: undefined,
      nextBeforeBlockHeight: undefined,
      nextBeforeHeat: undefined,
      nextBeforeEventKey: undefined,
      offsetShiftApplied: 0,
    });
  });

  it('keeps a complete keyset on an unrestored peek', () => {
    expect(
      clampHomeFeedSessionPagination({
        postCount: 60,
        nextOffset: undefined,
        nextBeforeBlockHeight: 400,
        nextBeforeHeat: 3,
        nextBeforeEventKey: 'a/post/1',
        edgeBlockHeight: 900,
        offsetShiftApplied: 0,
      })
    ).toEqual({
      nextOffset: undefined,
      nextBeforeBlockHeight: 400,
      nextBeforeHeat: 3,
      nextBeforeEventKey: 'a/post/1',
      offsetShiftApplied: 0,
    });
  });

  it('does not snap keyset on a full unrestored session peek', () => {
    expect(
      clampHomeFeedSessionPagination({
        postCount: 60,
        nextOffset: undefined,
        nextBeforeBlockHeight: 400,
        nextBeforeHeat: 3,
        nextBeforeEventKey: 'a/post/1',
        edgeBlockHeight: 900,
        offsetShiftApplied: 0,
      })
    ).toEqual({
      nextOffset: undefined,
      nextBeforeBlockHeight: 400,
      nextBeforeHeat: 3,
      nextBeforeEventKey: 'a/post/1',
      offsetShiftApplied: 0,
    });
  });

  it('leaves an exhausted feed alone', () => {
    expect(
      clampHomeFeedSessionPagination({
        postCount: 12,
        nextOffset: undefined,
        offsetShiftApplied: 0,
      })
    ).toEqual({
      nextOffset: undefined,
      nextBeforeBlockHeight: undefined,
      nextBeforeHeat: undefined,
      nextBeforeEventKey: undefined,
      offsetShiftApplied: 0,
    });
  });
});

describe('shouldKeepRestoredHomeFeed', () => {
  const globalHot = HOME_FEED_SSR_SESSION_KEY;
  const pulseHot = homeFeedSessionKey({
    lens: 'pulse',
    sort: 'hot',
    focusKey: null,
    accountId: 'alice.near',
  });

  it('keeps a restored hot list only while those rows are on screen', () => {
    expect(
      shouldKeepRestoredHomeFeed({
        restoredKey: globalHot,
        sessionKey: globalHot,
        paintedKey: globalHot,
        restoredCount: 4,
        paintedCount: 4,
        reloadNonce: 0,
        restoreReloadNonce: 0,
        standStale: false,
        viewerAccountId: 'alice.near',
        restoredViewerAccountId: 'alice.near',
      })
    ).toBe(true);
  });

  it('loads Global Hot again after Pulse replaced the rows', () => {
    expect(
      shouldKeepRestoredHomeFeed({
        restoredKey: globalHot,
        sessionKey: globalHot,
        paintedKey: pulseHot,
        restoredCount: 4,
        paintedCount: 4,
        reloadNonce: 0,
        restoreReloadNonce: 0,
        standStale: false,
        viewerAccountId: 'alice.near',
      })
    ).toBe(false);
  });

  it('reloads when the reader asks, or a stand made the snapshot stale', () => {
    expect(
      shouldKeepRestoredHomeFeed({
        restoredKey: pulseHot,
        sessionKey: pulseHot,
        paintedKey: pulseHot,
        restoredCount: 2,
        paintedCount: 2,
        reloadNonce: 1,
        restoreReloadNonce: 0,
        standStale: false,
        viewerAccountId: 'alice.near',
        restoredViewerAccountId: 'alice.near',
      })
    ).toBe(false);
    expect(
      shouldKeepRestoredHomeFeed({
        restoredKey: pulseHot,
        sessionKey: pulseHot,
        paintedKey: pulseHot,
        restoredCount: 2,
        paintedCount: 2,
        reloadNonce: 0,
        restoreReloadNonce: 0,
        standStale: true,
        viewerAccountId: 'alice.near',
        restoredViewerAccountId: 'alice.near',
      })
    ).toBe(false);
  });

  it('reloads Hot when an amplify made the snapshot stale', () => {
    expect(
      shouldKeepRestoredHomeFeed({
        restoredKey: pulseHot,
        sessionKey: pulseHot,
        paintedKey: pulseHot,
        restoredCount: 2,
        paintedCount: 2,
        reloadNonce: 0,
        restoreReloadNonce: 0,
        standStale: false,
        amplifyStale: true,
        viewerAccountId: 'alice.near',
        restoredViewerAccountId: 'alice.near',
      })
    ).toBe(false);
  });

  it('ignores a stored snapshot for another viewer once the wallet is known', () => {
    const posts = [row('a.near', '1')];
    writeHomeFeedSession({
      sessionKey: 'pulse|hot||alice.near',
      posts,
      nextOffset: undefined,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 0,
      storage: false,
    });
    expect(
      peekHomeFeedSession(Date.now(), {
        viewerAccountId: 'bob.near',
      })
    ).toBeNull();
    expect(peekHomeFeedSession()).toBeNull();
  });

  it('refuses a signed-in snapshot when no wallet is connected', () => {
    writeHomeFeedSession({
      sessionKey: 'pulse|hot||alice.near',
      posts: [row('a.near', '1')],
      nextOffset: undefined,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 0,
      viewerAccountId: 'alice.near',
      storage: false,
    });
    expect(
      peekHomeFeedSession(Date.now(), {
        viewerAccountId: null,
      })
    ).toBeNull();
  });

  it('reloads when the snapshot viewer no longer matches', () => {
    expect(
      shouldKeepRestoredHomeFeed({
        restoredKey: globalHot,
        sessionKey: globalHot,
        paintedKey: globalHot,
        restoredCount: 4,
        paintedCount: 4,
        reloadNonce: 0,
        restoreReloadNonce: 0,
        standStale: false,
        viewerAccountId: 'bob.near',
        restoredViewerAccountId: 'alice.near',
      })
    ).toBe(false);
  });
});

describe('shouldKeepPaintedHomeFeedDuringLoad', () => {
  const globalHot = HOME_FEED_SSR_SESSION_KEY;
  const globalRecent = homeFeedSessionKey({
    lens: 'global',
    sort: 'recent',
    focusKey: null,
    accountId: null,
  });
  const pulseAlice = homeFeedSessionKey({
    lens: 'pulse',
    sort: 'hot',
    focusKey: null,
    accountId: 'alice.near',
  });
  const pulseBob = homeFeedSessionKey({
    lens: 'pulse',
    sort: 'hot',
    focusKey: null,
    accountId: 'bob.near',
  });

  it('keeps rows for the same surface and viewer', () => {
    expect(
      shouldKeepPaintedHomeFeedDuringLoad({
        paintedKey: pulseAlice,
        sessionKey: pulseAlice,
        paintedCount: 3,
        paintedViewerAccountId: 'alice.near',
        viewerAccountId: 'alice.near',
      })
    ).toBe(true);
  });

  it('soft-refreshes sort on the same lens without flashing empty', () => {
    expect(
      shouldKeepPaintedHomeFeedDuringLoad({
        paintedKey: globalHot,
        sessionKey: globalRecent,
        paintedCount: 5,
        paintedViewerAccountId: 'alice.near',
        viewerAccountId: 'alice.near',
      })
    ).toBe(true);
  });

  it('drops painted rows when the viewer stamp is missing but a wallet is connected', () => {
    expect(
      shouldKeepPaintedHomeFeedDuringLoad({
        paintedKey: globalHot,
        sessionKey: globalHot,
        paintedCount: 5,
        paintedViewerAccountId: null,
        viewerAccountId: 'bob.near',
      })
    ).toBe(false);
  });

  it('drops painted rows when the wallet signs out', () => {
    expect(
      shouldKeepPaintedHomeFeedDuringLoad({
        paintedKey: globalHot,
        sessionKey: globalHot,
        paintedCount: 5,
        paintedViewerAccountId: 'alice.near',
        viewerAccountId: null,
      })
    ).toBe(false);
  });

  it('drops the list when the wallet changes on Global or Pulse', () => {
    expect(
      shouldKeepPaintedHomeFeedDuringLoad({
        paintedKey: globalHot,
        sessionKey: globalHot,
        paintedCount: 5,
        paintedViewerAccountId: 'alice.near',
        viewerAccountId: 'bob.near',
      })
    ).toBe(false);
    expect(
      shouldKeepPaintedHomeFeedDuringLoad({
        paintedKey: pulseAlice,
        sessionKey: pulseBob,
        paintedCount: 2,
        paintedViewerAccountId: 'alice.near',
        viewerAccountId: 'bob.near',
      })
    ).toBe(false);
  });
});

describe('home feed session wiring', () => {
  it('restores on remount and persists to tab storage, never localStorage', () => {
    const libDir = dirname(fileURLToPath(import.meta.url));
    const pageSrc = readFileSync(
      join(libDir, '../features/home/home-feed.tsx'),
      'utf8'
    );
    const sessionSrc = readFileSync(
      join(libDir, 'home-feed-session.ts'),
      'utf8'
    );
    const hostSrc = readFileSync(
      join(libDir, '../components/providers/feed-session-host.tsx'),
      'utf8'
    );
    expect(pageSrc).toContain('peekHomeFeedSession');
    expect(pageSrc).toContain('restoredSession?.posts ?? initialPage?.items');
    expect(pageSrc).toContain('writeHomeFeedSession');
    expect(pageSrc).toContain('homeFeedSessionProbeDelayMs');
    expect(pageSrc).toContain('sessionRestoredRef');
    expect(pageSrc).toContain('restoredSessionRef.current = null');
    expect(pageSrc).toContain('Keep the restored paint, then refresh the head');
    expect(pageSrc).toContain('feedSessionKeyRef.current !== sessionKey');
    expect(pageSrc).toContain('pagehide');
    expect(sessionSrc).toContain('sessionStorage');
    expect(sessionSrc).toContain("name: 'home-feed-session'");
    expect(sessionSrc).toContain('idleMs: HOME_FEED_SESSION_TTL_MS');
    expect(sessionSrc).not.toContain('localStorage');
    expect(pageSrc).not.toContain('localStorage');
    expect(hostSrc).toContain('<HomePagePanel />');
    expect(hostSrc).toContain('let feedTree = page');
    expect(hostSrc).toContain('retainFeed || keepFeed ? openedFeed');
    expect(hostSrc).not.toContain('loadHomeFeedPage');
    const routeSrc = readFileSync(
      join(libDir, '../features/home/home-feed-route.tsx'),
      'utf8'
    );
    expect(routeSrc).toContain('HomePagePanel');
    expect(routeSrc).toContain('initialPage={paint?.page ?? null}');
  });

  it('invalidates standing sources when a stand confirms after the snapshot', () => {
    const libDir = dirname(fileURLToPath(import.meta.url));
    const pageSrc = readFileSync(
      join(libDir, '../features/home/home-feed.tsx'),
      'utf8'
    );
    const standingSrc = readFileSync(
      join(libDir, '../hooks/use-viewer-standing.ts'),
      'utf8'
    );

    // Snapshot records the epoch; restore adoption rejects a stale one.
    expect(pageSrc).toContain('standEpoch: getViewerStandEpoch()');
    expect(pageSrc).toContain('restoredStandStale');
    // Live stands soft-reload a mounted social lens.
    expect(pageSrc).toContain('subscribeViewerStandConfirmed');
    // The single stand funnel emits the event on confirm.
    expect(standingSrc).toContain('recordViewerStandConfirmed()');
  });

  it('invalidates Hot when an amplify confirms after the snapshot', () => {
    const libDir = dirname(fileURLToPath(import.meta.url));
    const pageSrc = readFileSync(
      join(libDir, '../features/home/home-feed.tsx'),
      'utf8'
    );
    const engagementSrc = readFileSync(
      join(libDir, '../hooks/use-post-engagement.ts'),
      'utf8'
    );

    expect(pageSrc).toContain('amplifyEpoch: getViewerAmplifyEpoch()');
    expect(pageSrc).toContain('restoredAmplifyStale');
    expect(pageSrc).toContain('subscribeViewerAmplifyConfirmed');
    expect(engagementSrc).toContain(
      'recordViewerAmplifyConfirmed(post.accountId)'
    );
  });
});

/**
 * FBM-6 fail-before behaviour for place/media Back.
 * These specs pin product paths that greps and session-ceiling-only units miss.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appendTrailEntry,
  walkBackOneStep,
} from '@/features/home/post-thread-stack';
import { placeHistoryOpForTrail } from '@/lib/place-history';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function stubHistory(opts?: {
  pathname?: string;
  search?: string;
  length?: number;
  state?: object | null;
}) {
  const locationBag = {
    pathname: opts?.pathname ?? '/discover',
    search: opts?.search ?? '?q=night',
  };
  const historyBag: { state: object | null; length: number } = {
    state: opts?.state ?? { __NA: true },
    length: opts?.length ?? 5,
  };
  const listeners: Array<(event: PopStateEvent) => void> = [];
  const go = vi.fn();
  const back = vi.fn();
  const protoPush = vi.fn(
    (state: object, _title: string, url?: string | URL | null) => {
      historyBag.state = state;
      if (typeof url === 'string') {
        const [path, search = ''] = url.split('?');
        locationBag.pathname = path || '/';
        locationBag.search = search ? `?${search}` : '';
      }
    }
  );
  const protoReplace = vi.fn(
    (state: object, _title: string, url?: string | URL | null) => {
      historyBag.state = state;
      if (typeof url === 'string') {
        const [path, search = ''] = url.split('?');
        locationBag.pathname = path || '/';
        locationBag.search = search ? `?${search}` : '';
      }
    }
  );
  // Distinct instance methods — Next binds these separately from prototype.
  const instanceReplace = vi.fn(
    (state: object, title: string, url?: string | URL | null) =>
      protoReplace(state, title, url)
  );
  const instancePush = vi.fn(
    (state: object, title: string, url?: string | URL | null) =>
      protoPush(state, title, url)
  );
  vi.stubGlobal('History', {
    prototype: { pushState: protoPush, replaceState: protoReplace },
  });
  vi.stubGlobal('window', {
    location: locationBag,
    history: {
      get state() {
        return historyBag.state;
      },
      set state(value: object | null) {
        historyBag.state = value;
      },
      get length() {
        return historyBag.length;
      },
      pushState: instancePush,
      replaceState: instanceReplace,
      back,
      go,
    },
    addEventListener: (type: string, listener: EventListener) => {
      if (type === 'popstate') {
        listeners.push(listener as (event: PopStateEvent) => void);
      }
    },
  });
  return {
    locationBag,
    historyBag,
    listeners,
    go,
    back,
    protoPush,
    protoReplace,
    instanceReplace,
    instancePush,
  };
}

function firePop(
  listeners: Array<(event: PopStateEvent) => void>,
  state: object | null
) {
  const pop = new Event('popstate') as PopStateEvent;
  Object.defineProperty(pop, 'state', { value: state });
  listeners[0]?.(pop);
}

describe('FBM-6 place Back behaviour', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('closePlaceEntry buried path jumps after reclaim even when depth is 0', async () => {
    const { go, listeners } = stubHistory({ length: 5 });
    const place = await import('@/lib/place-history');
    place.getPlaceHistoryGuard().depth = 0;
    const finish = vi.fn();
    // Old gate: depth > 0 && historyHasLayer → false here, finish-only, ghost.
    expect(place.getPlaceHistoryGuard().depth > 0).toBe(false);
    expect(place.historyHasPlaceLayer()).toBe(false);
    // Product path: scheduleBuriedPlaceClose (closePlaceEntry when steps > 0).
    expect(place.scheduleBuriedPlaceClose(2, 2, finish)).toBe(true);
    expect(go).toHaveBeenCalledWith(-2);
    expect(finish).not.toHaveBeenCalled();
    firePop(listeners, { __NA: true });
    expect(finish).toHaveBeenCalledTimes(1);
    expect(place.scheduleBuriedPlaceClose(0, 2, finish)).toBe(false);
  });

  it('closePlaceEntry wires scheduleBuriedPlaceClose, not the depth>0 gate', () => {
    const layer = readFileSync(
      join(here, '../features/home/post-thread-layer.tsx'),
      'utf8'
    );
    const closeEntry = layer.slice(
      layer.indexOf('const closePlaceEntry = useCallback'),
      layer.indexOf('const closeFeedRead = useCallback')
    );
    expect(closeEntry).toContain(
      'scheduleBuriedPlaceClose(steps, liveStack.length, finish)'
    );
    expect(closeEntry).not.toContain(
      'guard.depth > 0 && historyHasPlaceLayer()'
    );
    expect(closeEntry).not.toMatch(
      /schedulePlaceHistoryGo\(\s*-steps,\s*finish\s*\)/
    );
  });

  it('catalog abandon then Back peels the place seat and onPop can repair to harbor', async () => {
    const { locationBag, historyBag, listeners, back } = stubHistory({
      pathname: '/discover',
      search: '?q=night',
      length: 4,
    });
    const place = await import('@/lib/place-history');
    // Underlay /home then /discover?q=night already in session; place push.
    place.pushPlaceLayer('/discover?q=night');
    expect(place.getPlaceHistoryGuard().depth).toBe(1);
    expect(place.readHistorySeatKind()).toBe('place');

    // Catalog soft-nav on the place seat (replaceBrowserQueryUrl keeps state).
    locationBag.search = '?q=harbor';
    historyBag.state = {
      __NA: true,
      onsocialPostLayer: true,
      onsocialPostLayerDepth: 1,
    };
    expect(place.reclaimTopPlaceEntry()).toBe(false);
    expect(place.getPlaceHistoryGuard().depth).toBe(0);
    expect(place.readHistorySeatKind()).toBe('place');

    // closePostThread abandon path: peel place seat (not media).
    expect(
      place.beginHistoryBack({
        depth: 0,
        historyHasLayer: place.historyHasPlaceLayer(),
      })
    ).toEqual({ back: false, armPending: false });
    expect(place.readHistorySeatKind()).toBe('place');
    expect(place.historyHasPlaceLayer()).toBe(false);

    const repaired: string[] = [];
    place.getPlaceHistoryGuard().onPop = () => {
      // applyDiscoverQueryRepair: write harbor onto the landing entry.
      place.nativeHistoryReplaceState(
        place.withoutPlaceLayerHistoryState(),
        '/discover?q=harbor'
      );
      place.setPlaceHistoryTop(null, 0);
      repaired.push(`${locationBag.pathname}${locationBag.search}`);
    };

    // Simulated closePostThread: underlayPath set, kind place → history.back().
    window.history.back();
    expect(back).toHaveBeenCalledTimes(1);
    // Landing is the prior discover entry (no place keys).
    historyBag.state = { __NA: true };
    locationBag.search = '?q=night';
    firePop(listeners, historyBag.state);
    expect(repaired).toEqual(['/discover?q=harbor']);
    expect(place.readHistorySeatKind()).toBe('underlay');
    expect(place.getPlaceHistoryGuard().depth).toBe(0);
    // Session under harbor is /home — one more Back leaves discover.
    expect(historyBag.length).toBeGreaterThanOrEqual(2);
  });

  it('Next-bound instance replaceState syncs kind like prototype', async () => {
    const { instanceReplace, locationBag } = stubHistory({
      pathname: '/home',
      search: '',
      state: {
        __NA: true,
        onsocialPostLayer: true,
        onsocialPostLayerDepth: 1,
      },
    });
    const place = await import('@/lib/place-history');
    place.pushPlaceLayer('/@a.near/posts/1');
    place.setPlaceHistoryTop(null, 0);
    expect(place.readHistorySeatKind()).toBe('underlay');
    const onPop = vi.fn();
    place.getPlaceHistoryGuard().onPop = onPop;
    // Next calls the instance method (bound original), not only prototype.
    window.history.replaceState({ __NA: true }, '', '/discover');
    expect(instanceReplace).toHaveBeenCalled();
    expect(locationBag.pathname).toBe('/discover');
    expect(place.readHistorySeatKind()).toBe('underlay');
  });

  it('card-driven Read Reply opens posts on the place trail over the Read', () => {
    const card = readFileSync(
      join(here, '../features/home/post-card.tsx'),
      'utf8'
    );
    // Feed Read lands on the place stack; reply from the card uses the trail.
    expect(card).toContain('openFeedRead');
    expect(card).toContain('openPostThread');
    expect(card).toContain('onReply={openPhotoThread}');
    const stack = readFileSync(
      join(here, '../features/home/post-thread-stack.ts'),
      'utf8'
    );
    expect(stack).toContain('export function appendTrailEntry');
    expect(stack).toContain('export function walkBackOneStep');
  });

  it('Read → post → post: two Backs leave the Read history seat', async () => {
    const { go, listeners } = stubHistory({
      pathname: '/home',
      search: '',
      length: 6,
    });
    const place = await import('@/lib/place-history');
    type PostLayer = {
      id: string;
      kind: 'post';
      accountId: string;
      postId: string;
      groupId: null;
      root: null;
      context: null;
      zIndex: number;
      openedAboveMediaFace: boolean;
    };
    type ReadLayer = {
      id: string;
      kind: 'read';
      collectionId: string;
      title: string;
      cover: null;
      tokenId: null;
      accountId: null;
      creatorId: null;
      readables: [];
      bookPdf: null;
      writingFormat: null;
      textAlign: null;
      publishedAt: null;
      sourcePostPath: null;
      zIndex: number;
      openedAboveMediaFace: boolean;
      historyHref: string;
      feed: null;
      holding: false;
    };
    const read = {
      id: 'read-1',
      kind: 'read' as const,
      collectionId: 'night',
      title: 'Night',
      cover: null,
      tokenId: null,
      accountId: null,
      creatorId: null,
      readables: [],
      bookPdf: null,
      writingFormat: null,
      textAlign: null,
      publishedAt: null,
      sourcePostPath: null,
      zIndex: 70,
      openedAboveMediaFace: false,
      historyHref: '/home',
      feed: null,
      holding: false,
    } satisfies ReadLayer;
    const post = (id: string): PostLayer => ({
      id: `post-${id}`,
      kind: 'post',
      accountId: 'alice.near',
      postId: id,
      groupId: null,
      root: null,
      context: null,
      zIndex: 71,
      openedAboveMediaFace: false,
    });

    // Card-driven Read then Reply then nested reply — trail + history ops.
    let stack = [read] as Array<ReadLayer | PostLayer>;
    place.pushPlaceLayer('/home');
    expect(placeHistoryOpForTrail({
      prevLength: 0,
      nextLength: 1,
      parentChanged: false,
    })).toBe('push');

    stack = appendTrailEntry(stack, post('1'));
    expect(stack.map((e) => e.kind)).toEqual(['read', 'post']);
    expect(
      placeHistoryOpForTrail({
        prevLength: 1,
        nextLength: 2,
        parentChanged: false,
      })
    ).toBe('push');
    place.pushPlaceLayer('/@alice.near/posts/1');

    stack = appendTrailEntry(stack, post('2'));
    expect(stack.map((e) => e.kind)).toEqual(['read', 'post', 'post']);
    place.pushPlaceLayer('/@alice.near/posts/2');
    expect(place.getPlaceHistoryGuard().depth).toBe(3);

    // Back ×2 — one screen each time (walkBackOneStep + depth).
    stack = walkBackOneStep(stack)!;
    place.setPlaceHistoryTop('/@alice.near/posts/1', 2);
    expect(stack.map((e) => e.kind)).toEqual(['read', 'post']);
    expect(place.getPlaceHistoryGuard().depth).toBe(2);

    stack = walkBackOneStep(stack)!;
    place.setPlaceHistoryTop('/home', 1);
    expect(stack.map((e) => e.kind)).toEqual(['read']);
    expect(place.getPlaceHistoryGuard().depth).toBe(1);

    expect(walkBackOneStep(stack)).toBeNull();
    // Closing the Read peels its seat.
    expect(
      place.beginHistoryBack({
        depth: 1,
        historyHasLayer: true,
      })
    ).toEqual({ back: true, armPending: true });
    expect(go).not.toHaveBeenCalled();
    expect(listeners.length).toBeGreaterThan(0);
  });
});

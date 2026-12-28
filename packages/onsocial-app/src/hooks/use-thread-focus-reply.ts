'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { PostRow } from '@onsocial/sdk';
import { postKey } from '@/lib/post-display';
import { replacePlaceLayer } from '@/lib/place-history';
import { pinFocusReplySeat } from '@/hooks/use-land-opened-post';
import {
  queryThreadFocusOrOpenedPost,
  scrollOpenedPostAboveWriteDock,
} from '@/lib/thread-open';
import {
  isOverlayPostLayerLocation,
  parseGuildPostLayerHref,
  parseInAppPostLayerHref,
  readThreadFocusReplyId,
  THREAD_FOCUS_REPLY_QUERY,
} from '@/lib/post-routes';

const HIGHLIGHT_MS = 2600;
const SCROLL_RETRY_MS = 120;
/** Cover + land can eat the first few ticks before the focus row mounts. */
const SCROLL_MAX_ATTEMPTS = 48;

export type ThreadFocusSeat = 'underHeader' | 'compose';

export function useThreadFocusReply(
  ready: boolean,
  replyPresenceKey: string,
  options?: {
    /** The thread this focus belongs to. Other threads are never searched. */
    scopeRef?: RefObject<HTMLElement | null>;
    /** A covered thread leaves the focus query to the thread in front. */
    parked?: boolean;
    /** Post this thread shows. A query for another post is left alone. */
    threadPostId?: string;
    /** Window key for a pending postId — rematerializes the row before scroll. */
    resolveFocusRowKey?: (postId: string) => string | null;
    /** Post id of the post this reply answers. */
    answeredPostId?: (postId: string) => string | null;
    /** Instant window scroll (Lenis-safe); prefer over smooth scrollIntoView. */
    revealRow?: (key: string) => boolean;
    /** Drop OP land re-pin so focus scroll is not undone (~1.2s seat guard). */
    releaseLandSeatGuard?: () => void;
    /**
     * Bring a reply that is folded or beyond the loaded rows into this
     * thread. Resolves false when the thread does not hold it.
     */
    findMissingReply?: (postId: string) => Promise<boolean> | null;
  }
) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const pendingPostIdRef = useRef<string | null>(null);
  /* State mirror of the ref — readers (reply windowing) re-render to pin
   * the target row while the focus retry loop looks for it. */
  const [pendingPostId, setPendingPostId] = useState<string | null>(null);
  /** Bumps on every cite / deep-link so the same reply re-scrolls + re-pulses. */
  const [focusEpoch, setFocusEpoch] = useState(0);
  const clearedQueryRef = useRef(false);
  const pendingSeatRef = useRef<ThreadFocusSeat>('underHeader');
  const focusedPostIdRef = useRef<string | null>(null);
  const optionsRef = useRef(options);
  const searchedEpochRef = useRef(-1);
  const releaseFocusSeatRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });

  useEffect(() => {
    return () => {
      releaseFocusSeatRef.current?.();
      releaseFocusSeatRef.current = null;
    };
  }, []);

  const beginFocus = useCallback(
    (replyId: string, seat: ThreadFocusSeat = 'underHeader', force = false) => {
      const id = replyId.trim();
      if (!id) return;
      // Dock + subscribe can confirm the same reply twice — do not clear the
      // pulse / re-pin when we are already landing that id+seat.
      if (
        !force &&
        focusedPostIdRef.current === id &&
        pendingSeatRef.current === seat
      ) {
        return;
      }
      pendingPostIdRef.current = id;
      pendingSeatRef.current = seat;
      focusedPostIdRef.current = id;
      setPendingPostId(id);
      // Drop any prior pulse so the green animation can restart.
      setHighlightKey(null);
      setFocusEpoch((epoch) => epoch + 1);
    },
    []
  );

  const stripFocusQuery = useCallback(() => {
    if (clearedQueryRef.current) return;
    const locationHref =
      typeof window === 'undefined'
        ? ''
        : `${window.location.pathname}${window.location.search}`;
    const own = optionsRef.current?.threadPostId;
    const shown =
      parseInAppPostLayerHref(locationHref) ??
      parseGuildPostLayerHref(locationHref);
    if (own && shown && shown.postId !== own) return;
    const overlay = isOverlayPostLayerLocation(pathname, locationHref);
    const source = overlay
      ? new URLSearchParams(window.location.search)
      : searchParams;
    const replyId = readThreadFocusReplyId(source);
    if (!replyId) return;
    clearedQueryRef.current = true;
    beginFocus(replyId, 'underHeader');
    const next = new URLSearchParams(source.toString());
    next.delete(THREAD_FOCUS_REPLY_QUERY);
    const qs = next.toString();
    if (overlay) {
      const url = qs
        ? `${window.location.pathname}?${qs}`
        : window.location.pathname;
      // Place-owned replace — raw History.replaceState looks like a foreign
      // soft-nav (URL ≠ topHref with ?reply=) and reclaim drops ownership so
      // Back never peels (Talked about left the post URL on Discover).
      replacePlaceLayer(url);
      return;
    }
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [beginFocus, pathname, router, searchParams]);

  const parked = options?.parked === true;
  useEffect(() => {
    if (!parked) stripFocusQuery();
  }, [parked, stripFocusQuery]);

  const requestFocus = useCallback(
    (
      post: Pick<PostRow, 'accountId' | 'postId'>,
      seat: ThreadFocusSeat = 'underHeader',
      options?: { force?: boolean }
    ) => {
      beginFocus(post.postId, seat, options?.force === true);
    },
    [beginFocus]
  );

  const isHighlighted = useCallback(
    (post: PostRow) => highlightKey !== null && highlightKey === postKey(post),
    [highlightKey]
  );

  // Find + seat. Layout effect so the reply does not paint mid-list then jump.
  // Retries when the reply list remounts. Once highlighting, leave the pulse
  // alone — reconcile must not tear it down. focusEpoch re-runs for cites.
  useLayoutEffect(() => {
    if (!pendingPostId || !ready || highlightKey) return;

    let attempts = 0;
    let retryTimer: number | undefined;
    let cancelled = false;

    const clearPending = () => {
      pendingPostIdRef.current = null;
      setPendingPostId(null);
    };

    const tryFocus = () => {
      if (cancelled) return;
      const targetId = pendingPostIdRef.current;
      if (!targetId) return;
      const seat = pendingSeatRef.current;
      const current = optionsRef.current;
      const rowKey = current?.resolveFocusRowKey?.(targetId) ?? null;
      // Stop OP land re-pin before we move — otherwise the seat guard
      // scrolls back to the root after this highlight sticks.
      current?.releaseLandSeatGuard?.();

      if (!rowKey) {
        if (searchedEpochRef.current !== focusEpoch) {
          const search = current?.findMissingReply?.(targetId) ?? null;
          if (search) {
            searchedEpochRef.current = focusEpoch;
            void search.then(
              (found) => {
                if (found || pendingPostIdRef.current !== targetId) return;
                if (searchedEpochRef.current === focusEpoch) clearPending();
              },
              () => undefined
            );
          }
        }
        attempts += 1;
        if (attempts < SCROLL_MAX_ATTEMPTS) {
          retryTimer = window.setTimeout(tryFocus, SCROLL_RETRY_MS);
        } else {
          clearPending();
        }
        return;
      }

      // Cite / ?reply= may rematerialize off-window — center reveal then
      // under-header pin. Compose must not center: that is the above-then-below
      // jump (reveal centers, dock land adjusts). Pinned pending row mounts it.
      if (seat !== 'compose') {
        current?.revealRow?.(rowKey);
      }
      const scope = current?.scopeRef ? current.scopeRef.current : document;
      const node = queryThreadFocusOrOpenedPost(targetId, scope);
      if (!node) {
        attempts += 1;
        if (attempts < SCROLL_MAX_ATTEMPTS) {
          retryTimer = window.setTimeout(tryFocus, SCROLL_RETRY_MS);
        } else {
          clearPending();
        }
        return;
      }

      releaseFocusSeatRef.current?.();
      releaseFocusSeatRef.current = null;
      if (seat === 'compose') {
        // One pass only — keep the new reply in view above the write dock.
        scrollOpenedPostAboveWriteDock(node);
      } else {
        const answeredId = current?.answeredPostId?.(targetId);
        releaseFocusSeatRef.current = pinFocusReplySeat(
          node,
          answeredId ? queryThreadFocusOrOpenedPost(answeredId, scope) : null
        );
      }
      const key = node.dataset.threadFocusKey?.trim() || rowKey || null;
      if (key) {
        focusedPostIdRef.current = targetId;
        setHighlightKey(key);
      } else clearPending();
    };

    tryFocus();

    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, [ready, replyPresenceKey, pendingPostId, highlightKey, focusEpoch]);

  // Pulse lifetime — independent of replyPresenceKey / reconcile churn.
  useEffect(() => {
    if (!highlightKey) return;
    const timer = window.setTimeout(() => {
      setHighlightKey(null);
      pendingPostIdRef.current = null;
      focusedPostIdRef.current = null;
      setPendingPostId(null);
    }, HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlightKey]);

  // pendingPostId stays set through the highlight pulse so windowing keeps
  // the focused row mounted across reconcile (same postKey identity).
  return {
    requestFocus,
    isHighlighted,
    pendingPostId,
    /** A focus has landed, or there is none left to land. */
    seated: highlightKey !== null || (focusEpoch > 0 && pendingPostId === null),
  };
}

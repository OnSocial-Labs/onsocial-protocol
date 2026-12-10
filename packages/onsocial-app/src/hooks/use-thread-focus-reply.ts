'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { PostRow } from '@onsocial/sdk';
import { postKey } from '@/lib/post-display';
import {
  isOverlayPostLayerLocation,
  readThreadFocusReplyId,
  THREAD_FOCUS_REPLY_QUERY,
} from '@/lib/post-routes';

const HIGHLIGHT_MS = 2600;
const SCROLL_RETRY_MS = 120;
/** Cover + land can eat the first few ticks before the focus row mounts. */
const SCROLL_MAX_ATTEMPTS = 48;

export function useThreadFocusReply(
  ready: boolean,
  replyPresenceKey: string,
  options?: {
    onFocusReply?: () => void;
    /** Window key for a pending postId — rematerializes the row before scroll. */
    resolveFocusRowKey?: (postId: string) => string | null;
    /** Instant window scroll (Lenis-safe); prefer over smooth scrollIntoView. */
    revealRow?: (key: string) => boolean;
    /** Drop OP land re-pin so focus scroll is not undone (~1.2s seat guard). */
    releaseLandSeatGuard?: () => void;
    /**
     * Reply only lives behind a fold coil on this page. Return it so we can
     * open the post it answered (Talked about / cite land).
     */
    resolveFoldedFocusPost?: (postId: string) => PostRow | null;
    /** Open the folded cite’s land page. True when navigation started. */
    openFoldedFocus?: (post: PostRow) => boolean;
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
  const onFocusReplyRef = useRef(options?.onFocusReply);
  const resolveFocusRowKeyRef = useRef(options?.resolveFocusRowKey);
  const revealRowRef = useRef(options?.revealRow);
  const releaseLandSeatGuardRef = useRef(options?.releaseLandSeatGuard);
  const resolveFoldedFocusPostRef = useRef(options?.resolveFoldedFocusPost);
  const openFoldedFocusRef = useRef(options?.openFoldedFocus);
  useEffect(() => {
    onFocusReplyRef.current = options?.onFocusReply;
    resolveFocusRowKeyRef.current = options?.resolveFocusRowKey;
    revealRowRef.current = options?.revealRow;
    releaseLandSeatGuardRef.current = options?.releaseLandSeatGuard;
    resolveFoldedFocusPostRef.current = options?.resolveFoldedFocusPost;
    openFoldedFocusRef.current = options?.openFoldedFocus;
  });

  const beginFocus = useCallback((replyId: string) => {
    const id = replyId.trim();
    if (!id) return;
    pendingPostIdRef.current = id;
    setPendingPostId(id);
    // Drop any prior pulse so the green animation can restart.
    setHighlightKey(null);
    setFocusEpoch((epoch) => epoch + 1);
    onFocusReplyRef.current?.();
  }, []);

  const stripFocusQuery = useCallback(() => {
    if (clearedQueryRef.current) return;
    const locationHref =
      typeof window === 'undefined'
        ? ''
        : `${window.location.pathname}${window.location.search}`;
    const overlay = isOverlayPostLayerLocation(pathname, locationHref);
    const source = overlay
      ? new URLSearchParams(window.location.search)
      : searchParams;
    const replyId = readThreadFocusReplyId(source);
    if (!replyId) return;
    clearedQueryRef.current = true;
    beginFocus(replyId);
    const next = new URLSearchParams(source.toString());
    next.delete(THREAD_FOCUS_REPLY_QUERY);
    const qs = next.toString();
    if (overlay) {
      const url = qs
        ? `${window.location.pathname}?${qs}`
        : window.location.pathname;
      History.prototype.replaceState.call(
        window.history,
        window.history.state,
        '',
        url
      );
      return;
    }
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [beginFocus, pathname, router, searchParams]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot URL strip mirrors the pending focus target into state so windowing can pin its row
    stripFocusQuery();
  }, [stripFocusQuery]);

  const requestFocus = useCallback(
    (post: Pick<PostRow, 'accountId' | 'postId'>) => {
      beginFocus(post.postId);
    },
    [beginFocus]
  );

  const isHighlighted = useCallback(
    (post: PostRow) => highlightKey !== null && highlightKey === postKey(post),
    [highlightKey]
  );

  // Find + scroll. Retries when the reply list remounts (deep-link / confirm).
  // Once highlighting, leave the pulse alone — reconcile must not tear it down.
  // focusEpoch re-runs for the same reply so an on-screen cite still pulses.
  useEffect(() => {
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
      const rowKey = resolveFocusRowKeyRef.current?.(targetId) ?? null;
      // Stop OP land re-pin before we move — otherwise the seat guard
      // scrolls back to the root after this highlight sticks.
      releaseLandSeatGuardRef.current?.();

      if (!rowKey) {
        const folded =
          resolveFoldedFocusPostRef.current?.(targetId) ?? null;
        if (folded) {
          clearPending();
          openFoldedFocusRef.current?.(folded);
          return;
        }
        attempts += 1;
        if (attempts < SCROLL_MAX_ATTEMPTS) {
          retryTimer = window.setTimeout(tryFocus, SCROLL_RETRY_MS);
        } else {
          clearPending();
        }
        return;
      }

      revealRowRef.current?.(rowKey);
      const node = document.querySelector<HTMLElement>(
        `[data-thread-focus-reply="${CSS.escape(targetId)}"]`
      );
      if (!node) {
        attempts += 1;
        if (attempts < SCROLL_MAX_ATTEMPTS) {
          retryTimer = window.setTimeout(tryFocus, SCROLL_RETRY_MS);
        } else {
          clearPending();
        }
        return;
      }

      // Instant — window revealRow already set scrollTop; smooth fights Lenis.
      node.scrollIntoView({ block: 'center', behavior: 'auto' });
      const key = node.dataset.threadFocusKey?.trim() || rowKey || null;
      if (key) setHighlightKey(key);
      else clearPending();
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
      setPendingPostId(null);
    }, HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlightKey]);

  return { requestFocus, isHighlighted, pendingPostId };
}

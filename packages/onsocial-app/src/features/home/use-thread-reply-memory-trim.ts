'use client';

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { ThreadNode } from '@onsocial/sdk';
import { readAppScrollTop } from '@/lib/app-lenis-registry';
import {
  planThreadReplyMemoryTrim,
  THREAD_REPLY_MEMORY_TRIM_IDLE_MS,
  THREAD_REPLY_WORKING_SET,
  type ThreadReplyMemoryTrimPlan,
} from '@/lib/thread-reply-working-set';
import { findFeedWindowScrollRoot } from '@/features/home/use-feed-window';

/**
 * Near-top idle trim for a thread reply list. Tail cuts leave scroll alone.
 * Dropped replies reload through the existing load-more path.
 */
export function useThreadReplyMemoryTrim(options: {
  replyTree: readonly ThreadNode[];
  scrollRootRef: RefObject<HTMLElement | null>;
  hostRef: RefObject<HTMLElement | null>;
  busy: boolean;
  onTrim: (plan: ThreadReplyMemoryTrimPlan) => void;
}): void {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const over = options.replyTree.length > THREAD_REPLY_WORKING_SET;

  useEffect(() => {
    if (!over) return undefined;
    const { scrollRootRef, hostRef } = latest.current;
    const scrollNode =
      scrollRootRef.current ?? findFeedWindowScrollRoot(hostRef.current);
    if (!(scrollNode instanceof HTMLElement)) return undefined;
    let timer: number | null = null;
    const onScroll = () => {
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        const current = latest.current;
        if (current.busy) return;
        const plan = planThreadReplyMemoryTrim({
          tree: current.replyTree,
          scrollTop: readAppScrollTop(scrollNode),
        });
        if (plan) current.onTrim(plan);
      }, THREAD_REPLY_MEMORY_TRIM_IDLE_MS);
    };
    scrollNode.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollNode.removeEventListener('scroll', onScroll);
      if (timer != null) window.clearTimeout(timer);
    };
  }, [over]);
}

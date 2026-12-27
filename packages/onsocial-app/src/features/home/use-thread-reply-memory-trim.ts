'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from 'react';
import type { PostRow, ThreadNode } from '@onsocial/sdk';
import { readAppScrollTop } from '@/lib/app-lenis-registry';
import {
  planThreadReplyMemoryTrim,
  THREAD_REPLY_MEMORY_TRIM_IDLE_MS,
  THREAD_REPLY_WORKING_SET,
  threadReplyTreeAfterMemoryTrim,
} from '@/lib/thread-reply-working-set';
import type { ThreadReplySort } from '@/lib/thread-reply-sort';
import { findFeedWindowScrollRoot } from '@/features/home/use-feed-window';

/**
 * Near-top idle trim for a thread reply list. Tail cuts leave scroll alone.
 * Dropped replies reload through the existing keyset load-more path.
 */
export function useThreadReplyMemoryTrim(options: {
  replies: readonly PostRow[];
  replyTree: readonly ThreadNode[];
  replySort: ThreadReplySort;
  scrollRootRef: RefObject<HTMLElement | null>;
  hostRef: RefObject<HTMLElement | null>;
  busy: boolean;
  focusPending: boolean;
  paginatedRef: MutableRefObject<boolean>;
  hasMoreRepliesRef: MutableRefObject<boolean>;
  setHasMoreReplies: Dispatch<SetStateAction<boolean>>;
  setReplies: (next: PostRow[]) => void;
  setReplyTree: Dispatch<SetStateAction<ThreadNode[]>>;
}): void {
  const repliesRef = useRef(options.replies);
  const treeRef = useRef(options.replyTree);
  const sortRef = useRef(options.replySort);
  const busyRef = useRef(options.busy);
  const focusRef = useRef(options.focusPending);
  const scrollRootRef = useRef(options.scrollRootRef);
  const hostRef = useRef(options.hostRef);
  const paginatedRef = useRef(options.paginatedRef);
  const hasMoreRepliesRef = useRef(options.hasMoreRepliesRef);
  const setHasMoreRepliesRef = useRef(options.setHasMoreReplies);
  const setRepliesRef = useRef(options.setReplies);
  const setReplyTreeRef = useRef(options.setReplyTree);

  useLayoutEffect(() => {
    repliesRef.current = options.replies;
    treeRef.current = options.replyTree;
    sortRef.current = options.replySort;
    busyRef.current = options.busy;
    focusRef.current = options.focusPending;
    scrollRootRef.current = options.scrollRootRef;
    hostRef.current = options.hostRef;
    paginatedRef.current = options.paginatedRef;
    hasMoreRepliesRef.current = options.hasMoreRepliesRef;
    setHasMoreRepliesRef.current = options.setHasMoreReplies;
    setRepliesRef.current = options.setReplies;
    setReplyTreeRef.current = options.setReplyTree;
  });

  const maybeTrim = useCallback(() => {
    if (busyRef.current || focusRef.current) return;
    const replies = repliesRef.current;
    if (replies.length <= THREAD_REPLY_WORKING_SET) return;
    const scrollNode =
      scrollRootRef.current.current ??
      findFeedWindowScrollRoot(hostRef.current.current);
    if (!(scrollNode instanceof HTMLElement)) return;
    const trimmed = planThreadReplyMemoryTrim({
      replies,
      scrollTop: readAppScrollTop(scrollNode),
      sort: sortRef.current,
    });
    if (trimmed.droppedTail.length === 0) return;
    paginatedRef.current.current = true;
    hasMoreRepliesRef.current.current = true;
    setHasMoreRepliesRef.current(true);
    setRepliesRef.current(trimmed.replies);
    setReplyTreeRef.current(
      threadReplyTreeAfterMemoryTrim(treeRef.current, trimmed.replies)
    );
  }, []);

  useEffect(() => {
    const scrollNode =
      scrollRootRef.current.current ??
      findFeedWindowScrollRoot(hostRef.current.current);
    if (!(scrollNode instanceof HTMLElement)) return undefined;
    let timer: number | null = null;
    const onScroll = () => {
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        maybeTrim();
      }, THREAD_REPLY_MEMORY_TRIM_IDLE_MS);
    };
    scrollNode.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollNode.removeEventListener('scroll', onScroll);
      if (timer != null) window.clearTimeout(timer);
    };
  }, [maybeTrim, options.replies.length]);
}

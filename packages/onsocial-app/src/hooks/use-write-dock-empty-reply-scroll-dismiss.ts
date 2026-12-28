'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { useDockScrollRoot } from '@/contexts/dock-chrome-context';
import { usePageContentDrawerOptional } from '@/contexts/page-content-drawer-context';
import {
  DOCK_HIDE_DELTA_PX,
  DOCK_TOP_REVEAL_PX,
  canDockAutoHide,
  scrollBelongsToDockRoot,
  scrollElementOf,
  scrollRoomOf,
  scrollTopOf,
  type DockScrollListen,
} from '@/hooks/use-dock-auto-hide';
import { writeDockShouldClearReplyOnFeedScroll } from '@/lib/os-write-dock';
import { isDockLiftScroll } from '@/lib/thread-open';

type DismissSnapshot = () => {
  text: string;
  fileCount: number;
  pending: boolean;
  hasError: boolean;
};

/**
 * Collapse an empty feed quick reply back to the idle dock when the user
 * scrolls the feed — same intent as blur dismiss, including on desktop.
 * Page drawer Posts uses the drawer body scroller (matches portfolio dock tuck).
 */
export function useWriteDockEmptyReplyScrollDismiss(
  enabled: boolean,
  snapshot: DismissSnapshot,
  onDismiss: () => void,
  blurField: () => void
) {
  const registeredScrollRoot = useDockScrollRoot();
  const pageDrawer = usePageContentDrawerOptional();
  const pageDrawerActive = Boolean(
    pageDrawer?.isOpen && !pageDrawer.closing && pageDrawer.scrollNode
  );
  const scrollRoot = pageDrawerActive
    ? pageDrawer!.scrollNode
    : registeredScrollRoot;
  const listen: DockScrollListen = pageDrawerActive ? 'element' : 'subtree';
  const snapshotRef = useRef(snapshot);
  const onDismissRef = useRef(onDismiss);
  const blurRef = useRef(blurField);
  useLayoutEffect(() => {
    snapshotRef.current = snapshot;
    onDismissRef.current = onDismiss;
    blurRef.current = blurField;
  });

  useEffect(() => {
    if (!enabled) return;
    if (pageDrawer?.isOpen && !pageDrawer.closing && !pageDrawer.scrollNode) {
      return;
    }

    const lastTops = new WeakMap<EventTarget, number>();

    const tryDismiss = () => {
      const state = snapshotRef.current();
      if (
        !writeDockShouldClearReplyOnFeedScroll({
          text: state.text,
          fileCount: state.fileCount,
          pending: state.pending,
          hasError: state.hasError,
        })
      ) {
        return;
      }
      blurRef.current();
      onDismissRef.current();
    };

    const onScroll = (event: Event) => {
      const scrollTarget = event.target;
      if (!scrollTarget) return;

      const root = scrollRoot;
      if (root && !scrollBelongsToDockRoot(root, scrollTarget, listen)) {
        return;
      }
      if (!root) {
        const body =
          typeof document !== 'undefined'
            ? document.querySelector('.os-app-screen-body')
            : null;
        const scoped = scrollElementOf(scrollTarget);
        if (!body || scoped !== body) return;
      }

      const el = scrollElementOf(scrollTarget);
      const top = scrollTopOf(scrollTarget);
      if (top == null || !el) return;

      const last = lastTops.get(scrollTarget);
      lastTops.set(scrollTarget, top);
      if (last === undefined || isDockLiftScroll(el, top)) return;

      const delta = top - last;
      const room = scrollRoomOf(el);
      if (
        !canDockAutoHide(room) ||
        top <= DOCK_TOP_REVEAL_PX ||
        delta <= DOCK_HIDE_DELTA_PX
      ) {
        return;
      }
      tryDismiss();
    };

    if (scrollRoot) {
      scrollRoot.addEventListener('scroll', onScroll, {
        passive: true,
        capture: true,
      });
      return () => {
        scrollRoot.removeEventListener('scroll', onScroll, { capture: true });
      };
    }

    if (typeof window === 'undefined') return;

    window.addEventListener('scroll', onScroll, {
      passive: true,
      capture: true,
    });
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, [
    enabled,
    listen,
    pageDrawer?.closing,
    pageDrawer?.isOpen,
    pageDrawer?.scrollNode,
    scrollRoot,
  ]);
}

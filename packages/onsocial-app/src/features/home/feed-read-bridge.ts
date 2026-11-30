'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import type { PostRow } from '@onsocial/sdk';
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import type { PostEngagement } from '@/lib/post-engagement-model';

/**
 * The feed card stays mounted under the covered column and already owns
 * commerce sheets. The stack paints the reader and reads this live footer.
 */
export type FeedReadBridge = {
  key: string;
  authorProfile?: PostAuthorProfile;
  engagement: PostEngagement;
  countsReady: boolean;
  reactionPending?: boolean;
  savePending?: boolean;
  sharePending?: boolean;
  shareHref: string;
  shareTitle: string;
  onQuote?: (post: PostRow) => void;
  onRepost?: (post: PostRow) => void;
  onUndoRepost?: (post: PostRow) => void;
  onToggleReaction?: (post: PostRow) => void;
  onToggleSave?: (post: PostRow) => void;
  onAmplify: () => void;
  commerce: ReactNode;
};

type FeedReadBridgeState = {
  openKey: string | null;
  bridge: FeedReadBridge | null;
};

let state: FeedReadBridgeState = { openKey: null, bridge: null };
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function readOpenFeedReadKey(): string | null {
  return state.openKey;
}

export function readFeedReadBridge(): FeedReadBridge | null {
  return state.bridge;
}

export function setOpenFeedReadKey(key: string | null) {
  if (state.openKey === key) return;
  // Drop a stale footer when the Read closes or another post takes the seat.
  const bridge =
    key != null && state.bridge?.key === key ? state.bridge : null;
  state = { openKey: key, bridge };
  emit();
}

function sameBridge(a: FeedReadBridge, b: FeedReadBridge): boolean {
  return (
    a.key === b.key &&
    a.countsReady === b.countsReady &&
    a.reactionPending === b.reactionPending &&
    a.savePending === b.savePending &&
    a.sharePending === b.sharePending &&
    a.shareHref === b.shareHref &&
    a.shareTitle === b.shareTitle &&
    a.engagement === b.engagement &&
    a.authorProfile === b.authorProfile &&
    a.commerce === b.commerce &&
    a.onQuote === b.onQuote &&
    a.onRepost === b.onRepost &&
    a.onUndoRepost === b.onUndoRepost &&
    a.onToggleReaction === b.onToggleReaction &&
    a.onToggleSave === b.onToggleSave &&
    a.onAmplify === b.onAmplify
  );
}

export function publishFeedReadBridge(bridge: FeedReadBridge) {
  if (state.bridge && sameBridge(state.bridge, bridge)) return;
  state = { ...state, bridge };
  emit();
}

export function clearFeedReadBridge(key: string) {
  if (state.bridge?.key !== key) return;
  // Feed windowing may unmount the underlay card while this Read is open.
  if (state.openKey === key) return;
  state = { ...state, bridge: null };
  emit();
}

/**
 * True only for the underlay card whose Read is open. Boolean snapshot so
 * sibling cards do not re-render when the open key changes.
 */
export function useFeedReadOpen(key: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => state.openKey === key,
    () => false
  );
}

export function useFeedReadBridge(key: string): FeedReadBridge | null {
  return useSyncExternalStore(
    subscribe,
    () => (state.bridge?.key === key ? state.bridge : null),
    () => null
  );
}

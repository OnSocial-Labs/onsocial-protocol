import {
  EMPTY_POST_ENGAGEMENT,
  type EngagementMap,
  type PostEngagement,
} from '@/lib/post-engagement-model';
import { forgetEngagementFetch } from '@/lib/engagement-fetch-cache';
import { patchViewerOverlay } from '@/lib/viewer-overlay-cache';

/**
 * Same-tab engagement bus — feed list and open-post thread each own a
 * `usePostEngagement` map; this overlay keeps optimistic + confirmed viewer
 * toggles aligned across those instances (like the standing ledger).
 */

const globalRows = new Map<string, PostEngagement>();
const globalReactionPending = new Set<string>();
const globalSavePending = new Set<string>();
const globalSharePending = new Set<string>();
let globalVersion = 0;
const listeners = new Set<() => void>();
/** Coalesce notifies off the render path — never setState mid-render. */
let notifyScheduled = false;

function bump(): void {
  globalVersion += 1;
  if (notifyScheduled) return;
  notifyScheduled = true;
  queueMicrotask(() => {
    notifyScheduled = false;
    for (const listener of listeners) {
      listener();
    }
  });
}

export function getGlobalPostEngagementVersion(): number {
  return globalVersion;
}

export function subscribeGlobalPostEngagement(
  listener: () => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getGlobalPostEngagement(
  key: string
): PostEngagement | undefined {
  return globalRows.get(key);
}

export function copyGlobalPostEngagementMap(): EngagementMap {
  const out: EngagementMap = {};
  for (const [key, row] of globalRows) {
    out[key] = row;
  }
  return out;
}

export function isGlobalReactionPending(key: string): boolean {
  return globalReactionPending.has(key);
}

export function isGlobalSavePending(key: string): boolean {
  return globalSavePending.has(key);
}

export function isGlobalSharePending(key: string): boolean {
  return globalSharePending.has(key);
}

export function setGlobalReactionPending(key: string, pending: boolean): void {
  if (pending) globalReactionPending.add(key);
  else globalReactionPending.delete(key);
  bump();
}

export function setGlobalSavePending(key: string, pending: boolean): void {
  if (pending) globalSavePending.add(key);
  else globalSavePending.delete(key);
  bump();
}

export function setGlobalSharePending(key: string, pending: boolean): void {
  if (pending) globalSharePending.add(key);
  else globalSharePending.delete(key);
  bump();
}

/** Publish a row after optimistic toggle or chain confirm. */
export function publishGlobalPostEngagement(
  key: string,
  row: PostEngagement
): void {
  const previous = globalRows.get(key);
  globalRows.set(
    key,
    previous?.viewerFlagsReady && !row.viewerFlagsReady
      ? foldGlobalPostEngagement({ [key]: previous }, { [key]: row })[key]!
      : row
  );
  patchViewerOverlay(key, globalRows.get(key)!);
  forgetEngagementFetch(key);
  bump();
}

/** Wallet switch / logout — drop viewer-owned overlays. */
export function clearGlobalPostEngagement(): void {
  if (
    globalRows.size === 0 &&
    globalReactionPending.size === 0 &&
    globalSavePending.size === 0 &&
    globalSharePending.size === 0
  ) {
    return;
  }
  globalRows.clear();
  globalReactionPending.clear();
  globalSavePending.clear();
  globalSharePending.clear();
  bump();
}

/** Higher roll owns the count, including a confirmed unlike that lowers it. */
function foldedCount(
  localCount: number,
  remoteCount: number,
  localRoll: number,
  remoteRoll: number
): number {
  if (remoteRoll > localRoll) return remoteCount;
  if (localRoll > remoteRoll) return localCount;
  return Math.max(localCount, remoteCount);
}

/**
 * Fold published rows into a local map. Higher rolls win viewer lanes;
 * in-flight global reaction/save pending keeps the published viewer flip.
 * Share pending gates cross-instance `isSharePending` only (repost confirms
 * before viewer state moves).
 */
export function foldGlobalPostEngagement(
  current: EngagementMap,
  published: EngagementMap = copyGlobalPostEngagementMap()
): EngagementMap {
  const keys = Object.keys(published);
  if (keys.length === 0) return current;

  let changed = false;
  const next: EngagementMap = { ...current };

  for (const key of keys) {
    const remote = published[key];
    if (!remote) continue;
    const local = next[key];
    if (!local) {
      next[key] = remote;
      changed = true;
      continue;
    }

    const reactionPending = globalReactionPending.has(key);
    const savePending = globalSavePending.has(key);
    // A reply, quote, amplify, or repost can publish before this row's
    // viewer read. Only the lane that action moved may replace known colour.
    const unready = local.viewerFlagsReady && !remote.viewerFlagsReady;
    const remoteShare = unready
      ? remote.viewerReposted && remote.shareRoll > local.shareRoll
      : remote.shareRoll >= local.shareRoll;
    const merged: PostEngagement = {
      ...local,
      replyCount: foldedCount(
        local.replyCount,
        remote.replyCount,
        local.replyRoll,
        remote.replyRoll
      ),
      quoteCount: foldedCount(
        local.quoteCount,
        remote.quoteCount,
        local.shareRoll,
        remote.shareRoll
      ),
      repostCount: foldedCount(
        local.repostCount,
        remote.repostCount,
        local.shareRoll,
        remote.shareRoll
      ),
      reactionCount: foldedCount(
        local.reactionCount,
        remote.reactionCount,
        local.reactionRoll,
        remote.reactionRoll
      ),
      amplifyCount: foldedCount(
        local.amplifyCount,
        remote.amplifyCount,
        local.amplifyRoll,
        remote.amplifyRoll
      ),
      reactionCountReady: local.reactionCountReady || remote.reactionCountReady,
      threadCountsReady: local.threadCountsReady || remote.threadCountsReady,
      amplifyCountReady: local.amplifyCountReady || remote.amplifyCountReady,
      viewerFlagsReady: local.viewerFlagsReady || remote.viewerFlagsReady,
      reactionRoll: Math.max(local.reactionRoll, remote.reactionRoll),
      saveRoll: Math.max(local.saveRoll, remote.saveRoll),
      amplifyRoll: Math.max(local.amplifyRoll, remote.amplifyRoll),
      replyRoll: Math.max(local.replyRoll, remote.replyRoll),
      shareRoll: Math.max(local.shareRoll, remote.shareRoll),
      viewerReacted:
        reactionPending ||
        (unready
          ? remote.reactionRoll > local.reactionRoll
          : remote.reactionRoll >= local.reactionRoll)
          ? remote.viewerReacted
          : local.viewerReacted,
      viewerSaved:
        savePending ||
        (unready
          ? remote.saveRoll > local.saveRoll
          : remote.saveRoll >= local.saveRoll)
          ? remote.viewerSaved
          : local.viewerSaved,
      viewerAmplified: unready
        ? local.viewerAmplified || remote.viewerAmplified
        : remote.amplifyRoll >= local.amplifyRoll
          ? remote.viewerAmplified
          : local.viewerAmplified,
      viewerReposted: remoteShare
        ? remote.viewerReposted
        : local.viewerReposted,
      viewerRepostId: remoteShare
        ? remote.viewerRepostId
        : local.viewerRepostId,
      viewerRepostGroupId: remoteShare
        ? remote.viewerRepostGroupId
        : local.viewerRepostGroupId,
    };

    if (
      merged.viewerReacted !== local.viewerReacted ||
      merged.viewerSaved !== local.viewerSaved ||
      merged.viewerAmplified !== local.viewerAmplified ||
      merged.viewerReposted !== local.viewerReposted ||
      merged.viewerRepostId !== local.viewerRepostId ||
      merged.viewerRepostGroupId !== local.viewerRepostGroupId ||
      merged.reactionCount !== local.reactionCount ||
      merged.amplifyCount !== local.amplifyCount ||
      merged.replyCount !== local.replyCount ||
      merged.quoteCount !== local.quoteCount ||
      merged.repostCount !== local.repostCount ||
      merged.reactionRoll !== local.reactionRoll ||
      merged.saveRoll !== local.saveRoll ||
      merged.amplifyRoll !== local.amplifyRoll ||
      merged.replyRoll !== local.replyRoll ||
      merged.shareRoll !== local.shareRoll ||
      merged.viewerFlagsReady !== local.viewerFlagsReady ||
      merged.reactionCountReady !== local.reactionCountReady ||
      merged.threadCountsReady !== local.threadCountsReady ||
      merged.amplifyCountReady !== local.amplifyCountReady
    ) {
      next[key] = merged;
      changed = true;
    }
  }

  return changed ? next : current;
}

/** Test helper — empty bus between cases. */
export function resetGlobalPostEngagementForTests(): void {
  globalRows.clear();
  globalReactionPending.clear();
  globalSavePending.clear();
  globalSharePending.clear();
  globalVersion = 0;
  notifyScheduled = false;
  listeners.clear();
}

export function globalPostEngagementOrEmpty(key: string): PostEngagement {
  return globalRows.get(key) ?? EMPTY_POST_ENGAGEMENT;
}

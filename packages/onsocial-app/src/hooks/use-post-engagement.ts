'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { postContentPath, type PostRow } from '@onsocial/sdk';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { emptyCopyWhenOffline } from '@/lib/empty-copy';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  subscribePersonalQuoteConfirmed,
  subscribePersonalReplyConfirmed,
} from '@/features/scarces/drop-compose-host';
import { recordViewerAmplifyConfirmed } from '@/lib/home-feed-amplify-epoch';
import { fillEngagementSeedFromFeedRows } from '@/lib/engagement-row-seed';
import {
  copyGlobalPostEngagementMap,
  foldGlobalPostEngagement,
  getGlobalPostEngagementVersion,
  isGlobalReactionPending,
  isGlobalSavePending,
  isGlobalSharePending,
  publishGlobalPostEngagement,
  setGlobalReactionPending,
  setGlobalSavePending,
  setGlobalSharePending,
  subscribeGlobalPostEngagement,
} from '@/lib/post-engagement-global';
import {
  EMPTY_POST_ENGAGEMENT,
  type EngagementMap,
  type PostEngagement,
} from '@/lib/post-engagement-model';
import { loadEngagementFetches } from '@/lib/engagement-fetch-cache';
import {
  snapshotEngagementLastGood,
  writeEngagementLastGood,
} from '@/lib/engagement-last-good';
import { postKey } from '@/lib/post-display';
import {
  loadViewerOverlays,
  rememberViewerOverlays,
} from '@/lib/viewer-overlay-cache';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

export type {
  EngagementMap,
  PostEngagement,
} from '@/lib/post-engagement-model';
export { EMPTY_POST_ENGAGEMENT } from '@/lib/post-engagement-model';

const DEFAULT_REACTION_KIND = 'like';

/**
 * Like/save/amplify confirm must not land on a different wallet after a
 * mid-flight account switch (or logout).
 */
export function shouldApplyViewerToggleConfirm(
  activeAccountId: string | null,
  viewerIdAtStart: string
): boolean {
  return activeAccountId === viewerIdAtStart;
}

/**
 * Toggle guards and overlay merges read the ref before the next layout.
 * Write the ref in the same turn as the state so a finished wait unlocks
 * the control immediately. Pending readers use the state from that render.
 */
function publishPendingKeys(
  ref: { current: Set<string> },
  setKeys: (keys: Set<string>) => void,
  mutate: (next: Set<string>) => void
): void {
  const next = new Set(ref.current);
  mutate(next);
  ref.current = next;
  setKeys(next);
}

/**
 * Soft-fill amplify totals were requested for this account (or signed-out).
 * Skip the `then` when the wallet changed while the query was in flight.
 */
export function shouldApplyAmplifyCountFill(
  activeAccountId: string | null,
  requestedAccountId: string | null
): boolean {
  return activeAccountId === requestedAccountId;
}

/**
 * Overlay amplify: count query only for rows still missing a total; colour
 * query for the rest. Avoids re-fetching totals for the whole band.
 */
export function partitionOverlayAmplifyPaths(
  rows: readonly { key: string; path: string }[],
  engagement: EngagementMap
): { countPaths: string[]; colourPaths: string[] } {
  const countPaths: string[] = [];
  const colourPaths: string[] = [];
  for (const row of rows) {
    if (engagement[row.key]?.amplifyCountReady) {
      colourPaths.push(row.path);
    } else {
      countPaths.push(row.path);
    }
  }
  return { countPaths, colourPaths };
}

/** Chain-confirmed amplify — bump count and colour for the signing viewer. */
export function confirmedAmplifyEngagement(
  previous: PostEngagement
): PostEngagement {
  return previous.viewerAmplified
    ? {
        ...previous,
        amplifyCount: previous.amplifyCount + 1,
        amplifyCountReady: true,
        amplifyRoll: previous.amplifyRoll + 1,
      }
    : {
        ...previous,
        viewerAmplified: true,
        amplifyCount: previous.amplifyCount + 1,
        amplifyCountReady: true,
        amplifyRoll: previous.amplifyRoll + 1,
      };
}

/**
 * Soft-fill still owes a recount until each public-count lane has loaded.
 * Used by the missing filter so a failed likes (or threads) read cannot
 * lock a false 0 and drop the row from retry.
 */
export function engagementNeedsCountSoftFill(
  row: PostEngagement | null | undefined
): boolean {
  if (!row) return true;
  return !row.threadCountsReady || !row.reactionCountReady;
}

/**
 * After a confirmed unlike, the indexer can still include this viewer for a
 * moment, so the fetched total is exactly one higher. Keep the confirmed
 * total then. A later read that moved by more than that one is someone else.
 */
export function mergeReactionCountAfterUnlike(
  previous: PostEngagement,
  fetchedCount: number
): number {
  if (
    previous.reactionRoll > 0 &&
    !previous.viewerReacted &&
    fetchedCount === previous.reactionCount + 1
  ) {
    return previous.reactionCount;
  }
  return Math.max(fetchedCount, previous.reactionCount);
}

/** Digit seat: pending while the lane is unpaid; idle only for a settled 0. */
export function engagementCountSeatClass(
  count: number,
  laneReady: boolean
): string {
  if (!laneReady) return ' is-pending';
  if (count > 0) return '';
  return ' is-idle';
}

/**
 * Soft-fill row from settled query parts. Keep counts that loaded; mark each
 * lane ready only when that query succeeded (or was already ready).
 */
export function engagementFromPartialFetch(input: {
  previous: PostEngagement | null | undefined;
  threadsOk: boolean;
  reactionsOk: boolean;
  amplifyOk: boolean;
  viewerReady: boolean;
  repostsOk: boolean;
  counts?: {
    replyCount: number;
    quoteCount: number;
    repostCount: number;
  } | null;
  reactionTotal?: number;
  viewerReacted?: boolean;
  amplifyCount?: number;
  viewerAmplified?: boolean;
  viewerSaved?: boolean;
  viewerReposted?: boolean;
  viewerRepostId?: string | null;
  viewerRepostGroupId?: string | null;
}): PostEngagement {
  const previous = input.previous;
  const threadCountsReady =
    input.threadsOk || Boolean(previous?.threadCountsReady);
  const reactionCountReady =
    input.reactionsOk || Boolean(previous?.reactionCountReady);
  const row: PostEngagement = {
    ...EMPTY_POST_ENGAGEMENT,
    replyCount: input.threadsOk
      ? (input.counts?.replyCount ?? 0)
      : (previous?.replyCount ?? 0),
    quoteCount: input.threadsOk
      ? (input.counts?.quoteCount ?? 0)
      : (previous?.quoteCount ?? 0),
    repostCount: input.threadsOk
      ? (input.counts?.repostCount ?? 0)
      : (previous?.repostCount ?? 0),
    reactionCount: input.reactionsOk
      ? (input.reactionTotal ?? 0)
      : (previous?.reactionCount ?? 0),
    threadCountsReady,
    reactionCountReady,
    viewerReacted: input.viewerReady
      ? Boolean(input.viewerReacted)
      : (previous?.viewerReacted ?? false),
    amplifyCount: input.amplifyOk
      ? (input.amplifyCount ?? 0)
      : (previous?.amplifyCount ?? 0),
    amplifyCountReady: input.amplifyOk || Boolean(previous?.amplifyCountReady),
    viewerAmplified: input.amplifyOk
      ? Boolean(input.viewerAmplified)
      : (previous?.viewerAmplified ?? false),
    viewerSaved: input.viewerReady
      ? Boolean(input.viewerSaved)
      : (previous?.viewerSaved ?? false),
    viewerReposted:
      input.viewerReady && input.repostsOk
        ? Boolean(input.viewerReposted)
        : (previous?.viewerReposted ?? false),
    viewerRepostId:
      input.viewerReady && input.repostsOk
        ? (input.viewerRepostId ?? null)
        : (previous?.viewerRepostId ?? null),
    viewerRepostGroupId:
      input.viewerReady && input.repostsOk
        ? (input.viewerRepostGroupId ?? null)
        : (previous?.viewerRepostGroupId ?? null),
    viewerFlagsReady: input.viewerReady && input.repostsOk && input.amplifyOk,
    reactionRoll: previous?.reactionRoll ?? 0,
    saveRoll: previous?.saveRoll ?? 0,
    amplifyRoll: previous?.amplifyRoll ?? 0,
    replyRoll: previous?.replyRoll ?? 0,
    shareRoll: previous?.shareRoll ?? 0,
  };
  if (row.viewerAmplified && row.amplifyCountReady) {
    row.amplifyCount = Math.max(row.amplifyCount, 1);
  }
  return row;
}

/**
 * Drop viewer colour / rolls when the wallet changes (including logout).
 * Public counts stay so the row does not flash empty.
 */
export function engagementForAccountChange(
  current: EngagementMap,
  nextAccountId: string | null
): EngagementMap {
  const next: EngagementMap = {};
  const signedOut = nextAccountId == null;
  for (const [key, row] of Object.entries(current)) {
    next[key] = {
      ...row,
      viewerReacted: false,
      viewerAmplified: false,
      viewerSaved: false,
      viewerReposted: false,
      viewerRepostId: null,
      viewerRepostGroupId: null,
      viewerFlagsReady: signedOut,
      reactionRoll: 0,
      saveRoll: 0,
      amplifyRoll: 0,
      replyRoll: 0,
      shareRoll: 0,
    };
  }
  return next;
}

/**
 * Heart moves immediately. The count stays until chain finality (`wait: true`)
 * so a wallet cancel never flashes a number.
 */
export function pendingReactionEngagement(
  previous: PostEngagement,
  applied: boolean
): PostEngagement {
  return {
    ...previous,
    viewerReacted: applied,
  };
}

/** Local like total once the chain confirms the toggle. */
export function reactionCountAfterToggle(
  count: number,
  applied: boolean
): number {
  return Math.max(0, count + (applied ? 1 : -1));
}

/** Count rolls when the like lands on chain — indexer soft-fills elsewhere. */
export function confirmedReactionEngagement(
  previous: PostEngagement,
  applied: boolean
): PostEngagement {
  return {
    ...previous,
    viewerReacted: applied,
    reactionCount: reactionCountAfterToggle(previous.reactionCount, applied),
    reactionCountReady: true,
    reactionRoll: previous.reactionRoll + 1,
  };
}

/** All fields are primitives — identity-preserving merges compare by value. */
function samePostEngagement(a: PostEngagement, b: PostEngagement): boolean {
  return (
    a.replyCount === b.replyCount &&
    a.quoteCount === b.quoteCount &&
    a.repostCount === b.repostCount &&
    a.reactionCount === b.reactionCount &&
    a.viewerReacted === b.viewerReacted &&
    a.amplifyCount === b.amplifyCount &&
    a.viewerAmplified === b.viewerAmplified &&
    a.viewerSaved === b.viewerSaved &&
    a.viewerReposted === b.viewerReposted &&
    a.viewerRepostId === b.viewerRepostId &&
    a.viewerRepostGroupId === b.viewerRepostGroupId &&
    a.viewerFlagsReady === b.viewerFlagsReady &&
    a.amplifyCountReady === b.amplifyCountReady &&
    a.threadCountsReady === b.threadCountsReady &&
    a.reactionCountReady === b.reactionCountReady &&
    a.reactionRoll === b.reactionRoll &&
    a.saveRoll === b.saveRoll &&
    a.amplifyRoll === b.amplifyRoll &&
    a.replyRoll === b.replyRoll &&
    a.shareRoll === b.shareRoll
  );
}

/**
 * Drop keys that left the retain set (in-memory feed list). Fetch still
 * targets the near band — retain stays wider so seed counts are not pruned
 * before scroll-back remounts them.
 */
export function pruneEngagementMap(
  current: EngagementMap,
  retainKeys: ReadonlySet<string>
): EngagementMap {
  let changed = false;
  const next: EngagementMap = {};
  for (const [key, row] of Object.entries(current)) {
    if (retainKeys.has(key)) next[key] = row;
    else changed = true;
  }
  return changed ? next : current;
}

/**
 * Viewer colour or a confirmed local roll — worth parking even when a public
 * count lane is still down (like while likes are failing, then scroll away).
 */
export function engagementHasViewerColour(row: PostEngagement): boolean {
  return (
    row.viewerFlagsReady ||
    row.viewerReacted ||
    row.viewerSaved ||
    row.viewerAmplified ||
    row.viewerReposted ||
    row.reactionRoll > 0 ||
    row.saveRoll > 0 ||
    row.amplifyRoll > 0
  );
}

/**
 * Last-good engagement that survives feed window prune. Seed + this map paint
 * counts and viewer colour on scroll-back in the same frame — never wait for
 * scroll settle or a network round-trip for a row we already knew.
 * Skip unfinished public counts with no viewer colour — a failed likes read
 * must not park a false 0. A like (or save) during that outage still parks.
 */
export function rememberEngagementLastGood(
  store: Map<string, PostEngagement>,
  key: string,
  row: PostEngagement
): void {
  if (engagementNeedsCountSoftFill(row) && !engagementHasViewerColour(row)) {
    return;
  }
  store.set(key, row);
}

/**
 * Soft-fill retry budget resets only when every owed count lane succeeded
 * (and the viewer lane when signed in). A partial success that still owes
 * threads, likes, or amplify must not clear the counter — otherwise clients
 * hammer a down indexer every ~1.2s forever.
 */
export function shouldResetEngagementFetchRetry(input: {
  threadsOk: boolean;
  reactionsOk: boolean;
  amplifyOk: boolean;
  viewerReady: boolean;
}): boolean {
  return (
    input.threadsOk && input.reactionsOk && input.amplifyOk && input.viewerReady
  );
}

const ENGAGEMENT_FETCH_RETRY_STEP_MS = 1_200;
const ENGAGEMENT_FETCH_RETRY_COOLDOWN_MS = 15_000;
const ENGAGEMENT_FETCH_RETRY_CAP = 3;

/**
 * Next soft-fill retry delay. After the cap, enter the 15s cooldown instead
 * of resetting the counter on every partial success.
 */
export function nextEngagementFetchRetry(count: number): {
  nextCount: number;
  delayMs: number;
  cooldown: boolean;
} {
  if (count >= ENGAGEMENT_FETCH_RETRY_CAP) {
    return {
      nextCount: count,
      delayMs: ENGAGEMENT_FETCH_RETRY_COOLDOWN_MS,
      cooldown: true,
    };
  }
  const nextCount = count + 1;
  return {
    nextCount,
    delayMs: ENGAGEMENT_FETCH_RETRY_STEP_MS * nextCount,
    cooldown: false,
  };
}

/**
 * Account switch bumps loadId so a late soft-fill then() for the previous
 * wallet is ignored.
 */
export function engagementLoadIdAfterAccountSwitch(
  previousAccount: string | null,
  nextAccount: string | null,
  loadId: number
): number {
  return previousAccount === nextAccount ? loadId : loadId + 1;
}

/**
 * Resolve the live band for paint. Prefer the live map; fill pruned keys from
 * seed (public counts) + last-good (viewer flags / confirmed bumps) before
 * any effect runs.
 */
export function resolveBandEngagement(input: {
  live: EngagementMap;
  seed: EngagementMap | null;
  lastGood: ReadonlyMap<string, PostEngagement>;
  keys: readonly string[];
}): EngagementMap {
  let changed = false;
  const next: EngagementMap = { ...input.live };
  for (const key of input.keys) {
    // Live band row is authoritative (includes unlike / unrepost optimism).
    if (key in next) continue;
    const good = input.lastGood.get(key);
    const seeded = input.seed?.[key];
    if (seeded && good) {
      const amplifyCountReady =
        good.amplifyCountReady || seeded.amplifyCountReady;
      const threadCountsReady =
        good.threadCountsReady || seeded.threadCountsReady;
      const reactionCountReady =
        good.reactionCountReady || seeded.reactionCountReady;
      const colour =
        !good.viewerFlagsReady && seeded.viewerFlagsReady ? seeded : good;
      next[key] = {
        ...seeded,
        viewerReacted: colour.viewerReacted,
        viewerAmplified: colour.viewerAmplified,
        viewerSaved: colour.viewerSaved,
        viewerReposted: colour.viewerReposted,
        viewerRepostId: colour.viewerRepostId,
        viewerRepostGroupId: colour.viewerRepostGroupId,
        viewerFlagsReady: colour.viewerFlagsReady,
        amplifyCountReady,
        threadCountsReady,
        reactionCountReady,
        replyCount: Math.max(seeded.replyCount, good.replyCount),
        quoteCount: Math.max(seeded.quoteCount, good.quoteCount),
        repostCount: Math.max(seeded.repostCount, good.repostCount),
        reactionCount: mergeReactionCountAfterUnlike(
          good,
          seeded.reactionCount
        ),
        amplifyCount: amplifyCountReady
          ? Math.max(
              good.amplifyCountReady ? good.amplifyCount : 0,
              seeded.amplifyCountReady ? seeded.amplifyCount : 0
            )
          : Math.max(seeded.amplifyCount, good.amplifyCount),
        reactionRoll: good.reactionRoll,
        saveRoll: good.saveRoll,
        amplifyRoll: good.amplifyRoll,
        replyRoll: good.replyRoll,
        shareRoll: good.shareRoll,
      };
      changed = true;
      continue;
    }
    if (seeded) {
      next[key] = seeded;
      changed = true;
      continue;
    }
    if (good) {
      next[key] = good;
      changed = true;
    }
  }
  return changed ? next : input.live;
}

export type ViewerOverlayPatch = {
  viewerReacted: boolean;
  viewerSaved: boolean;
  viewerAmplified: boolean;
  viewerReposted: boolean;
  viewerRepostId: string | null;
  viewerRepostGroupId: string | null;
  /** Public amplify total from the same pass as viewer amplify colour. */
  amplifyCount?: number;
  /** Like total when the soft-fill lane had never succeeded. */
  reactionCount?: number;
};

/**
 * Apply a late viewer-colour read onto a live row without undoing an in-flight
 * or chain-confirmed like/save (or a known unrepost). Amplify colour and total
 * land together when `amplifyCount` is present — never lit fire with no digit.
 */
export function applyViewerOverlayEngagement(
  previous: PostEngagement,
  overlay: ViewerOverlayPatch,
  opts: {
    pendingReaction: boolean;
    pendingSave: boolean;
    unreposted: boolean;
  }
): PostEngagement {
  let viewerReacted = overlay.viewerReacted;
  if (opts.pendingReaction) {
    viewerReacted = previous.viewerReacted;
  } else if (
    previous.reactionRoll > 0 &&
    previous.viewerReacted !== overlay.viewerReacted
  ) {
    viewerReacted = previous.viewerReacted;
  }

  let viewerSaved = overlay.viewerSaved;
  if (opts.pendingSave) {
    viewerSaved = previous.viewerSaved;
  } else if (
    previous.saveRoll > 0 &&
    previous.viewerSaved !== overlay.viewerSaved
  ) {
    viewerSaved = previous.viewerSaved;
  }

  let viewerReposted = overlay.viewerReposted || previous.viewerReposted;
  let viewerRepostId = overlay.viewerRepostId ?? previous.viewerRepostId;
  let viewerRepostGroupId =
    overlay.viewerRepostGroupId ?? previous.viewerRepostGroupId;
  if (opts.unreposted) {
    viewerReposted = false;
    viewerRepostId = null;
    viewerRepostGroupId = null;
  } else if (previous.viewerReposted && !overlay.viewerReposted) {
    viewerReposted = true;
    viewerRepostId = previous.viewerRepostId;
    viewerRepostGroupId = previous.viewerRepostGroupId;
  }

  const viewerAmplified = overlay.viewerAmplified || previous.viewerAmplified;
  let amplifyCount = previous.amplifyCount;
  let amplifyCountReady = previous.amplifyCountReady;
  if (overlay.amplifyCount != null) {
    amplifyCount = Math.max(previous.amplifyCount, overlay.amplifyCount);
    amplifyCountReady = true;
  }
  // Colour implies at least one amplify — never settle 0 + active fire.
  if (viewerAmplified && amplifyCountReady) {
    amplifyCount = Math.max(amplifyCount, 1);
  }

  let reactionCount = previous.reactionCount;
  let reactionCountReady = previous.reactionCountReady;
  if (overlay.reactionCount != null) {
    reactionCount = mergeReactionCountAfterUnlike(
      { ...previous, viewerReacted },
      overlay.reactionCount
    );
    reactionCountReady = true;
  }

  return {
    ...previous,
    viewerReacted,
    viewerSaved,
    viewerAmplified,
    amplifyCount,
    amplifyCountReady,
    reactionCount,
    reactionCountReady,
    viewerReposted,
    viewerRepostId,
    viewerRepostGroupId,
    // Ready only when this pass had a real viewer read — callers gate that.
    viewerFlagsReady: true,
  };
}

/**
 * Merge indexer soft-upgrade into current engagement without clobbering
 * in-flight optimistic reaction/save toggles (or a confirmed amplify/save
 * that the indexer has not caught yet).
 */
export function mergeEngagementSoftUpgrade(
  current: EngagementMap,
  fetched: EngagementMap,
  pendingReactionKeys: ReadonlySet<string>,
  pendingSaveKeys: ReadonlySet<string>,
  unrepostedKeys: ReadonlySet<string> = new Set()
): EngagementMap {
  const merged: EngagementMap = {};
  for (const [key, row] of Object.entries(fetched)) {
    const previous = current[key];
    let next = row;
    // Public-count seed must not wipe known viewer colour.
    if (previous?.viewerFlagsReady && !next.viewerFlagsReady) {
      next = {
        ...next,
        viewerReacted: previous.viewerReacted,
        viewerSaved: previous.viewerSaved,
        viewerAmplified: previous.viewerAmplified,
        viewerReposted: previous.viewerReposted,
        viewerRepostId: previous.viewerRepostId,
        viewerRepostGroupId: previous.viewerRepostGroupId,
        viewerFlagsReady: true,
      };
    } else if (previous?.viewerFlagsReady || next.viewerFlagsReady) {
      next = { ...next, viewerFlagsReady: true };
    }
    if (previous?.amplifyCountReady && !next.amplifyCountReady) {
      next = {
        ...next,
        amplifyCount: previous.amplifyCount,
        amplifyCountReady: true,
      };
    } else if (previous?.amplifyCountReady && next.amplifyCountReady) {
      next = {
        ...next,
        amplifyCount: Math.max(next.amplifyCount, previous.amplifyCount),
      };
    }
    if (previous?.threadCountsReady && !next.threadCountsReady) {
      next = {
        ...next,
        replyCount: previous.replyCount,
        quoteCount: previous.quoteCount,
        repostCount: previous.repostCount,
        threadCountsReady: true,
      };
    } else if (previous?.threadCountsReady && next.threadCountsReady) {
      next = {
        ...next,
        replyCount: Math.max(next.replyCount, previous.replyCount),
        quoteCount: Math.max(next.quoteCount, previous.quoteCount),
        repostCount: Math.max(next.repostCount, previous.repostCount),
      };
    }
    if (previous?.reactionCountReady && !next.reactionCountReady) {
      next = {
        ...next,
        reactionCount: previous.reactionCount,
        reactionCountReady: true,
      };
    } else if (previous?.reactionCountReady && next.reactionCountReady) {
      next = {
        ...next,
        reactionCount: mergeReactionCountAfterUnlike(
          previous,
          next.reactionCount
        ),
      };
    }
    if (
      previous &&
      (pendingReactionKeys.has(key) || isGlobalReactionPending(key))
    ) {
      next = {
        ...next,
        viewerReacted: previous.viewerReacted,
        reactionCount: previous.reactionCount,
      };
    } else if (
      previous &&
      previous.reactionRoll > 0 &&
      previous.viewerReacted !== next.viewerReacted
    ) {
      // After a chain confirm, keep live until the indexer agrees — first
      // colour soft-fill (reactionRoll 0) still applies viewer flags.
      next = {
        ...next,
        viewerReacted: previous.viewerReacted,
        reactionCount: previous.reactionCount,
      };
    } else if (previous?.viewerReacted && next.viewerReacted) {
      // Same liked state: never dip below the confirmed local total.
      next = {
        ...next,
        reactionCount: Math.max(next.reactionCount, previous.reactionCount),
      };
    }
    if (previous && (pendingSaveKeys.has(key) || isGlobalSavePending(key))) {
      next = {
        ...next,
        viewerSaved: previous.viewerSaved,
      };
    } else if (
      previous &&
      previous.saveRoll > 0 &&
      previous.viewerSaved !== next.viewerSaved
    ) {
      // Confirmed save/unsave holds until the indexer agrees.
      next = {
        ...next,
        viewerSaved: previous.viewerSaved,
      };
    }
    if (previous?.viewerAmplified && !next.viewerAmplified) {
      next = {
        ...next,
        viewerAmplified: true,
        amplifyCount: Math.max(next.amplifyCount, previous.amplifyCount),
        amplifyCountReady: true,
      };
    }
    if (previous && next.replyCount < previous.replyCount) {
      next = {
        ...next,
        replyCount: previous.replyCount,
      };
    }
    if (previous && next.quoteCount < previous.quoteCount) {
      next = {
        ...next,
        quoteCount: previous.quoteCount,
      };
    }
    if (unrepostedKeys.has(key) && next.viewerReposted) {
      next = {
        ...next,
        viewerReposted: false,
        viewerRepostId: null,
        viewerRepostGroupId: null,
        repostCount: Math.min(next.repostCount, previous?.repostCount ?? 0),
      };
    } else if (previous?.viewerReposted && !next.viewerReposted) {
      next = {
        ...next,
        viewerReposted: true,
        viewerRepostId: previous.viewerRepostId,
        viewerRepostGroupId: previous.viewerRepostGroupId,
        repostCount: Math.max(next.repostCount, previous.repostCount),
      };
    }
    if (!previous) {
      merged[key] = next;
      continue;
    }
    const candidate: PostEngagement = {
      ...next,
      reactionRoll: previous.reactionRoll,
      saveRoll: previous.saveRoll,
      amplifyRoll: previous.amplifyRoll,
      replyRoll: previous.replyRoll,
      shareRoll: previous.shareRoll,
    };
    /*
     * Keep the previous object when nothing actually changed — memoized
     * cards key off this identity, and an indexer refetch must not
     * re-render every card whose counts came back identical.
     */
    merged[key] = samePostEngagement(candidate, previous)
      ? previous
      : candidate;
  }
  return merged;
}

const EMPTY_LAST_GOOD: ReadonlyMap<string, PostEngagement> = new Map();

function engagementLastGoodKeys(
  posts: readonly PostRow[],
  retainPosts?: readonly PostRow[]
): string[] {
  const keys = new Set<string>();
  for (const post of retainPosts ?? posts) keys.add(postKey(post));
  for (const post of posts) keys.add(postKey(post));
  return [...keys];
}

function rememberViewerEngagement(
  viewer: string | null,
  key: string,
  row: PostEngagement
): void {
  if (engagementNeedsCountSoftFill(row) && !engagementHasViewerColour(row)) {
    return;
  }
  writeEngagementLastGood(viewer, key, row);
}

function globalEngagementSnapshot(version: number) {
  return { version, rows: copyGlobalPostEngagementMap() };
}

/** Fill a live map from a new seed and upgrade rows it already holds. */
function foldEngagementSeed(
  prev: EngagementMap,
  seed: EngagementMap,
  lastGood: ReadonlyMap<string, PostEngagement>,
  pending: {
    reactions: Set<string>;
    saves: Set<string>;
    unreposted: Set<string>;
  }
): { map: EngagementMap; upgraded: EngagementMap } {
  const seedKeys = Object.keys(seed);
  if (seedKeys.length === 0) return { map: prev, upgraded: {} };
  const filled = resolveBandEngagement({
    live: prev,
    seed,
    lastGood,
    keys: seedKeys,
  });
  const upgraded = mergeEngagementSoftUpgrade(
    filled,
    seed,
    pending.reactions,
    pending.saves,
    pending.unreposted
  );
  let changed = filled !== prev;
  const next: EngagementMap = { ...filled };
  for (const [key, row] of Object.entries(upgraded)) {
    if (next[key] !== row) {
      next[key] = row;
      changed = true;
    }
  }
  return { map: changed ? next : prev, upgraded };
}

/**
 * Batched engagement state (reply/quote/reaction/amplify/save + viewer flags)
 * for a list of visible posts, plus optimistic reaction / save toggles.
 * Reaction and save writes use `wait: true` so the faded pending state lasts
 * until chain confirmation (icons still flip immediately — not pulsing dots).
 * `initial` + public fields on `retainPosts`/`posts` seed counts on first
 * paint (every caller — home, discover, portfolio). Overlay loads viewer
 * colour without scroll-cancel; last-good keeps both across prune.
 * `posts` = near fetch band; `retainPosts` = full list so prune follows trim.
 */
export function usePostEngagement(
  posts: PostRow[],
  opts: {
    initial?: EngagementMap | null;
    /** Keys that must stay in the live map — usually the full feed list. */
    retainPosts?: readonly PostRow[];
    onError?: (message: string) => void;
  } = {}
) {
  const { accountId, isConnected, connect } = useAppWallet();
  const { getClient } = useAppOnSocialClient();
  const retainPosts = opts.retainPosts;
  const seedPosts = retainPosts ?? posts;
  const seededInitial = useMemo(
    () => fillEngagementSeedFromFeedRows(opts.initial ?? null, seedPosts),
    [opts.initial, seedPosts]
  );
  const [engagement, setEngagement] = useState<EngagementMap>(() =>
    foldGlobalPostEngagement(seededInitial)
  );
  const [pendingReactionKeys, setPendingReactionKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [pendingSaveKeys, setPendingSaveKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [unrepostedKeys, setUnrepostedKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [pendingShareKeys, setPendingShareKeys] = useState<Set<string>>(
    () => new Set()
  );
  /** Same-tab bus — feed ↔ open post share optimistic/confirmed toggles. */
  const [globalEngagementSync, setGlobalEngagementSync] = useState(() =>
    globalEngagementSnapshot(getGlobalPostEngagementVersion())
  );
  const pendingReactionKeysRef = useRef(pendingReactionKeys);
  const pendingSaveKeysRef = useRef(pendingSaveKeys);
  const unrepostedKeysRef = useRef(unrepostedKeys);
  const pendingShareKeysRef = useRef(pendingShareKeys);
  const engagementRef = useRef(engagement);
  const loadIdRef = useRef(0);
  const initialRef = useRef<EngagementMap | null>(seededInitial);
  const viewerOverlayRef = useRef<{
    accountId: string;
    keys: Set<string>;
  } | null>(null);
  const [engagementAccount, setEngagementAccount] = useState<string | null>(
    accountId ?? null
  );
  const lastGoodAccountRef = useRef<string | null>(accountId ?? null);
  /** After a switch, the seed still belongs to the previous viewer. */
  const [stripSeedViewerFlags, setStripSeedViewerFlags] = useState(false);
  const [fetchRetryEpoch, setFetchRetryEpoch] = useState(0);
  const fetchRetryCountRef = useRef(0);
  const fetchRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleFetchRetry = () => {
    if (fetchRetryTimerRef.current) return;
    const step = nextEngagementFetchRetry(fetchRetryCountRef.current);
    fetchRetryCountRef.current = step.nextCount;
    fetchRetryTimerRef.current = setTimeout(() => {
      fetchRetryTimerRef.current = null;
      if (step.cooldown) {
        fetchRetryCountRef.current = 0;
      }
      setFetchRetryEpoch((epoch) => epoch + 1);
    }, step.delayMs);
  };
  const viewerAccount = accountId ?? null;
  const accountSwitched = engagementAccount !== viewerAccount;
  const lastGoodKeys = engagementLastGoodKeys(posts, retainPosts);
  const lastGoodSignature = lastGoodKeys.join('\n');
  const lastGood = useMemo(
    () =>
      accountSwitched
        ? EMPTY_LAST_GOOD
        : snapshotEngagementLastGood(viewerAccount, lastGoodKeys),
    // lastGoodKeys is derived from lastGoodSignature.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accountSwitched, viewerAccount, lastGoodSignature]
  );
  if (accountSwitched) {
    setEngagementAccount(viewerAccount);
    setStripSeedViewerFlags(true);
    setPendingReactionKeys(new Set());
    setPendingSaveKeys(new Set());
    setUnrepostedKeys(new Set());
    setPendingShareKeys(new Set());
    setEngagement((prev) => engagementForAccountChange(prev, viewerAccount));
  }
  const paintSeed =
    stripSeedViewerFlags && seededInitial
      ? engagementForAccountChange(seededInitial, viewerAccount)
      : seededInitial;

  useEffect(() => {
    return subscribeGlobalPostEngagement(() => {
      setGlobalEngagementSync(
        globalEngagementSnapshot(getGlobalPostEngagementVersion())
      );
    });
  }, []);
  const incomingInitial = paintSeed;
  const onErrorRef = useRef(opts.onError);

  const targets = useMemo(
    () =>
      posts.map((post) => ({
        key: postKey(post),
        path: postContentPath(post),
        owner: post.accountId,
        postId: post.postId,
      })),
    [posts]
  );
  const targetsRef = useRef(targets);
  useLayoutEffect(() => {
    if (lastGoodAccountRef.current !== viewerAccount) {
      // Invalidate in-flight soft-fills so a late then() cannot paint the
      // previous wallet's likes onto this account.
      loadIdRef.current = engagementLoadIdAfterAccountSwitch(
        lastGoodAccountRef.current,
        viewerAccount,
        loadIdRef.current
      );
      lastGoodAccountRef.current = viewerAccount;
      viewerOverlayRef.current = null;
      fetchRetryCountRef.current = 0;
      if (fetchRetryTimerRef.current) {
        clearTimeout(fetchRetryTimerRef.current);
        fetchRetryTimerRef.current = null;
      }
    }
    pendingReactionKeysRef.current = pendingReactionKeys;
    pendingSaveKeysRef.current = pendingSaveKeys;
    unrepostedKeysRef.current = unrepostedKeys;
    pendingShareKeysRef.current = pendingShareKeys;
    engagementRef.current = engagement;
    onErrorRef.current = opts.onError;
    targetsRef.current = targets;
    if (initialRef.current !== incomingInitial) {
      initialRef.current = incomingInitial;
      const pending = {
        reactions: pendingReactionKeys,
        saves: pendingSaveKeys,
        unreposted: unrepostedKeys,
      };
      const store = snapshotEngagementLastGood(
        viewerAccount,
        Object.keys(incomingInitial ?? {})
      );
      const folded = foldEngagementSeed(
        engagement,
        incomingInitial,
        store,
        pending
      );
      for (const [key, row] of Object.entries(folded.upgraded)) {
        rememberViewerEngagement(viewerAccount, key, row);
      }
      // Essay actions pass a new array each paint. Only publish a real change.
      if (folded.map !== engagement) {
        engagementRef.current = folded.map;
        setEngagement(
          (prev) =>
            foldEngagementSeed(prev, incomingInitial, store, pending).map
        );
      }
    }
  }, [
    viewerAccount,
    pendingReactionKeys,
    pendingSaveKeys,
    unrepostedKeys,
    pendingShareKeys,
    engagement,
    opts.onError,
    targets,
    incomingInitial,
  ]);
  const targetsSignature = useMemo(
    () => targets.map((t) => t.path).join('\n') + `\n@${accountId ?? ''}`,
    [targets, accountId]
  );
  const retainKeys = useMemo(() => {
    const rows = retainPosts ?? posts;
    return new Set(rows.map((post) => postKey(post)));
  }, [retainPosts, posts]);
  const retainSignature = useMemo(
    () => [...retainKeys].join('\n'),
    [retainKeys]
  );

  // Bound the map to the feed list (retain), not only the near fetch band.
  useEffect(() => {
    setEngagement((current) => {
      for (const [key, row] of Object.entries(current)) {
        if (!retainKeys.has(key)) {
          rememberViewerEngagement(lastGoodAccountRef.current, key, row);
        }
      }
      return pruneEngagementMap(current, retainKeys);
    });
    const overlay = viewerOverlayRef.current;
    if (!overlay) return;
    for (const key of [...overlay.keys]) {
      if (!retainKeys.has(key)) overlay.keys.delete(key);
    }
  }, [retainSignature, retainKeys]);

  useEffect(() => {
    if (targets.length === 0) {
      return;
    }

    const lastGood = snapshotEngagementLastGood(
      lastGoodAccountRef.current,
      targets.map((target) => target.key)
    );
    const seed = initialRef.current;
    const known = engagementRef.current;
    // Soft-fill until each public-count lane is ready — a failed likes
    // (or threads) read must not lock a false 0 and leave the filter.
    const missing = targets.filter((target) => {
      const row =
        known[target.key] ?? seed?.[target.key] ?? lastGood.get(target.key);
      return engagementNeedsCountSoftFill(row);
    });
    const overlayFor =
      accountId == null
        ? []
        : (() => {
            const done = viewerOverlayRef.current;
            if (!done || done.accountId !== accountId) return targets;
            return targets.filter((target) => !done.keys.has(target.key));
          })();

    const rememberOverlay = (rows: typeof targets) => {
      if (!accountId || rows.length === 0) return;
      const done = viewerOverlayRef.current;
      const keys =
        done && done.accountId === accountId ? done.keys : new Set<string>();
      for (const row of rows) keys.add(row.key);
      viewerOverlayRef.current = { accountId, keys };
    };

    // Warm live map from seed + last-good before any network (scroll-back).
    if (seed || lastGood.size > 0) {
      setEngagement((current) =>
        resolveBandEngagement({
          live: current,
          seed,
          lastGood,
          keys: targets.map((target) => target.key),
        })
      );
    }

    const client = createReadOnlyOnSocialClient();

    // Public amplify totals when the feed row omitted them (signed-out too).
    // Signed-in overlay keys fetch counts in that batch — skip a double read.
    const overlayKeySet = new Set(overlayFor.map((target) => target.key));
    const amplifyFillFor = targets.filter((target) => {
      const row =
        known[target.key] ?? seed?.[target.key] ?? lastGood.get(target.key);
      if (row == null || row.amplifyCountReady) return false;
      if (accountId && overlayKeySet.has(target.key)) return false;
      return true;
    });
    if (amplifyFillFor.length > 0) {
      const fillRows = amplifyFillFor;
      const fillPaths = fillRows.map((target) => target.path);
      const fillAccountId = accountId ?? null;
      void client.query.socialSpend
        .amplifyCountsForPostPaths(
          fillPaths,
          fillAccountId ? { viewer: fillAccountId } : {}
        )
        .then((amplifyCounts) => {
          if (
            !shouldApplyAmplifyCountFill(
              lastGoodAccountRef.current,
              fillAccountId
            )
          ) {
            return;
          }
          setEngagement((current) => {
            let changed = false;
            const next: EngagementMap = { ...current };
            for (const target of fillRows) {
              if (!targetsRef.current.some((row) => row.key === target.key)) {
                continue;
              }
              const previous = current[target.key];
              if (!previous || previous.amplifyCountReady) continue;
              const amplify = amplifyCounts[target.path];
              const amplifyCount = Math.max(
                amplify?.amplifyCount ?? 0,
                previous.viewerAmplified || amplify?.viewerAmplified ? 1 : 0
              );
              const row: PostEngagement = {
                ...previous,
                amplifyCount,
                amplifyCountReady: true,
                viewerAmplified:
                  previous.viewerAmplified || Boolean(amplify?.viewerAmplified),
              };
              if (samePostEngagement(previous, row)) continue;
              next[target.key] = row;
              rememberViewerEngagement(
                lastGoodAccountRef.current,
                target.key,
                row
              );
              changed = true;
            }
            return changed ? next : current;
          });
        })
        .catch(() => {
          scheduleFetchRetry();
        });
    }

    // Counts already on the row stay. A signed-in viewer only picks up
    // their own like, save, and repost — a recount would roll the numbers.
    // Overlay must not use loadId cancel: scroll thrash was dropping colour.
    const missingKeys = new Set(missing.map((target) => target.key));
    const overlayRows = overlayFor.filter(
      (target) => !missingKeys.has(target.key)
    );
    if (overlayRows.length > 0 && accountId) {
      const viewerId = accountId;
      const { countPaths } = partitionOverlayAmplifyPaths(
        overlayRows,
        engagementRef.current
      );
      const countPathSet = new Set(countPaths);
      void loadViewerOverlays(client, viewerId, overlayRows, (target) =>
        countPathSet.has(target.path)
      ).then(
        (overlays) => {
          if (lastGoodAccountRef.current !== viewerId) return;
          // Rows still missing counts own the retry budget on this pass.
          if (missing.length === 0) fetchRetryCountRef.current = 0;
          const liveKeys = new Set(targetsRef.current.map((row) => row.key));
          const painted = overlayRows.filter((target) =>
            liveKeys.has(target.key)
          );
          rememberOverlay(painted);
          setEngagement((current) => {
            let changed = false;
            const next: EngagementMap = { ...current };
            const pendingReactions = pendingReactionKeysRef.current;
            const pendingSaves = pendingSaveKeysRef.current;
            const unreposted = unrepostedKeysRef.current;
            for (const target of painted) {
              const previous = current[target.key];
              const overlay = overlays[target.key];
              if (!previous || !overlay) continue;
              const { amplifyCount, reactionCount, ...flags } = overlay;
              const row = applyViewerOverlayEngagement(
                previous,
                {
                  ...flags,
                  ...(previous.amplifyCountReady || amplifyCount == null
                    ? {}
                    : { amplifyCount }),
                  ...(previous.reactionCountReady ? {} : { reactionCount }),
                },
                {
                  pendingReaction:
                    pendingReactions.has(target.key) ||
                    isGlobalReactionPending(target.key),
                  pendingSave:
                    pendingSaves.has(target.key) ||
                    isGlobalSavePending(target.key),
                  unreposted: unreposted.has(target.key),
                }
              );
              if (samePostEngagement(previous, row)) continue;
              next[target.key] = row;
              rememberViewerEngagement(
                lastGoodAccountRef.current,
                target.key,
                row
              );
              changed = true;
            }
            return changed ? next : current;
          });
        },
        () => {
          if (lastGoodAccountRef.current !== viewerId) return;
          // Do not mark overlay done — failed amplify/repost must retry.
          scheduleFetchRetry();
        }
      );
    }
    if (missing.length === 0) return;

    const loadId = ++loadIdRef.current;
    const pending = missing;

    void loadEngagementFetches(client, accountId ?? null, pending).then(
      (fetched) => {
        if (loadIdRef.current !== loadId) return;
        const rows = Object.values(fetched);
        if (
          rows.every(
            (row) => !row.threadsOk && !row.reactionsOk && !row.amplifyOk
          )
        ) {
          scheduleFetchRetry();
          return;
        }

        const liveKeys = new Set(targetsRef.current.map((row) => row.key));
        const next: EngagementMap = {};
        const overlayPainted: typeof pending = [];
        const complete: EngagementMap = {};
        let needsRetry = false;
        for (const target of pending) {
          if (!liveKeys.has(target.key)) continue;
          const read = fetched[target.key];
          if (!read) {
            needsRetry = true;
            continue;
          }
          const viewerReady = accountId
            ? read.reactionsOk && read.savesOk
            : true;
          const repostsOk = !accountId || read.repostsOk;
          if (
            !shouldResetEngagementFetchRetry({
              threadsOk: read.threadsOk,
              reactionsOk: read.reactionsOk,
              amplifyOk: read.amplifyOk,
              viewerReady,
            })
          ) {
            needsRetry = true;
          }
          const row = engagementFromPartialFetch({
            previous: engagementRef.current[target.key],
            threadsOk: read.threadsOk,
            reactionsOk: read.reactionsOk,
            amplifyOk: read.amplifyOk,
            viewerReady,
            repostsOk,
            counts: read.counts,
            reactionTotal: read.reactionTotal,
            viewerReacted: read.viewerReacted,
            amplifyCount: read.amplifyCount,
            viewerAmplified: read.viewerAmplified,
            viewerSaved: read.viewerSaved,
            viewerReposted: read.viewerReposted,
            viewerRepostId: read.viewerRepostId,
            viewerRepostGroupId: read.viewerRepostGroupId,
          });
          next[target.key] = row;
          rememberViewerEngagement(lastGoodAccountRef.current, target.key, row);
          if (engagementNeedsCountSoftFill(row)) {
            needsRetry = true;
          }
          if (row.viewerFlagsReady) {
            overlayPainted.push(target);
            if (read.amplifyOk && repostsOk) complete[target.key] = row;
          } else if (accountId) needsRetry = true;
        }
        if (needsRetry) {
          scheduleFetchRetry();
        } else {
          fetchRetryCountRef.current = 0;
        }
        if (accountId && overlayPainted.length > 0) {
          rememberOverlay(overlayPainted);
          rememberViewerOverlays(accountId, complete);
        }
        setEngagement((current) => ({
          ...current,
          ...mergeEngagementSoftUpgrade(
            current,
            next,
            pendingReactionKeysRef.current,
            pendingSaveKeysRef.current,
            unrepostedKeysRef.current
          ),
        }));
        setUnrepostedKeys((current) => {
          if (current.size === 0) return current;
          const nextKeys = new Set(current);
          for (const target of pending) {
            if (
              nextKeys.has(target.key) &&
              !fetched[target.key]?.viewerReposted
            ) {
              nextKeys.delete(target.key);
            }
          }
          return nextKeys;
        });
      }
    );
    return () => {
      if (fetchRetryTimerRef.current) {
        clearTimeout(fetchRetryTimerRef.current);
        fetchRetryTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetsSignature, fetchRetryEpoch]);

  const toggleReaction = useCallback(
    async (post: PostRow) => {
      const key = postKey(post);
      if (
        pendingReactionKeysRef.current.has(key) ||
        isGlobalReactionPending(key)
      ) {
        return;
      }

      if (!isConnected || !accountId) {
        await connect();
        return;
      }

      const viewerId = accountId;
      /* Read through refs so this callback's identity survives engagement
       * updates — a like on one card must not re-render every other card. */
      const previous = engagementRef.current[key] ?? EMPTY_POST_ENGAGEMENT;
      // Signed-in colour not painted yet — never invert a grey heart.
      if (!previous.viewerFlagsReady) return;
      const applied = !previous.viewerReacted;

      publishPendingKeys(
        pendingReactionKeysRef,
        setPendingReactionKeys,
        (next) => {
          next.add(key);
        }
      );
      setGlobalReactionPending(key, true);
      const pending = pendingReactionEngagement(previous, applied);
      rememberViewerEngagement(lastGoodAccountRef.current, key, pending);
      publishGlobalPostEngagement(key, pending);
      setEngagement((current) => ({
        ...current,
        [key]: pending,
      }));

      try {
        const { client } = await getClient();
        await client.reactions.toggle(
          { author: post.accountId, postId: post.postId },
          DEFAULT_REACTION_KIND,
          { viewer: viewerId, wait: true }
        );
        // Account switched mid-flight — do not confirm onto the new viewer.
        if (
          !shouldApplyViewerToggleConfirm(lastGoodAccountRef.current, viewerId)
        ) {
          return;
        }
        // Chain finality is confirm — roll the count; indexer soft-fills later.
        const live = engagementRef.current[key] ?? previous;
        const row = confirmedReactionEngagement(
          { ...live, reactionCount: previous.reactionCount },
          applied
        );
        rememberViewerEngagement(lastGoodAccountRef.current, key, row);
        publishGlobalPostEngagement(key, row);
        setEngagement((current) => ({ ...current, [key]: row }));
      } catch (cause) {
        if (
          !shouldApplyViewerToggleConfirm(lastGoodAccountRef.current, viewerId)
        ) {
          return;
        }
        rememberViewerEngagement(lastGoodAccountRef.current, key, previous);
        publishGlobalPostEngagement(key, previous);
        setEngagement((current) => ({ ...current, [key]: previous }));
        if (!isWalletUserCancellation(cause)) {
          onErrorRef.current?.(
            emptyCopyWhenOffline('Could not update this like.')
          );
        }
      } finally {
        if (
          shouldApplyViewerToggleConfirm(lastGoodAccountRef.current, viewerId)
        ) {
          setGlobalReactionPending(key, false);
          publishPendingKeys(
            pendingReactionKeysRef,
            setPendingReactionKeys,
            (next) => {
              next.delete(key);
            }
          );
        }
      }
    },
    [accountId, connect, getClient, isConnected]
  );

  const toggleSave = useCallback(
    async (post: PostRow) => {
      const key = postKey(post);
      if (pendingSaveKeysRef.current.has(key) || isGlobalSavePending(key)) {
        return;
      }

      if (!isConnected || !accountId) {
        await connect();
        return;
      }

      const viewerId = accountId;
      const previous = engagementRef.current[key] ?? EMPTY_POST_ENGAGEMENT;
      if (!previous.viewerFlagsReady) return;
      const applied = !previous.viewerSaved;
      const contentPath = postContentPath(post);

      publishPendingKeys(pendingSaveKeysRef, setPendingSaveKeys, (next) => {
        next.add(key);
      });
      setGlobalSavePending(key, true);
      const pending = { ...previous, viewerSaved: applied };
      rememberViewerEngagement(lastGoodAccountRef.current, key, pending);
      publishGlobalPostEngagement(key, pending);
      setEngagement((current) => ({
        ...current,
        [key]: pending,
      }));

      try {
        const { client } = await getClient();
        // Use content path string so guild posts save under the same key
        // engagement membership checks against.
        await client.saves.toggle(contentPath, {
          viewer: viewerId,
          wait: true,
        });
        if (
          !shouldApplyViewerToggleConfirm(lastGoodAccountRef.current, viewerId)
        ) {
          return;
        }
        const live = engagementRef.current[key] ?? previous;
        const row = {
          ...live,
          viewerSaved: applied,
          saveRoll: live.saveRoll + 1,
        };
        rememberViewerEngagement(lastGoodAccountRef.current, key, row);
        publishGlobalPostEngagement(key, row);
        setEngagement((current) => ({ ...current, [key]: row }));
      } catch (cause) {
        if (
          !shouldApplyViewerToggleConfirm(lastGoodAccountRef.current, viewerId)
        ) {
          return;
        }
        rememberViewerEngagement(lastGoodAccountRef.current, key, previous);
        publishGlobalPostEngagement(key, previous);
        setEngagement((current) => ({ ...current, [key]: previous }));
        if (!isWalletUserCancellation(cause)) {
          onErrorRef.current?.(
            emptyCopyWhenOffline('Could not update this save.')
          );
        }
      } finally {
        if (
          shouldApplyViewerToggleConfirm(lastGoodAccountRef.current, viewerId)
        ) {
          setGlobalSavePending(key, false);
          publishPendingKeys(pendingSaveKeysRef, setPendingSaveKeys, (next) => {
            next.delete(key);
          });
        }
      }
    },
    [accountId, connect, getClient, isConnected]
  );

  const confirmAmplify = useCallback(
    (post: PostRow, detail: { signerId: string }) => {
      if (
        !shouldApplyViewerToggleConfirm(
          lastGoodAccountRef.current,
          detail.signerId
        )
      ) {
        return;
      }
      const key = postKey(post);
      const previous = engagementRef.current[key] ?? EMPTY_POST_ENGAGEMENT;
      const row = confirmedAmplifyEngagement(previous);
      rememberViewerEngagement(lastGoodAccountRef.current, key, row);
      publishGlobalPostEngagement(key, row);
      setEngagement((current) => ({ ...current, [key]: row }));
      // Invalidate Hot session snapshots — leave/return soft-refetches rank
      // without scrolling the reader to the boosted card.
      recordViewerAmplifyConfirmed(post.accountId);
    },
    []
  );

  const confirmRepost = useCallback(
    (
      post: PostRow,
      viewerRepost: { postId: string; groupId?: string | null }
    ) => {
      const key = postKey(post);
      setUnrepostedKeys((current) => {
        if (!current.has(key)) return current;
        const next = new Set(current);
        next.delete(key);
        return next;
      });
      const previous = engagementRef.current[key] ?? EMPTY_POST_ENGAGEMENT;
      const row = previous.viewerReposted
        ? {
            ...previous,
            viewerRepostId: viewerRepost.postId,
            viewerRepostGroupId: viewerRepost.groupId ?? null,
          }
        : {
            ...previous,
            viewerReposted: true,
            viewerRepostId: viewerRepost.postId,
            viewerRepostGroupId: viewerRepost.groupId ?? null,
            repostCount: previous.repostCount + 1,
            shareRoll: previous.shareRoll + 1,
          };
      rememberViewerEngagement(lastGoodAccountRef.current, key, row);
      publishGlobalPostEngagement(key, row);
      setEngagement((current) => ({ ...current, [key]: row }));
    },
    []
  );

  const confirmUnrepost = useCallback((post: PostRow) => {
    const key = postKey(post);
    setUnrepostedKeys((current) => new Set(current).add(key));
    const previous = engagementRef.current[key] ?? EMPTY_POST_ENGAGEMENT;
    if (!previous.viewerReposted) return;
    const row: PostEngagement = {
      ...previous,
      viewerReposted: false,
      viewerRepostId: null,
      viewerRepostGroupId: null,
      repostCount: Math.max(0, previous.repostCount - 1),
      shareRoll: previous.shareRoll + 1,
    };
    rememberViewerEngagement(lastGoodAccountRef.current, key, row);
    publishGlobalPostEngagement(key, row);
    setEngagement((current) => ({ ...current, [key]: row }));
  }, []);

  const confirmQuote = useCallback((post: PostRow) => {
    const key = postKey(post);
    const previous = engagementRef.current[key] ?? EMPTY_POST_ENGAGEMENT;
    const row = {
      ...previous,
      quoteCount: previous.quoteCount + 1,
      shareRoll: previous.shareRoll + 1,
    };
    publishGlobalPostEngagement(key, row);
    setEngagement((current) => ({ ...current, [key]: row }));
  }, []);

  const confirmReply = useCallback((post: PostRow) => {
    const key = postKey(post);
    // Feed + each open sheet subscribe — skip maps that never loaded this
    // parent so a reply does not copy a large unrelated engagement object.
    if (!Object.prototype.hasOwnProperty.call(engagementRef.current, key)) {
      return;
    }
    const previous = engagementRef.current[key] ?? EMPTY_POST_ENGAGEMENT;
    const row = {
      ...previous,
      replyCount: previous.replyCount + 1,
      replyRoll: previous.replyRoll + 1,
    };
    publishGlobalPostEngagement(key, row);
    setEngagement((current) => {
      if (!Object.prototype.hasOwnProperty.call(current, key)) return current;
      return { ...current, [key]: row };
    });
  }, []);

  useEffect(() => {
    const offQuote = subscribePersonalQuoteConfirmed(confirmQuote);
    const offReply = subscribePersonalReplyConfirmed(({ parent }) => {
      confirmReply(parent);
    });
    return () => {
      offQuote();
      offReply();
    };
  }, [confirmQuote, confirmReply]);

  /* Memoized cards compare the pending result, not this function's identity.
   * Read the pending state from this render so the finish paint is not stuck
   * on a ref that layout has not copied yet. */
  const isReactionPending = useCallback(
    (post: PostRow) => {
      const key = postKey(post);
      return pendingReactionKeys.has(key) || isGlobalReactionPending(key);
    },
    [pendingReactionKeys]
  );

  const isSavePending = useCallback(
    (post: PostRow) => {
      const key = postKey(post);
      return pendingSaveKeys.has(key) || isGlobalSavePending(key);
    },
    [pendingSaveKeys]
  );

  const isSharePending = useCallback(
    (post: PostRow) => {
      const key = postKey(post);
      return pendingShareKeys.has(key) || isGlobalSharePending(key);
    },
    [pendingShareKeys]
  );

  const withSharePending = useCallback(
    async <T>(
      post: PostRow,
      task: () => Promise<T>
    ): Promise<T | undefined> => {
      const key = postKey(post);
      if (pendingShareKeysRef.current.has(key) || isGlobalSharePending(key)) {
        return undefined;
      }
      publishPendingKeys(pendingShareKeysRef, setPendingShareKeys, (next) => {
        next.add(key);
      });
      setGlobalSharePending(key, true);
      try {
        return await task();
      } finally {
        setGlobalSharePending(key, false);
        publishPendingKeys(pendingShareKeysRef, setPendingShareKeys, (next) => {
          next.delete(key);
        });
      }
    },
    []
  );

  /*
   * Same-frame band paint: seed + last-good fill pruned keys before effects.
   * Scroll must not blank counts or active colour until a fetch settles.
   */
  const paintedEngagement = useMemo(
    () =>
      foldGlobalPostEngagement(
        resolveBandEngagement({
          live: engagement,
          seed: incomingInitial,
          lastGood,
          keys: targets.map((target) => target.key),
        }),
        globalEngagementSync.version === getGlobalPostEngagementVersion()
          ? globalEngagementSync.rows
          : copyGlobalPostEngagementMap()
      ),
    [engagement, targets, incomingInitial, lastGood, globalEngagementSync]
  );

  return {
    engagement: paintedEngagement,
    toggleReaction,
    toggleSave,
    isReactionPending,
    isSavePending,
    isSharePending,
    withSharePending,
    confirmAmplify,
    confirmRepost,
    confirmUnrepost,
  };
}

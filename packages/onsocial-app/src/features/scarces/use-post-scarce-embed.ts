'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { PostRow, PostScarceEmbed } from '@onsocial/sdk';
import { findLiveListingForPost } from '@/features/market/market-listings';
import {
  getScarceEmbedOverride,
  getScarceEmbedSeed,
  markScarceEmbedFetchSettled,
  pendingScarceEmbedBatch,
  postScarceKey,
  reconcileScarceEmbedFromApi,
  rememberScarceEmbedFetch,
  resolveScarceEmbed,
  POST_EMBED_PREFETCH_ROOT_MARGIN,
  scarceEmbedCommercePaintReady,
  setScarceEmbedOverride,
  subscribeScarceEmbedLedger,
  trackScarceEmbedBatch,
} from '@/features/scarces/scarce-embed-ledger';
import { observePostEmbedPrefetch } from '@/features/scarces/post-embed-prefetch';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  hydrateLazyScarceEmbedsForPosts,
  type PostScarceEmbedMap,
  type ScarceEmbedPost,
} from '@/lib/feed-paint-hydrate';

export type PostScarceEmbedStatus = 'idle' | 'loading' | 'ready' | 'error';

const RECONCILE_RETRY_MS = [2_000, 5_000] as const;

const CARD_BATCH_MS = 32;
const CARD_BATCH_LIMIT = 40;

let client: ReturnType<typeof createReadOnlyOnSocialClient> | null = null;
let queued: {
  posts: ScarceEmbedPost[];
  read: Promise<PostScarceEmbedMap>;
} | null = null;

function scarceClient() {
  client ??= createReadOnlyOnSocialClient();
  return client;
}

/** Cards without a page seed share one read per frame. */
function readCardScarceEmbed(
  key: string,
  post: ScarceEmbedPost,
  fresh: boolean
): Promise<PostScarceEmbed> {
  const pending = fresh ? undefined : pendingScarceEmbedBatch(key);
  const read = pending ?? queueCardScarceEmbed(key, post);
  return read.then((map) => {
    const embed = map[key];
    if (!embed) throw new Error('Scarce embed read failed');
    return embed;
  });
}

function queueCardScarceEmbed(
  key: string,
  post: ScarceEmbedPost
): Promise<PostScarceEmbedMap> {
  if (!queued || queued.posts.length >= CARD_BATCH_LIMIT) {
    const posts: ScarceEmbedPost[] = [];
    const read = new Promise<PostScarceEmbedMap>((resolve, reject) => {
      window.setTimeout(() => {
        if (queued?.posts === posts) queued = null;
        hydrateLazyScarceEmbedsForPosts(scarceClient(), posts).then(
          resolve,
          reject
        );
      }, CARD_BATCH_MS);
    });
    queued = { posts, read };
  }
  queued.posts.push(post);
  trackScarceEmbedBatch([key], queued.read);
  return queued.read;
}

/**
 * Resolves post scarce CTAs. SSR / page / remembered seeds paint immediately;
 * quiet indexer refresh runs inside the prefetch band (or `force` — author ⋮).
 * Fetches land in the ledger so recycled cards remount without a pop.
 * Optimistic overrides win until the indexer catches up. RPC stays at buy.
 */
export function usePostScarceEmbed(
  post: PostRow,
  opts: { enabled?: boolean; force?: boolean } = {}
) {
  const enabled = opts.enabled !== false;
  const force = Boolean(opts.force);
  const key = postScarceKey(post.accountId, post.postId);
  const rootRef = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [retryState, setRetryState] = useState({ key: '', count: 0 });
  const retryKey = retryState.key === key ? retryState.count : 0;
  const bumpRetry = useCallback(
    () =>
      setRetryState((current) => ({
        key,
        count: current.key === key ? current.count + 1 : 1,
      })),
    [key]
  );

  const override = useSyncExternalStore(
    subscribeScarceEmbedLedger,
    () => getScarceEmbedOverride(key),
    () => null
  );
  const seed = useSyncExternalStore(
    subscribeScarceEmbedLedger,
    () => getScarceEmbedSeed(key),
    () => getScarceEmbedSeed(key)
  );

  // Skip when seed settled (ask ready, or confirmed `none`). force / override
  // still refresh. Do not treat `none` as "needs fill" — that re-fetched every
  // plain post and parked a loading seat under the engagement row.
  const shouldFetch =
    enabled &&
    (force || inView || retryKey > 0) &&
    (force ||
      retryKey > 0 ||
      Boolean(override) ||
      seed == null ||
      (seed.status !== 'none' && !scarceEmbedCommercePaintReady(seed)));

  useEffect(() => {
    if (!enabled) return;
    const node = rootRef.current;
    if (!node) return;

    return observePostEmbedPrefetch(
      node,
      () => setInView(true),
      POST_EMBED_PREFETCH_ROOT_MARGIN
    );
  }, [enabled, key]);

  useEffect(() => {
    if (!shouldFetch) return;
    let cancelled = false;
    const fresh = force || retryKey > 0 || getScarceEmbedOverride(key) != null;
    void readCardScarceEmbed(
      key,
      { accountId: post.accountId, postId: post.postId },
      fresh
    )
      .then((resolved) => {
        if (cancelled) return;
        reconcileScarceEmbedFromApi(key, resolved);
        rememberScarceEmbedFetch(key, resolved);
        setErrorKey((current) => (current === key ? null : current));
      })
      .catch(() => {
        if (cancelled) return;
        markScarceEmbedFetchSettled(key);
        setErrorKey(key);
      });
    return () => {
      cancelled = true;
    };
  }, [shouldFetch, force, key, post.accountId, post.postId, retryKey]);

  // Soft-retry while an optimistic override is waiting on the indexer.
  useEffect(() => {
    if (!override || !shouldFetch) return;
    const timers = RECONCILE_RETRY_MS.map((ms) =>
      window.setTimeout(bumpRetry, ms)
    );
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [override, shouldFetch, bumpRetry]);

  // If list succeeded but listingId wasn't in the relay payload, read it from
  // the indexer so cancel / buy can proceed before that row lands.
  useEffect(() => {
    if (
      !override ||
      override.status !== 'lazy_listing' ||
      override.listingId ||
      !shouldFetch
    ) {
      return;
    }
    let cancelled = false;
    void findLiveListingForPost(
      post.accountId,
      post.accountId,
      post.postId
    ).then((live) => {
      if (cancelled || !live?.listingId) return;
      const current = getScarceEmbedOverride(key);
      if (!current || current.status !== 'lazy_listing' || current.listingId) {
        return;
      }
      setScarceEmbedOverride(key, {
        ...current,
        listingId: live.listingId,
        priceNear: current.priceNear ?? live.priceNear,
        ...(current.usdE6?.trim()
          ? { usdE6: current.usdE6 }
          : live.usdE6?.trim()
            ? { usdE6: live.usdE6.trim() }
            : {}),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [override, shouldFetch, key, post.accountId, post.postId]);

  const embed = resolveScarceEmbed(key, seed);

  const status: PostScarceEmbedStatus =
    errorKey === key
      ? 'error'
      : seed != null
        ? 'ready'
        : shouldFetch
          ? 'loading'
          : 'idle';

  return {
    rootRef,
    embed,
    status,
    retry: bumpRetry,
  };
}

import type { PostScarceEmbed } from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';

type Listener = () => void;

/**
 * Price prefetch for scarce, drop, and token CTAs.
 * Same band as warm feed overscan (`FEED_WINDOW_OVERSCAN_WARM_PX`).
 */
export const POST_EMBED_PREFETCH_ROOT_MARGIN = '900px 0px';

/** SSR seeds for painted scarce CTAs — capped so deep scroll cannot grow forever. */
export const SCARCE_EMBED_SEED_CACHE_LIMIT = 200;
/** Optimistic overrides are rarer; keep a smaller LRU. */
export const SCARCE_EMBED_OVERRIDE_CACHE_LIMIT = 64;

const overrides = createAppCache<PostScarceEmbed>({
  name: 'scarce-embed-overrides',
  max: SCARCE_EMBED_OVERRIDE_CACHE_LIMIT,
});
/** SSR / page-level activeListings seed — first paint before per-card IO. */
const ssrSeeds = createAppCache<PostScarceEmbed>({
  name: 'scarce-embed-seeds',
  max: SCARCE_EMBED_SEED_CACHE_LIMIT,
});
/** Reads that finished without writing a seed (network miss). */
const fetchSettledKeys = createAppCache<true>({
  name: 'scarce-embed-settled',
  max: SCARCE_EMBED_SEED_CACHE_LIMIT,
});

/** Page reads still in flight, so a card waits for its page instead of asking alone. */
const batches = new Map<string, Promise<Record<string, PostScarceEmbed>>>();

export function trackScarceEmbedBatch(
  keys: readonly string[],
  read: Promise<Record<string, PostScarceEmbed>>
): void {
  if (typeof window === 'undefined') return;
  for (const key of keys) batches.set(key, read);
  const release = () => {
    for (const key of keys) {
      if (batches.get(key) === read) batches.delete(key);
    }
  };
  read.then(release, release);
}

export function pendingScarceEmbedBatch(
  key: string
): Promise<Record<string, PostScarceEmbed>> | undefined {
  return batches.get(key);
}

/** Test hook — drop seed + override caches between specs, without notifying. */
export function clearScarceEmbedLedger(): void {
  batches.clear();
  overrides.clear({ notify: false });
  ssrSeeds.clear({ notify: false });
  fetchSettledKeys.clear({ notify: false });
}

/** A finished indexer read, including one that found no ask. */
export function markScarceEmbedFetchSettled(key: string): void {
  if (!key || fetchSettledKeys.has(key) || ssrSeeds.has(key)) return;
  fetchSettledKeys.set(key, true);
}

/** True after a seed landed or the read failed. Paint alone is not settled. */
export function scarceEmbedFetchSettled(key: string): boolean {
  return fetchSettledKeys.has(key) || ssrSeeds.has(key);
}

export function scarceEmbedSeedCacheSize(): number {
  return ssrSeeds.size;
}

export function scarceEmbedOverrideCacheSize(): number {
  return overrides.size;
}

export function postScarceKey(accountId: string, postId: string): string {
  return `${accountId}/post/${postId}`;
}

function scarceSeedPaintEqual(a: PostScarceEmbed, b: PostScarceEmbed): boolean {
  return (
    a.status === b.status &&
    a.listingId === b.listingId &&
    a.collectionId === b.collectionId &&
    a.tokenId === b.tokenId &&
    a.priceNear === b.priceNear &&
    a.usdE6 === b.usdE6 &&
    a.remaining === b.remaining &&
    a.copies === b.copies &&
    a.mediaUrl === b.mediaUrl &&
    a.appId === b.appId
  );
}

function embedHasPaintedPrice(embed: PostScarceEmbed): boolean {
  return Boolean(embed.usdE6?.trim() || embed.priceNear?.trim());
}

/** Live CTA only when ask/terminal state is known — jacket paint alone holds the seat. */
export function scarceEmbedCommercePaintReady(
  embed: PostScarceEmbed | null | undefined
): boolean {
  if (!embed) return false;
  if (embed.status === 'none') return false;
  if (embed.status === 'sold' || embed.status === 'minted') return true;
  return embedHasPaintedPrice(embed);
}

function scarceListingId(embed: PostScarceEmbed): string {
  return embed.listingId?.trim() ?? '';
}

/**
 * The ask is the NEAR price, plus a dollar sticker when both paints have one.
 * A refresh that only adds or drops `usdE6` is the same ask — that is the
 * quiet currency stick. A missing fetched price is not a new ask.
 */
function scarceAskUnchanged(
  previous: PostScarceEmbed,
  fetched: PostScarceEmbed
): boolean {
  const nextPrice = fetched.priceNear?.trim() ?? '';
  if (nextPrice && (previous.priceNear?.trim() ?? '') !== nextPrice) {
    return false;
  }
  const previousUsd = previous.usdE6?.trim() ?? '';
  const nextUsd = fetched.usdE6?.trim() ?? '';
  if (previousUsd && nextUsd && previousUsd !== nextUsd) return false;
  return true;
}

/**
 * Quiet refresh may update sold / remaining in place. Painted priceNear and
 * usdE6 stay only while listingId and the ask are unchanged. A relist or a
 * new ask takes the fetched values.
 */
export function stickScarceCommercePaint(
  previous: PostScarceEmbed | null | undefined,
  fetched: PostScarceEmbed
): PostScarceEmbed {
  if (!previous || !embedHasPaintedPrice(previous)) return fetched;
  if (
    scarceListingId(previous) !== scarceListingId(fetched) ||
    !scarceAskUnchanged(previous, fetched)
  ) {
    return fetched;
  }
  const hadDollars = Boolean(previous.usdE6?.trim());
  const next: PostScarceEmbed = {
    ...fetched,
    priceNear: previous.priceNear,
  };
  if (hadDollars) {
    next.usdE6 = previous.usdE6;
  } else if ('usdE6' in next) {
    delete next.usdE6;
  }
  return next;
}

/**
 * Seed lazy CTAs from SSR / page hydrate.
 * Render callers must not notify — emit would setState in subscribed cards
 * during another component's render. Snapshot reads pick up the map in the
 * same pass. Pass `{ notify: true }` only from effects / async hydrate.
 */
export function seedScarceEmbedsFromSsr(
  map: Record<string, PostScarceEmbed> | null | undefined,
  options?: { notify?: boolean }
): void {
  if (!map) return;
  const steps: Array<[key: string, next: PostScarceEmbed | null]> = [];
  for (const [key, embed] of Object.entries(map)) {
    if (!key || !embed) continue;
    if (overrides.has(key)) continue;
    const previous = ssrSeeds.peek(key);
    // A render-time `none` can be an old page map; keep a live seed.
    if (embed.status === 'none' && previous && !options?.notify) continue;
    // First seed takes indexer truth (incl. usdE6). Later seeds keep the
    // painted ask only while the listing and the ask are unchanged.
    const next =
      embed.status === 'none'
        ? embed
        : stickScarceCommercePaint(previous, embed);
    steps.push([
      key,
      previous && scarceSeedPaintEqual(previous, next) ? null : next,
    ]);
  }
  const lastWrite = steps.findLastIndex(([, next]) => next !== null);
  steps.forEach(([key, next], index) => {
    if (next === null) {
      ssrSeeds.get(key);
      return;
    }
    ssrSeeds.set(key, next, {
      notify: index === lastWrite && options?.notify === true,
    });
  });
}

/**
 * Persist a per-card indexer fetch so recycled feed cards remount with
 * commerce already painted. Keeps the painted ask while the listing and
 * the ask are unchanged; sold / remaining may still update in place.
 */
export function rememberScarceEmbedFetch(
  key: string,
  fetched: PostScarceEmbed,
  options?: { notify?: boolean }
): void {
  if (!key) return;
  const previous = ssrSeeds.get(key);
  const next = stickScarceCommercePaint(previous, fetched);
  if (previous && scarceSeedPaintEqual(previous, next)) return;
  ssrSeeds.set(key, next, { notify: options?.notify !== false });
}

export function getScarceEmbedSeed(key: string): PostScarceEmbed | null {
  return ssrSeeds.get(key) ?? null;
}

export function getScarceEmbedOverride(key: string): PostScarceEmbed | null {
  return overrides.get(key) ?? null;
}

/** Feed ledger → sheet/session seed so CTA chrome does not remount empty. */
export function scarceEmbedsForOpenRoot(input: {
  accountId: string;
  postId: string;
}): Record<string, PostScarceEmbed> {
  const key = postScarceKey(input.accountId, input.postId);
  const embed = getScarceEmbedOverride(key) ?? getScarceEmbedSeed(key);
  return embed ? { [key]: embed } : {};
}

export function setScarceEmbedOverride(
  key: string,
  embed: PostScarceEmbed
): void {
  overrides.set(key, embed);
}

export function clearScarceEmbedOverride(key: string): void {
  overrides.delete(key);
}

/**
 * Drop optimistic CTAs when the signed-in account changes. Seeds stay —
 * they are public indexer paint, not the previous viewer's local action.
 */
export function clearScarceEmbedOverrides(): void {
  overrides.clear();
}

export function subscribeScarceEmbedLedger(listener: Listener): () => void {
  const unsubscribes = [overrides, ssrSeeds, fetchSettledKeys].map((cache) =>
    cache.subscribe(listener)
  );
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}

/**
 * Drop the optimistic override once the indexer agrees (or has moved past it).
 * Returns true when the override was cleared.
 */
export function reconcileScarceEmbedFromApi(
  key: string,
  fetched: PostScarceEmbed
): boolean {
  const override = overrides.peek(key);
  if (!override) return false;

  if (override.status === 'lazy_listing' || override.status === 'listed') {
    if (
      (fetched.status === 'lazy_listing' || fetched.status === 'listed') &&
      Boolean(fetched.listingId || fetched.tokenId)
    ) {
      // Stale creator listings cache can still return a cancelled listing —
      // don't drop a seeded override for a different listing id.
      if (
        override.listingId &&
        fetched.listingId &&
        override.listingId !== fetched.listingId
      ) {
        return false;
      }
      if (
        override.tokenId &&
        fetched.tokenId &&
        override.tokenId !== fetched.tokenId
      ) {
        return false;
      }
      // Keep mint PNG / cover until indexer media lands — clearing early
      // flashes live SVG (softer / blurrier than the stamped raster).
      if (override.mediaUrl?.trim() && !fetched.mediaUrl?.trim()) {
        return false;
      }
      clearScarceEmbedOverride(key);
      return true;
    }
    if (fetched.status === 'sold') {
      clearScarceEmbedOverride(key);
      return true;
    }
  }

  if (override.status === 'drop') {
    if (
      fetched.status === 'drop' &&
      fetched.collectionId &&
      (!override.collectionId || override.collectionId === fetched.collectionId)
    ) {
      if (override.mediaUrl?.trim() && !fetched.mediaUrl?.trim()) {
        return false;
      }
      clearScarceEmbedOverride(key);
      return true;
    }
    if (fetched.status === 'sold' && fetched.collectionId) {
      clearScarceEmbedOverride(key);
      return true;
    }
  }

  if (override.status === 'sold') {
    // Multi-copy: chain still has the listing — drop the premature sold hint.
    if (
      fetched.status === 'lazy_listing' ||
      fetched.status === 'listed' ||
      fetched.status === 'drop'
    ) {
      clearScarceEmbedOverride(key);
      return true;
    }
    if (fetched.status === 'sold') {
      clearScarceEmbedOverride(key);
      return true;
    }
  }

  // Cancel / delist — wait until indexer no longer shows an active listing.
  if (
    override.status === 'none' &&
    (fetched.status === 'none' ||
      fetched.status === 'minted' ||
      fetched.status === 'sold')
  ) {
    clearScarceEmbedOverride(key);
    return true;
  }

  return false;
}

/**
 * Merge indexer embed with a local optimistic override.
 * Override status wins; fill missing listing/token/price from the fetch.
 */
export function resolveScarceEmbed(
  key: string,
  fetched: PostScarceEmbed | null
): PostScarceEmbed | null {
  const override = getScarceEmbedOverride(key);
  if (!override) return fetched;
  if (!fetched) return override;

  if (override.status === 'none') {
    return {
      ...fetched,
      status: 'none',
      events: fetched.events.length > 0 ? fetched.events : override.events,
    };
  }

  if (
    (override.status === 'lazy_listing' || override.status === 'listed') &&
    (fetched.status === override.status || fetched.status === 'none')
  ) {
    // Cover art is listing-scoped — never inherit a prior listing's media.
    const sameListing =
      !override.listingId ||
      !fetched.listingId ||
      override.listingId === fetched.listingId;
    return {
      ...fetched,
      ...override,
      listingId: override.listingId ?? fetched.listingId,
      tokenId: override.tokenId ?? fetched.tokenId,
      priceNear: override.priceNear ?? fetched.priceNear,
      usdE6: override.usdE6 ?? fetched.usdE6,
      cardBg: override.cardBg ?? (sameListing ? fetched.cardBg : undefined),
      mediaUrl:
        override.mediaUrl ?? (sameListing ? fetched.mediaUrl : undefined),
      copies: override.copies ?? fetched.copies,
      remaining: override.remaining ?? fetched.remaining,
      events: fetched.events.length > 0 ? fetched.events : override.events,
    };
  }

  if (
    override.status === 'drop' &&
    (fetched.status === 'drop' || fetched.status === 'none')
  ) {
    const sameDrop =
      !override.collectionId ||
      !fetched.collectionId ||
      override.collectionId === fetched.collectionId;
    return {
      ...fetched,
      ...override,
      collectionId: override.collectionId ?? fetched.collectionId,
      appId: override.appId ?? fetched.appId,
      seriesId: override.seriesId ?? fetched.seriesId,
      priceNear: override.priceNear ?? fetched.priceNear,
      usdE6: override.usdE6 ?? fetched.usdE6,
      mediaUrl: override.mediaUrl ?? (sameDrop ? fetched.mediaUrl : undefined),
      copies: override.copies ?? fetched.copies,
      remaining: override.remaining ?? fetched.remaining,
      events: fetched.events.length > 0 ? fetched.events : override.events,
    };
  }

  // Optimistic sold must not hide a still-live multi-copy listing / Drop.
  if (
    override.status === 'sold' &&
    (fetched.status === 'lazy_listing' ||
      fetched.status === 'listed' ||
      fetched.status === 'drop')
  ) {
    return fetched;
  }

  return override;
}

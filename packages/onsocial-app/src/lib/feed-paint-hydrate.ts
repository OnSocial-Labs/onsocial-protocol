import {
  compareHasuraInt,
  postContentPath,
  type OnSocial,
  type PostReactionState,
  type PostRow,
  type PostScarceEmbed,
  type ScarcesActiveListingRow,
  type ScarcesCollectionCurrentRow,
  type ThreadCounts,
} from '@onsocial/sdk';
import { resolveScarceMediaUrl } from '@/features/market/market-listings';
import {
  postScarceKey,
  trackScarceEmbedBatch,
} from '@/features/scarces/scarce-embed-ledger';
import { yoctoToNear } from '@/lib/app-near-rpc';
import { loadEngagementFetches } from '@/lib/engagement-fetch-cache';
import {
  loadViewerOverlays,
  rememberViewerOverlays,
  type ViewerOverlay,
  type ViewerOverlayTarget,
} from '@/lib/viewer-overlay-cache';
import type { PostEngagementMap } from '@/lib/engagement-row-seed';
import {
  EMPTY_POST_ENGAGEMENT,
  type PostEngagement,
} from '@/lib/post-engagement-model';
import {
  parseDropPaintSnapshot,
  parsePostCollectionEmbed,
  parsePostTokenEmbed,
  postKey,
} from '@/lib/post-display';
import { isRepostRefType } from '@/lib/post-relation';
import {
  loadFeedPollTallies,
  publicCountsOnFeedRow,
  type FeedQuoteSeed,
} from '@/lib/prepare-feed-paint';
import type { PollTally } from '@/lib/poll-votes';

export type { PostEngagementMap } from '@/lib/engagement-row-seed';
export {
  engagementSeedFromFeedRows,
  fillEngagementSeedFromFeedRows,
} from '@/lib/engagement-row-seed';
export type PostScarceEmbedMap = Record<string, PostScarceEmbed>;

function priceNearFromYocto(
  raw: string | null | undefined
): string | undefined {
  if (!raw?.trim() || !/^\d+$/.test(raw.trim())) return undefined;
  return yoctoToNear(raw.trim());
}

function lazyEmbedFromActiveRow(
  row: ScarcesActiveListingRow
): PostScarceEmbed | null {
  if (row.kind !== 'lazy') return null;
  const listingId = row.listingId?.trim();
  if (!listingId) return null;
  const mediaUrl = resolveScarceMediaUrl(row.media ?? null) ?? undefined;
  const cardBg = row.cardBg?.trim() || undefined;
  const priceNear = priceNearFromYocto(row.price) ?? undefined;
  const usdE6 = row.usdE6?.trim() || undefined;
  const appId = row.appId?.trim() || undefined;
  const mediumKind = row.mediumKind?.trim().toLowerCase() || undefined;
  return {
    status: 'lazy_listing',
    listingId,
    ...(appId ? { appId } : {}),
    ...(mediumKind ? { mediumKind } : {}),
    ...(priceNear ? { priceNear } : {}),
    ...(usdE6 ? { usdE6 } : {}),
    ...(typeof row.copies === 'number' ? { copies: row.copies } : {}),
    ...(typeof row.remaining === 'number' ? { remaining: row.remaining } : {}),
    ...(mediaUrl ? { mediaUrl } : {}),
    ...(cardBg ? { cardBg } : {}),
    events: [],
  };
}

function dropEmbedFromCollectionRow(
  row: ScarcesCollectionCurrentRow
): PostScarceEmbed | null {
  const collectionId = row.collectionId?.trim();
  if (!collectionId) return null;
  const remaining =
    typeof row.remaining === 'number' && Number.isFinite(row.remaining)
      ? Math.max(0, Math.floor(row.remaining))
      : undefined;
  const copies =
    typeof row.totalSupply === 'number' && Number.isFinite(row.totalSupply)
      ? Math.max(0, Math.floor(row.totalSupply))
      : undefined;
  const priceNear = priceNearFromYocto(row.price) ?? undefined;
  const usdE6 = row.usdE6?.trim() || undefined;
  const appId = row.appId?.trim() || undefined;
  const mediumKind =
    row.mediumKind?.trim().toLowerCase() ||
    (row.kind?.trim().toLowerCase() === 'music'
      ? 'audio'
      : row.kind?.trim().toLowerCase()) ||
    undefined;
  let seriesId: string | undefined;
  let seriesTitle: string | undefined;
  try {
    const meta = row.metadata ? JSON.parse(row.metadata) : null;
    const series =
      meta && typeof meta === 'object' && !Array.isArray(meta)
        ? (meta as Record<string, unknown>).series
        : null;
    if (typeof series === 'string' && series.trim()) {
      seriesId = series.trim();
    } else if (series && typeof series === 'object' && !Array.isArray(series)) {
      const record = series as Record<string, unknown>;
      if (typeof record.id === 'string' && record.id.trim()) {
        seriesId = record.id.trim();
      }
      if (typeof record.title === 'string' && record.title.trim()) {
        seriesTitle = record.title.trim();
      }
    }
  } catch {
    /* ignore */
  }
  const status: PostScarceEmbed['status'] =
    remaining === 0 || row.cancelled || row.banned
      ? 'sold'
      : row.paused
        ? 'minted'
        : 'drop';
  const mediaUrl = resolveScarceMediaUrl(row.media ?? null) ?? undefined;
  const creatorId = row.creatorId?.trim() || undefined;
  return {
    status,
    collectionId,
    ...(creatorId ? { creatorId } : {}),
    ...(appId ? { appId } : {}),
    ...(seriesId ? { seriesId } : {}),
    ...(seriesTitle ? { seriesTitle } : {}),
    ...(mediumKind ? { mediumKind } : {}),
    ...(priceNear ? { priceNear } : {}),
    ...(usdE6 ? { usdE6 } : {}),
    ...(copies != null ? { copies } : {}),
    ...(remaining != null ? { remaining } : {}),
    ...(mediaUrl ? { mediaUrl } : {}),
    events: [],
  };
}

function paintSnapshotToEmbed(
  snapshot: NonNullable<ReturnType<typeof parseDropPaintSnapshot>>,
  tokenId?: string
): PostScarceEmbed {
  const collectionId = snapshot.collectionId?.trim() || undefined;
  const resolvedTokenId = (tokenId || snapshot.tokenId)?.trim() || undefined;
  // Token-only paint (post-minted `s:` resale) — no Drop catalog baseline.
  if (!collectionId && resolvedTokenId) {
    return {
      status: 'listed',
      tokenId: resolvedTokenId,
      ...(snapshot.mediumKind ? { mediumKind: snapshot.mediumKind } : {}),
      ...(snapshot.mediaUrl
        ? {
            mediaUrl:
              resolveScarceMediaUrl(snapshot.mediaUrl) ?? snapshot.mediaUrl,
          }
        : {}),
      events: [],
    };
  }
  return {
    status: 'drop',
    ...(collectionId ? { collectionId } : {}),
    ...(resolvedTokenId ? { tokenId: resolvedTokenId } : {}),
    ...(snapshot.mediumKind ? { mediumKind: snapshot.mediumKind } : {}),
    ...(snapshot.mediaUrl
      ? {
          mediaUrl:
            resolveScarceMediaUrl(snapshot.mediaUrl) ?? snapshot.mediaUrl,
        }
      : {}),
    events: [],
  };
}

function applySellerListingToEmbed(
  embed: PostScarceEmbed,
  tokenId: string,
  listings: readonly ScarcesActiveListingRow[]
): PostScarceEmbed {
  let next: PostScarceEmbed = { ...embed, tokenId };
  const listed = listings.find(
    (entry) =>
      entry.tokenId?.trim() === tokenId &&
      (entry.kind === 'native' || entry.kind === 'auction')
  );
  if (listed?.kind === 'native' && listed.tokenId) {
    const priceNear = priceNearFromYocto(listed.price) ?? next.priceNear;
    const usdE6 = listed.usdE6?.trim() || next.usdE6;
    next = {
      ...next,
      status: 'listed',
      tokenId: listed.tokenId.trim(),
      ...(listed.listingId?.trim()
        ? { listingId: listed.listingId.trim() }
        : {}),
      ...(priceNear ? { priceNear } : {}),
      ...(usdE6 ? { usdE6 } : {}),
    };
  } else if (listed?.kind === 'auction' && listed.tokenId) {
    const priceNear =
      priceNearFromYocto(listed.highestBid ?? listed.reservePrice) ??
      next.priceNear;
    next = {
      ...next,
      status: 'auction',
      tokenId: listed.tokenId.trim(),
      ...(priceNear ? { priceNear } : {}),
    };
  }
  return next;
}

/**
 * Resolve durable `embeds[].kind === 'collection'` references via
 * `collectionsCurrentByIds`. Optional holder `tokenId` upgrades to Buy when
 * that edition is actively listed by the post author.
 */
export async function hydrateCollectionEmbedsForPosts(
  os: OnSocial,
  posts: readonly PostRow[]
): Promise<PostScarceEmbedMap> {
  if (posts.length === 0) return {};

  const refs: {
    key: string;
    collectionId: string;
    tokenId?: string;
    paint: ReturnType<typeof parseDropPaintSnapshot>;
    sellerId: string;
  }[] = [];

  for (const post of posts) {
    const parsed = parsePostCollectionEmbed(post.value);
    if (!parsed) continue;
    const paint = parseDropPaintSnapshot(post.value);
    refs.push({
      key: postScarceKey(post.accountId, post.postId),
      collectionId: parsed.collectionId,
      ...(parsed.tokenId ? { tokenId: parsed.tokenId } : {}),
      paint,
      sellerId: post.accountId,
    });
  }
  if (refs.length === 0) return {};

  const collectionIds = [
    ...new Set(refs.map((ref) => ref.collectionId).filter(Boolean)),
  ];
  let rows: ScarcesCollectionCurrentRow[] = [];
  try {
    rows = await os.query.scarces.collectionsCurrentByIds(collectionIds);
  } catch {
    rows = [];
  }
  const byCollectionId = new Map(
    rows.map((row) => [row.collectionId.trim(), row] as const)
  );

  const tokenIds = [
    ...new Set(
      refs
        .map((ref) => ref.tokenId?.trim())
        .filter((id): id is string => Boolean(id))
    ),
  ];
  // One batched query for every token-bearing ref on the page — a token has
  // at most one active native/auction listing, so limit matches exactly.
  const sellerListings =
    tokenIds.length === 0
      ? []
      : await os.query.scarces
          .activeListings({
            kinds: ['native', 'auction'],
            tokenIds,
            limit: tokenIds.length,
          })
          .catch(() => [] as ScarcesActiveListingRow[]);

  const out: PostScarceEmbedMap = {};
  for (const ref of refs) {
    const row = byCollectionId.get(ref.collectionId);
    let embed = row
      ? dropEmbedFromCollectionRow(row)
      : ref.paint
        ? paintSnapshotToEmbed(ref.paint, ref.tokenId)
        : null;
    if (!embed) continue;

    if (ref.tokenId) {
      embed = applySellerListingToEmbed(embed, ref.tokenId, sellerListings);
    }

    out[ref.key] = embed;
  }
  return out;
}

/**
 * Resolve durable `embeds[].kind === 'token'` (post-minted resale announce)
 * via the post author's active native/auction listings.
 */
export async function hydrateTokenEmbedsForPosts(
  os: OnSocial,
  posts: readonly PostRow[]
): Promise<PostScarceEmbedMap> {
  if (posts.length === 0) return {};

  const refs: {
    key: string;
    tokenId: string;
    paint: ReturnType<typeof parseDropPaintSnapshot>;
    sellerId: string;
  }[] = [];

  for (const post of posts) {
    const parsed = parsePostTokenEmbed(post.value);
    if (!parsed) continue;
    const paint = parseDropPaintSnapshot(post.value);
    refs.push({
      key: postScarceKey(post.accountId, post.postId),
      tokenId: parsed.tokenId,
      paint,
      sellerId: post.accountId,
    });
  }
  if (refs.length === 0) return {};

  const tokenIds = [...new Set(refs.map((ref) => ref.tokenId))];
  // Single batch: tokenId {_in} — one active listing per token at most.
  const listings = await os.query.scarces
    .activeListings({
      kinds: ['native', 'auction'],
      tokenIds,
      limit: tokenIds.length,
    })
    .catch(() => [] as ScarcesActiveListingRow[]);

  const out: PostScarceEmbedMap = {};
  for (const ref of refs) {
    const baseline = ref.paint
      ? paintSnapshotToEmbed(ref.paint, ref.tokenId)
      : {
          status: 'listed' as const,
          tokenId: ref.tokenId,
          events: [],
        };
    out[ref.key] = applySellerListingToEmbed(baseline, ref.tokenId, listings);
  }
  return out;
}

/** Merge fromPost/lazy hydrate with collection + token embeds (refs win). */
export async function hydrateScarceEmbedsForPosts(
  os: OnSocial,
  posts: readonly PostRow[]
): Promise<PostScarceEmbedMap> {
  const fromPostRows = posts.filter(
    (post) =>
      !isRepostRefType(post.refType) &&
      !parsePostCollectionEmbed(post.value) &&
      !parsePostTokenEmbed(post.value)
  );
  const keys = fromPostRows.map((post) =>
    postScarceKey(post.accountId, post.postId)
  );
  const fromPostRead = hydrateLazyScarceEmbedsForPosts(os, fromPostRows);
  trackScarceEmbedBatch(keys, fromPostRead);
  const [fromPost, collectionRefs, tokenRefs] = await Promise.all([
    fromPostRead,
    hydrateCollectionEmbedsForPosts(os, posts),
    hydrateTokenEmbedsForPosts(os, posts),
  ]);
  return { ...fromPost, ...collectionRefs, ...tokenRefs };
}

/** Scarce jackets and poll tallies for quoted originals, after quotes resolve. */
export async function hydrateQuotedFeedPaint(
  quoted: FeedQuoteSeed,
  client: OnSocial
): Promise<{
  scarceEmbeds: PostScarceEmbedMap;
  tallies: Record<string, PollTally>;
}> {
  const rows = Object.values(quoted).filter((post): post is PostRow =>
    Boolean(post)
  );
  if (rows.length === 0) return { scarceEmbeds: {}, tallies: {} };
  const [scarceEmbeds, tallies] = await Promise.all([
    hydrateScarceEmbedsForPosts(client, rows),
    loadFeedPollTallies(rows, client),
  ]);
  return { scarceEmbeds, tallies };
}

type FeedRowCounts = NonNullable<ReturnType<typeof publicCountsOnFeedRow>>;

/**
 * Browser read through the same caches the list uses, so the page soft-fill
 * and the rows on screen share one request.
 */
async function loadSharedPostEngagementMap(
  os: OnSocial,
  viewer: string | null,
  targets: readonly ViewerOverlayTarget[],
  painted: ReadonlyMap<string, FeedRowCounts>
): Promise<PostEngagementMap> {
  const counted = targets.filter((target) => painted.has(target.key));
  const missing = targets.filter((target) => !painted.has(target.key));
  const needsAmplifyCount = (target: ViewerOverlayTarget) =>
    painted.get(target.key)?.amplifyCount == null;
  const amplifyGaps = viewer ? [] : counted.filter(needsAmplifyCount);

  const [overlays, fetched, amplify] = await Promise.all([
    viewer && counted.length > 0
      ? loadViewerOverlays(os, viewer, counted, needsAmplifyCount).catch(
          (): Record<string, ViewerOverlay> => ({})
        )
      : Promise.resolve<Record<string, ViewerOverlay>>({}),
    missing.length > 0
      ? loadEngagementFetches(os, viewer, missing)
      : Promise.resolve(
          {} as Awaited<ReturnType<typeof loadEngagementFetches>>
        ),
    amplifyGaps.length > 0
      ? os.query.socialSpend
          .amplifyCountsForPostPaths(
            amplifyGaps.map((target) => target.path),
            {}
          )
          .catch(() => ({}) as Record<string, { amplifyCount: number }>)
      : Promise.resolve({} as Record<string, { amplifyCount: number }>),
  ]);

  const next: PostEngagementMap = {};
  const fresh: PostEngagementMap = {};
  for (const target of targets) {
    const onRow = painted.get(target.key);
    if (onRow) {
      const overlay = overlays[target.key];
      const amplifyCountRaw =
        onRow.amplifyCount ??
        overlay?.amplifyCount ??
        amplify[target.path]?.amplifyCount ??
        null;
      const viewerAmplified = overlay?.viewerAmplified ?? false;
      next[target.key] = {
        ...EMPTY_POST_ENGAGEMENT,
        replyCount: onRow.replyCount,
        quoteCount: onRow.quoteCount,
        repostCount: onRow.repostCount,
        reactionCount: onRow.reactionCount,
        threadCountsReady: true,
        reactionCountReady: true,
        amplifyCount:
          amplifyCountRaw == null
            ? 0
            : viewerAmplified
              ? Math.max(amplifyCountRaw, 1)
              : amplifyCountRaw,
        amplifyCountReady: amplifyCountRaw != null,
        viewerReacted: overlay?.viewerReacted ?? false,
        viewerAmplified,
        viewerSaved: overlay?.viewerSaved ?? false,
        viewerReposted: overlay?.viewerReposted ?? false,
        viewerRepostId: overlay?.viewerRepostId ?? null,
        viewerRepostGroupId: overlay?.viewerRepostGroupId ?? null,
        viewerFlagsReady: overlay != null,
      };
      continue;
    }
    const read = fetched[target.key];
    const viewerAmplified = Boolean(read?.viewerAmplified);
    const amplifyCountRaw = read?.amplifyCount ?? null;
    const row: PostEngagement = {
      ...EMPTY_POST_ENGAGEMENT,
      replyCount: read?.counts?.replyCount ?? 0,
      quoteCount: read?.counts?.quoteCount ?? 0,
      repostCount: read?.counts?.repostCount ?? 0,
      reactionCount: read?.reactionTotal ?? 0,
      threadCountsReady: Boolean(read?.threadsOk),
      reactionCountReady: Boolean(read?.reactionsOk),
      amplifyCount:
        amplifyCountRaw == null
          ? 0
          : viewerAmplified
            ? Math.max(amplifyCountRaw, 1)
            : amplifyCountRaw,
      amplifyCountReady: amplifyCountRaw != null,
      viewerReacted: read?.viewerReacted ?? false,
      viewerAmplified,
      viewerSaved: read?.viewerSaved ?? false,
      viewerReposted: read?.viewerReposted ?? false,
      viewerRepostId: read?.viewerRepostId ?? null,
      viewerRepostGroupId: read?.viewerRepostGroupId ?? null,
      viewerFlagsReady: Boolean(
        viewer &&
          read?.reactionsOk &&
          read.amplifyOk &&
          read.savesOk &&
          read.repostsOk
      ),
    };
    next[target.key] = row;
    fresh[target.key] = row;
  }
  if (viewer) rememberViewerOverlays(viewer, fresh);
  return next;
}

/** Batched counts (+ optional viewer flags). Prefer row seed for publics first. */
export async function loadPostEngagementMap(
  os: OnSocial,
  posts: readonly PostRow[],
  opts?: { viewer?: string | null }
): Promise<PostEngagementMap> {
  if (posts.length === 0) return {};
  const viewer = opts?.viewer?.trim() || null;

  const targets = posts.map((post) => ({
    key: postKey(post),
    path: postContentPath(post),
    owner: post.accountId,
    postId: post.postId,
  }));

  // Repost rows render the original post's stats, so seed those too. The
  // original row isn't loaded server-side, but its owner/postId are encoded
  // in the shell's refPath (`owner/post/id` or `owner/groups/…/post/id`).
  const seenKeys = new Set(targets.map((t) => t.key));
  for (const post of posts) {
    if (!isRepostRefType(post.refType)) continue;
    const path = post.refPath?.trim();
    if (!path) continue;
    const segments = path.split('/');
    const owner = segments[0];
    const postId = segments[segments.length - 1];
    if (!owner || !postId || segments[segments.length - 2] !== 'post') {
      continue;
    }
    const key = `${owner}:${postId}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    targets.push({ key, path, owner, postId });
  }

  const painted = new Map<string, FeedRowCounts>();
  for (const post of posts) {
    const own = publicCountsOnFeedRow(post);
    if (own) painted.set(postKey(post), own);
    const quoted =
      post.quotedPost && typeof post.quotedPost === 'object'
        ? post.quotedPost
        : null;
    const quotedCounts = publicCountsOnFeedRow(quoted);
    if (quoted && quotedCounts) painted.set(postKey(quoted), quotedCounts);
  }
  if (viewer || typeof window !== 'undefined') {
    return loadSharedPostEngagementMap(os, viewer, targets, painted);
  }

  const missing = targets.filter((target) => !painted.has(target.key));
  const missingPaths = missing.map((target) => target.path);
  const amplifyCountPaths = targets
    .filter((target) => painted.get(target.key)?.amplifyCount == null)
    .map((target) => target.path);
  const emptyThreadCounts: Record<string, ThreadCounts> = {};
  const emptyReactionStates: Record<string, PostReactionState> = {};
  const emptyAmplify: Record<
    string,
    { amplifyCount: number; viewerAmplified: boolean }
  > = {};

  const [threadResult, reactionResult, amplifyResult] =
    await Promise.allSettled([
      missing.length > 0
        ? os.query.threads.countsByPaths(missingPaths)
        : Promise.resolve(emptyThreadCounts),
      missing.length > 0
        ? os.query.reactions.statesForPosts(
            missing.map((target) => ({
              owner: target.owner,
              postId: target.postId,
            })),
            {}
          )
        : Promise.resolve(emptyReactionStates),
      amplifyCountPaths.length > 0
        ? os.query.socialSpend.amplifyCountsForPostPaths(amplifyCountPaths, {})
        : Promise.resolve(emptyAmplify),
    ]);

  const threadCounts: Record<string, ThreadCounts> =
    threadResult.status === 'fulfilled'
      ? threadResult.value
      : emptyThreadCounts;
  const reactionStates: Record<string, PostReactionState> =
    reactionResult.status === 'fulfilled'
      ? reactionResult.value
      : emptyReactionStates;
  const amplifyCounts =
    amplifyResult.status === 'fulfilled' ? amplifyResult.value : emptyAmplify;

  const threadsOk = threadResult.status === 'fulfilled';
  const reactionsOk = reactionResult.status === 'fulfilled';
  const next: PostEngagementMap = {};
  for (const target of targets) {
    const counts = threadCounts[target.path];
    const reactions = reactionStates[`${target.owner}:${target.postId}`];
    const onRow = painted.get(target.key);
    const amplifyCountRaw =
      onRow?.amplifyCount ?? amplifyCounts[target.path]?.amplifyCount ?? null;
    next[target.key] = {
      ...EMPTY_POST_ENGAGEMENT,
      replyCount: onRow?.replyCount ?? counts?.replyCount ?? 0,
      quoteCount: onRow?.quoteCount ?? counts?.quoteCount ?? 0,
      repostCount: onRow?.repostCount ?? counts?.repostCount ?? 0,
      reactionCount: onRow?.reactionCount ?? reactions?.counts.total ?? 0,
      // Feed-row publics or a successful lane read — else soft-fill retries.
      threadCountsReady: Boolean(onRow) || threadsOk,
      reactionCountReady: Boolean(onRow) || reactionsOk,
      amplifyCount: amplifyCountRaw ?? 0,
      amplifyCountReady: amplifyCountRaw != null,
    };
  }
  return next;
}

export type ScarceEmbedPost = Pick<PostRow, 'accountId' | 'postId'>;

function resaleEmbedFromActiveRow(
  row: ScarcesActiveListingRow
): PostScarceEmbed | null {
  const tokenId = row.tokenId?.trim();
  if (!tokenId || (row.kind !== 'native' && row.kind !== 'auction')) {
    return null;
  }
  const mediaUrl = resolveScarceMediaUrl(row.media ?? null) ?? undefined;
  const appId = row.appId?.trim() || undefined;
  const mediumKind = row.mediumKind?.trim().toLowerCase() || undefined;
  return applySellerListingToEmbed(
    {
      status: 'listed',
      ...(appId ? { appId } : {}),
      ...(mediumKind ? { mediumKind } : {}),
      ...(mediaUrl ? { mediaUrl } : {}),
      events: [],
    },
    tokenId,
    [row]
  );
}

/**
 * Live listings, primary Drops, and settled history for posts on the page —
 * one batched query per lane, matched by `sourcePostPath`. Drop embeds win
 * over listings when both exist (post → Drop is the primary product).
 * When every lane answers, posts without a scarce are recorded as `none`.
 */
export async function hydrateLazyScarceEmbedsForPosts(
  os: OnSocial,
  posts: readonly ScarceEmbedPost[]
): Promise<PostScarceEmbedMap> {
  if (posts.length === 0) return {};

  const sourcePostPaths = [
    ...new Set(posts.map((post) => postScarceKey(post.accountId, post.postId))),
  ];
  // Bounded well under the 100-row graph tier for a normal feed page; the
  // newest-per-path resolution below tolerates duplicate rows per post.
  const lazyLimit = Math.min(sourcePostPaths.length * 4, 100);
  const dropLimit = Math.min(sourcePostPaths.length * 2, 100);
  let complete = true;
  const miss = <T>(empty: T) => {
    complete = false;
    return empty;
  };
  const [lazyRows, dropRows, history] = await Promise.all([
    os.query.scarces
      .activeListings({
        kinds: ['lazy', 'native', 'auction'],
        sourcePostPaths,
        limit: lazyLimit,
      })
      .catch(() => miss([] as ScarcesActiveListingRow[])),
    os.query.scarces
      .collectionsCurrent({
        sourcePostPaths,
        includeUnavailable: true,
        limit: dropLimit,
      })
      .catch(() => miss([] as ScarcesCollectionCurrentRow[])),
    Promise.resolve()
      .then(() =>
        os.scarces.fromPost.embedHistory(
          posts.map((post) => ({ author: post.accountId, postId: post.postId }))
        )
      )
      .catch(() => miss({} as PostScarceEmbedMap)),
  ]);
  if (lazyRows.length >= lazyLimit || dropRows.length >= dropLimit) {
    complete = false;
  }

  const bySourcePath = new Map<
    string,
    { embed: PostScarceEmbed; ts: string | number }
  >();
  for (const row of lazyRows) {
    const source = row.sourcePostPath?.trim();
    if (!source) continue;
    const embed = lazyEmbedFromActiveRow(row) ?? resaleEmbedFromActiveRow(row);
    if (!embed) continue;
    const prev = bySourcePath.get(source);
    const nextTs = row.listedBlockTimestamp ?? 0;
    // A live primary listing wins over a resale of an earlier edition.
    if (
      prev?.embed.status === 'lazy_listing' &&
      embed.status !== 'lazy_listing'
    ) {
      continue;
    }
    if (
      !prev ||
      (embed.status === 'lazy_listing' &&
        prev.embed.status !== 'lazy_listing') ||
      compareHasuraInt(nextTs, prev.ts) >= 0
    ) {
      bySourcePath.set(source, { embed, ts: nextTs });
    }
  }

  const takeDrop = (row: ScarcesCollectionCurrentRow) => {
    const source = collectionSourcePath(row);
    if (!source) return;
    const embed = dropEmbedFromCollectionRow(row);
    if (!embed) return;
    const prev = bySourcePath.get(source);
    const nextTs = row.createdBlockTimestamp ?? row.createdAt ?? 0;
    // Drop is the primary product — prefer it over a lazy listing.
    if (
      !prev ||
      prev.embed.status !== 'drop' ||
      compareHasuraInt(nextTs, prev.ts) >= 0
    ) {
      bySourcePath.set(source, { embed, ts: nextTs });
    }
  };

  for (const row of dropRows) takeDrop(row);

  // Path filter only returns rows whose `sourcePostPath` column is set.
  // Older drops keep the link in extra / template, so unmatched posts
  // still need the creator catalog.
  const unmatchedAuthors = [
    ...new Set(
      posts
        .filter((post) => {
          const key = postScarceKey(post.accountId, post.postId);
          return !bySourcePath.has(key) && !history[key];
        })
        .map((post) => post.accountId.trim())
        .filter(Boolean)
    ),
  ];
  if (unmatchedAuthors.length > 0) {
    const creatorPages = await Promise.all(
      unmatchedAuthors.map((creatorId) =>
        os.query.scarces
          .collectionsCurrent({
            creatorId,
            includeUnavailable: true,
            limit: 40,
          })
          .catch(() => miss([] as ScarcesCollectionCurrentRow[]))
      )
    );
    for (const rows of creatorPages) {
      if (rows.length >= 40) complete = false;
      for (const row of rows) takeDrop(row);
    }
  }

  const out: PostScarceEmbedMap = {};
  for (const key of sourcePostPaths) {
    const hit = bySourcePath.get(key)?.embed ?? history[key];
    if (hit) out[key] = hit;
    else if (complete) out[key] = { status: 'none', events: [] };
  }
  return out;
}

function sourcePathFromJson(raw: string | null | undefined): string {
  if (!raw) return '';
  try {
    const extra = JSON.parse(raw) as unknown;
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return '';
    const nested = (extra as Record<string, unknown>).sourcePost;
    const bag =
      nested && typeof nested === 'object' && !Array.isArray(nested)
        ? (nested as Record<string, unknown>)
        : (extra as Record<string, unknown>);
    const path = bag.path;
    if (typeof path === 'string' && path.trim()) return path.trim();
    const author = bag.author;
    const postId = bag.postId;
    if (
      typeof author === 'string' &&
      typeof postId === 'string' &&
      author.trim() &&
      postId.trim()
    ) {
      return `${author.trim()}/post/${postId.trim()}`;
    }
    const inner = bag.extra;
    if (typeof inner === 'string') return sourcePathFromJson(inner);
  } catch {
    /* ignore */
  }
  return '';
}

function collectionSourcePath(row: ScarcesCollectionCurrentRow): string {
  return (
    row.sourcePostPath?.trim() ||
    sourcePathFromJson(row.extraJson) ||
    sourcePathFromJson(row.metadataTemplate) ||
    ''
  );
}

/** Empty engagement row so icons paint immediately while counts hydrate. */
export function engagementOrEmpty(
  map: PostEngagementMap | undefined,
  key: string
): PostEngagement {
  return map?.[key] ?? EMPTY_POST_ENGAGEMENT;
}

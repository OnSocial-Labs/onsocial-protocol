'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  postContentPath,
  type OnSocial,
  type PostRow,
  type ThreadNode,
  type ThreadPageCursor,
} from '@onsocial/sdk';
import { loadFeedPaint } from '@/features/home/home-feed-page-client';
import { scarceEmbedsForOpenRoot } from '@/features/scarces/scarce-embed-ledger';
import { seedPostAuthorProfilesFromFeed } from '@/hooks/use-post-author-profiles';
import { loadAncestorChain } from '@/hooks/use-quoted-posts';
import { personalPostLatestOperationIsRemove } from '@/features/home/personal-post-tombstone';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { emptyCopy, emptyCopyWhenOffline } from '@/lib/empty-copy';
import type { PostEngagementMap } from '@/lib/feed-paint-hydrate';
import type { PersonalPostPageData } from '@/lib/load-personal-post-page';
import { postKey } from '@/lib/post-display';
import { capFeedTask, type FeedSidePaint } from '@/lib/prepare-feed-paint';
import {
  feedRowSeedMatches,
  fillThreadRootSeed,
  isFeedRowSeed,
  isSolidThreadRootSeed,
  reopenedThreadRoot,
  rowSeedRevision,
  shouldKeepFeedRowRoot,
  type ThreadRootRevision,
} from '@/lib/row-seed-root';
import {
  feedOriginSeedLocalReplies,
  graftConfirmedReply,
  patchThreadCachesAfterConfirmedReply,
  replyBelongsToThread,
  threadHasConfirmedReply,
  ungraftThreadReply,
  withConfirmedLocalsInThreadPage,
  withIndexedTimestamp,
} from '@/lib/thread-confirmed-reply';
import { leafThreadNode, withoutIndexedPosts } from '@/lib/thread-display';
import {
  invalidateThreadFirstPage,
  invalidateThreadOpenCaches,
  startThreadFirstPage,
} from '@/lib/thread-first-page';
import { armThreadReconcile, type ThreadLoadState } from '@/lib/thread-open';
import {
  findThreadNode,
  flattenThreadTree,
  graftThreadChildren,
  hydrateThreadRows,
  loadThreadPage,
  refreshThreadTreePosts,
  missingAncestorFromChain,
  threadPageCarriesRoot,
  threadPageData,
  threadPostAt,
  THREAD_REPLY_PAGE_SIZE,
  type LoadedThreadPage,
} from '@/lib/thread-page';
import {
  readThreadReplySort,
  writeThreadReplySort,
  type ThreadReplySort,
} from '@/lib/thread-reply-sort';
import type { ThreadReplyMemoryTrimPlan } from '@/lib/thread-reply-working-set';
import {
  captureThreadSessionGeneration,
  readThreadSession,
  threadSessionIsFresh,
  writeThreadSession,
} from '@/lib/thread-session-cache';

const RECONCILE_DELAYS_MS = [2_000, 5_000];
/** How long side paint may hold a reply page before it fills in after. */
const THREAD_PAINT_HOLD_MS = 350;
/** How long the posts above may hold the first reply page. */
const ANCESTOR_HOLD_MS = 1_200;
const FOCUS_PARENT_HOPS = 12;
const DUPLICATE_PAGE_HOPS = 3;

const EMPTY_PAINT: FeedSidePaint = { quoted: {}, tallies: {}, memberships: {} };

type ReplyList = {
  sort: ThreadReplySort;
  tree: ThreadNode[];
  hasMore: boolean;
  cursor: ThreadPageCursor | null;
  /** Viewer whose nested replies this list includes. */
  viewer: string | null;
  legacy: boolean;
  /** A later page was appended. */
  paged: boolean;
};

export type ThreadDataSource = {
  author: string;
  postId: string;
  groupId?: string | null;
  rootPath: string;
  fetchRoot: (client: OnSocial) => Promise<PostRow | null>;
  /** A missing post may live elsewhere. True when navigation started. */
  onMissing?: () => Promise<boolean>;
};

function listFrom(data: PersonalPostPageData | null): ReplyList {
  const tree = data?.replyTree ?? [];
  const edge = tree[tree.length - 1];
  const hasMore = Boolean(data?.hasMoreReplies);
  return {
    sort: 'conversation',
    tree,
    hasMore,
    cursor:
      data?.replyCursor ??
      (hasMore && edge
        ? {
            blockHeight: Number(edge.post.blockHeight) || 0,
            path: edge.path,
            offset: tree.length,
          }
        : null),
    viewer: data?.replyViewer ?? null,
    legacy: Boolean(data?.legacyReplies),
    paged: false,
  };
}

function mergePaint(a: FeedSidePaint, b: FeedSidePaint): FeedSidePaint {
  return {
    quoted: { ...a.quoted, ...b.quoted },
    tallies: { ...a.tallies, ...b.tallies },
    memberships: { ...a.memberships, ...b.memberships },
  };
}

/** Seed bylines now and start the side paint for these posts. */
function startPaint(posts: PostRow[]): Promise<FeedSidePaint | null> {
  if (posts.length === 0) return Promise.resolve(null);
  seedPostAuthorProfilesFromFeed(posts, { notify: true });
  return loadFeedPaint(posts).catch(() => null);
}

function withLocals(
  tree: ThreadNode[],
  locals: readonly PostRow[],
  rootPath: string,
  sort: ThreadReplySort
): ThreadNode[] {
  return locals.reduce(
    (next, local) => graftConfirmedReply(next, local, rootPath, sort),
    tree
  );
}

/** Reply loading, paging and refresh for a personal or guild thread. */
export function useThreadData({
  source,
  initial,
  viewer,
  engagementRef,
}: {
  source: ThreadDataSource;
  initial: PersonalPostPageData | null;
  viewer: string | null;
  /** Live engagement map, read when session snapshots are written. */
  engagementRef: { current: PostEngagementMap | null };
}) {
  const { rootPath } = source;
  /*
   * Stale-while-revalidate seed: a thread opened earlier this session paints
   * its replies instantly. Full SSR data is fresher and wins; the tapped feed
   * row always stays the root — it is what the user saw.
   */
  const [seed] = useState(() => {
    const ssr = initial != null && !isFeedRowSeed(initial);
    const cached = ssr ? null : readThreadSession(rootPath);
    if (!cached) return { data: initial, fromCache: false, ssr };
    const data: PersonalPostPageData = {
      ...cached,
      root: reopenedThreadRoot(initial?.root, cached.root),
      engagement: { ...cached.engagement, ...(initial?.engagement ?? {}) },
    };
    return { data, fromCache: true, ssr };
  });
  const seeded = seed.data;
  const seedResolved = Boolean(seeded?.directRepliesResolved);

  const [loadState, setLoadState] = useState<ThreadLoadState>(
    seeded ? 'ready' : 'loading'
  );
  const [root, setRoot] = useState<PostRow | null>(seeded?.root ?? null);
  const [rootRevision, setRootRevision] = useState<ThreadRootRevision | null>(
    null
  );
  const [ancestors, setAncestors] = useState<PostRow[] | null>(
    seeded?.ancestors ?? null
  );
  const [missingAncestor, setMissingAncestor] = useState(() =>
    missingAncestorFromChain(seeded?.root, seeded?.ancestors)
  );
  /** Cold permalink: `postsCurrent` miss proven by latest `operation === "remove"`. */
  const [coldDeletedRoot, setColdDeletedRoot] = useState(false);
  const [list, setListState] = useState<ReplyList>(() => listFrom(seeded));
  const [repliesResolved, setRepliesResolved] = useState(seedResolved);
  const [repliesFailed, setRepliesFailed] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [shareTailReady, setShareTailReady] = useState(seedResolved);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Soft-refresh whisper — never blanks a painted thread. */
  const [softListAlert, setSoftListAlert] = useState<string | null>(null);
  const [paint, setPaint] = useState<FeedSidePaint>(
    seeded?.paint ?? EMPTY_PAINT
  );
  const [localReplies, setLocalReplies] = useState<PostRow[]>(() =>
    feedOriginSeedLocalReplies(initial)
  );
  const [localQuotes, setLocalQuotes] = useState<PostRow[]>([]);
  const [pinned, setPinned] = useState<ReadonlySet<string>>(() => new Set());

  const listRef = useRef(list);
  const rootRef = useRef(root);
  const localsRef = useRef(localReplies);
  const viewerRef = useRef(viewer);
  const sourceRef = useRef(source);
  const paintRef = useRef(paint);
  const ancestorsRef = useRef(ancestors);
  const resolvedRef = useRef(seedResolved);
  const failedRef = useRef(false);
  /** Bumped whenever the list is replaced; late pages from before are dropped. */
  const epochRef = useRef(0);
  const moreInFlightRef = useRef(false);
  const reconcileTimersRef = useRef<number[]>([]);
  const mountedRef = useRef(true);

  useLayoutEffect(() => {
    viewerRef.current = viewer;
    sourceRef.current = source;
    rootRef.current = root;
    paintRef.current = paint;
    ancestorsRef.current = ancestors;
  });

  useEffect(() => {
    mountedRef.current = true;
    const timers = reconcileTimersRef.current;
    return () => {
      mountedRef.current = false;
      for (const timer of timers) window.clearTimeout(timer);
      timers.length = 0;
    };
  }, []);

  const setList = useCallback((next: ReplyList) => {
    listRef.current = next;
    setListState(next);
  }, []);

  const setLocals = useCallback((next: PostRow[]) => {
    localsRef.current = next;
    setLocalReplies(next);
  }, []);

  const settleReplies = useCallback((failed: boolean) => {
    resolvedRef.current = true;
    failedRef.current = failed;
    setRepliesResolved(true);
    setRepliesFailed(failed);
    setSorting(false);
    setShareTailReady(true);
  }, []);

  const paintFor = useCallback(async (posts: PostRow[]) => {
    const task = startPaint(posts).then((next) => {
      if (next && mountedRef.current) {
        setPaint((current) => mergePaint(current, next));
      }
      return next;
    });
    await capFeedTask(task, null, THREAD_PAINT_HOLD_MS);
  }, []);

  const chainRef = useRef<{ path: string; task: Promise<PostRow[]> } | null>(
    null
  );
  /** Read the posts above once and paint them together. */
  const chainFor = useCallback(
    (parentPath: string): Promise<PostRow[]> => {
      if (chainRef.current?.path === parentPath) return chainRef.current.task;
      const task = loadAncestorChain(parentPath)
        .then(async (loaded) => {
          if (loaded.ancestors.length > 0) await paintFor(loaded.ancestors);
          return loaded;
        })
        .catch(() => ({
          ancestors: [] as PostRow[],
          missingAncestor: false,
        }))
        .then((loaded) => {
          const chain = loaded.ancestors;
          if (!mountedRef.current) return chain;
          if (ancestorsRef.current) return ancestorsRef.current;
          ancestorsRef.current = chain;
          setAncestors(chain);
          setMissingAncestor(loaded.missingAncestor);
          const cached = readThreadSession(rootPath);
          if (cached && !cached.ancestors && chain.length > 0) {
            writeThreadSession(rootPath, { ...cached, ancestors: chain });
          }
          return chain;
        });
      chainRef.current = { path: parentPath, task };
      return task;
    },
    [paintFor, rootPath]
  );

  const remember = useCallback(
    (
      page: LoadedThreadPage,
      pageRoot: PostRow,
      generation: ReturnType<typeof captureThreadSessionGeneration>
    ) => {
      const data = threadPageData(pageRoot, page);
      writeThreadSession(
        rootPath,
        withConfirmedLocalsInThreadPage(
          {
            ...data,
            quotes: seeded?.quotes ?? [],
            engagement: engagementRef.current ?? seeded?.engagement ?? {},
            scarceEmbeds: scarceEmbedsForOpenRoot(pageRoot),
            ...(ancestorsRef.current?.length
              ? { ancestors: ancestorsRef.current }
              : {}),
            paint: paintRef.current,
          },
          localsRef.current,
          rootPath
        ),
        generation
      );
    },
    [engagementRef, rootPath, seeded]
  );

  const applyPage = useCallback(
    (page: LoadedThreadPage, sort: ThreadReplySort) => {
      const locals = withoutIndexedPosts(
        localsRef.current,
        flattenThreadTree(page.replies)
      );
      if (locals.length !== localsRef.current.length) setLocals(locals);
      const painted = listRef.current;
      setList({
        sort,
        tree: withLocals(page.replies, locals, rootPath, sort),
        hasMore: page.hasMore && page.next != null,
        cursor: page.next,
        // A refresh keeps the lines already painted. A viewer change takes
        // the page that was read for the new account.
        viewer:
          painted.viewer !== viewerRef.current
            ? page.viewer
            : resolvedRef.current && painted.sort === sort
              ? painted.viewer
              : page.viewer,
        legacy: Boolean(page.legacy),
        paged: false,
      });
      if (page.anchor && !ancestorsRef.current) {
        const parentPath = page.anchor.parentPath?.trim();
        if (page.ancestors.length > 0 || !parentPath) {
          ancestorsRef.current = page.ancestors;
          setAncestors(page.ancestors);
          setMissingAncestor(
            missingAncestorFromChain(page.anchor, page.ancestors)
          );
        } else {
          void chainFor(parentPath);
        }
      }
      setLoadMoreError(null);
      settleReplies(false);
    },
    [chainFor, rootPath, setList, setLocals, settleReplies]
  );

  const load = useCallback(
    async (options: { background?: boolean; opening?: boolean } = {}) => {
      const epoch = ++epochRef.current;
      const live = () => mountedRef.current && epochRef.current === epoch;
      const generation = captureThreadSessionGeneration(rootPath);
      const background = Boolean(options.background);
      const sort = listRef.current.sort;
      moreInFlightRef.current = false;
      setLoadingMore(false);
      if (!background) {
        setLoadState('loading');
        setError(null);
      }
      const client = createReadOnlyOnSocialClient();
      const current = sourceRef.current;
      const viewerNow = viewerRef.current;
      if (!options.opening) invalidateThreadFirstPage(rootPath);
      const pagePromise = (
        sort === 'conversation'
          ? startThreadFirstPage(rootPath, viewerNow)
          : loadThreadPage(client, rootPath, {
              sort,
              viewer: viewerNow,
              legacy: listRef.current.legacy,
            })
      ).then(
        (page) => page,
        () => null
      );

      // The page carries the post when `thread_page` answers. Otherwise the
      // post read runs beside the replies.
      let root: PostRow | null;
      try {
        const carried = threadPageCarriesRoot()
          ? (await pagePromise)?.anchor
          : null;
        root = carried ?? (await current.fetchRoot(client));
        // `thread_page` rows come from `posts_feed`, which omits `actorId`.
        if (root && carried && !root.actorId?.trim()) {
          const full = await current.fetchRoot(client).catch(() => null);
          const actorId = full?.actorId?.trim();
          if (actorId) root = { ...root, actorId };
        }
      } catch {
        if (!live()) return;
        if (background) {
          const page = await pagePromise;
          if (!live()) return;
          if (page && !resolvedRef.current) applyPage(page, sort);
          if (!page && !resolvedRef.current) settleReplies(true);
          else if (resolvedRef.current) setShareTailReady(true);
          if (!failedRef.current) {
            setSoftListAlert(emptyCopyWhenOffline(emptyCopy.couldntLoadPost));
          }
          return;
        }
        settleReplies(false);
        setLoadState('error');
        setError(emptyCopyWhenOffline(emptyCopy.couldntLoadPost));
        return;
      }
      if (!live()) return;

      const parentPath = root?.parentPath?.trim();
      const chainPromise: Promise<PostRow[] | null> =
        parentPath && !ancestorsRef.current && !threadPageCarriesRoot()
          ? capFeedTask(chainFor(parentPath), null, ANCESTOR_HOLD_MS)
          : Promise.resolve(null);
      const seedRoot = initial?.root ?? null;
      const keepRow = shouldKeepFeedRowRoot({
        background,
        seedMatches: feedRowSeedMatches(initial, {
          author: current.author,
          postId: current.postId,
          groupId: current.groupId,
        }),
        seedRoot,
        paintedRoot: rootRef.current,
      });

      if (!root && !background && (await current.onMissing?.())) return;
      if (!live()) return;

      let provenDeletedRoot = false;
      if (!root && !background && !current.groupId) {
        provenDeletedRoot = await personalPostLatestOperationIsRemove({
          author: current.author,
          postId: current.postId,
        });
        if (!live()) return;
      }

      // A post that is not on screen yet lands together with its replies.
      let arriving: PostRow | null = null;
      const land = () => {
        if (arriving) {
          rootRef.current = arriving;
          setRoot(arriving);
          arriving = null;
        }
        if (!background) setLoadState('ready');
      };

      if (keepRow && seedRoot) {
        const painted = rootRef.current;
        const shown =
          painted && isSolidThreadRootSeed(painted) ? painted : seedRoot;
        setRootRevision(rowSeedRevision(shown, root));
        if (root) {
          const filled = fillThreadRootSeed(shown, root);
          if (filled !== shown) {
            rootRef.current = filled;
            setRoot(filled);
          }
        }
      } else if (root || !background) {
        setRootRevision(null);
        if (root) {
          const page = await pagePromise;
          if (!live()) return;
          const anchor = page?.anchor;
          // `thread_page` anchors come from `posts_feed`, which omits `actorId`.
          // Keep the signer already copied onto this root.
          const carriedActor = root.actorId?.trim();
          const full = anchor
            ? carriedActor && !anchor.actorId?.trim()
              ? { ...anchor, actorId: carriedActor }
              : anchor
            : (await hydrateThreadRows(client, [root]))[0]!;
          if (!live()) return;
          root = full;
          arriving = full;
        } else {
          setRoot(null);
        }
      }

      setSoftListAlert(null);
      if (!root) {
        if (!background) {
          setColdDeletedRoot(provenDeletedRoot);
          setLoadState(provenDeletedRoot ? 'ready' : 'missing');
        }
        // A proven deleted root still paints surviving replies.
        const page = await pagePromise;
        if (!live()) return;
        if (page) applyPage(page, sort);
        else settleReplies(!resolvedRef.current);
        return;
      }
      if (!background) setColdDeletedRoot(false);

      const page = await pagePromise;
      if (!live()) return;
      if (!page) {
        land();
        if (resolvedRef.current && !failedRef.current) {
          setSoftListAlert(emptyCopyWhenOffline(emptyCopy.couldntLoadReplies));
        } else {
          settleReplies(true);
        }
        return;
      }
      if (background && listRef.current.paged) {
        land();
        setShareTailReady(true);
        return;
      }
      await Promise.all([
        chainPromise,
        paintFor([root, ...page.ancestors, ...flattenThreadTree(page.replies)]),
      ]);
      if (!live()) return;
      land();
      applyPage(page, sort);
      if (sort === 'conversation') {
        const shown = rootRef.current;
        remember(
          page,
          keepRow && shown && !rowSeedRevision(shown, root)
            ? fillThreadRootSeed(shown, root)
            : root,
          generation
        );
      }
    },
    [applyPage, chainFor, initial, paintFor, remember, rootPath, settleReplies]
  );

  const loadRef = useRef(load);
  useLayoutEffect(() => {
    loadRef.current = load;
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const locals = localsRef.current;
      for (const reply of locals) {
        if (!(Number(reply.blockHeight) > 0)) {
          patchThreadCachesAfterConfirmedReply({ rootPath, reply });
        }
      }
      if (locals.length > 0) {
        const current = listRef.current;
        setList({
          ...current,
          tree: withLocals(current.tree, locals, rootPath, current.sort),
        });
      }
      if (seed.ssr && seeded?.directRepliesResolved) {
        // The server just read this thread.
        if (!readThreadSession(rootPath) || !threadSessionIsFresh(rootPath)) {
          writeThreadSession(rootPath, seeded);
        }
        return;
      }
      const painted = rootRef.current;
      const solid = Boolean(painted && isSolidThreadRootSeed(painted));
      if (seed.fromCache && solid && threadSessionIsFresh(rootPath)) return;
      void loadRef.current({
        background: solid,
        opening: true,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [rootPath, seed, seeded, setList]);

  const openedViewerRef = useRef(viewer);
  useEffect(() => {
    if (openedViewerRef.current === viewer) return;
    openedViewerRef.current = viewer;
    viewerRef.current = viewer;
    // Keep the painted post. Reload replies for the new viewer.
    setList({
      ...listRef.current,
      viewer,
    });
    invalidateThreadFirstPage(rootPath);
    void loadRef.current({
      background: Boolean(rootRef.current),
    });
  }, [rootPath, setList, viewer]);

  const parentPath = root?.parentPath?.trim() ?? '';
  const needsChain =
    Boolean(parentPath) && ancestors == null && repliesResolved;
  useEffect(() => {
    if (needsChain) void chainFor(parentPath);
  }, [chainFor, needsChain, parentPath]);

  const refresh = useCallback(
    (options: { background?: boolean } = {}) => loadRef.current(options),
    []
  );

  const retryReplies = useCallback(() => {
    resolvedRef.current = false;
    failedRef.current = false;
    setRepliesResolved(false);
    setRepliesFailed(false);
    void loadRef.current({ background: true });
  }, []);

  const changeSort = useCallback(
    (sort: ThreadReplySort) => {
      writeThreadReplySort(sort);
      if (sort === listRef.current.sort) return;
      const epoch = ++epochRef.current;
      const live = () => mountedRef.current && epochRef.current === epoch;
      const current = listRef.current;
      moreInFlightRef.current = false;
      setLoadingMore(false);
      setLoadMoreError(null);
      // Keep the painted replies until the new order lands.
      setList({
        sort,
        tree: current.tree,
        hasMore: false,
        cursor: null,
        viewer: current.viewer,
        legacy: current.legacy,
        paged: current.paged,
      });
      if (current.tree.length === 0) {
        resolvedRef.current = false;
        failedRef.current = false;
        setRepliesResolved(false);
        setRepliesFailed(false);
      }
      setSorting(true);
      void (async () => {
        try {
          const page = await loadThreadPage(
            createReadOnlyOnSocialClient(),
            rootPath,
            {
              sort,
              viewer: viewerRef.current,
              withAncestors: false,
              legacy: current.legacy,
            }
          );
          if (!live()) return;
          await paintFor(flattenThreadTree(page.replies));
          if (live()) applyPage(page, sort);
        } catch {
          if (!live()) return;
          if (current.tree.length > 0) {
            setList(current);
            setSorting(false);
            setSoftListAlert(
              emptyCopyWhenOffline(emptyCopy.couldntLoadReplies)
            );
            return;
          }
          settleReplies(true);
        }
      })();
    },
    [applyPage, paintFor, rootPath, setList, settleReplies]
  );

  // First paint stays Conversation so permalink HTML hydrates. Then the
  // last chosen sort takes over before the browser paints.
  useLayoutEffect(() => {
    const preferred = readThreadReplySort();
    if (preferred !== listRef.current.sort) changeSort(preferred);
  }, [changeSort, rootPath]);

  const loadMore = useCallback(() => {
    const start = listRef.current;
    if (
      moreInFlightRef.current ||
      !resolvedRef.current ||
      failedRef.current ||
      !start.hasMore ||
      !start.cursor
    ) {
      return;
    }
    moreInFlightRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);
    const epoch = epochRef.current;
    const live = () => mountedRef.current && epochRef.current === epoch;
    void (async () => {
      try {
        const client = createReadOnlyOnSocialClient();
        let cursor: ThreadPageCursor | null = start.cursor;
        let page: LoadedThreadPage;
        let fresh: ThreadNode[] = [];
        for (let hop = 0; ; hop += 1) {
          page = await loadThreadPage(client, rootPath, {
            sort: start.sort,
            limit: THREAD_REPLY_PAGE_SIZE,
            cursor,
            viewer: viewerRef.current,
            withAncestors: false,
            legacy: start.legacy,
          });
          if (!live()) return;
          const seen = new Set(listRef.current.tree.map((node) => node.path));
          fresh = page.replies.filter((node) => {
            if (seen.has(node.path)) return false;
            seen.add(node.path);
            return true;
          });
          if (
            fresh.length > 0 ||
            !page.hasMore ||
            !page.next ||
            hop >= DUPLICATE_PAGE_HOPS
          ) {
            break;
          }
          cursor = page.next;
        }
        await paintFor(flattenThreadTree(fresh));
        if (!live()) return;
        const latest = listRef.current;
        const seen = new Set(latest.tree.map((node) => node.path));
        const added = fresh.filter((node) => !seen.has(node.path));
        const locals = withoutIndexedPosts(
          localsRef.current,
          flattenThreadTree(page.replies)
        );
        if (locals.length !== localsRef.current.length) setLocals(locals);
        // A reply confirmed here may arrive again with its indexed row.
        const merged = refreshThreadTreePosts(
          latest.tree,
          page.replies.map((node) => node.post)
        );
        setList({
          ...latest,
          tree: withLocals(
            [...merged, ...added],
            locals,
            rootPath,
            latest.sort
          ),
          hasMore: page.hasMore && page.next != null && added.length > 0,
          cursor: page.next,
          paged: true,
        });
      } catch {
        if (live()) {
          setLoadMoreError(
            emptyCopyWhenOffline(emptyCopy.couldntLoadMoreReplies)
          );
        }
      } finally {
        if (live()) {
          moreInFlightRef.current = false;
          setLoadingMore(false);
        }
      }
    })();
  }, [paintFor, rootPath, setList, setLocals]);

  const trim = useCallback(
    (plan: ThreadReplyMemoryTrimPlan) => {
      if (moreInFlightRef.current) return;
      epochRef.current += 1;
      setList({
        ...listRef.current,
        tree: plan.tree,
        hasMore: true,
        cursor: plan.cursor,
        paged: true,
      });
    },
    [setList]
  );

  const pin = useCallback((path: string) => {
    setPinned((current) => {
      const next = new Set(current);
      next.delete(path);
      next.add(path);
      return next;
    });
  }, []);

  /**
   * Bring a reply into this thread: follow it when folded, or read it and
   * its parents when it lies beyond the loaded rows.
   */
  const findReply = useCallback(
    async (replyId: string): Promise<'found' | 'missing' | 'error'> => {
      const current = listRef.current;
      const loaded = flattenThreadTree(current.tree).find(
        (post) => post.postId === replyId
      );
      if (loaded) {
        pin(postContentPath(loaded));
        return 'found';
      }
      const epoch = epochRef.current;
      const client = createReadOnlyOnSocialClient();
      try {
        const top = ancestorsRef.current?.[0];
        const conversationRoot =
          rootRef.current?.rootPath?.trim() ||
          (top ? postContentPath(top) : rootPath);
        const hit = await client.query.threads.findReply(
          conversationRoot,
          replyId
        );
        if (!hit || hit.postId !== replyId) return 'missing';
        const chain: PostRow[] = [hit];
        let parent = hit.parentPath?.trim() ?? '';
        while (
          parent &&
          parent !== rootPath &&
          !findThreadNode(listRef.current.tree, parent) &&
          chain.length < FOCUS_PARENT_HOPS
        ) {
          const up = await threadPostAt(client, parent);
          if (!up) break;
          chain.unshift(up);
          parent = up.parentPath?.trim() ?? '';
        }
        if (!mountedRef.current || epochRef.current !== epoch) return 'missing';
        const latest = listRef.current;
        if (parent !== rootPath && !findThreadNode(latest.tree, parent)) {
          return 'missing';
        }
        const rows = await hydrateThreadRows(client, chain);
        if (!mountedRef.current || epochRef.current !== epoch) return 'missing';
        seedPostAuthorProfilesFromFeed(rows, { notify: true });
        const now = listRef.current;
        let tree = now.tree;
        let rest = rows;
        if (parent === rootPath) {
          const head = rows[0]!;
          const path = postContentPath(head);
          if (!findThreadNode(tree, path)) {
            tree = [...tree, leafThreadNode(head, path)];
          }
          rest = rows.slice(1);
        }
        if (
          now.sort !== 'conversation' &&
          (rest.length > 0 || parent !== rootPath)
        ) {
          // Ranked lists hold direct replies only.
          return 'missing';
        }
        setList({ ...now, tree: graftThreadChildren(tree, rest) });
        pin(postContentPath(hit));
        return 'found';
      } catch {
        return 'error';
      }
    },
    [pin, rootPath, setList]
  );

  /** Re-read only the replies confirmed here and the posts they answer. */
  const reconcile = useCallback(async () => {
    const locals = localsRef.current;
    if (locals.length === 0) return;
    const client = createReadOnlyOnSocialClient();
    const wanted = new Map<string, { accountId: string; postId: string }>();
    for (const local of locals) {
      wanted.set(postContentPath(local), local);
      const parent = findThreadNode(
        listRef.current.tree,
        local.parentPath?.trim() ?? ''
      );
      if (parent) wanted.set(parent.path, parent.post);
    }
    try {
      const result = await client.query.feed.statesByIds(
        [...wanted.values()].map(({ accountId, postId }) => ({
          accountId,
          postId,
        }))
      );
      if (!mountedRef.current || !Array.isArray(result)) return;
      const rows = result.filter((row) => wanted.has(postContentPath(row)));
      if (rows.length === 0) return;
      const latest = listRef.current;
      const remaining = withoutIndexedPosts(localsRef.current, rows);
      const waiting = new Set(
        remaining.map((local) => local.parentPath?.trim() ?? '')
      );
      const fresh = rows.map((row) => {
        const path = postContentPath(row);
        const held = waiting.has(path)
          ? findThreadNode(latest.tree, path)?.post.replyCount
          : undefined;
        return held != null && Number(held) > Number(row.replyCount ?? 0)
          ? { ...row, replyCount: held }
          : row;
      });
      setList({ ...latest, tree: refreshThreadTreePosts(latest.tree, fresh) });
      if (remaining.length !== localsRef.current.length) setLocals(remaining);
    } catch {
      // The confirmed reply stays painted.
    }
  }, [setList, setLocals]);

  /** Add a confirmed reply to this thread. False when it belongs elsewhere. */
  const insertConfirmedReply = useCallback(
    (optimistic: PostRow): boolean => {
      const reply = withIndexedTimestamp(optimistic);
      const current = listRef.current;
      if (!replyBelongsToThread(current.tree, reply, rootPath)) return false;
      const key = postKey(reply);
      const known =
        localsRef.current.some((row) => postKey(row) === key) ||
        threadHasConfirmedReply(current.tree, reply);
      if (known) return false;
      setLocals([...localsRef.current, reply]);
      setList({
        ...current,
        tree: graftConfirmedReply(current.tree, reply, rootPath, current.sort),
      });
      pin(postContentPath(reply));
      patchThreadCachesAfterConfirmedReply({ rootPath, reply });
      armThreadReconcile(
        reconcileTimersRef.current,
        RECONCILE_DELAYS_MS,
        () => {
          void reconcile();
        }
      );
      return true;
    },
    [pin, reconcile, rootPath, setList, setLocals]
  );

  /** Drop a sending reply that never confirmed. */
  const dropLocalReply = useCallback(
    (replyKey: string) => {
      const current = listRef.current;
      const locals = localsRef.current.filter(
        (row) => postKey(row) !== replyKey
      );
      if (locals.length === localsRef.current.length) {
        const tree = ungraftThreadReply(current.tree, replyKey);
        if (tree === current.tree) return;
        setList({ ...current, tree });
        return;
      }
      setLocals(locals);
      setList({
        ...current,
        tree: ungraftThreadReply(current.tree, replyKey),
      });
    },
    [setList, setLocals]
  );

  const insertConfirmedQuote = useCallback(
    (quote: PostRow) => {
      setLocalQuotes((current) => [...current, quote]);
      invalidateThreadOpenCaches(rootPath);
    },
    [rootPath]
  );

  return {
    loadState,
    error,
    root,
    rootRevision,
    ancestors,
    missingAncestor,
    coldDeletedRoot,
    replyTree: list.tree,
    replySort: list.sort,
    changeSort,
    hasMoreReplies: list.hasMore,
    repliesResolved,
    repliesFailed,
    sorting,
    shareTailReady,
    loadingMore,
    loadMoreError,
    softListAlert,
    setSoftListAlert,
    seededEngagement: seeded?.engagement ?? null,
    seededQuotes: seeded?.quotes,
    localQuotes,
    paint,
    replyViewer: list.viewer,
    pinned,
    refresh,
    retryReplies,
    loadMore,
    trim,
    findReply,
    insertConfirmedReply,
    dropLocalReply,
    insertConfirmedQuote,
  };
}

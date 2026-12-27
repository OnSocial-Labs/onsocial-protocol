'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { GroupConversation, PostRow, ThreadNode } from '@onsocial/sdk';
import type { GuildMembershipOutcome } from '@/features/guilds/guild-membership-action';
import {
  conversationFromInitial,
  EMPTY_GUILD_THREAD_ACCESS,
  groupPostContentPath,
  guildThreadLoadError,
  guildThreadLoadMoreError,
  nextGuildThreadMembership,
  type GuildThreadLoadState,
} from '@/features/guilds/guild-thread-data';
import {
  parseGuildStructure,
  type GuildStructureDocument,
  type GuildViewerAccess,
} from '@/features/guilds/guild-structure';
import { resolveViewerAllowlistSpaceIds } from '@/features/guilds/guild-space-write';
import { resolveGuildViewerAccess } from '@/features/guilds/guild-viewer-access';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { emptyCopy, emptyCopyWhenOffline } from '@/lib/empty-copy';
import type { PostEngagementMap } from '@/lib/feed-paint-hydrate';
import { postKey } from '@/lib/post-display';
import {
  directRepliesToTree,
  enrichPaintedReplyTree,
  graftVisibleReplies,
  mergePaintedDirectReplies,
  mergePaintedReplyTreeWithFirstPage,
  replyLoadMoreCursor,
  scheduleThreadIdle,
  shouldPaintDirectReplies,
  shouldReplacePaintedFirstPage,
  startThreadFirstPage,
  visibleReplyPaths,
} from '@/lib/thread-first-page';
import { scarceEmbedsForOpenRoot } from '@/features/scarces/scarce-embed-ledger';
import {
  armThreadReconcile,
  backgroundRefreshReplySeat,
  planThreadLoad,
} from '@/lib/thread-open';
import {
  feedRowSeedMatches,
  isSolidThreadRootSeed,
  rowSeedRevision,
  shouldKeepFeedRowRoot,
  type ThreadRootRevision,
} from '@/lib/row-seed-root';
import {
  feedOriginSeedLocalReplies,
  patchThreadCachesAfterConfirmedReply,
  withConfirmedLocalsInThreadPage,
} from '@/lib/thread-confirmed-reply';
import {
  readGuildThreadSession,
  writeGuildThreadSession,
} from '@/lib/thread-session-cache';
import { writeGuildMembershipCache } from '@/lib/guild-membership-cache';
import type { GuildPostPageData } from '@/lib/load-guild-post-page';
import {
  THREAD_REPLY_PAGE_SIZE,
  THREAD_REPLY_TREE_DEPTH,
  THREAD_REPLY_TREE_MAX_NODES,
} from '@/lib/load-personal-post-page';
import { indexedPostsVisibleInThread } from '@/lib/thread-confirmed-reply';
import { leafThreadNode, withoutIndexedPosts } from '@/lib/thread-display';

export type { GuildThreadLoadState } from '@/features/guilds/guild-thread-data';
export {
  GUILD_THREAD_LOAD_ERROR,
  GUILD_THREAD_LOAD_MORE_REPLIES_ERROR,
  GUILD_THREAD_MISSING,
  groupPostContentPath,
  guildThreadMissingCopy,
} from '@/features/guilds/guild-thread-data';

const REPLY_PAGE_SIZE = THREAD_REPLY_PAGE_SIZE;
const REPLY_TREE_DEPTH = THREAD_REPLY_TREE_DEPTH;
const REPLY_TREE_MAX_NODES = THREAD_REPLY_TREE_MAX_NODES;
const RECONCILE_DELAYS_MS = [2_000, 5_000];

/**
 * Conversation, structure, and ACL for a guild thread.
 * Callers own compose, sheets, and membership mutations.
 */
export function useGuildThreadData({
  groupId,
  author,
  postId,
  initial = null,
  accountId,
  engagementLatestRef = null,
}: {
  groupId: string;
  author: string;
  postId: string;
  initial?: GuildPostPageData | null;
  accountId: string | null;
  walletLoading: boolean;
  /** Live engagement map from the panel, read when snapshots are written. */
  engagementLatestRef?: { current: PostEngagementMap | null } | null;
}): {
  loadState: GuildThreadLoadState;
  error: string | null;
  softListAlert: string | null;
  setSoftListAlert: Dispatch<SetStateAction<string | null>>;
  /** Feed-row open: Edited / Deleted from the background refetch. */
  rootRevision: ThreadRootRevision | null;
  /** False until the first tree fetch resolves — gates the discover peek. */
  repliesResolved: boolean;
  /** Empty-tail gate for More from — share counts known before peek mounts. */
  shareTailReady: boolean;
  /** Engagement the panel's `usePostEngagement` should seed from. */
  seededEngagement: PostEngagementMap | null;
  conversation: GroupConversation;
  setConversation: Dispatch<SetStateAction<GroupConversation>>;
  replyTree: ThreadNode[];
  setReplyTree: Dispatch<SetStateAction<ThreadNode[]>>;
  localReplies: PostRow[];
  setLocalReplies: Dispatch<SetStateAction<PostRow[]>>;
  localQuotes: PostRow[];
  setLocalQuotes: Dispatch<SetStateAction<PostRow[]>>;
  guildStructure: GuildStructureDocument | null;
  guildName: string | null;
  viewerAccess: GuildViewerAccess;
  isMember: boolean;
  isBlacklisted: boolean;
  accessGated: boolean;
  memberDriven: boolean;
  joinPending: boolean;
  joinCancelReady: boolean;
  pendingJoinProposalId: string | null;
  viewerAccessResolved: boolean;
  hasMoreReplies: boolean;
  setHasMoreReplies: Dispatch<SetStateAction<boolean>>;
  hasMoreRepliesRef: MutableRefObject<boolean>;
  paginatedRef: MutableRefObject<boolean>;
  loadingMore: boolean;
  loadMoreError: string | null;
  rootPath: string;
  refresh: (options?: { background?: boolean }) => Promise<void>;
  loadMore: () => void;
  scheduleReconcile: () => void;
  applyMembershipOutcome: (outcome: GuildMembershipOutcome) => void;
} {
  const threadKey = `${groupId}/${author}/${postId}`;
  const threadKeyRef = useRef(threadKey);
  threadKeyRef.current = threadKey;
  const rootPath = groupPostContentPath(author, groupId, postId);
  /*
   * Stale-while-revalidate seed, mirroring the personal thread panel: a
   * guild thread opened earlier this session paints its replies instantly
   * from the session cache while `refresh` revalidates in the background.
   * Full SSR data (direct page load) is fresher and wins; the tapped feed
   * row always stays the root — it is what the user saw.
   */
  const [sessionSeed] = useState(() => {
    const cached =
      initial && initial.replyTree.length > 0
        ? null
        : readGuildThreadSession(rootPath);
    if (!cached) return { data: initial, fromCache: false };
    return {
      fromCache: true,
      data: {
        root: initial?.root ?? cached.root,
        replies: cached.replies,
        quotes: cached.quotes,
        replyTree: cached.replyTree,
        hasMoreReplies: cached.hasMoreReplies,
        guildName: initial?.guildName ?? cached.guildName,
        memberDriven: initial?.memberDriven ?? cached.memberDriven,
        accessGated: initial?.accessGated ?? cached.accessGated,
        engagement: { ...cached.engagement, ...(initial?.engagement ?? {}) },
        scarceEmbeds: initial?.scarceEmbeds ?? {},
      } satisfies GuildPostPageData,
    };
  });
  const seeded = sessionSeed.data;
  const [loadState, setLoadState] = useState<GuildThreadLoadState>(() =>
    seeded ? 'ready' : 'loading'
  );
  const [rootRevision, setRootRevision] = useState<ThreadRootRevision | null>(
    null
  );
  const [conversation, setConversation] = useState<GroupConversation>(() =>
    conversationFromInitial(seeded)
  );
  const [replyTree, setReplyTree] = useState<ThreadNode[]>(
    () => seeded?.replyTree ?? []
  );
  /** First reply page ready — appear waits on this; graft/tree enrich after. */
  const [repliesResolved, setRepliesResolved] = useState(
    () =>
      sessionSeed.fromCache ||
      Boolean(
        sessionSeed.data?.directRepliesResolved ?? seeded?.directRepliesResolved
      )
  );
  /**
   * Empty-tail gate for More from. Appear does not wait — peek must not mount
   * until share counts are known, or View quotes arriving unmounts it.
   */
  const [shareTailReady, setShareTailReady] = useState(
    () => sessionSeed.fromCache
  );
  const firstPagePaintedRef = useRef(sessionSeed.fromCache);
  const hasMoreRepliesRef = useRef(Boolean(seeded?.hasMoreReplies));
  const [localReplies, setLocalReplies] = useState<PostRow[]>(() =>
    feedOriginSeedLocalReplies(seeded)
  );
  const localRepliesRef = useRef(localReplies);
  localRepliesRef.current = localReplies;
  const [localQuotes, setLocalQuotes] = useState<PostRow[]>([]);
  const [guildStructure, setGuildStructure] =
    useState<GuildStructureDocument | null>(null);
  const [guildName, setGuildName] = useState<string | null>(
    () => seeded?.guildName ?? null
  );
  const [viewerAccess, setViewerAccess] = useState<GuildViewerAccess>(
    EMPTY_GUILD_THREAD_ACCESS
  );
  const [isMember, setIsMember] = useState(false);
  const [isBlacklisted, setIsBlacklisted] = useState(false);
  const [accessGated, setAccessGated] = useState(
    () => seeded?.accessGated ?? false
  );
  const [memberDriven, setMemberDriven] = useState(
    () => seeded?.memberDriven ?? false
  );
  const [joinPending, setJoinPending] = useState(false);
  const [joinCancelReady, setJoinCancelReady] = useState(false);
  const [pendingJoinProposalId, setPendingJoinProposalId] = useState<
    string | null
  >(null);
  const [viewerAccessResolved, setViewerAccessResolved] = useState(false);
  const [hasMoreReplies, setHasMoreReplies] = useState(
    () => seeded?.hasMoreReplies ?? false
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Soft-refresh whisper — never blanks a painted thread. */
  const [softListAlert, setSoftListAlert] = useState<string | null>(null);
  const paginatedRef = useRef(false);
  const reconcileTimersRef = useRef<number[]>([]);
  // Solid feed seeds skip a blanking reload. Thin Talked about shells soft-fill.
  const paintedKeyRef = useRef<string | null>(
    seeded && isSolidThreadRootSeed(seeded.root) ? threadKey : null
  );
  /** Latest open seed. A feed row omits `directRepliesResolved`; SSR sets it. */
  const rowSeedRef = useRef(initial);
  rowSeedRef.current = initial;
  const paintedRootRef = useRef(conversation.root);
  paintedRootRef.current = conversation.root;
  const loadMoreInFlightRef = useRef(false);
  const refreshRequestIdRef = useRef(0);
  /*
   * Snapshot-writes need guild meta even when this fetch's config leg
   * failed; mirror the current state so refresh can read it off-render.
   */
  const guildMetaRef = useRef({ guildName, memberDriven, accessGated });
  guildMetaRef.current = { guildName, memberDriven, accessGated };

  const refresh = useCallback(
    async (options: { background?: boolean } = {}) => {
      const requestId = ++refreshRequestIdRef.current;
      if (!options.background) {
        setLoadState('loading');
        setError(null);
      }
      let replyPageFailed = false;

      const settleBackgroundReplySeat = (rootThrew: boolean) => {
        const seat = backgroundRefreshReplySeat({
          replyPageFailed,
          rootThrew,
        });
        setRepliesResolved(seat.repliesResolved);
        setShareTailReady(seat.shareTailReady);
        if (seat.whisper) {
          setSoftListAlert(
            emptyCopyWhenOffline(emptyCopy.someResultsDidntLoad)
          );
        }
      };

      try {
        const client = createReadOnlyOnSocialClient();
        const postRef = { author, groupId, postId };
        const paintDirect = shouldPaintDirectReplies({
          fromCache: sessionSeed.fromCache,
          paginated: paginatedRef.current,
          directRepliesResolved: sessionSeed.data?.directRepliesResolved,
        });
        const firstPagePromise = paintDirect
          ? startThreadFirstPage(rootPath)
          : null;
        // First reply page runs with the root; cover waits for both. Quotes
        // load on View quotes; config still soft-fills in parallel.
        const rootPromise = client.query.groups.post(postRef);
        const configPromise = client.groups.getConfig(groupId);

        if (firstPagePromise) {
          try {
            const first = await firstPagePromise;
            if (threadKeyRef.current !== threadKey) return;
            if (refreshRequestIdRef.current !== requestId) return;
            if (!paginatedRef.current) {
              const pageTree = directRepliesToTree(first.replies);
              // Keep seed replies (Talked about focus) across first-page merge.
              const merged = withConfirmedLocalsInThreadPage(
                {
                  replies: first.replies,
                  replyTree: pageTree,
                },
                localRepliesRef.current,
                rootPath
              );
              const replaceFirst = shouldReplacePaintedFirstPage({
                background: Boolean(options.background),
                firstPagePainted: firstPagePaintedRef.current,
              });
              if (replaceFirst) {
                setConversation((current) => ({
                  ...current,
                  replies: merged.replies,
                }));
                setReplyTree(merged.replyTree);
              } else {
                // Soft reconcile after Send — fold new directs in; never wipe
                // painted nested / load-more rows (appear/disappear flicker).
                setConversation((current) => ({
                  ...current,
                  replies: mergePaintedDirectReplies(
                    current.replies,
                    merged.replies
                  ),
                }));
                setReplyTree((current) =>
                  mergePaintedReplyTreeWithFirstPage(
                    current,
                    merged.replyTree
                  )
                );
              }
              setHasMoreReplies(first.hasMore);
              hasMoreRepliesRef.current = first.hasMore;
              firstPagePaintedRef.current = true;
              setRepliesResolved(true);
              if (replaceFirst) {
                const visiblePaths = visibleReplyPaths(merged.replies);
                if (visiblePaths.length > 0) {
                  void client.query.threads
                    .visibleReplies(visiblePaths)
                    .then((children) => {
                      if (threadKeyRef.current !== threadKey) return;
                      if (refreshRequestIdRef.current !== requestId) return;
                      if (paginatedRef.current) return;
                      setReplyTree((current) =>
                        graftVisibleReplies(current, children)
                      );
                    })
                    .catch(() => {
                      // Tree walk below still fills the line.
                    });
                }
              }
              const seedRoot = seeded?.root ?? null;
              if (seedRoot) {
                writeGuildThreadSession(
                  rootPath,
                  withConfirmedLocalsInThreadPage(
                    {
                      root: seedRoot,
                      replies: first.replies,
                      quotes: seeded?.quotes ?? [],
                      replyTree: pageTree,
                      hasMoreReplies: first.hasMore,
                      guildName: seeded?.guildName ?? null,
                      memberDriven: seeded?.memberDriven ?? false,
                      accessGated: seeded?.accessGated ?? false,
                      engagement: engagementLatestRef?.current ?? {},
                      scarceEmbeds: scarceEmbedsForOpenRoot(seedRoot),
                    },
                    localRepliesRef.current,
                    rootPath
                  )
                );
              }
            }
          } catch {
            // A loaded root still enriches below. A background miss settles.
            replyPageFailed = true;
          }
        }

        let root: Awaited<typeof rootPromise>;
        try {
          root = await rootPromise;
        } catch (cause) {
          throw cause;
        }
        if (threadKeyRef.current !== threadKey) return;
        if (refreshRequestIdRef.current !== requestId) return;

        const seedRoot = rowSeedRef.current?.root ?? null;
        const keepRow = shouldKeepFeedRowRoot({
          background: Boolean(options.background),
          seedMatches: feedRowSeedMatches(rowSeedRef.current, {
            author,
            postId,
            groupId,
          }),
          seedRoot,
          paintedRoot: paintedRootRef.current,
        });

        // Soft refresh must not blank a painted thread on a null miss.
        // Solid feed-row opens keep the row; thin shells soft-fill the root.
        if (options.background && !root) {
          if (keepRow && seedRoot) {
            setRootRevision(
              rowSeedRevision(
                isSolidThreadRootSeed(paintedRootRef.current)
                  ? paintedRootRef.current!
                  : seedRoot,
                null
              )
            );
          }
          settleBackgroundReplySeat(false);
          return;
        }

        if (keepRow && seedRoot) {
          setRootRevision(
            rowSeedRevision(
              isSolidThreadRootSeed(paintedRootRef.current)
                ? paintedRootRef.current!
                : seedRoot,
              root
            )
          );
        } else {
          setRootRevision(null);
          setConversation((current) => ({
            ...current,
            root,
          }));
        }
        setRepliesResolved(true);
        if (!options.background) {
          setLoadState(root ? 'ready' : 'missing');
        }
        setSoftListAlert(null);
        setShareTailReady(true);

        if (threadKeyRef.current !== threadKey) return;
        if (refreshRequestIdRef.current !== requestId) return;

        const enrichTree = () => {
          if (threadKeyRef.current !== threadKey) return;
          if (refreshRequestIdRef.current !== requestId) return;
          void client.query.groups
            .threadTree(postRef, {
              depth: REPLY_TREE_DEPTH,
              includeQuotes: false,
              replyLimit: REPLY_PAGE_SIZE,
              maxNodes: REPLY_TREE_MAX_NODES,
            })
            .then((treeResult) => {
              if (threadKeyRef.current !== threadKey) return;
              if (refreshRequestIdRef.current !== requestId) return;
              const fetchedTree = treeResult.replies;
              setLocalReplies((current) =>
                withoutIndexedPosts(
                  current,
                  indexedPostsVisibleInThread(
                    fetchedTree,
                    root?.accountId ?? conversation.root?.accountId
                  )
                )
              );
              if (options.background && paginatedRef.current) return;
              const keepFirstPage =
                firstPagePaintedRef.current && !paginatedRef.current;
              setConversation((current) => ({
                root: current.root ?? root,
                replies: keepFirstPage
                  ? current.replies
                  : fetchedTree.map((node) => node.post),
                quotes: current.quotes,
              }));
              setLoadMoreError(null);
              let sessionTree: ThreadNode[] | null = null;
              if (keepFirstPage) {
                setReplyTree((current) => {
                  sessionTree = enrichPaintedReplyTree(current, fetchedTree);
                  return sessionTree;
                });
              } else {
                setReplyTree(fetchedTree);
                sessionTree = fetchedTree;
                const more = fetchedTree.length >= REPLY_PAGE_SIZE;
                setHasMoreReplies(more);
                hasMoreRepliesRef.current = more;
              }
              if (root && sessionTree) {
                const meta = guildMetaRef.current;
                writeGuildThreadSession(
                  rootPath,
                  withConfirmedLocalsInThreadPage(
                    {
                      root,
                      replies: sessionTree.map((node) => node.post),
                      quotes: seeded?.quotes ?? [],
                      replyTree: sessionTree,
                      hasMoreReplies: hasMoreRepliesRef.current,
                      guildName: meta.guildName,
                      memberDriven: meta.memberDriven,
                      accessGated: meta.accessGated,
                      engagement: engagementLatestRef?.current ?? {},
                      scarceEmbeds: scarceEmbedsForOpenRoot(root),
                    },
                    localRepliesRef.current,
                    rootPath
                  )
                );
              }
            })
            .catch(() => {
              // First page / graft already on screen.
            });
        };
        scheduleThreadIdle(enrichTree);

        const rawConfig = await configPromise.catch(() => null);
        if (threadKeyRef.current !== threadKey) return;
        if (refreshRequestIdRef.current !== requestId) return;

        if (rawConfig) {
          setGuildStructure(parseGuildStructure(rawConfig));
          const named =
            typeof rawConfig.name === 'string' ? rawConfig.name.trim() : '';
          // Config miss must not wipe a feed-seeded label back to raw group id.
          if (named) setGuildName(named);
          setMemberDriven(
            rawConfig.member_driven === true || rawConfig.memberDriven === true
          );
        } else {
          setGuildStructure(null);
          setMemberDriven(false);
        }

        if (accountId && rawConfig) {
          const structure = parseGuildStructure(rawConfig);
          const gated =
            rawConfig.is_private === true || rawConfig.isPrivate === true;
          const memberDriven =
            rawConfig.member_driven === true || rawConfig.memberDriven === true;
          const { viewer } = await resolveGuildViewerAccess(
            client,
            groupId,
            accountId,
            {
              memberDriven,
              accessGated: gated,
            }
          );
          if (threadKeyRef.current !== threadKey) return;
          if (refreshRequestIdRef.current !== requestId) return;
          const canWriteSpaceIds = await resolveViewerAllowlistSpaceIds(
            client,
            groupId,
            accountId,
            structure,
            viewer
          );
          if (threadKeyRef.current !== threadKey) return;
          if (refreshRequestIdRef.current !== requestId) return;
          const pending =
            Boolean(viewer.pendingJoinProposalId) ||
            viewer.joinRequest?.status === 'pending';
          setPendingJoinProposalId(viewer.pendingJoinProposalId ?? null);
          setJoinCancelReady(pending);
          setViewerAccess({ ...viewer, canWriteSpaceIds });
          setIsMember(viewer.isMember);
          setIsBlacklisted(viewer.isBlacklisted);
          setAccessGated(gated);
          setJoinPending(pending);
          writeGuildMembershipCache(accountId, groupId, {
            isMember: viewer.isMember,
            joinPending: pending,
          });
          setViewerAccessResolved(true);
        } else {
          setViewerAccess(EMPTY_GUILD_THREAD_ACCESS);
          setIsMember(false);
          setIsBlacklisted(false);
          setPendingJoinProposalId(null);
          setJoinCancelReady(false);
          setAccessGated(
            rawConfig
              ? rawConfig.is_private === true || rawConfig.isPrivate === true
              : false
          );
          setJoinPending(false);
          setViewerAccessResolved(true);
        }
      } catch (cause) {
        if (threadKeyRef.current !== threadKey) return;
        if (refreshRequestIdRef.current !== requestId) return;
        if (options.background) {
          settleBackgroundReplySeat(true);
          return;
        }
        setRepliesResolved(true);
        setShareTailReady(true);
        setLoadState('error');
        setError(guildThreadLoadError(cause));
      }
    },
    [
      accountId,
      author,
      engagementLatestRef,
      groupId,
      postId,
      rootPath,
      seeded,
      sessionSeed.data?.directRepliesResolved,
      sessionSeed.fromCache,
      threadKey,
    ]
  );

  useEffect(() => {
    setRootRevision(null);
  }, [threadKey]);

  useEffect(() => {
    const seeds = feedOriginSeedLocalReplies(seeded);
    for (const reply of seeds) {
      patchThreadCachesAfterConfirmedReply({
        rootPath,
        reply,
        kind: 'guild',
      });
    }
  }, [rootPath, seeded]);

  useEffect(() => {
    setViewerAccessResolved(false);
    let cancelled = false;
    const key = threadKey;
    // One load per setup. A second effect pass must not blank a painted card.
    // The thread read is public, so it does not wait for the wallet.
    queueMicrotask(() => {
      if (cancelled) return;
      const plan = planThreadLoad(paintedKeyRef.current, key);
      paintedKeyRef.current = plan.paintedKey;
      void refresh({ background: plan.background });
    });
    return () => {
      cancelled = true;
    };
  }, [refresh, threadKey]);

  useEffect(() => {
    paginatedRef.current = false;
    setLoadMoreError(null);
  }, [threadKey]);

  useEffect(() => {
    const timers = reconcileTimersRef.current;
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, []);

  const scheduleReconcile = useCallback(() => {
    armThreadReconcile(
      reconcileTimersRef.current,
      RECONCILE_DELAYS_MS,
      () => {
        void refresh({ background: true });
      }
    );
  }, [refresh]);

  const loadMore = useCallback(() => {
    if (loadMoreInFlightRef.current) return;
    loadMoreInFlightRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);
    const requestKey = threadKey;
    const cursor = replyLoadMoreCursor(conversation.replies);
    void (async () => {
      try {
        const client = createReadOnlyOnSocialClient();
        const page = await client.query.threads.repliesByPath(rootPath, {
          limit: REPLY_PAGE_SIZE,
          ...cursor,
        });
        if (threadKeyRef.current !== requestKey) return;
        paginatedRef.current = true;
        setConversation((current) => {
          const seen = new Set(current.replies.map(postKey));
          const fresh = page.filter((post) => {
            const key = postKey(post);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          return { ...current, replies: [...current.replies, ...fresh] };
        });
        // Extra pages join as top-level rows; their own descendants
        // arrive with the next full refresh.
        setReplyTree((current) => {
          const seen = new Set(current.map((node) => postKey(node.post)));
          const fresh = page.filter((post) => {
            const key = postKey(post);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          return [
            ...current,
            ...fresh.map((post) =>
              leafThreadNode(
                post,
                groupPostContentPath(post.accountId, groupId, post.postId)
              )
            ),
          ];
        });
        setHasMoreReplies(page.length >= REPLY_PAGE_SIZE);
      } catch (cause) {
        if (threadKeyRef.current !== requestKey) return;
        // Keep the current list; Retry replaces the button so it stays usable.
        setLoadMoreError(guildThreadLoadMoreError(cause));
      } finally {
        if (threadKeyRef.current === requestKey) {
          loadMoreInFlightRef.current = false;
          setLoadingMore(false);
        }
      }
    })();
  }, [conversation.replies, groupId, rootPath, threadKey]);

  const applyMembershipOutcome = useCallback(
    (outcome: GuildMembershipOutcome) => {
      const next = nextGuildThreadMembership(outcome);
      if (next.isMember !== undefined) setIsMember(next.isMember);
      if (next.joinPending !== undefined) setJoinPending(next.joinPending);
      if (next.joinCancelReady !== undefined) {
        setJoinCancelReady(next.joinCancelReady);
      }
      if (next.pendingJoinProposalId !== undefined) {
        setPendingJoinProposalId(next.pendingJoinProposalId);
      }
      if (next.clearViewerMembership) {
        setViewerAccess((current) => ({
          ...current,
          isMember: false,
          isOwner: false,
          isAdmin: false,
          canModerate: false,
        }));
      }
    },
    []
  );

  return {
    loadState,
    error,
    softListAlert,
    setSoftListAlert,
    rootRevision,
    repliesResolved,
    shareTailReady,
    seededEngagement: seeded?.engagement ?? null,
    conversation,
    setConversation,
    replyTree,
    setReplyTree,
    localReplies,
    setLocalReplies,
    localQuotes,
    setLocalQuotes,
    guildStructure,
    guildName,
    viewerAccess,
    isMember,
    isBlacklisted,
    accessGated,
    memberDriven,
    joinPending,
    joinCancelReady,
    pendingJoinProposalId,
    viewerAccessResolved,
    hasMoreReplies,
    setHasMoreReplies,
    hasMoreRepliesRef,
    paginatedRef,
    loadingMore,
    loadMoreError,
    rootPath,
    refresh,
    loadMore,
    scheduleReconcile,
    applyMembershipOutcome,
  };
}

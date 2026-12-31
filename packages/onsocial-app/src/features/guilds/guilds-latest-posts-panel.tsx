'use client';

import { indexerTimestampMs } from '@onsocial/sdk';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LauncherHomeEmpty,
  LauncherHomeError,
  LauncherPeekSeeAll,
  LauncherSocialPeekList,
  LauncherSocialPeekRow,
  LauncherSocialPeekSkeleton,
  launcherPeekHasOverflow,
  LAUNCHER_PEEK_DISPLAY_LIMIT,
} from '@/components/launcher-home';
import { profileAvatarPriorityForIndex } from '@onsocial/ui';
import type { GuildSummaryCardModel } from '@/features/guilds/guild-summary-card';
import { guildDisplayName } from '@/features/guilds/guild-card-display';
import { useWithoutHiddenAuthors } from '@/hooks/use-hidden-authors';
import {
  seedPostAuthorProfilesFromFeed,
  usePostAuthorProfiles,
} from '@/hooks/use-post-author-profiles';
import { useResolvedGroupPosts } from '@/hooks/use-quoted-posts';
import { useViewerSafeMode } from '@/hooks/use-viewer-safe-mode';
import { APP_HOME_PATH } from '@/lib/app-routes';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { emptyCopy, emptyCopyWhenOffline } from '@/lib/empty-copy';
import {
  onePerConversation,
  resolveLauncherPostPeekDisplay,
  resolveLauncherPostPeekOpen,
} from '@/lib/launcher-post-peek';
import {
  formatPostTimestamp,
  formatRelativePostTimestamp,
  postKey,
} from '@/lib/post-display';
import {
  isRepostRefType,
  relationTargetAccountIdFromPost,
} from '@/lib/post-relation';
import { withAnsweredPosts, type AnsweredPostRow } from '@/lib/thread-page';
import {
  GUILD_LAUNCHER_MINE_LIMIT,
  GUILD_LAUNCHER_PEEK_FETCH_LIMIT,
} from '@/lib/launcher-guilds-mine';
import {
  readLauncherLatestSession,
  writeLauncherLatestSession,
} from '@/lib/launcher-latest-session';

const NO_PEEKS: AnsweredPostRow[] = [];

/**
 * Membership-scoped post peeks under Guilds Home (one batched feed query).
 */
export function GuildsLatestPostsPanel({
  accountId,
  myGuilds,
}: {
  accountId: string | null;
  myGuilds: GuildSummaryCardModel[] | null;
}) {
  const { safeMode } = useViewerSafeMode();
  const [peeks, setPeeks] = useState<AnsweredPostRow[] | null>(() =>
    readLauncherLatestSession('guilds', accountId)
  );
  const [pending, setPending] = useState(peeks == null);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const accountIdRef = useRef(accountId);
  const peeksRef = useRef(peeks);

  useEffect(() => {
    accountIdRef.current = accountId;
    peeksRef.current = peeks;
  }, [accountId, peeks]);

  useEffect(() => {
    return () => {
      writeLauncherLatestSession({
        kind: 'guilds',
        accountId: accountIdRef.current,
        items: peeksRef.current,
      });
    };
  }, []);

  const guildIds = useMemo(() => {
    if (!myGuilds) return [];
    return myGuilds
      .map((row) => row.groupId.trim())
      .filter(Boolean)
      .slice(0, GUILD_LAUNCHER_MINE_LIMIT);
  }, [myGuilds]);

  const guildNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const guild of myGuilds ?? []) {
      map.set(guild.groupId, guildDisplayName(guild.name, guild.groupId));
    }
    return map;
  }, [myGuilds]);

  useEffect(() => {
    if (!accountId) {
      queueMicrotask(() => {
        setPeeks(null);
        setPending(false);
        setError(null);
      });
      return;
    }
    if (myGuilds == null) {
      queueMicrotask(() => {
        const restored = readLauncherLatestSession<AnsweredPostRow>(
          'guilds',
          accountId
        );
        setPeeks(restored);
        setPending(restored == null);
        setError(null);
      });
      return;
    }
    if (guildIds.length === 0) {
      queueMicrotask(() => {
        setPeeks([]);
        writeLauncherLatestSession({
          kind: 'guilds',
          accountId,
          items: [],
        });
        setPending(false);
        setError(null);
      });
      return;
    }

    let cancelled = false;
    const restored = readLauncherLatestSession<AnsweredPostRow>(
      'guilds',
      accountId
    );
    queueMicrotask(() => {
      if (cancelled) return;
      setPeeks(restored);
      setPending(restored == null);
      setError(null);
    });

    void (async () => {
      try {
        const client = createReadOnlyOnSocialClient();
        const feed = await client.query.groups.feedFromGroups({
          groupIds: guildIds,
          limit: GUILD_LAUNCHER_PEEK_FETCH_LIMIT,
        });
        if (cancelled) return;
        const posts = feed.items.filter(
          (post) =>
            post.postId?.trim() &&
            post.accountId?.trim() &&
            post.groupId?.trim()
        );
        // Hydrated rows carry the conversation root.
        const mapped = onePerConversation(
          await withAnsweredPosts(client, posts)
        );
        if (cancelled) return;
        seedPostAuthorProfilesFromFeed(
          mapped.flatMap((post) =>
            post.answered ? [post, post.answered] : [post]
          )
        );
        setPeeks(mapped);
        writeLauncherLatestSession({
          kind: 'guilds',
          accountId,
          items: mapped,
        });
        setPending(false);
        setError(null);
      } catch {
        if (cancelled) return;
        setPending(false);
        if (peeksRef.current != null) return;
        setPeeks(null);
        setError(emptyCopyWhenOffline(emptyCopy.couldntLoadPosts));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [accountId, guildIds, myGuilds, retryKey]);

  const shownPeeks = useWithoutHiddenAuthors(peeks ?? NO_PEEKS);
  const visiblePeeks = useMemo(
    () => shownPeeks.slice(0, LAUNCHER_PEEK_DISPLAY_LIMIT),
    [shownPeeks]
  );

  const repostRefPaths = useMemo(
    () =>
      visiblePeeks
        .filter((peek) => isRepostRefType(peek.refType) && peek.refPath)
        .map((peek) => peek.refPath),
    [visiblePeeks]
  );
  const resolvedPosts = useResolvedGroupPosts(repostRefPaths);

  const authorIds = useMemo(() => {
    const ids = new Set<string>();
    for (const peek of visiblePeeks) {
      ids.add(peek.accountId);
      const targetId = relationTargetAccountIdFromPost(peek);
      if (targetId) ids.add(targetId);
      const original =
        peek.refPath && isRepostRefType(peek.refType)
          ? resolvedPosts[peek.refPath]
          : undefined;
      if (original?.accountId) ids.add(original.accountId);
    }
    return [...ids];
  }, [resolvedPosts, visiblePeeks]);

  const authorProfiles = usePostAuthorProfiles(authorIds);
  const showSeeAll = launcherPeekHasOverflow(shownPeeks.length);

  if (!accountId) {
    return null;
  }

  if (error && peeks == null) {
    return (
      <LauncherHomeError
        message={error}
        onRetry={() => setRetryKey((value) => value + 1)}
      />
    );
  }

  if (peeks == null && (myGuilds == null || pending)) {
    return <LauncherSocialPeekSkeleton count={5} />;
  }

  if (guildIds.length === 0) {
    return null;
  }

  if (visiblePeeks.length === 0) {
    return <LauncherHomeEmpty>Nothing new right now.</LauncherHomeEmpty>;
  }

  return (
    <LauncherSocialPeekList
      aria-label="Latest posts from your guilds"
      footer={
        showSeeAll ? (
          <LauncherPeekSeeAll href={APP_HOME_PATH} destination="home" />
        ) : null
      }
    >
      {visiblePeeks.map((peek, index) => {
        const groupId = peek.groupId ?? '';
        const at = indexerTimestampMs(peek.blockTimestamp);
        const display = resolveLauncherPostPeekDisplay({
          peek,
          resolvedByPath: resolvedPosts,
          viewerAccountId: accountId,
          authorDisplayName: authorProfiles[peek.accountId]?.displayName,
          safeMode,
        });
        const original =
          peek.refPath && isRepostRefType(peek.refType)
            ? resolvedPosts[peek.refPath]
            : undefined;
        const open = resolveLauncherPostPeekOpen({
          peek,
          displayHref: display.href,
          resolvedOriginal: original ?? null,
        });
        const profile = authorProfiles[display.accountId];
        const relationTargetId = display.relation
          ? relationTargetAccountIdFromPost(peek)
          : null;
        const timeLabel = at > 0 ? formatRelativePostTimestamp(at) : null;

        return (
          <LauncherSocialPeekRow
            key={postKey(peek)}
            href={open.href}
            accountId={display.accountId}
            profileName={profile?.displayName}
            avatarUrl={profile?.avatarUrl}
            contextLabel={guildNameById.get(groupId) ?? groupId}
            timeLabel={timeLabel}
            timeTitle={at > 0 ? formatPostTimestamp(at) : undefined}
            excerpt={display.excerpt}
            relation={display.relation}
            repostAttribution={display.repostAttribution}
            relationTargetProfileName={
              relationTargetId
                ? (authorProfiles[relationTargetId]?.displayName ??
                  peek.answered?.authorName ??
                  undefined)
                : undefined
            }
            overlayRoot={open.overlayRoot}
            seedReplies={open.seedReplies}
            showDivider={index > 0}
            priority={profileAvatarPriorityForIndex(index)}
          />
        );
      })}
    </LauncherSocialPeekList>
  );
}

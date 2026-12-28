'use client';

import { useEffect, useMemo } from 'react';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { guildDisplayName } from '@/features/guilds/guild-card-display';
import {
  canViewerPostInChannel,
  guildSpaceFeedChannel,
} from '@/features/guilds/guild-structure';
import { guildPath } from '@/features/guilds/guilds-data';
import { useGuildThreadAccess } from '@/features/guilds/use-guild-thread-data';
import {
  PostThreadPanel,
  type PostThreadPanelProps,
  type PostThreadSurface,
} from '@/features/home/post-thread-panel';
import type { ThreadDataSource } from '@/features/home/use-thread-data';
import {
  guildChannelTitlesForGroup,
  seedGuildChannelTitles,
} from '@/lib/guild-channel-titles';
import type { ThreadSheetContext } from '@/lib/guild-thread-card-context';
import type { GuildPostPageData } from '@/lib/load-guild-post-page';
import { threadContentPath } from '@/lib/thread-first-page';
import { txToastInfo } from '@/lib/transaction-toast-copy';

interface LiveGuildPostPanelProps extends PostThreadPanelProps {
  groupId: string;
  initial?: GuildPostPageData | null;
  /** Muted guild name above the author. Off when this guild is already the screen. */
  showGuildLine?: boolean;
  /** Room line on the opened post. Off inside one room. */
  showChannel?: boolean;
  /** Passed to posts opened from this thread. */
  sheetContext?: ThreadSheetContext | null;
}

export function LiveGuildPostPanel({
  groupId,
  showGuildLine = true,
  showChannel = true,
  sheetContext = null,
  ...props
}: LiveGuildPostPanelProps) {
  const { author, postId, initial } = props;
  const { accountId } = useAppWallet();
  const { guildStructure, guildName, viewerAccess, viewerAccessResolved } =
    useGuildThreadAccess({
      groupId,
      accountId: accountId ?? null,
      initialName: initial?.guildName ?? initial?.root.groupName ?? null,
    });
  const channelTitleById = useMemo(() => {
    const titles: Record<string, string> = {
      ...guildChannelTitlesForGroup(groupId),
    };
    if (!guildStructure) return titles;
    for (const space of guildStructure.spaces) {
      titles[space.id] = space.title;
      titles[guildSpaceFeedChannel(space)] = space.title;
    }
    return titles;
  }, [groupId, guildStructure]);
  useEffect(() => {
    if (!guildStructure || Object.keys(channelTitleById).length === 0) return;
    seedGuildChannelTitles(groupId, channelTitleById);
  }, [channelTitleById, groupId, guildStructure]);

  const rootPath = threadContentPath({ accountId: author, postId, groupId });
  const source = useMemo<ThreadDataSource>(
    () => ({
      author,
      postId,
      groupId,
      rootPath,
      fetchRoot: (client) =>
        client.query.groups.post({ author, groupId, postId }),
    }),
    [author, groupId, postId, rootPath]
  );
  const surface = useMemo<PostThreadSurface>(() => {
    /* Structure and ACL arrive after the sheet paints. Until then a signed-in
       reply still opens the dock; a resolved denial hides it. */
    const ready = Boolean(guildStructure) && viewerAccessResolved;
    const canWrite = (post: { channel?: string | null }) =>
      guildStructure
        ? canViewerPostInChannel(guildStructure, post.channel, viewerAccess)
        : false;
    return {
      source,
      backHref: guildPath(groupId),
      sheetContext,
      rootCard: {
        showGuildAttribution: showGuildLine,
        guildName: guildDisplayName(guildName, groupId),
        showChannel,
        channelTitleById,
      },
      access: {
        ready,
        isMember: viewerAccess.isMember,
        canWrite,
        // Join / room → locked dock in place (Join CTA stays on the guild page).
        denial: (post) => {
          if (!accountId || !ready || canWrite(post)) return null;
          return viewerAccess.isMember
            ? txToastInfo.guildCannotReplyInRoom
            : txToastInfo.guildJoinToReply;
        },
        submitDenial: txToastInfo.guildCannotReplyInRoom,
      },
    };
  }, [
    accountId,
    channelTitleById,
    groupId,
    guildName,
    guildStructure,
    sheetContext,
    showChannel,
    showGuildLine,
    source,
    viewerAccess,
    viewerAccessResolved,
  ]);
  return <PostThreadPanel key={rootPath} {...props} surface={surface} />;
}

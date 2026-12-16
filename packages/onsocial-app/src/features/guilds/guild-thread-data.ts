import type { GroupConversation } from '@onsocial/sdk';
import { guildDisplayName } from '@/features/guilds/guild-card-display';
import type { GuildMembershipOutcome } from '@/features/guilds/guild-membership-action';
import type { GuildViewerAccess } from '@/features/guilds/guild-structure';
import { emptyCopy, emptyCopyWhenOffline } from '@/lib/empty-copy';
import type { GuildPostPageData } from '@/lib/load-guild-post-page';

export type GuildThreadLoadState = 'loading' | 'ready' | 'missing' | 'error';

export const GUILD_THREAD_LOAD_ERROR = emptyCopy.couldntLoadPost;
export const GUILD_THREAD_LOAD_MORE_REPLIES_ERROR =
  'Could not load more replies.';
export const GUILD_THREAD_MISSING = emptyCopy.postNotFound;

export const EMPTY_GUILD_THREAD_ACCESS: GuildViewerAccess = {
  isMember: false,
  isOwner: false,
  isAdmin: false,
  canModerate: false,
};

export type GuildThreadMembershipPatch = {
  isMember?: boolean;
  joinPending?: boolean;
  joinCancelReady?: boolean;
  pendingJoinProposalId?: string | null;
  clearViewerMembership?: boolean;
};

export function guildThreadDocumentCopy(
  storedName: string | null | undefined,
  groupId: string
): { name: string; title: string; description: string } {
  const name = guildDisplayName(storedName, groupId);
  return {
    name,
    title: `${name} Thread • OnSocial`,
    description: `Threaded discussion in ${name}.`,
  };
}

export function groupPostContentPath(
  postAuthor: string,
  groupId: string,
  targetPostId: string
): string {
  return `${postAuthor}/groups/${groupId}/content/post/${targetPostId}`;
}

export function conversationFromInitial(
  initial?: GuildPostPageData | null
): GroupConversation {
  return initial
    ? {
        root: initial.root,
        replies: initial.replies,
        quotes: initial.quotes,
      }
    : { root: null, replies: [], quotes: [] };
}

export function guildThreadLoadError(cause: unknown): string {
  return emptyCopyWhenOffline(
    cause instanceof Error && cause.message.trim()
      ? cause.message
      : GUILD_THREAD_LOAD_ERROR
  );
}

export function guildThreadLoadMoreError(cause: unknown): string {
  return emptyCopyWhenOffline(
    cause instanceof Error && cause.message.trim()
      ? cause.message
      : GUILD_THREAD_LOAD_MORE_REPLIES_ERROR
  );
}

export function guildThreadMissingCopy(): string {
  return emptyCopyWhenOffline(GUILD_THREAD_MISSING);
}

export function nextGuildThreadMembership(
  outcome: GuildMembershipOutcome
): GuildThreadMembershipPatch {
  switch (outcome) {
    case 'left':
      return {
        isMember: false,
        joinPending: false,
        joinCancelReady: false,
        pendingJoinProposalId: null,
        clearViewerMembership: true,
      };
    case 'canceled':
      return {
        joinPending: false,
        joinCancelReady: false,
        pendingJoinProposalId: null,
      };
    case 'requested':
    case 'proposed':
      return { joinPending: true, joinCancelReady: false };
    case 'joined':
      return { isMember: true, joinPending: false };
  }
}

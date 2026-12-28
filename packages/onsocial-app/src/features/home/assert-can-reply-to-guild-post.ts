import type { OnSocial, PostRow } from '@onsocial/sdk';
import {
  canViewerPostInChannel,
  parseGuildStructure,
  type GuildViewerAccess,
} from '@/features/guilds/guild-structure';
import {
  loadGuildThreadAccess,
  peekGuildThreadAccess,
  type GuildThreadAccess,
} from '@/features/guilds/guild-thread-access-cache';
import {
  loadGuildThreadConfig,
  peekGuildThreadConfig,
  type GuildConfig,
} from '@/lib/guild-config-cache';
import { txToastInfo } from '@/lib/transaction-toast-copy';

export type GuildPostWriteProbe =
  | { ok: true }
  | {
      ok: false;
      /** Toast / throw copy — one source with submit assert. */
      message: string;
      /** Reply locks the dock; quote/repost may toast. Never auto-navigate. */
      kind: 'join' | 'room' | 'load';
    };

function judge(
  rawConfig: GuildConfig,
  { viewer, canWriteSpaceIds }: GuildThreadAccess,
  channel: string | null | undefined
): GuildPostWriteProbe {
  if (!viewer.isMember) {
    return {
      ok: false,
      message: txToastInfo.guildJoinToEngage,
      kind: 'join',
    };
  }
  const access: GuildViewerAccess = {
    isMember: viewer.isMember,
    isOwner: viewer.isOwner,
    isAdmin: viewer.isAdmin,
    canModerate: viewer.canModerate,
    canWriteSpaceIds,
  };
  if (
    !canViewerPostInChannel(parseGuildStructure(rawConfig), channel, access)
  ) {
    return {
      ok: false,
      message: txToastInfo.guildCannotReplyInRoom,
      kind: 'room',
    };
  }
  return { ok: true };
}

/** The answer for this post when its guild access is already known. */
export function peekGuildPostWriteAccess(
  accountId: string,
  target: Pick<PostRow, 'groupId' | 'channel'>
): GuildPostWriteProbe | null {
  const groupId = target.groupId;
  if (!groupId) return { ok: true };
  const rawConfig = peekGuildThreadConfig(groupId);
  const access = rawConfig ? peekGuildThreadAccess(groupId, accountId) : null;
  return rawConfig && access ? judge(rawConfig, access, target.channel) : null;
}

/**
 * Probe whether the viewer may reply / quote / repost under a guild post.
 * Personal targets (`!groupId`) always pass. Submit keeps the throw wrapper.
 */
export async function probeGuildPostWriteAccess(
  client: OnSocial,
  accountId: string,
  target: Pick<PostRow, 'groupId' | 'channel'>
): Promise<GuildPostWriteProbe> {
  const groupId = target.groupId;
  if (!groupId) return { ok: true };

  const rawConfig = await loadGuildThreadConfig(client, groupId);
  if (!rawConfig) {
    return {
      ok: false,
      message: txToastInfo.guildLoadFailed,
      kind: 'load',
    };
  }
  const access = await loadGuildThreadAccess(
    client,
    groupId,
    accountId,
    rawConfig
  );
  return judge(rawConfig, access, target.channel);
}

/** Locked reply field copy for a refused probe. */
export function guildReplyDenial(
  probe: Extract<GuildPostWriteProbe, { ok: false }>
): string {
  return probe.kind === 'join' ? txToastInfo.guildJoinToReply : probe.message;
}

/**
 * Ensure the viewer may reply/quote in the room that owns a guild post.
 * Throws when membership or allowlist policy blocks (submit backstop).
 */
export async function assertCanReplyToGuildPost(
  client: OnSocial,
  accountId: string,
  target: PostRow
): Promise<void> {
  const probe = await probeGuildPostWriteAccess(client, accountId, target);
  if (!probe.ok) throw new GuildWriteAccessError(probe.message);
}

/** A refusal whose message is written for the viewer. */
export class GuildWriteAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GuildWriteAccessError';
  }
}

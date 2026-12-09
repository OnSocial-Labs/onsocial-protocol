import type { OnSocial, PostRow } from '@onsocial/sdk';
import {
  canViewerPostInChannel,
  parseGuildStructure,
  type GuildViewerAccess,
} from '@/features/guilds/guild-structure';
import { resolveViewerAllowlistSpaceIds } from '@/features/guilds/guild-space-write';
import { resolveGuildViewerAccess } from '@/features/guilds/guild-viewer-access';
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

  const rawConfig = await client.groups.getConfig(groupId);
  if (!rawConfig) {
    return {
      ok: false,
      message: txToastInfo.guildLoadFailed,
      kind: 'load',
    };
  }

  const structure = parseGuildStructure(rawConfig);
  const { viewer } = await resolveGuildViewerAccess(client, groupId, accountId, {
    memberDriven:
      rawConfig.member_driven === true || rawConfig.memberDriven === true,
    accessGated:
      rawConfig.is_private === true || rawConfig.isPrivate === true,
  });

  if (!viewer.isMember) {
    return {
      ok: false,
      message: txToastInfo.guildJoinToEngage,
      kind: 'join',
    };
  }

  const canWriteSpaceIds = await resolveViewerAllowlistSpaceIds(
    client,
    groupId,
    accountId,
    structure,
    viewer
  );
  const access: GuildViewerAccess = {
    isMember: viewer.isMember,
    isOwner: viewer.isOwner,
    isAdmin: viewer.isAdmin,
    canModerate: viewer.canModerate,
    canWriteSpaceIds,
  };

  if (!canViewerPostInChannel(structure, target.channel, access)) {
    return {
      ok: false,
      message: txToastInfo.guildCannotReplyInRoom,
      kind: 'room',
    };
  }

  return { ok: true };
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
  if (!probe.ok) throw new Error(probe.message);
}

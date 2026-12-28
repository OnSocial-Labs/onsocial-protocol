import type { OnSocial } from '@onsocial/sdk';
import { resolveViewerAllowlistSpaceIds } from '@/features/guilds/guild-space-write';
import { parseGuildStructure } from '@/features/guilds/guild-structure';
import {
  resolveGuildViewerAccess,
  type ResolvedGuildViewer,
} from '@/features/guilds/guild-viewer-access';
import { createAppCache } from '@/lib/app-cache';
import type { GuildConfig } from '@/lib/guild-config-cache';
import {
  guildMembershipCacheKey,
  readGuildMembershipCache,
} from '@/lib/guild-membership-cache';

export type GuildThreadAccess = {
  viewer: ResolvedGuildViewer;
  canWriteSpaceIds: ReadonlySet<string>;
  pending: boolean;
};

const access = createAppCache<GuildThreadAccess>({
  name: 'guild-thread-access',
  max: 30,
  ttlMs: 60_000,
  viewer: true,
});

/** The viewer's role already read for this group. */
export function peekGuildThreadAccess(
  groupId: string,
  accountId: string
): GuildThreadAccess | null {
  const hit = access.get(guildMembershipCacheKey(accountId, groupId));
  if (!hit) return null;
  const known = readGuildMembershipCache(accountId, groupId);
  if (
    known &&
    (known.isMember !== hit.viewer.isMember ||
      known.joinPending !== hit.pending)
  ) {
    return null;
  }
  return hit;
}

/** The viewer's role in a group, read once for the posts opened there. */
export function loadGuildThreadAccess(
  client: OnSocial,
  groupId: string,
  accountId: string,
  rawConfig: GuildConfig,
  fresh = false
): Promise<GuildThreadAccess> {
  const key = guildMembershipCacheKey(accountId, groupId);
  const hit = fresh ? null : peekGuildThreadAccess(groupId, accountId);
  if (hit) return Promise.resolve(hit);
  if (fresh || access.get(key)) access.delete(key);
  return access.load(key, async () => {
    const { viewer } = await resolveGuildViewerAccess(
      client,
      groupId,
      accountId,
      {
        memberDriven:
          rawConfig.member_driven === true || rawConfig.memberDriven === true,
        accessGated:
          rawConfig.is_private === true || rawConfig.isPrivate === true,
      }
    );
    const canWriteSpaceIds = await resolveViewerAllowlistSpaceIds(
      client,
      groupId,
      accountId,
      parseGuildStructure(rawConfig),
      viewer
    );
    const pending =
      Boolean(viewer.pendingJoinProposalId) ||
      viewer.joinRequest?.status === 'pending';
    return { viewer, canWriteSpaceIds, pending };
  });
}

'use client';

import { useEffect, useState } from 'react';
import {
  parseGuildStructure,
  type GuildStructureDocument,
  type GuildViewerAccess,
} from '@/features/guilds/guild-structure';
import { loadGuildThreadAccess } from '@/features/guilds/guild-thread-access-cache';
import { EMPTY_GUILD_THREAD_ACCESS } from '@/features/guilds/guild-thread-data';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { loadGuildThreadConfig } from '@/lib/guild-config-cache';
import { writeGuildMembershipCache } from '@/lib/guild-membership-cache';

/** Structure and viewer access for a guild thread. */
export function useGuildThreadAccess({
  groupId,
  accountId,
  initialName,
}: {
  groupId: string;
  accountId: string | null;
  initialName: string | null;
}): {
  guildStructure: GuildStructureDocument | null;
  guildName: string | null;
  viewerAccess: GuildViewerAccess;
  viewerAccessResolved: boolean;
} {
  const [guildStructure, setGuildStructure] =
    useState<GuildStructureDocument | null>(null);
  const [guildName, setGuildName] = useState<string | null>(initialName);
  const accessKey = `${groupId}/${accountId ?? ''}`;
  const [access, setAccess] = useState<{
    key: string;
    viewer: GuildViewerAccess;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const client = createReadOnlyOnSocialClient();
      let viewerAccess = EMPTY_GUILD_THREAD_ACCESS;
      try {
        const rawConfig = await loadGuildThreadConfig(client, groupId, false);
        if (cancelled) return;
        setGuildStructure(rawConfig ? parseGuildStructure(rawConfig) : null);
        const named =
          typeof rawConfig?.name === 'string' ? rawConfig.name.trim() : '';
        // Config miss must not wipe a feed-seeded label back to raw group id.
        if (named) setGuildName(named);
        if (accountId && rawConfig) {
          const { viewer, canWriteSpaceIds, pending } =
            await loadGuildThreadAccess(
              client,
              groupId,
              accountId,
              rawConfig,
              false
            );
          if (cancelled) return;
          viewerAccess = { ...viewer, canWriteSpaceIds };
          writeGuildMembershipCache(accountId, groupId, {
            isMember: viewer.isMember,
            joinPending: pending,
          });
        }
      } catch {
        // The dock stays open and submit checks access again.
        return;
      }
      if (!cancelled) setAccess({ key: accessKey, viewer: viewerAccess });
    })();
    return () => {
      cancelled = true;
    };
  }, [accessKey, accountId, groupId]);

  const resolved = access?.key === accessKey;
  return {
    guildStructure,
    guildName,
    viewerAccess: resolved ? access.viewer : EMPTY_GUILD_THREAD_ACCESS,
    viewerAccessResolved: resolved,
  };
}

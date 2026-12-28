import { guildDisplayName } from '@/features/guilds/guild-card-display';
import type { GuildViewerAccess } from '@/features/guilds/guild-structure';

export const EMPTY_GUILD_THREAD_ACCESS: GuildViewerAccess = {
  isMember: false,
  isOwner: false,
  isAdmin: false,
  canModerate: false,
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

import { describe, expect, it } from 'vitest';
import {
  EMPTY_GUILD_THREAD_ACCESS,
  guildThreadDocumentCopy,
} from '@/features/guilds/guild-thread-data';

describe('guildThreadDocumentCopy', () => {
  it('cleans a stored id out of the thread document title', () => {
    expect(
      guildThreadDocumentCopy(
        'Audit Guild grp_md_perm_1779813274071_ojf237',
        'audit-guild'
      )
    ).toEqual({
      name: 'Audit Guild',
      title: 'Audit Guild Thread • OnSocial',
      description: 'Threaded discussion in Audit Guild.',
    });
  });
});

describe('EMPTY_GUILD_THREAD_ACCESS', () => {
  it('starts guests with no write or moderate rights', () => {
    expect(EMPTY_GUILD_THREAD_ACCESS).toEqual({
      isMember: false,
      isOwner: false,
      isAdmin: false,
      canModerate: false,
    });
  });
});

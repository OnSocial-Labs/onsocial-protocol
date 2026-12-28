import { cache } from 'react';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
import {
  loadThreadPageData,
  type PersonalPostPageData,
} from '@/lib/load-personal-post-page';
import { threadContentPath } from '@/lib/thread-first-page';
import { hydrateThreadRows } from '@/lib/thread-page';

export type GuildPostPageData = PersonalPostPageData & {
  guildName: string | null;
};

/** SSR guild thread shell from indexer (structure/ACL still client). */
export const loadGuildPostPageData = cache(
  async (
    groupId: string,
    author: string,
    postId: string
  ): Promise<GuildPostPageData | null> => {
    const gid = groupId.trim();
    const accountId = author.trim();
    const id = postId.trim();
    if (!gid || !accountId || !id) return null;

    try {
      const os = createServerOnSocialClient();
      const rootPath = threadContentPath({
        accountId,
        postId: id,
        groupId: gid,
      });
      const [data, shellRows] = await Promise.all([
        loadThreadPageData(os, rootPath, async () => {
          const root = await os.query.groups.post({
            author: accountId,
            groupId: gid,
            postId: id,
          });
          return root
            ? ((await hydrateThreadRows(os, [root]))[0] ?? root)
            : null;
        }),
        os.query.groups.byIds([gid]).catch(() => []),
      ]);
      if (!data) return null;
      const shell = shellRows[0] ?? null;
      return {
        ...data,
        guildName: shell?.groupName?.trim() || null,
      };
    } catch {
      return null;
    }
  }
);

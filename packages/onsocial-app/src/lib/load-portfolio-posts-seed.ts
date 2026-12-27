import { cache } from 'react';
import type { PostRow } from '@onsocial/sdk';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
import { feedPageHasMore } from '@/lib/feed-page-cursor';
import { PROFILE_FEED_PAGE_SIZE } from '@/lib/profile-feed-page';
import { loadProfileShell } from '@/lib/profile-shell';

/** First Posts page for the portfolio drawer. Same query the drawer client uses. */
export type PortfolioPostsSeedResult = {
  accountId: string;
  /** False when the read failed. The drawer may fetch once itself. */
  known: boolean;
  posts: PostRow[];
  hasMore: boolean;
  nextBeforeBlockHeight?: number;
  nextBeforeEventKey?: string;
  /** `profile/pinnedPost` for the drawer Posts tab. */
  pinnedPost: string | null;
};

export const loadPortfolioPostsSeed = cache(
  async (accountId: string): Promise<PortfolioPostsSeedResult> => {
    const id = accountId.trim();
    const empty: PortfolioPostsSeedResult = {
      accountId: id,
      known: false,
      posts: [],
      hasMore: false,
      pinnedPost: null,
    };
    if (!id) return empty;
    try {
      const os = createServerOnSocialClient();
      const [page, shell] = await Promise.all([
        os.query.feed.recent({
          author: id,
          limit: PROFILE_FEED_PAGE_SIZE,
          section: 'posts',
          offset: 0,
        }),
        loadProfileShell(id),
      ]);
      const nextBeforeEventKey = page.nextBeforeEventKey?.trim() || undefined;
      return {
        accountId: id,
        known: true,
        posts: page.items,
        hasMore: feedPageHasMore(page),
        nextBeforeBlockHeight: page.nextBeforeBlockHeight,
        nextBeforeEventKey,
        pinnedPost: shell?.pinnedPost ?? null,
      };
    } catch {
      return empty;
    }
  }
);

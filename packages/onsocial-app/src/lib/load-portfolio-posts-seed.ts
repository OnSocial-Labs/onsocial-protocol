import { cache } from 'react';
import type { PostRow } from '@onsocial/sdk';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
import { feedPageHasMore } from '@/lib/feed-page-cursor';
import { PROFILE_FEED_PAGE_SIZE } from '@/lib/profile-feed-page';

/** First Posts page for the portfolio drawer. Same query the drawer client uses. */
export type PortfolioPostsSeedResult = {
  accountId: string;
  /** False when the read failed. The drawer may fetch once itself. */
  known: boolean;
  posts: PostRow[];
  hasMore: boolean;
  nextBeforeBlockHeight?: number;
  nextBeforeEventKey?: string;
};

export const loadPortfolioPostsSeed = cache(
  async (accountId: string): Promise<PortfolioPostsSeedResult> => {
    const id = accountId.trim();
    const empty: PortfolioPostsSeedResult = {
      accountId: id,
      known: false,
      posts: [],
      hasMore: false,
    };
    if (!id) return empty;
    try {
      const os = createServerOnSocialClient();
      const page = await os.query.feed.recent({
        author: id,
        limit: PROFILE_FEED_PAGE_SIZE,
        section: 'posts',
        offset: 0,
      });
      const nextBeforeEventKey = page.nextBeforeEventKey?.trim() || undefined;
      return {
        accountId: id,
        known: true,
        posts: page.items,
        hasMore: feedPageHasMore(page),
        nextBeforeBlockHeight: page.nextBeforeBlockHeight,
        nextBeforeEventKey,
      };
    } catch {
      return empty;
    }
  }
);

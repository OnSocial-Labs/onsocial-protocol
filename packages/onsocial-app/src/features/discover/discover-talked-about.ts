import type { OnSocial } from '@onsocial/sdk';
import { talkedAboutReplies } from '@/lib/discover-moving';
import { withAnsweredPosts, type AnsweredPostRow } from '@/lib/thread-page';

const DEFAULT_LIMIT = 6;
const REPLY_POOL = 24;

/**
 * Replies that just landed — one per parent, newest conversation first.
 * Each carries the post it answers. Rejects when the read fails.
 */
export async function fetchTalkedAboutPosts(
  client: OnSocial,
  limit = DEFAULT_LIMIT
): Promise<AnsweredPostRow[]> {
  const page = await client.query.feed.recent({
    limit: REPLY_POOL,
    section: 'replies',
  });
  return withAnsweredPosts(client, talkedAboutReplies(page.items, limit));
}

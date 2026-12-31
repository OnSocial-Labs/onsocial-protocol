import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const homeSrc = dirname(fileURLToPath(import.meta.url));

describe('profile feed empty state contract', () => {
  it('gives the owner a compose action on the main posts empty state', () => {
    const source = readFileSync(
      join(homeSrc, 'profile-feed-client.tsx'),
      'utf8'
    );

    expect(source).toContain('openPost');
    expect(source).toContain('showOwnerComposeAction');
    expect(source).toContain("isOwner && tab === 'posts'");
    expect(source).toContain('<OsEmptyAction onClick={() => openPost()}>');
    expect(source).toContain('Write your first post.');
    expect(source).toContain('Try again');
    expect(source).toContain('couldntLoadPosts');
    expect(source).toContain('postsSeedPhase');
    expect(source).toContain('onClick={() => openPost()}');
  });

  it('drops the stacked visitor hint under the empty title', () => {
    const source = readFileSync(
      join(homeSrc, 'profile-feed-client.tsx'),
      'utf8'
    );

    expect(source).toContain("posts: 'No posts yet.'");
    expect(source).not.toContain('Use the pen to post.');
    expect(source).not.toContain('Public posts from');
    expect(source).not.toContain('nothingHereYet');
  });

  it('keeps the per-tab owner hints on replies, reposts, and media', () => {
    const source = readFileSync(
      join(homeSrc, 'profile-feed-client.tsx'),
      'utf8'
    );

    expect(source).toContain('Reply to a post and it will show up here.');
    expect(source).toContain('Repost something and it will show up here.');
    expect(source).toContain('Posts with photos or video will show up here.');
  });

  it('does not keep a one-off compose teaser style', () => {
    const css = readFileSync(join(homeSrc, '../../app/globals.css'), 'utf8');

    expect(css).not.toContain('.profile-feed-compose-teaser');
  });

  it('keeps a durable FeedWindowSizeCache for the drawer visit', () => {
    const source = readFileSync(
      join(homeSrc, 'profile-feed-client.tsx'),
      'utf8'
    );

    expect(source).toContain('FeedWindowSizeCache');
    expect(source).toContain('windowSizeCache={windowSizeCache}');
    expect(source).toContain('[accountId]');
    expect(source).not.toContain('[accountId, tab]');
  });

  it('pages posts/replies/reposts with silent append dots', () => {
    const source = readFileSync(
      join(homeSrc, 'profile-feed-client.tsx'),
      'utf8'
    );

    expect(source).toContain('PROFILE_FEED_PAGE_SIZE');
    expect(source).toContain('fetchSectionPage');
    expect(source).toContain('sectionSentinelRef');
    expect(source).toContain('list-append-pending');
    expect(source).toContain('section,');
    expect(source).toContain('feedPageHasMore(page)');
  });
});

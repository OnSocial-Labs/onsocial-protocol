import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  feedOriginatedReplyThreadHref,
  openFeedOriginatedReplyThread,
} from '@/features/home/feed-reply-open';

function row(
  accountId: string,
  postId: string,
  extra: Partial<PostRow> = {}
): PostRow {
  return {
    accountId,
    postId,
    blockHeight: 1,
    blockTimestamp: 1,
    value: '',
    ...extra,
  } as PostRow;
}

describe('feedOriginatedReplyThreadHref', () => {
  it('opens the parent thread with the new reply focused', () => {
    const parent = row('bob.near', 'root');
    const reply = row('alice.near', 'r1', {
      parentPath: 'bob.near/post/root',
      parentAuthor: 'bob.near',
    });
    expect(feedOriginatedReplyThreadHref(parent, reply)).toBe(
      '/@bob.near/posts/root?reply=r1'
    );
  });

  it('keeps guild parents on the guild post path', () => {
    const parent = row('bob.near', 'root', { groupId: 'guild.near' });
    const reply = row('alice.near', 'r1', { groupId: 'guild.near' });
    expect(feedOriginatedReplyThreadHref(parent, reply)).toContain(
      'reply=r1'
    );
    expect(feedOriginatedReplyThreadHref(parent, reply)).toContain(
      'guild.near'
    );
  });
});

describe('openFeedOriginatedReplyThread', () => {
  it('seeds the parent and reply into openPostThread', () => {
    const openPostThread = vi.fn(() => true);
    const parent = row('bob.near', 'root');
    const reply = row('alice.near', 'r1');
    expect(
      openFeedOriginatedReplyThread(openPostThread, parent, reply)
    ).toBe(true);
    expect(openPostThread).toHaveBeenCalledWith({
      href: '/@bob.near/posts/root?reply=r1',
      root: parent,
      seedReplies: [reply],
    });
  });

  it('stays put when a place sheet already covers the feed', () => {
    const openPostThread = vi.fn(() => true);
    const parent = row('bob.near', 'root');
    const reply = row('alice.near', 'r1');
    expect(
      openFeedOriginatedReplyThread(openPostThread, parent, reply, null, 1)
    ).toBe(false);
    expect(openPostThread).not.toHaveBeenCalled();
  });
});

describe('feed reply open wiring', () => {
  it('home and profile open from composer only — not the global reply event', () => {
    const home = readFileSync(join(__dirname, 'home-feed.tsx'), 'utf8');
    const profile = readFileSync(
      join(__dirname, 'profile-feed-client.tsx'),
      'utf8'
    );
    const guild = readFileSync(
      join(__dirname, '../guilds/live-guild-panel.tsx'),
      'utf8'
    );
    expect(home).toContain('openFeedOriginatedReplyThread');
    expect(home).toContain('placeDepth');
    expect(home).not.toContain('subscribePersonalReplyConfirmed');
    expect(profile).toContain('openFeedOriginatedReplyThread');
    expect(profile).toContain('placeDepth');
    expect(profile).not.toContain('subscribePersonalReplyConfirmed');
    expect(guild).toContain('openFeedOriginatedReplyThread');
    expect(guild).toContain('placeDepth');
  });
});

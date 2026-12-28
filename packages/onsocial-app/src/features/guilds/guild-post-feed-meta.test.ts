import { describe, expect, it, vi } from 'vitest';
import type { OnSocial, PostRow } from '@onsocial/sdk';
import {
  inheritedGuildReplyFeedMeta,
  parseGuildPostAudiences,
  resolveGuildThreadTarget,
  withGuildThreadMeta,
} from '@/features/guilds/guild-post-feed-meta';

describe('guild-post-feed-meta', () => {
  it('parses pipe-delimited audiences from indexer rows', () => {
    expect(parseGuildPostAudiences('|members|employees|')).toEqual([
      'members',
      'employees',
    ]);
    expect(parseGuildPostAudiences(undefined)).toEqual([]);
  });

  it('inherits channel from the reply target', () => {
    expect(
      inheritedGuildReplyFeedMeta({
        channel: 'shipping-room',
        kind: 'discussion',
        audiences: '|members|',
      })
    ).toEqual({
      channel: 'shipping-room',
      kind: 'discussion',
      audiences: 'members',
    });
  });

  it('falls back to thread root channel when the target lacks one', () => {
    expect(
      inheritedGuildReplyFeedMeta(
        { channel: undefined, kind: undefined, audiences: undefined },
        {
          fallbackChannel: 'shipping-room',
          fallbackKind: 'discussion',
          fallbackAudiences: ['members'],
        }
      )
    ).toEqual({
      channel: 'shipping-room',
      kind: 'discussion',
      audiences: 'members',
    });
  });

  it('returns empty metadata when no channel can be resolved', () => {
    expect(
      inheritedGuildReplyFeedMeta(
        { channel: undefined, kind: undefined, audiences: undefined },
        { fallbackChannel: null }
      )
    ).toEqual({});
  });

  it('parses string-array audiences from post rows', () => {
    expect(parseGuildPostAudiences(['members', 'employees'])).toEqual([
      'members',
      'employees',
    ]);
  });

  it('ignores non-string audience payloads safely', () => {
    expect(parseGuildPostAudiences(null)).toEqual([]);
    expect(parseGuildPostAudiences(42)).toEqual([]);
  });

  it('fills a reply target from the nearest parent with a room', async () => {
    const path = (id: string) => `alice.near/groups/dao/content/post/${id}`;
    const row = (postId: string, extra: Partial<PostRow> = {}) =>
      ({
        accountId: 'alice.near',
        postId,
        groupId: 'dao',
        ...extra,
      }) as PostRow;
    const target = row('leaf', { parentPath: path('mid') });
    const root = row('root', {
      channel: 'shipping-room',
      kind: 'discussion',
      audiences: '|members|',
    });
    const post = vi.fn(async ({ postId }: { postId: string }) =>
      postId === 'mid' ? row('mid', { parentPath: path('root') }) : root
    );
    const client = { query: { groups: { post } } } as unknown as OnSocial;
    const resolved = await resolveGuildThreadTarget(client, target);
    expect(resolved.channel).toBe('shipping-room');
    expect(resolved.audiences).toBe('members');
    expect(withGuildThreadMeta(target, null)).toBe(target);
  });
});

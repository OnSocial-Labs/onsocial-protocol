import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import type { GuildPostPageData } from '@/lib/load-guild-post-page';
import type { PersonalPostPageData } from '@/lib/load-personal-post-page';
import {
  captureThreadSessionGeneration,
  clearGuildThreadSessionCache,
  clearThreadSessionCache,
  invalidateThreadSession,
  readGuildThreadSession,
  readThreadSession,
  THREAD_SESSION_STALE_MS,
  threadSessionIsStale,
  writeGuildThreadSession,
  writeThreadSession,
} from './thread-session-cache';

function root(postId: string): PostRow {
  return {
    accountId: 'alice.near',
    postId,
    value: '',
    blockHeight: 1,
    blockTimestamp: 1,
  };
}

function data(postId: string): PersonalPostPageData {
  return {
    root: root(postId),
    replies: [],
    quotes: [],
    replyTree: [],
    hasMoreReplies: false,
    engagement: {},
    scarceEmbeds: {},
  };
}

describe('thread-session-cache', () => {
  beforeEach(() => {
    clearThreadSessionCache();
  });

  it('returns null for a thread never fetched', () => {
    expect(readThreadSession('alice.near/post/x')).toBeNull();
  });

  it('round-trips a written snapshot with a fetchedAt stamp', () => {
    writeThreadSession('alice.near/post/x', data('x'));
    const hit = readThreadSession('alice.near/post/x');
    expect(hit?.root.postId).toBe('x');
    expect(typeof hit?.fetchedAt).toBe('number');
    expect(threadSessionIsStale('alice.near/post/x')).toBe(false);
  });

  it('marks a snapshot stale after the freshness window and still paints it', () => {
    writeThreadSession('alice.near/post/x', data('x'));
    const now = Date.now();
    const spy = vi
      .spyOn(Date, 'now')
      .mockReturnValue(now + THREAD_SESSION_STALE_MS + 1);
    expect(threadSessionIsStale('alice.near/post/x')).toBe(true);
    expect(readThreadSession('alice.near/post/x')?.root.postId).toBe('x');
    spy.mockRestore();
  });

  it('overwrites an existing entry', () => {
    writeThreadSession('alice.near/post/x', data('x'));
    writeThreadSession('alice.near/post/x', {
      ...data('x'),
      hasMoreReplies: true,
    });
    expect(readThreadSession('alice.near/post/x')?.hasMoreReplies).toBe(true);
  });

  it('evicts the least recently touched thread past the cap', () => {
    for (let index = 0; index < 16; index += 1) {
      writeThreadSession(`alice.near/post/p${index}`, data(`p${index}`));
    }
    expect(readThreadSession('alice.near/post/p0')).toBeNull();
    expect(readThreadSession('alice.near/post/p15')).not.toBeNull();
  });

  it('a read refreshes recency, keeping the entry alive', () => {
    for (let index = 0; index < 15; index += 1) {
      writeThreadSession(`alice.near/post/p${index}`, data(`p${index}`));
    }
    expect(readThreadSession('alice.near/post/p0')).not.toBeNull();
    writeThreadSession('alice.near/post/new', data('new'));
    expect(readThreadSession('alice.near/post/p0')).not.toBeNull();
    expect(readThreadSession('alice.near/post/p1')).toBeNull();
  });

  it('invalidates a single path without clearing the rest', () => {
    writeThreadSession('alice.near/post/x', data('x'));
    writeThreadSession('alice.near/post/y', data('y'));
    invalidateThreadSession('alice.near/post/x');
    expect(readThreadSession('alice.near/post/x')).toBeNull();
    expect(readThreadSession('alice.near/post/y')?.root.postId).toBe('y');
  });

  it('ignores a write that started before clear', () => {
    const started = captureThreadSessionGeneration('alice.near/post/x');
    clearThreadSessionCache();
    writeThreadSession('alice.near/post/x', data('x'), started);
    expect(readThreadSession('alice.near/post/x')).toBeNull();
    writeThreadSession('alice.near/post/x', data('fresh'));
    expect(readThreadSession('alice.near/post/x')?.root.postId).toBe('fresh');
  });

  it('ignores a write that started before invalidate', () => {
    const started = captureThreadSessionGeneration('alice.near/post/x');
    invalidateThreadSession('alice.near/post/x');
    writeThreadSession('alice.near/post/x', data('x'), started);
    expect(readThreadSession('alice.near/post/x')).toBeNull();
  });
});

function guildData(postId: string): GuildPostPageData {
  return {
    root: root(postId),
    replies: [],
    quotes: [],
    replyTree: [],
    hasMoreReplies: false,
    guildName: 'BuilderDAO',
    memberDriven: true,
    accessGated: false,
    engagement: {},
    scarceEmbeds: {},
  };
}

describe('guild thread-session-cache', () => {
  beforeEach(() => {
    clearGuildThreadSessionCache();
  });

  const guildPath = (postId: string) =>
    `alice.near/groups/builddao/content/post/${postId}`;

  it('returns null for a thread never fetched', () => {
    expect(readGuildThreadSession(guildPath('x'))).toBeNull();
  });

  it('round-trips a written snapshot with guild meta and a fetchedAt stamp', () => {
    writeGuildThreadSession(guildPath('x'), guildData('x'));
    const hit = readGuildThreadSession(guildPath('x'));
    expect(hit?.root.postId).toBe('x');
    expect(hit?.guildName).toBe('BuilderDAO');
    expect(hit?.memberDriven).toBe(true);
    expect(typeof hit?.fetchedAt).toBe('number');
  });

  it('evicts the least recently touched thread past the cap', () => {
    for (let index = 0; index < 16; index += 1) {
      writeGuildThreadSession(guildPath(`p${index}`), guildData(`p${index}`));
    }
    expect(readGuildThreadSession(guildPath('p0'))).toBeNull();
    expect(readGuildThreadSession(guildPath('p15'))).not.toBeNull();
  });

  it('guild and personal stores do not share entries', () => {
    writeThreadSession('alice.near/post/x', data('x'));
    expect(readGuildThreadSession('alice.near/post/x')).toBeNull();
    writeGuildThreadSession(guildPath('y'), guildData('y'));
    expect(
      readThreadSession('alice.near/groups/builddao/content/post/y')
    ).toBeNull();
  });
});

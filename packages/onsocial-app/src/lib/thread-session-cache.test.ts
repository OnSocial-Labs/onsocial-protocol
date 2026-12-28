import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import { clearViewerAppCaches } from '@/lib/app-cache';
import type { PersonalPostPageData } from '@/lib/load-personal-post-page';
import {
  captureThreadSessionGeneration,
  clearThreadSessionCache,
  invalidateThreadSession,
  readThreadSession,
  THREAD_SESSION_STALE_MS,
  threadSessionIsFresh,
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
    directRepliesResolved: true,
    treeResolved: true,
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
    expect(threadSessionIsFresh('alice.near/post/x')).toBe(true);
  });

  it('drops snapshots when the viewer changes', () => {
    writeThreadSession('alice.near/post/x', data('x'));
    clearViewerAppCaches();
    expect(readThreadSession('alice.near/post/x')).toBeNull();
  });

  it('marks a snapshot stale after the freshness window and still paints it', () => {
    writeThreadSession('alice.near/post/x', data('x'));
    const now = Date.now();
    const spy = vi
      .spyOn(Date, 'now')
      .mockReturnValue(now + THREAD_SESSION_STALE_MS + 1);
    expect(threadSessionIsFresh('alice.near/post/x')).toBe(false);
    expect(readThreadSession('alice.near/post/x')?.root.postId).toBe('x');
    spy.mockRestore();
  });

  it('does not treat an unresolved snapshot as fresh', () => {
    writeThreadSession('alice.near/post/x', {
      ...data('x'),
      treeResolved: false,
    });
    expect(threadSessionIsFresh('alice.near/post/x')).toBe(false);
  });

  it('serves guild threads from the same store without colliding', () => {
    const guild = 'alice.near/groups/builddao/content/post/x';
    writeThreadSession('alice.near/post/x', data('x'));
    expect(readThreadSession(guild)).toBeNull();
    writeThreadSession(guild, data('g'));
    expect(readThreadSession(guild)?.root.postId).toBe('g');
    expect(readThreadSession('alice.near/post/x')?.root.postId).toBe('x');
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

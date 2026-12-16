import { describe, expect, it } from 'vitest';
import type { GuildPostPageData } from '@/lib/load-guild-post-page';
import {
  conversationFromInitial,
  EMPTY_GUILD_THREAD_ACCESS,
  groupPostContentPath,
  guildThreadDocumentCopy,
  GUILD_THREAD_LOAD_ERROR,
  GUILD_THREAD_LOAD_MORE_REPLIES_ERROR,
  guildThreadLoadError,
  guildThreadLoadMoreError,
  nextGuildThreadMembership,
} from '@/features/guilds/guild-thread-data';

const initialThread = {
  root: { postId: 'root-1' },
  replies: [{ postId: 'reply-1' }],
  quotes: [{ postId: 'quote-1' }],
  replyTree: [],
  hasMoreReplies: true,
  guildName: 'Audit Guild',
  memberDriven: false,
  accessGated: false,
} as unknown as GuildPostPageData;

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

describe('groupPostContentPath', () => {
  it('builds the indexed group post path', () => {
    expect(groupPostContentPath('alice.near', 'audit-guild', '42')).toBe(
      'alice.near/groups/audit-guild/content/post/42'
    );
  });
});

describe('conversationFromInitial', () => {
  it('seeds the painted SSR conversation and stays empty without it', () => {
    expect(conversationFromInitial(initialThread)).toEqual({
      root: initialThread.root,
      replies: initialThread.replies,
      quotes: initialThread.quotes,
    });
    expect(conversationFromInitial(null)).toEqual({
      root: null,
      replies: [],
      quotes: [],
    });
  });
});

describe('guildThreadLoadError', () => {
  it('keeps a typed error and falls back when the thread fails', () => {
    expect(guildThreadLoadError(new Error('Indexer timed out.'))).toBe(
      'Indexer timed out.'
    );
    expect(guildThreadLoadError('nope')).toBe(GUILD_THREAD_LOAD_ERROR);
    expect(guildThreadLoadError(new Error('   '))).toBe(
      GUILD_THREAD_LOAD_ERROR
    );
  });

  it('prefers the offline line when the browser is offline', () => {
    const previous = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: false },
    });
    try {
      expect(guildThreadLoadError(new Error('Indexer timed out.'))).toBe(
        "You're offline."
      );
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: previous,
      });
    }
  });
});

describe('guildThreadLoadMoreError', () => {
  it('keeps a typed error and falls back when more replies fail', () => {
    expect(guildThreadLoadMoreError(new Error('Reply page timed out.'))).toBe(
      'Reply page timed out.'
    );
    expect(guildThreadLoadMoreError('nope')).toBe(
      GUILD_THREAD_LOAD_MORE_REPLIES_ERROR
    );
    expect(guildThreadLoadMoreError(new Error('   '))).toBe(
      GUILD_THREAD_LOAD_MORE_REPLIES_ERROR
    );
  });
});

describe('nextGuildThreadMembership', () => {
  it('patches join, leave, cancel, and request without touching unread ACL', () => {
    expect(nextGuildThreadMembership('left')).toEqual({
      isMember: false,
      joinPending: false,
      joinCancelReady: false,
      pendingJoinProposalId: null,
      clearViewerMembership: true,
    });
    expect(nextGuildThreadMembership('canceled')).toEqual({
      joinPending: false,
      joinCancelReady: false,
      pendingJoinProposalId: null,
    });
    expect(nextGuildThreadMembership('requested')).toEqual({
      joinPending: true,
      joinCancelReady: false,
    });
    expect(nextGuildThreadMembership('proposed')).toEqual({
      joinPending: true,
      joinCancelReady: false,
    });
    expect(nextGuildThreadMembership('joined')).toEqual({
      isMember: true,
      joinPending: false,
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

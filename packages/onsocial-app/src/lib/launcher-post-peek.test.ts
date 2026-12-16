import { describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  formatLauncherRelationTarget,
  launcherRepostAttributionLabel,
  launcherRelationLead,
  resolveLauncherPostPeekDisplay,
  resolveLauncherPostPeekOpen,
} from '@/lib/launcher-post-peek';

describe('launcher-post-peek', () => {
  it('avoids repeating the reposter name in attribution', () => {
    expect(
      launcherRepostAttributionLabel({
        reposterAccountId: 'test05.testnet',
        reposterDisplayName: 'Test05_onsocial new',
        viewerAccountId: 'other.testnet',
        contentAccountId: 'test05.testnet',
      })
    ).toBe('Reposted');
    expect(
      launcherRepostAttributionLabel({
        reposterAccountId: 'test05.testnet',
        reposterDisplayName: 'Test05_onsocial new',
        viewerAccountId: 'test05.testnet',
        contentAccountId: 'test05.testnet',
      })
    ).toBe('You reposted');
    expect(
      launcherRepostAttributionLabel({
        reposterAccountId: 'alice.testnet',
        reposterDisplayName: 'Alice',
        viewerAccountId: null,
        contentAccountId: 'bob.testnet',
      })
    ).toBe('Alice reposted');
  });

  it('renders bare repost shells like the feed — original author + poll question', () => {
    const original: PostRow = {
      accountId: 'bob.testnet',
      postId: 'p1',
      value: JSON.stringify({
        v: 1,
        text: '',
        embeds: [
          {
            kind: 'poll',
            question: 'Favourite colour?',
            options: ['Red', 'Blue'],
          },
        ],
      }),
      blockHeight: 1,
      blockTimestamp: 1,
      groupId: 'grp_test',
    };

    const display = resolveLauncherPostPeekDisplay({
      peek: {
        author: 'test05.testnet',
        postId: 'repost-1',
        value: '',
        blockTimestamp: 2,
        href: '/groups/grp_test/post/repost-1',
        refType: 'repost',
        refPath: 'bob.testnet/groups/grp_test/content/post/p1',
        kind: 'poll',
      },
      resolvedByPath: {
        'bob.testnet/groups/grp_test/content/post/p1': original,
      },
      viewerAccountId: 'test05.testnet',
      authorDisplayName: 'Test05_onsocial new',
    });

    expect(display.repostAttribution).toBe('You reposted');
    expect(display.accountId).toBe('bob.testnet');
    expect(display.excerpt).toBe('Favourite colour?');
    expect(display.relation).toBeNull();
  });

  it('redacts labeled excerpts under Safe mode, including bare-repost originals', () => {
    const original: PostRow = {
      accountId: 'bob.testnet',
      postId: 'p1',
      value: JSON.stringify({
        v: 1,
        text: 'secret ending',
        contentWarning: 'Spoilers',
      }),
      blockHeight: 1,
      blockTimestamp: 1,
      groupId: 'grp_test',
    };

    const display = resolveLauncherPostPeekDisplay({
      peek: {
        author: 'alice.testnet',
        postId: 'repost-1',
        value: '',
        blockTimestamp: 2,
        href: '/groups/grp_test/post/repost-1',
        refType: 'repost',
        refPath: 'bob.testnet/groups/grp_test/content/post/p1',
      },
      resolvedByPath: {
        'bob.testnet/groups/grp_test/content/post/p1': original,
      },
      safeMode: true,
    });

    expect(display.excerpt).toBe('Spoilers');
    expect(display.accountId).toBe('bob.testnet');
  });

  it('formats reply targets with name and handle when profile is known', () => {
    const target = formatLauncherRelationTarget('bob.near', 'Bob');
    expect(target.label).toBe('Bob @bob.near');
    expect(
      launcherRelationLead({
        relation: { kind: 'reply', verb: 'Replying to', handle: 'bob.near' },
        relationTargetProfileName: 'Bob',
      })
    ).toBe('Replying to Bob @bob.near');
  });

  it('opens reply peeks on the parent with focus + seed reply', () => {
    const open = resolveLauncherPostPeekOpen({
      peek: {
        author: 'bob.near',
        postId: 'r1',
        value: 'Yo',
        blockTimestamp: 3,
        href: '/groups/g1/posts/bob.near/r1',
        groupId: 'g1',
        parentPath: 'alice.near/groups/g1/content/post/p1',
        parentAuthor: 'alice.near',
      },
      displayHref: '/groups/g1/posts/bob.near/r1',
    });
    expect(open.href).toContain('/groups/g1/posts/alice.near/p1');
    expect(open.href).toContain('reply=r1');
    expect(open.overlayRoot).toMatchObject({
      accountId: 'alice.near',
      postId: 'p1',
      value: '',
    });
    expect(open.seedReplies).toHaveLength(1);
    expect(open.seedReplies?.[0]?.postId).toBe('r1');
  });

  it('seeds root peeks as themselves', () => {
    const open = resolveLauncherPostPeekOpen({
      peek: {
        author: 'alice.near',
        postId: 'p1',
        value: 'Hello',
        blockTimestamp: 1,
        href: '/groups/g1/posts/alice.near/p1',
        groupId: 'g1',
      },
      displayHref: '/groups/g1/posts/alice.near/p1',
    });
    expect(open.href).toBe('/groups/g1/posts/alice.near/p1');
    expect(open.overlayRoot).toMatchObject({
      accountId: 'alice.near',
      postId: 'p1',
      value: 'Hello',
    });
    expect(open.seedReplies).toBeNull();
  });
});

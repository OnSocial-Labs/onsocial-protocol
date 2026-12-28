import { describe, expect, it, vi } from 'vitest';
import { homeWalletPath, parseAppWalletSheetParam } from '@/lib/app-routes';
import { homeRallyPath } from '@/lib/overlay-routes';
import {
  ACTIVITY_EXCLUDE_TYPE,
  MENTIONS_ACTIVITY_TYPES,
  activityTabTypeParam,
  formatNotificationTime,
  isSystemNotification,
  notificationDescription,
  notificationDetail,
  notificationExplorerHref,
  notificationCollectionIds,
  notificationHref,
  notificationSnippetPostRef,
  notificationSnippetPostRefs,
  notificationProfileAccountIds,
  snippetFromPostValue,
  notificationActivityBadgeKind,
  notificationLeadAccountId,
  notificationSystemChrome,
  notificationVerb,
  parseNotificationPostPath,
  parseNotificationReactionPath,
} from '@/lib/notification-display';

describe('notification display', () => {
  it('maps activity inbox tabs to list type params', () => {
    expect(activityTabTypeParam('all')).toBeUndefined();
    expect(activityTabTypeParam('mentions')).toBe('mention,reply');
    expect(MENTIONS_ACTIVITY_TYPES).toBe('mention,reply');
  });

  it('parses post content paths', () => {
    expect(parseNotificationPostPath('alice.testnet/post/42')).toEqual({
      author: 'alice.testnet',
      postId: '42',
    });
    expect(
      parseNotificationPostPath('alice.near/groups/dao/content/post/g1')
    ).toEqual({
      author: 'alice.near',
      postId: 'g1',
      groupId: 'dao',
    });
    expect(parseNotificationPostPath('like/post/42')).toBeNull();
    expect(parseNotificationPostPath('bad')).toBeNull();
    expect(
      parseNotificationReactionPath(
        'carol.near/reaction/alice.near/like/post/9'
      )
    ).toEqual({ author: 'alice.near', postId: '9' });
    expect(
      parseNotificationReactionPath('alice/reaction/bob.testnet/post/42')
    ).toEqual({ author: 'bob.testnet', postId: '42' });
  });

  it('maps verbs', () => {
    expect(notificationVerb('standing_new')).toBe('stood with you');
    expect(notificationVerb('endorsement_new')).toBe('endorsed you');
    expect(notificationVerb('endorsement_supported')).toBe(
      'supported your endorsement'
    );
    expect(notificationVerb('profile_supported')).toBe('supported you');
    expect(notificationVerb('dm')).toBe('sent a private message');
    expect(notificationVerb('boost_locked')).toBe('your boost is locked');
    expect(notificationVerb('reward_credited')).toBe('SOCIAL credited');
    expect(notificationVerb('reward_claimed')).toBe('SOCIAL collected');
    expect(notificationVerb('season_claim_open')).toBe('rally rewards ready');
    expect(notificationVerb('boost_reward_claimed')).toBe('boost collected');
    expect(notificationVerb('group_invite')).toBe('invited you');
    expect(notificationVerb('scarces_sold')).toBe('bought this');
    expect(notificationVerb('royalty_paid')).toBe('paid you a royalty');
    expect(notificationVerb('signal_profile')).toBe('signaled you');
    expect(notificationVerb('boost_post')).toBe('amplified your post');
    expect(
      notificationVerb('scarces_received', { gift: false, count: 1 })
    ).toBe('sent you a scarce');
    expect(
      notificationVerb('scarces_received', {
        gift: false,
        count: 1,
        mediumKind: 'ticket',
      })
    ).toBe('sent you a ticket');
    expect(
      notificationVerb('scarces_received', {
        gift: false,
        count: 1,
        mediumKind: 'postcard',
      })
    ).toBe('sent you a postcard');
    expect(
      notificationVerb('scarces_received', {
        gift: false,
        count: 1,
        mediumKind: 'art',
      })
    ).toBe('sent you an edition');
    expect(notificationVerb('scarces_received', { gift: true, count: 1 })).toBe(
      'gifted you 1 scarce'
    );
    expect(notificationVerb('scarces_received', { gift: true, count: 3 })).toBe(
      'gifted you 3 scarces'
    );
    expect(notificationVerb('dao_proposal')).toBe('opened a proposal');
    expect(
      notificationVerb('dao_proposal_resolved', { status: 'Approved' })
    ).toBe('Proposal approved');
    expect(notificationVerb('repost')).toBe('reposted your post');
    expect(notificationVerb('dao_proposal_vote', { vote: 'Approve' })).toBe(
      'approved your proposal'
    );
    expect(notificationVerb('dao_proposal_vote', { vote: 'Reject' })).toBe(
      'rejected your proposal'
    );
    expect(
      notificationVerb('reaction', {
        reactionValue: JSON.stringify({ type: 'like' }),
      })
    ).toBe('liked your post');
  });

  it('maps social rows to one avatar badge and leaves system rows to the family mark', () => {
    expect(
      notificationActivityBadgeKind({
        type: 'reaction',
        actor: 'bob.testnet',
        context: { reactionValue: JSON.stringify({ type: 'like' }) },
      })
    ).toBe('like');
    expect(
      notificationActivityBadgeKind({
        type: 'mention',
        actor: 'bob.testnet',
        context: {},
      })
    ).toBe('mention');
    expect(
      notificationActivityBadgeKind({
        type: 'standing_new',
        actor: 'bob.testnet',
        context: {},
      })
    ).toBe('stand');
    expect(
      notificationActivityBadgeKind({
        type: 'scarces_received',
        actor: 'bob.testnet',
        context: { gift: true, count: 1 },
      })
    ).toBe('sale');
    expect(
      notificationActivityBadgeKind({
        type: 'profile_anniversary',
        actor: '',
        context: { years: 1 },
      })
    ).toBe('anniversary');
    expect(
      notificationActivityBadgeKind({
        type: 'reward_credited',
        actor: '',
        context: {},
      })
    ).toBeNull();
  });

  it('deep-links social, guild, dao, and dm notifications', () => {
    expect(
      notificationHref({
        type: 'reply',
        actor: 'bob.testnet',
        context: { parentPath: 'alice.testnet/post/9', postId: '10' },
      })
    ).toBe('/@alice.testnet/posts/9?reply=10');

    expect(
      notificationHref({
        type: 'reaction',
        actor: 'bob.testnet',
        context: {
          path: 'bob.testnet/reaction/alice.testnet/like/post/9',
          reactionTargetPath: 'like/post/9',
        },
      })
    ).toBe('/@alice.testnet/posts/9');

    expect(
      notificationHref({
        type: 'quote',
        actor: 'bob.testnet',
        context: {
          refPath: 'alice.near/groups/dao/content/post/g1',
          postId: '88',
        },
      })
    ).toBe('/groups/dao/posts/alice.near/g1');

    expect(
      notificationHref({
        type: 'mention',
        actor: 'bob.testnet',
        context: {
          path: 'bob.testnet/post/3',
          groupId: 'guild.near',
        },
      })
    ).toBe('/groups/guild.near/posts/bob.testnet/3');

    expect(
      notificationHref({
        type: 'dm',
        actor: 'bob.testnet',
        context: { threadId: 'alice.testnet::bob.testnet' },
      })
    ).toBe('/messages?thread=alice.testnet%3A%3Abob.testnet');

    expect(
      notificationHref({
        type: 'standing_new',
        actor: 'bob.testnet',
        context: {},
      })
    ).toBe('/@bob.testnet');

    expect(
      notificationHref({
        type: 'endorsement_new',
        actor: 'bob.testnet',
        recipient: 'alice.testnet',
        context: { targetAccount: 'alice.testnet' },
      })
    ).toBe('/@alice.testnet?issuer=bob.testnet');

    expect(
      notificationHref({
        type: 'endorsement_new',
        actor: 'bob.testnet',
        recipient: 'alice.testnet',
        context: { targetAccount: 'alice.testnet', topic: 'design' },
      })
    ).toBe('/@alice.testnet?issuer=bob.testnet&topic=design');

    expect(
      notificationHref({
        type: 'endorsement_supported',
        actor: 'carol.testnet',
        recipient: 'alice.testnet',
        context: {
          targetAccount: 'alice.testnet',
          targetId: 'legacy:bob.testnet:alice.testnet:design',
          issuer: 'bob.testnet',
          topic: 'design',
        },
      })
    ).toBe(
      '/@alice.testnet?endorsement=legacy%3Abob.testnet%3Aalice.testnet%3Adesign'
    );

    expect(
      notificationHref({
        type: 'endorsement_supported',
        actor: 'carol.testnet',
        recipient: 'alice.testnet',
        context: { targetAccount: 'alice.testnet' },
      })
    ).toBe('/@alice.testnet');

    expect(
      notificationHref({
        type: 'profile_supported',
        actor: 'carol.testnet',
        recipient: 'alice.testnet',
        context: { targetAccount: 'alice.testnet' },
      })
    ).toBe('/@carol.testnet');

    expect(
      notificationHref({
        type: 'group_proposal',
        actor: 'bob.testnet',
        context: { groupId: 'guild.near' },
      })
    ).toBe('/groups/guild.near?sheet=proposals');

    expect(
      notificationHref({
        type: 'dao_proposal',
        actor: 'bob.testnet',
        context: {
          daoAccountId: 'gov.sputnik-dao.testnet',
          proposalId: 12,
          status: 'InProgress',
        },
      })
    ).toBe('/@gov.sputnik-dao.testnet?status=open&proposal=12');

    expect(
      notificationHref({
        type: 'dao_proposal_resolved',
        actor: 'gov.sputnik-dao.testnet',
        context: {
          daoAccountId: 'gov.sputnik-dao.testnet',
          proposalId: 12,
          status: 'Approved',
        },
      })
    ).toBe('/@gov.sputnik-dao.testnet?status=approved&proposal=12');

    expect(
      notificationHref({
        type: 'dao_proposal_vote',
        actor: 'carol.testnet',
        context: {
          daoAccountId: 'gov.sputnik-dao.testnet',
          proposalId: 12,
          status: 'InProgress',
          vote: 'Approve',
        },
      })
    ).toBe('/@gov.sputnik-dao.testnet?status=open&proposal=12');

    expect(
      notificationHref({
        type: 'scarces_sold',
        actor: 'bob.testnet',
        context: { collectionId: 'night-drive' },
      })
    ).toBe('/collection/night-drive');
    expect(
      notificationHref({
        type: 'scarces_received',
        actor: 'bob.testnet',
        context: { collectionId: 'night-drive', tokenId: 'scarce-1' },
      })
    ).toBe('/collection/night-drive?t=scarce-1');
    expect(
      notificationHref({
        type: 'royalty_paid',
        actor: 'buyer.near',
        context: { collectionId: 'night-drive', tokenId: 's:325' },
      })
    ).toBe('/collectibles');
    expect(
      notificationHref({
        type: 'royalty_paid',
        actor: 'buyer.near',
        context: {
          collectionId: 'night-drive',
          tokenId: 's:325',
          sourcePostPath: 'alice.near/post/9',
        },
      })
    ).toBe('/@alice.near/posts/9');
    expect(
      notificationHref({
        type: 'scarces_sold',
        actor: 'buyer.near',
        context: {
          tokenId: 's:325',
          sourcePostPath: 'alice.near/groups/writers/content/post/9',
        },
      })
    ).toBe('/groups/writers/posts/alice.near/9');
    expect(
      notificationHref({
        type: 'boost_post',
        actor: 'carol.testnet',
        context: { path: 'alice.testnet/post/9' },
      })
    ).toBe('/@alice.testnet/posts/9');
    expect(
      notificationHref({
        type: 'signal_profile',
        actor: 'carol.testnet',
        context: { targetId: 'alice.testnet' },
      })
    ).toBe('/@carol.testnet');

    expect(
      notificationHref({
        type: 'boost_locked',
        actor: 'alice.testnet',
        recipient: 'alice.testnet',
        context: {},
      })
    ).toBe('/@alice.testnet?sheet=boost');

    expect(
      notificationHref({
        type: 'reward_claimed',
        actor: 'alice.testnet',
        recipient: 'alice.testnet',
        context: {},
      })
    ).toBe('/home?sheet=wallet');
    expect(homeWalletPath()).toBe('/home?sheet=wallet');

    expect(
      notificationHref({
        type: 'season_claim_open',
        actor: '',
        recipient: 'alice.testnet',
        context: { seasonId: 'season-one', amount: '250000000000000000000' },
      })
    ).toBe('/home?sheet=rally&season=season-one');
    expect(homeRallyPath()).toBe('/home?sheet=rally');
    expect(homeRallyPath('season-one')).toBe(
      '/home?sheet=rally&season=season-one'
    );
    expect(parseAppWalletSheetParam('wallet')).toBe('wallet');
    expect(parseAppWalletSheetParam('boost')).toBeNull();
  });

  it('builds relative description lines', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 19, 15, 4, 0));
    const createdAt = new Date(Date.now() - 5 * 60_000).toISOString();
    expect(
      notificationDescription({
        type: 'standing_new',
        context: {},
        createdAt,
      })
    ).toBe('stood with you · 5m');
    expect(
      notificationDescription({
        type: 'endorsement_new',
        context: { snippet: 'Shipped it.' },
        createdAt,
      })
    ).toBe('endorsed you · Shipped it. · 5m');
    expect(formatNotificationTime(createdAt).label).toBe('5m');

    expect(
      notificationDescription({
        type: 'dao_proposal',
        context: {
          daoAccountId: 'gov.sputnik-dao.testnet',
          proposalId: 12,
          description: 'Fund builders',
        },
        createdAt,
      })
    ).toBe('opened a proposal · gov.sputnik-dao.testnet · Fund builders · 5m');

    expect(
      notificationDescription({
        type: 'dao_proposal_resolved',
        context: {
          status: 'Approved',
          description: 'Fund builders',
        },
        createdAt,
      })
    ).toBe('Proposal approved · Fund builders · 5m');

    expect(
      notificationDescription({
        type: 'dao_proposal_vote',
        context: {
          vote: 'Approve',
          description: 'Fund builders',
        },
        createdAt,
      })
    ).toBe('approved your proposal · Fund builders · 5m');
    vi.useRealTimers();
  });

  it('stamps Today with relative recency and older days with clock time', () => {
    const now = new Date(2026, 8, 19, 15, 4, 0);
    expect(
      formatNotificationTime(
        new Date(2026, 8, 19, 15, 3, 20).toISOString(),
        now
      )
    ).toEqual({
      label: 'now',
      title: new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(2026, 8, 19, 15, 3, 20)),
    });
    expect(
      formatNotificationTime(new Date(2026, 8, 19, 15, 0, 0).toISOString(), now)
        .label
    ).toBe('4m');
    expect(
      formatNotificationTime(new Date(2026, 8, 19, 13, 4, 0).toISOString(), now)
        .label
    ).toBe('2h');
    const yesterday = new Date(2026, 8, 18, 14, 14, 0);
    const older = formatNotificationTime(yesterday.toISOString(), now);
    expect(older.label).toBe(
      new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: '2-digit',
      }).format(yesterday)
    );
    expect(older.label).toMatch(/\d{1,2}:\d{2}/);
    expect(older.label).not.toMatch(/Sep|ago/);
    expect(older.title).toMatch(/Sep 18, 2026/);
  });

  it('splits verb and DAO snippet without time', () => {
    expect(
      notificationDetail({
        type: 'standing_new',
        context: {},
      })
    ).toEqual({
      verb: 'stood with you',
      placeAccountId: null,
      placeGroupId: null,
      placeCollectionId: null,
      snippet: null,
    });
    expect(
      notificationDetail({
        type: 'endorsement_new',
        context: { snippet: 'design' },
      })
    ).toEqual({
      verb: 'endorsed you',
      placeAccountId: null,
      placeGroupId: null,
      placeCollectionId: null,
      snippet: 'design',
    });
    expect(
      notificationDetail({
        type: 'endorsement_supported',
        context: { amount: '12000000000000000000' },
      })
    ).toEqual({
      verb: 'supported your endorsement',
      placeAccountId: null,
      placeGroupId: null,
      placeCollectionId: null,
      snippet: '12.00 SOCIAL',
    });
    expect(
      notificationDetail({
        type: 'profile_supported',
        context: { amount: '12000000000000000000' },
      })
    ).toEqual({
      verb: 'supported you',
      placeAccountId: null,
      placeGroupId: null,
      placeCollectionId: null,
      snippet: '12.00 SOCIAL',
    });
    expect(
      notificationDetail({
        type: 'dao_proposal',
        context: {
          daoAccountId: 'gov.sputnik-dao.testnet',
          description: 'Fund builders',
        },
      })
    ).toEqual({
      verb: 'opened a proposal',
      placeAccountId: 'gov.sputnik-dao.testnet',
      placeGroupId: null,
      placeCollectionId: null,
      snippet: 'Fund builders',
    });
    expect(
      notificationDetail({
        type: 'dao_proposal_resolved',
        context: {
          daoAccountId: 'gov.sputnik-dao.testnet',
          status: 'Approved',
          description: 'Fund builders',
        },
      })
    ).toEqual({
      verb: 'Proposal approved',
      placeAccountId: null,
      placeGroupId: null,
      placeCollectionId: null,
      snippet: 'Fund builders',
    });
    expect(
      notificationDetail({
        type: 'group_proposal',
        context: {
          groupId: 'writers',
          title: 'Add mods',
        },
      })
    ).toEqual({
      verb: 'opened a proposal',
      placeAccountId: null,
      placeGroupId: 'writers',
      placeCollectionId: null,
      snippet: 'Add mods',
    });
    expect(
      notificationDetail({
        type: 'reply',
        context: {
          groupId: 'writers',
          snippet: 'Nice take',
        },
      })
    ).toEqual({
      verb: 'replied to your post',
      placeAccountId: null,
      placeGroupId: 'writers',
      placeCollectionId: null,
      snippet: 'Nice take',
    });
    expect(
      notificationDetail({
        type: 'scarces_sold',
        context: {
          collectionId: 'night-drive',
          price: '98000000000000000000000',
        },
      })
    ).toEqual({
      verb: 'bought this',
      placeAccountId: null,
      placeGroupId: null,
      placeCollectionId: 'night-drive',
      snippet: '0.098 NEAR',
    });
    expect(
      notificationDetail({
        type: 'scarces_offer',
        context: {
          tokenId: 'night-drive:4',
          bidAmount: '1000000000000000000000000',
        },
      }).snippet
    ).toBe('1 NEAR');
    expect(
      notificationDetail({
        type: 'royalty_paid',
        context: {
          tokenId: 's:325',
          collectionId: 'night-drive',
          amount: '98000000000000000000000',
        },
      }).placeCollectionId
    ).toBeNull();
    expect(
      notificationDetail({
        type: 'royalty_paid',
        context: {
          collectionId: 'night-drive',
          amount: '98000000000000000000000',
          price: '1000000000000000000000000',
        },
      })
    ).toEqual({
      verb: 'paid you a royalty',
      placeAccountId: null,
      placeGroupId: null,
      placeCollectionId: 'night-drive',
      snippet: '0.098 NEAR',
    });
    expect(
      notificationDetail({
        type: 'boost_post',
        context: {
          amount: '12000000000000000000',
          targetAmount: '10800000000000000000',
          path: 'alice.testnet/post/9',
        },
      }).snippet
    ).toBe('10.80 SOCIAL');
    expect(
      notificationDetail({
        type: 'signal_profile',
        context: { amount: '12000000000000000000' },
      }).snippet
    ).toBe('12.00 SOCIAL');
    expect(
      notificationDetail({
        type: 'signal_profile',
        context: { amount: '1004999999999999999' },
      }).snippet
    ).toBe('1.00 SOCIAL');
    expect(
      notificationDetail({
        type: 'boost_post',
        context: {
          amount: '4999999999999999',
          targetAmount: '4999999999999999',
        },
      }).snippet
    ).toBeNull();
    expect(
      notificationDetail({
        type: 'royalty_paid',
        context: { amount: '1' },
      }).snippet
    ).toBeNull();
    expect(
      notificationDetail({
        type: 'profile_supported',
        context: {
          amount: '12000000000000000000',
          targetAmount: '11400000000000000000',
        },
      }).snippet
    ).toBe('11.40 SOCIAL');
    expect(
      notificationDetail({
        type: 'royalty_paid',
        context: {
          buyback: true,
          amount: '98000000000000000000000',
        },
      })
    ).toMatchObject({
      verb: 'royalty on your purchase',
      snippet: '0.098 NEAR',
    });
  });

  it('backfills snippet refs only when context has no snippet', () => {
    expect(
      snippetFromPostValue(JSON.stringify({ text: 'Nice take on this' }))
    ).toBe('Nice take on this');
    expect(
      notificationSnippetPostRef({
        type: 'reply',
        actor: 'bob.testnet',
        context: { snippet: 'Nice take', path: 'bob.testnet/post/10' },
      })
    ).toBeNull();
    expect(
      notificationSnippetPostRef({
        type: 'reply',
        actor: 'bob.testnet',
        context: { path: 'bob.testnet/post/10' },
      })
    ).toEqual({ author: 'bob.testnet', postId: '10' });
    expect(
      notificationSnippetPostRef({
        type: 'reaction',
        actor: 'bob.testnet',
        context: { reactionTargetPath: 'alice.testnet/post/9' },
      })
    ).toEqual({ author: 'alice.testnet', postId: '9' });
    expect(
      notificationSnippetPostRef({
        type: 'reaction',
        actor: 'bob.testnet',
        context: {
          path: 'bob.testnet/reaction/alice.testnet/like/post/9',
          reactionTargetPath: 'like/post/9',
        },
      })
    ).toEqual({ author: 'alice.testnet', postId: '9' });
    expect(
      notificationSnippetPostRefs([
        {
          type: 'reply',
          actor: 'bob.testnet',
          context: { path: 'bob.testnet/post/10' },
        },
        {
          type: 'mention',
          actor: 'bob.testnet',
          context: { postId: '10' },
        },
      ])
    ).toEqual([{ author: 'bob.testnet', postId: '10' }]);
  });

  it('collects collection ids for drop title fetch', () => {
    expect(
      notificationCollectionIds([
        {
          type: 'scarces_sold',
          context: { collectionId: 'night-drive' },
        },
        {
          type: 'scarces_offer',
          context: { collectionId: 'night-drive' },
        },
        {
          type: 'scarces_received',
          context: { collectionId: 'night-drive', tokenId: 'scarce-1' },
        },
        { type: 'reply', context: {} },
      ])
    ).toEqual(['night-drive']);
  });

  it('collects actor and DAO accounts for profile fetch', () => {
    expect(
      notificationProfileAccountIds([
        {
          actor: 'bob.testnet',
          context: { daoAccountId: 'gov.sputnik-dao.testnet' },
        },
        { actor: 'bob.testnet', context: {} },
      ])
    ).toEqual(['bob.testnet', 'gov.sputnik-dao.testnet']);
  });

  it('paints a reward credit as Collect, not the relayer', () => {
    const credited = {
      type: 'reward_credited',
      actor: 'relayer.onsocial.testnet',
      recipient: 'alice.testnet',
      context: { amount: '12' },
    };
    expect(notificationLeadAccountId(credited)).toBeNull();
    expect(notificationProfileAccountIds([credited])).toEqual([]);
    expect(isSystemNotification(credited)).toBe(true);
    expect(notificationSystemChrome(credited)).toEqual({
      family: 'collect',
      familyLabel: 'Collect',
      action: 'SOCIAL credited',
    });
    expect(notificationHref(credited)).toBe('/home?sheet=wallet');
    expect(notificationDetail(credited).snippet).toBe('12 SOCIAL');
  });

  it('leads anniversary rows with the member, not a system mark', () => {
    expect(
      notificationLeadAccountId({
        type: 'profile_anniversary',
        actor: '',
        recipient: 'alice.testnet',
        context: { years: 1, accountId: 'alice.testnet' },
      })
    ).toBe('alice.testnet');
    expect(
      notificationProfileAccountIds([
        {
          type: 'profile_anniversary',
          actor: '',
          recipient: 'alice.testnet',
          context: { years: 1, accountId: 'alice.testnet' },
        },
      ])
    ).toEqual(['alice.testnet']);
  });

  it('classifies system chrome for boost / collect / dao resolved', () => {
    expect(
      isSystemNotification({
        type: 'boost_reward_claimed',
        actor: 'alice.testnet',
      })
    ).toBe(true);
    expect(
      isSystemNotification({
        type: 'standing_new',
        actor: 'bob.testnet',
      })
    ).toBe(false);
    expect(
      isSystemNotification({
        type: 'mention',
        actor: null,
      })
    ).toBe(true);
    expect(
      isSystemNotification({
        type: 'profile_anniversary',
        actor: '',
      })
    ).toBe(true);
    expect(
      isSystemNotification({
        type: 'dao_proposal_resolved',
        actor: 'gov.sputnik-dao.testnet',
      })
    ).toBe(false);

    expect(
      notificationSystemChrome({
        type: 'boost_reward_claimed',
        context: {},
      })
    ).toEqual({
      family: 'boost',
      familyLabel: 'Boost',
      action: 'Boost collected',
    });
    expect(
      notificationSystemChrome({
        type: 'reward_credited',
        context: {},
      })
    ).toEqual({
      family: 'collect',
      familyLabel: 'Collect',
      action: 'SOCIAL credited',
    });
    expect(
      notificationSystemChrome({
        type: 'reward_claimed',
        context: {},
      })
    ).toEqual({
      family: 'collect',
      familyLabel: 'Collect',
      action: 'SOCIAL collected',
    });
    expect(
      notificationSystemChrome({
        type: 'season_claim_open',
        context: {},
      })
    ).toEqual({
      family: 'collect',
      familyLabel: 'Collect',
      action: 'Rally rewards ready',
    });
    expect(
      notificationSystemChrome({
        type: 'boost_locked',
        context: {},
      })
    ).toEqual({
      family: 'boost',
      familyLabel: 'Boost',
      action: 'Your boost is locked',
    });
    expect(
      notificationSystemChrome({
        type: 'dao_proposal_resolved',
        context: { status: 'Approved' },
      })
    ).toEqual({
      family: 'dao',
      familyLabel: 'DAO',
      action: 'Proposal approved',
    });
    expect(
      notificationSystemChrome({
        type: 'profile_anniversary',
        context: { years: 3, accountId: 'alice.testnet' },
      })
    ).toEqual({
      family: 'onsocial',
      familyLabel: 'OnSocial',
      action: '3 years on OnSocial',
    });
    expect(
      notificationSystemChrome({
        type: 'profile_anniversary',
        context: { years: 1 },
      })
    ).toEqual({
      family: 'onsocial',
      familyLabel: 'OnSocial',
      action: '1 year on OnSocial',
    });
  });

  it('deep-links profile anniversary to the member portfolio', () => {
    expect(
      notificationHref({
        type: 'profile_anniversary',
        actor: '',
        recipient: 'alice.testnet',
        context: { years: 2, accountId: 'alice.testnet' },
      })
    ).toBe('/@alice.testnet');
  });

  it('builds Nearblocks href only from a transaction hash', () => {
    expect(
      notificationExplorerHref({
        context: null,
      })
    ).toBeNull();
    expect(
      notificationExplorerHref({
        context: { txHash: 'def456' },
      })
    ).toMatch(/\/txns\/def456$/);
    expect(
      notificationExplorerHref({
        context: { years: 1 },
      })
    ).toBeNull();
  });

  it('hides DMs and the viewer own boost/collect taps from Activity', () => {
    const excluded = ACTIVITY_EXCLUDE_TYPE.split(',');
    expect(excluded).toEqual(
      expect.arrayContaining([
        'dm',
        'reward_claimed',
        'boost_locked',
        'boost_extended',
        'boost_unlocked',
        'boost_reward_claimed',
        'boost_credits_purchased',
        'boost_storage_deposited',
      ])
    );
    expect(excluded).not.toContain('reward_credited');
    expect(excluded).not.toContain('follow');
    expect(excluded).not.toContain('standing_new');
    expect(excluded).not.toContain('endorsement_new');
    expect(excluded).not.toContain('endorsement_supported');
    expect(excluded).not.toContain('profile_supported');
    expect(excluded).not.toContain('royalty_paid');
    expect(excluded).not.toContain('boost_post');
    expect(excluded).not.toContain('signal_profile');
  });

  it('keeps a booster and a royalty payee on a person row', () => {
    expect(
      isSystemNotification({ type: 'boost_post', actor: 'carol.testnet' })
    ).toBe(false);
    expect(
      notificationActivityBadgeKind({
        type: 'boost_post',
        actor: 'carol.testnet',
        context: { path: 'alice.testnet/post/9' },
      })
    ).toBe('boost');
    expect(
      notificationActivityBadgeKind({
        type: 'royalty_paid',
        actor: 'buyer.near',
        context: {},
      })
    ).toBe('sale');
    const buyback = {
      type: 'royalty_paid',
      actor: 'buyer.near',
      recipient: 'buyer.near',
      context: { buyback: true, amount: '98000000000000000000000' },
    };
    expect(notificationLeadAccountId(buyback)).toBeNull();
    expect(isSystemNotification(buyback)).toBe(true);
    expect(notificationActivityBadgeKind(buyback)).toBeNull();
    expect(notificationSystemChrome(buyback)).toEqual({
      family: 'scarces',
      familyLabel: 'Scarces',
      action: 'Royalty on your purchase',
    });
    expect(
      notificationActivityBadgeKind({
        type: 'signal_profile',
        actor: 'carol.testnet',
        context: {},
      })
    ).toBe('support');
  });
});

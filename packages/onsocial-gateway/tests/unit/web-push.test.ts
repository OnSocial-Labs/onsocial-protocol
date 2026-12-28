import { describe, expect, it } from 'vitest';
import {
  buildWebPushPayload,
  pushCollapseTag,
  pushNotificationBody,
  pushNotificationUrl,
  pushNotificationVerb,
  pushSafeHttpsUrl,
} from '../../src/services/notifications/web-push.js';

describe('pushNotificationVerb', () => {
  it('maps core social types', () => {
    expect(pushNotificationVerb('reply')).toBe('replied to your post');
    expect(pushNotificationVerb('repost')).toBe('reposted your post');
    expect(pushNotificationVerb('standing_new')).toBe('stood with you');
    expect(pushNotificationVerb('endorsement_new')).toBe('endorsed you');
    expect(pushNotificationVerb('endorsement_supported')).toBe(
      'supported your endorsement'
    );
    expect(pushNotificationVerb('profile_supported')).toBe('supported you');
    expect(pushNotificationVerb('dm')).toBe('sent a private message');
  });

  it('maps profile anniversary years', () => {
    expect(pushNotificationVerb('profile_anniversary', { years: 1 })).toBe(
      '1 year on OnSocial'
    );
    expect(pushNotificationVerb('profile_anniversary', { years: 4 })).toBe(
      '4 years on OnSocial'
    );
  });

  it('maps collect and boost verbs without reward wording', () => {
    expect(pushNotificationVerb('reward_credited')).toBe('SOCIAL credited');
    expect(pushNotificationVerb('reward_claimed')).toBe('SOCIAL collected');
    expect(pushNotificationVerb('season_claim_open')).toBe(
      'rally rewards ready to collect'
    );
    expect(pushNotificationVerb('boost_reward_claimed')).toBe(
      'boost collected'
    );
    expect(
      pushNotificationVerb('scarces_received', { gift: false, count: 1 })
    ).toBe('sent you a scarce');
    expect(
      pushNotificationVerb('scarces_received', {
        gift: false,
        count: 1,
        mediumKind: 'ticket',
      })
    ).toBe('sent you a ticket');
    expect(
      pushNotificationVerb('scarces_received', {
        gift: false,
        count: 1,
        mediumKind: 'postcard',
      })
    ).toBe('sent you a postcard');
    expect(
      pushNotificationVerb('scarces_received', { gift: true, count: 3 })
    ).toBe('gifted you 3 scarces');
    expect(pushNotificationVerb('dao_proposal')).toBe('opened a proposal');
    expect(
      pushNotificationVerb('dao_proposal_resolved', { status: 'Approved' })
    ).toBe('Proposal approved');
    expect(
      pushNotificationVerb('reaction', {
        reactionValue: JSON.stringify({ type: 'like' }),
      })
    ).toBe('liked your post');
    expect(pushNotificationVerb('reaction', { reactionValue: '🔥' })).toBe(
      'reacted 🔥 to your post'
    );
    expect(pushNotificationVerb('dao_proposal_vote', { vote: 'Approve' })).toBe(
      'approved your proposal'
    );
    expect(pushNotificationVerb('dao_proposal_vote', { vote: 'Reject' })).toBe(
      'rejected your proposal'
    );
    expect(pushNotificationVerb('dao_proposal_vote', { vote: 'Remove' })).toBe(
      'voted to remove your proposal'
    );
  });
});

describe('pushNotificationUrl', () => {
  it('deep-links endorsement to the recipient face focus', () => {
    expect(
      pushNotificationUrl({
        notification_type: 'endorsement_new',
        actor: 'alice.near',
        recipient: 'bob.near',
        context: { targetAccount: 'bob.near' },
      })
    ).toBe('/@bob.near?issuer=alice.near');
    expect(
      pushNotificationUrl({
        notification_type: 'endorsement_supported',
        actor: 'carol.near',
        recipient: 'bob.near',
        context: {
          targetAccount: 'bob.near',
          targetId: 'legacy:alice.near:bob.near:design',
          issuer: 'alice.near',
        },
      })
    ).toBe('/@bob.near?endorsement=legacy%3Aalice.near%3Abob.near%3Adesign');
  });

  it('deep-links DMs to messages', () => {
    expect(
      pushNotificationUrl({
        notification_type: 'dm',
        actor: 'alice.near',
        context: { threadId: 't1' },
      })
    ).toBe('/messages?thread=t1');
  });

  it('deep-links DAO proposals to portfolio', () => {
    expect(
      pushNotificationUrl({
        notification_type: 'dao_proposal_vote',
        actor: 'voter.near',
        context: { daoAccountId: 'dao.near', proposalId: 12 },
      })
    ).toBe('/@dao.near?proposal=12');
  });

  it('deep-links guild proposals to the live sheet', () => {
    expect(
      pushNotificationUrl({
        notification_type: 'group_proposal',
        actor: 'alice.near',
        context: { groupId: 'guild.near' },
      })
    ).toBe('/groups/guild.near?sheet=proposals');
  });

  it('deep-links profile anniversary to recipient portfolio', () => {
    expect(
      pushNotificationUrl({
        notification_type: 'profile_anniversary',
        actor: '',
        recipient: 'alice.near',
        context: { years: 2, accountId: 'alice.near' },
      })
    ).toBe('/@alice.near');
  });

  it('deep-links replies to the post and boost to the owner sheet', () => {
    expect(
      pushNotificationUrl({
        notification_type: 'reply',
        actor: 'bob.near',
        context: { parentPath: 'alice.near/post/9', postId: '10' },
      })
    ).toBe('/@alice.near/posts/9?reply=10');
    expect(
      pushNotificationUrl({
        notification_type: 'reaction',
        actor: 'bob.near',
        context: {
          path: 'bob.near/reaction/alice.near/like/post/9',
          reactionTargetPath: 'like/post/9',
        },
      })
    ).toBe('/@alice.near/posts/9');
    expect(
      pushNotificationUrl({
        notification_type: 'boost_locked',
        actor: 'alice.near',
        recipient: 'alice.near',
        context: {},
      })
    ).toBe('/@alice.near?sheet=boost');
    expect(
      pushNotificationUrl({
        notification_type: 'reward_claimed',
        actor: 'alice.near',
        recipient: 'alice.near',
        context: {},
      })
    ).toBe('/home?sheet=wallet');
    expect(
      pushNotificationUrl({
        notification_type: 'season_claim_open',
        actor: '',
        recipient: 'alice.near',
        context: { seasonId: 'season-one', amount: '250000000000000000000' },
      })
    ).toBe('/home?sheet=rally');
    expect(
      pushNotificationUrl({
        notification_type: 'scarces_sold',
        actor: 'bob.near',
        context: { collectionId: 'night-drive' },
      })
    ).toBe('/collection/night-drive');
    expect(
      pushNotificationUrl({
        notification_type: 'scarces_sold',
        actor: 'bob.near',
        context: { collectionId: 'night-drive', tokenId: 'scarce-1' },
      })
    ).toBe('/collection/night-drive?t=scarce-1');
    expect(
      pushNotificationUrl({
        notification_type: 'scarces_received',
        actor: 'bob.near',
        context: {
          collectionId: 'night-drive',
          tokenId: 'scarce-2',
          gift: true,
          count: 2,
        },
      })
    ).toBe('/collection/night-drive?t=scarce-2');
  });

  it('falls back to activity inbox', () => {
    expect(
      pushNotificationUrl({
        notification_type: 'app_event',
        actor: '',
        context: {},
      })
    ).toBe('/notifications');
  });
});

describe('buildWebPushPayload', () => {
  it('builds title, body, tag from notification row', () => {
    const payload = buildWebPushPayload({
      id: '11111111-1111-1111-1111-111111111111',
      recipient: 'bob.near',
      actor: 'alice.near',
      notification_type: 'mention',
      context: {},
    });
    expect(payload).toEqual({
      title: 'alice.near',
      body: 'mentioned you',
      url: '/@alice.near',
      tag: 'onsocial:mention:alice.near',
      notificationId: '11111111-1111-1111-1111-111111111111',
      renotify: false,
      actions: [
        { action: 'open', title: 'Open' },
        { action: 'mark-read', title: 'Mark read' },
      ],
    });
  });

  it('titles rally claim-open pushes as Collect', () => {
    const payload = buildWebPushPayload({
      id: '33333333-3333-3333-3333-333333333333',
      recipient: 'alice.near',
      actor: '',
      notification_type: 'season_claim_open',
      context: { seasonId: 'season-one', amount: '250000000000000000000' },
    });
    expect(payload).toEqual({
      title: 'Collect',
      body: 'rally rewards ready to collect',
      url: '/home?sheet=rally',
      tag: 'onsocial:season_claim_open:season-one',
      notificationId: '33333333-3333-3333-3333-333333333333',
      renotify: false,
      actions: [
        { action: 'open', title: 'Open' },
        { action: 'mark-read', title: 'Mark read' },
      ],
    });
  });

  it('titles anniversary pushes as OnSocial', () => {
    const payload = buildWebPushPayload({
      id: '22222222-2222-2222-2222-222222222222',
      recipient: 'alice.near',
      actor: '',
      notification_type: 'profile_anniversary',
      context: { years: 3, accountId: 'alice.near' },
    });
    expect(payload).toEqual({
      title: 'OnSocial',
      body: '3 years on OnSocial',
      url: '/@alice.near',
      tag: 'onsocial:profile_anniversary:alice.near',
      notificationId: '22222222-2222-2222-2222-222222222222',
      renotify: false,
      actions: [
        { action: 'open', title: 'Open' },
        { action: 'mark-read', title: 'Mark read' },
      ],
    });
  });

  it('collapses a post or token onto one tag and alerts a DM thread again', () => {
    const like = {
      id: 'a',
      recipient: 'alice.near',
      actor: 'bob.near',
      notification_type: 'reaction',
      context: { reactionTargetPath: 'alice.near/post/9' },
    };
    const laterLike = {
      ...like,
      id: 'b',
      actor: 'carol.near',
    };
    expect(pushCollapseTag(like)).toBe(pushCollapseTag(laterLike));
    expect(pushCollapseTag(like)).toBe('onsocial:reaction:alice.near//9');
    expect(buildWebPushPayload(like).renotify).toBe(false);

    const sold = buildWebPushPayload({
      id: 'c',
      recipient: 'seller.near',
      actor: 'buyer.near',
      notification_type: 'scarces_sold',
      context: { tokenId: 'scarce-1', collectionId: 'night-drive' },
    });
    expect(sold.tag).toBe('onsocial:scarces_sold:scarce-1');
    const royalty = buildWebPushPayload({
      id: 'd',
      recipient: 'creator.near',
      actor: 'buyer.near',
      notification_type: 'royalty_paid',
      context: { tokenId: 's:325', collectionId: 'night-drive' },
    });
    expect(royalty.tag).toBe('onsocial:royalty_paid:s:325');
    expect(royalty.title).toBe('buyer.near');
    expect(royalty.body).toBe('paid you a royalty');
    expect(royalty.url).toBe('/collectibles');
    const boost = buildWebPushPayload({
      id: 'e',
      recipient: 'alice.near',
      actor: 'carol.near',
      notification_type: 'boost_post',
      context: { path: 'alice.near/post/9', amount: '12000000000000000000' },
    });
    expect(boost.tag).toBe('onsocial:boost_post:alice.near//9');
    expect(boost.title).toBe('carol.near');
    expect(boost.body).toBe('amplified your post · 12.00 SOCIAL');
    expect(boost.url).toBe('/@alice.near/posts/9');
    const signal = buildWebPushPayload({
      id: 'f',
      recipient: 'alice.near',
      actor: 'dave.near',
      notification_type: 'signal_profile',
      context: { targetId: 'alice.near' },
    });
    expect(signal.tag).toBe('onsocial:signal_profile:profile');
    expect(signal.body).toBe('signaled you');
    expect(signal.url).toBe('/@dave.near');
    expect(sold.renotify).toBe(false);

    expect(
      pushNotificationBody('scarces_sold', {
        price: '98000000000000000000000',
      })
    ).toBe('bought this · 0.098 NEAR');
    expect(
      pushNotificationBody('scarces_offer', {
        bidAmount: '1000000000000000000000000',
      })
    ).toBe('made an offer · 1 NEAR');
    expect(
      pushNotificationBody('royalty_paid', {
        amount: '98000000000000000000000',
        price: '1000000000000000000000000',
      })
    ).toBe('paid you a royalty · 0.098 NEAR');
    expect(
      pushNotificationBody('boost_post', {
        amount: '12000000000000000000',
        targetAmount: '10800000000000000000',
      })
    ).toBe('amplified your post · 10.80 SOCIAL');
    expect(
      pushNotificationBody('signal_profile', {
        amount: '12000000000000000000',
      })
    ).toBe('signaled you · 12.00 SOCIAL');
    expect(
      pushNotificationBody('signal_profile', {
        amount: '1004999999999999999',
      })
    ).toBe('signaled you · 1.00 SOCIAL');
    expect(
      pushNotificationBody('boost_post', {
        targetAmount: '4999999999999999',
      })
    ).toBe('amplified your post');
    expect(pushNotificationBody('royalty_paid', { amount: '1' })).toBe(
      'paid you a royalty'
    );
    expect(
      pushNotificationUrl({
        notification_type: 'royalty_paid',
        actor: 'buyer.near',
        context: {
          tokenId: 's:325',
          collectionId: 'night-drive',
          sourcePostPath: 'alice.near/post/9',
        },
      })
    ).toBe('/@alice.near/posts/9');
    const buyback = buildWebPushPayload({
      id: 'g',
      recipient: 'buyer.near',
      actor: 'buyer.near',
      notification_type: 'royalty_paid',
      context: {
        buyback: true,
        amount: '98000000000000000000000',
        tokenId: 's:325',
      },
    });
    expect(buyback.title).toBe('Scarces');
    expect(buyback.body).toBe('royalty on your purchase · 0.098 NEAR');
    expect(buyback.url).toBe('/collectibles');

    const gift = buildWebPushPayload({
      id: 'd',
      recipient: 'alice.near',
      actor: 'bob.near',
      notification_type: 'scarces_received',
      context: { gift: true, count: 1, tokenId: 'scarce-2' },
    });
    expect(gift.tag).toBe('onsocial:scarces_received:bob.near');
    expect(gift.body).toBe('gifted you 1 scarce');

    const dm = buildWebPushPayload({
      id: 'e',
      recipient: 'alice.near',
      actor: 'bob.near',
      notification_type: 'dm',
      context: { threadId: 'thread-1' },
    });
    expect(dm.tag).toBe('onsocial:dm:thread-1');
    expect(dm.renotify).toBe(true);
  });

  it('titles collect and boost pushes by family', () => {
    expect(
      buildWebPushPayload({
        id: '33333333-3333-3333-3333-333333333333',
        recipient: 'alice.near',
        actor: 'alice.near',
        notification_type: 'reward_claimed',
        context: {},
      })
    ).toMatchObject({
      title: 'Collect',
      body: 'SOCIAL collected',
    });
    expect(
      buildWebPushPayload({
        id: '44444444-4444-4444-4444-444444444444',
        recipient: 'alice.near',
        actor: 'alice.near',
        notification_type: 'boost_reward_claimed',
        context: {},
      })
    ).toMatchObject({
      title: 'Boost',
      body: 'boost collected',
    });
  });

  it('offers Open and Mark read, and keeps only https media urls', () => {
    expect(
      buildWebPushPayload({
        id: '55555555-5555-5555-5555-555555555555',
        recipient: 'alice.near',
        actor: 'bob.near',
        notification_type: 'reaction',
        context: { reactionValue: JSON.stringify({ type: 'like' }) },
      }).actions
    ).toEqual([
      { action: 'open', title: 'Open' },
      { action: 'mark-read', title: 'Mark read' },
    ]);
    expect(pushSafeHttpsUrl('https://cdn.example/face.png')).toBe(
      'https://cdn.example/face.png'
    );
    expect(pushSafeHttpsUrl('http://cdn.example/face.png')).toBeNull();
    expect(pushSafeHttpsUrl('javascript:alert(1)')).toBeNull();
  });
});

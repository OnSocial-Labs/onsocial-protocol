import { describe, expect, it } from 'vitest';
import {
  countGroupedNotificationGestures,
  groupedUnreadCountQuery,
  type UnreadGestureRow,
} from '../../src/services/notifications/grouped-unread.js';

const like = {
  reactionTargetPath: 'alice.testnet/post/9',
};

function row(
  partial: Pick<UnreadGestureRow, 'type' | 'createdAt'> &
    Partial<UnreadGestureRow>
): UnreadGestureRow {
  return {
    actor: 'bob.testnet',
    context: {},
    ...partial,
  };
}

describe('countGroupedNotificationGestures', () => {
  it('counts one gesture for same-day likes of one post and keeps a mention', () => {
    const count = countGroupedNotificationGestures([
      row({
        type: 'reaction',
        createdAt: '2026-09-10T09:00:00.000Z',
        actor: 'carol.testnet',
        context: like,
      }),
      row({
        type: 'mention',
        createdAt: '2026-09-10T08:30:00.000Z',
        context: { text: 'hi' },
      }),
      row({
        type: 'reaction',
        createdAt: '2026-09-10T08:00:00.000Z',
        actor: 'dave.testnet',
        context: like,
      }),
    ]);
    expect(count).toBe(2);
  });

  it('counts stands on one local day once and scarces by sender', () => {
    const count = countGroupedNotificationGestures(
      [
        row({ type: 'standing_new', createdAt: '2026-09-10T09:00:00.000Z' }),
        row({
          type: 'standing_new',
          actor: 'carol.testnet',
          createdAt: '2026-09-10T07:00:00.000Z',
        }),
        row({
          type: 'scarces_received',
          actor: 'bob.testnet',
          createdAt: '2026-09-10T12:00:00.000Z',
          context: { gift: true, count: 1 },
        }),
        row({
          type: 'scarces_received',
          actor: 'bob.testnet',
          createdAt: '2026-09-10T15:00:00.000Z',
          context: { gift: true, count: 1 },
        }),
        row({
          type: 'scarces_received',
          actor: 'carol.testnet',
          createdAt: '2026-09-10T16:00:00.000Z',
        }),
        row({
          type: 'reply',
          createdAt: '2026-09-10T11:00:00.000Z',
        }),
      ],
      0
    );
    expect(count).toBe(4);
  });

  it('counts one amplify per post per day and one signal per day', () => {
    const count = countGroupedNotificationGestures([
      row({
        type: 'boost_post',
        createdAt: '2026-09-10T11:00:00.000Z',
        actor: 'carol.testnet',
        context: { path: 'alice.testnet/post/9' },
      }),
      row({
        type: 'boost_post',
        createdAt: '2026-09-10T09:00:00.000Z',
        actor: 'erin.testnet',
        context: { targetId: 'alice.testnet/post/9' },
      }),
      row({
        type: 'boost_post',
        createdAt: '2026-09-10T08:00:00.000Z',
        context: { path: 'alice.testnet/post/3' },
      }),
      row({
        type: 'signal_profile',
        createdAt: '2026-09-10T07:00:00.000Z',
        actor: 'dave.testnet',
      }),
      row({
        type: 'signal_profile',
        createdAt: '2026-09-10T06:00:00.000Z',
        actor: 'erin.testnet',
      }),
      row({
        type: 'royalty_paid',
        createdAt: '2026-09-10T05:00:00.000Z',
        context: { tokenId: 's:1' },
      }),
      row({
        type: 'royalty_paid',
        createdAt: '2026-09-10T04:00:00.000Z',
        context: { tokenId: 's:2' },
      }),
    ]);
    expect(count).toBe(5);
  });

  it('splits a UTC day when the viewer offset crosses midnight', () => {
    const rows = [
      row({
        type: 'standing_new',
        createdAt: '2026-09-10T02:00:00.000Z',
      }),
      row({
        type: 'standing_new',
        createdAt: '2026-09-10T23:00:00.000Z',
      }),
    ];
    expect(countGroupedNotificationGestures(rows, 0)).toBe(1);
    expect(countGroupedNotificationGestures(rows, 480)).toBe(2);
  });
});

describe('groupedUnreadCountQuery', () => {
  it('aggregates the gesture key in one statement and does not page', () => {
    const query = groupedUnreadCountQuery({
      owner: 'alice.testnet',
      app: 'default',
      recipient: 'alice.testnet',
      tzOffsetMinutes: 480,
      includeTypes: [],
      excludeTypes: ['dm'],
    });
    expect(query.text).toContain('SELECT COUNT(*)::int AS unread');
    expect(query.text).toContain("'scarces_received'");
    expect(query.text).toContain("'boost_post'");
    expect(query.text).toContain("'signal_profile'");
    expect(query.text).toContain("THEN 'standing'");
    expect(query.text).toContain("THEN 'profile'");
    expect(query.text).toContain("context->>'targetId'");
    expect(query.text).toContain('make_interval');
    expect(query.text).not.toContain('LIMIT');
    expect(query.text).not.toContain('OFFSET');
    expect(query.values[6]).toBe(480);
    expect(query.values[5]).toEqual(['dm']);
  });
});

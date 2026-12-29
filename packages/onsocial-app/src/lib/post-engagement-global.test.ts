import { afterEach, describe, expect, it } from 'vitest';
import {
  EMPTY_POST_ENGAGEMENT,
  type PostEngagement,
} from '@/lib/post-engagement-model';
import {
  clearGlobalPostEngagement,
  foldGlobalPostEngagement,
  getGlobalPostEngagement,
  isGlobalReactionPending,
  isGlobalSharePending,
  publishGlobalPostEngagement,
  resetGlobalPostEngagementForTests,
  setGlobalReactionPending,
  setGlobalSharePending,
  subscribeGlobalPostEngagement,
} from '@/lib/post-engagement-global';

function row(over: Partial<PostEngagement> = {}): PostEngagement {
  return {
    ...EMPTY_POST_ENGAGEMENT,
    viewerFlagsReady: true,
    amplifyCountReady: true,
    threadCountsReady: true,
    reactionCountReady: true,
    ...over,
  };
}

afterEach(() => {
  resetGlobalPostEngagementForTests();
});

describe('post engagement global bus', () => {
  it('publishes optimistic likes so another map can fold them in', () => {
    const key = 'alice.near:1';
    const liked = row({ viewerReacted: true, reactionCount: 3 });
    setGlobalReactionPending(key, true);
    publishGlobalPostEngagement(key, liked);

    expect(isGlobalReactionPending(key)).toBe(true);
    expect(getGlobalPostEngagement(key)?.viewerReacted).toBe(true);

    const folded = foldGlobalPostEngagement({
      [key]: row({ viewerReacted: false, reactionCount: 2 }),
    });
    expect(folded[key]?.viewerReacted).toBe(true);
    expect(folded[key]?.reactionCount).toBe(3);
  });

  it('keeps higher rolls after confirm and notifies subscribers off-render', async () => {
    const key = 'bob.near:9';
    let ticks = 0;
    const off = subscribeGlobalPostEngagement(() => {
      ticks += 1;
    });

    publishGlobalPostEngagement(
      key,
      row({ viewerReacted: true, reactionRoll: 1, reactionCount: 4 })
    );
    // Notify is queueMicrotask — never sync during render.
    expect(ticks).toBe(0);
    await Promise.resolve();
    expect(ticks).toBe(1);

    const folded = foldGlobalPostEngagement({
      [key]: row({
        viewerReacted: true,
        reactionRoll: 0,
        reactionCount: 3,
      }),
    });
    expect(folded[key]?.reactionRoll).toBe(1);
    expect(folded[key]?.reactionCount).toBe(4);

    clearGlobalPostEngagement();
    await Promise.resolve();
    expect(getGlobalPostEngagement(key)).toBeUndefined();
    off();
  });

  it('lets a confirmed unlike lower the count on the other screen', () => {
    const key = 'erin.near:2';
    const folded = foldGlobalPostEngagement(
      {
        [key]: row({
          viewerReacted: true,
          reactionCount: 4,
          reactionRoll: 0,
        }),
      },
      {
        [key]: row({
          viewerReacted: false,
          reactionCount: 3,
          reactionRoll: 1,
        }),
      }
    );
    expect(folded[key]?.viewerReacted).toBe(false);
    expect(folded[key]?.reactionCount).toBe(3);
    expect(folded[key]?.reactionRoll).toBe(1);
  });

  it('keeps known viewer colour when an unread row publishes a reply or quote', () => {
    const key = 'dana.near:4';
    const unread = row({
      viewerFlagsReady: false,
      replyCount: 2,
      replyRoll: 1,
      quoteCount: 1,
      shareRoll: 1,
    });
    const known = row({
      viewerReacted: true,
      viewerSaved: true,
      viewerAmplified: true,
      viewerReposted: true,
      viewerRepostId: 'r1',
    });
    publishGlobalPostEngagement(key, unread);
    expect(foldGlobalPostEngagement({ [key]: known })[key]).toMatchObject({
      viewerReacted: true,
      viewerSaved: true,
      viewerAmplified: true,
      viewerReposted: true,
      viewerRepostId: 'r1',
      viewerFlagsReady: true,
      replyCount: 2,
    });

    publishGlobalPostEngagement(key, known);
    publishGlobalPostEngagement(key, {
      ...unread,
      viewerAmplified: true,
      amplifyRoll: 1,
    });
    expect(getGlobalPostEngagement(key)).toMatchObject({
      viewerReacted: true,
      viewerFlagsReady: true,
      amplifyRoll: 1,
    });
  });

  it('tracks share pending across instances like reaction pending', async () => {
    const key = 'carol.near:3';
    let ticks = 0;
    const off = subscribeGlobalPostEngagement(() => {
      ticks += 1;
    });
    setGlobalSharePending(key, true);
    expect(isGlobalSharePending(key)).toBe(true);
    await Promise.resolve();
    expect(ticks).toBe(1);
    setGlobalSharePending(key, false);
    expect(isGlobalSharePending(key)).toBe(false);
    await Promise.resolve();
    expect(ticks).toBe(2);
    off();
  });
});

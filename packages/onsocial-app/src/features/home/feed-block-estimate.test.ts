import { describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  feedBlockEstimateKind,
  feedBlockEstimatePx,
  feedBlockIsPollRow,
  feedCardEstimateKind,
  feedTextEstimatePx,
  threadReplyRowEstimatePx,
  FEED_QUOTE_JACKET_PX,
  FEED_QUOTE_MEDIA_PX,
  FEED_QUOTE_POLL_PX,
} from './feed-block-estimate';
import {
  FEED_WINDOW_ESTIMATE_PX,
  FEED_WINDOW_FOLD_ESTIMATE_PX,
  FEED_WINDOW_JACKET_ESTIMATE_PX,
  FEED_WINDOW_MEDIA_ESTIMATE_PX,
  FEED_WINDOW_POLL_ESTIMATE_PX,
  FEED_WINDOW_QUOTE_INSET_PX,
  FEED_WINDOW_QUOTE_ESTIMATE_PX,
  feedWindowRowEstimatePx,
} from './feed-window';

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

function pollValue(question: string): string {
  return JSON.stringify({
    text: question,
    embeds: [
      {
        kind: 'poll',
        question,
        options: ['Red', 'Blue'],
      },
    ],
  });
}

describe('feedBlockEstimatePx', () => {
  it('sizes a solo media card above text', () => {
    const withPhoto = row('alice.near', 'photo', {
      value: JSON.stringify({
        text: 'hi',
        media: ['https://example.test/a.jpg'],
      }),
    });
    expect(feedBlockEstimateKind({ posts: [withPhoto] }, {})).toBe('media');
    expect(feedBlockEstimatePx({ posts: [withPhoto] }, {})).toBe(
      FEED_WINDOW_MEDIA_ESTIMATE_PX
    );
  });

  it('reserves media height for an unresolved bare repost shell', () => {
    const shell = row('alice.near', 'rp', {
      refType: 'repost',
      refPath: 'bob.near/post/1',
      value: '',
    });
    expect(feedCardEstimateKind(shell, {})).toBe('media');
    expect(feedBlockEstimatePx({ posts: [shell] }, {})).toBe(
      FEED_WINDOW_MEDIA_ESTIMATE_PX
    );
  });

  it('sums media root + reply instead of undercounting as text', () => {
    const withPhoto = row('alice.near', 'photo', {
      value: JSON.stringify({
        text: 'hi',
        media: ['https://example.test/a.jpg'],
      }),
    });
    const reply = row('alice.near', 'reply', {
      value: JSON.stringify({ text: 'nice' }),
      parentPath: 'alice.near/post/photo',
    });
    expect(feedBlockEstimateKind({ posts: [withPhoto, reply] }, {})).toBe(
      'text'
    );
    expect(feedBlockEstimatePx({ posts: [withPhoto, reply] }, {})).toBe(
      FEED_WINDOW_MEDIA_ESTIMATE_PX + feedTextEstimatePx('nice', false)
    );
  });

  it('includes standing peek height under the root', () => {
    const root = row('alice.near', 'root', {
      value: JSON.stringify({ text: 'hello' }),
    });
    const peek = row('bob.near', 'peek', {
      value: JSON.stringify({
        text: 'standing',
        media: ['https://example.test/b.jpg'],
      }),
    });
    expect(feedBlockEstimatePx({ posts: [root], standingPeek: peek }, {})).toBe(
      feedTextEstimatePx('hello', false) + FEED_WINDOW_MEDIA_ESTIMATE_PX
    );
  });

  it('adds the reserved link seat when the body has a URL', () => {
    const plain = row('alice.near', 'plain', {
      value: JSON.stringify({ text: 'hello' }),
    });
    const linked = row('alice.near', 'linked', {
      value: JSON.stringify({
        text: 'hello https://meet.google.com/yke-hftp-yci',
      }),
    });
    expect(feedBlockEstimatePx({ posts: [linked] }, {})).toBe(
      feedBlockEstimatePx({ posts: [plain] }, {}) + 88
    );
  });

  it('keeps a dismissed preview on the compact chip seat', () => {
    const plain = row('alice.near', 'plain', {
      value: JSON.stringify({ text: 'hello' }),
    });
    const dismissed = row('alice.near', 'dismissed', {
      value: JSON.stringify({
        text: 'hello https://example.com',
        x: { onsocial: { linkPreview: false } },
      }),
    });
    expect(feedBlockEstimatePx({ posts: [dismissed] }, {})).toBe(
      feedBlockEstimatePx({ posts: [plain] }, {}) + 24
    );
  });

  it('keeps a media post with a URL on the compact chip seat', () => {
    const withPhoto = row('alice.near', 'photo-link', {
      value: JSON.stringify({
        text: 'hi https://example.com',
        media: ['https://example.test/a.jpg'],
      }),
    });
    expect(feedBlockEstimatePx({ posts: [withPhoto] }, {})).toBe(
      FEED_WINDOW_MEDIA_ESTIMATE_PX + 24
    );
  });

  it('sizes short text below the generic 280px spacer', () => {
    expect(feedTextEstimatePx('hi', false)).toBeLessThan(
      FEED_WINDOW_ESTIMATE_PX
    );
    expect(feedTextEstimatePx('hi', false)).toBeGreaterThan(120);
    const long = 'x'.repeat(280);
    expect(feedTextEstimatePx(long, false)).toBe(FEED_WINDOW_ESTIMATE_PX);
  });

  it('counts hard breaks so multiline short posts are taller than one line', () => {
    const one = feedTextEstimatePx('hello', false);
    const multi = feedTextEstimatePx('one\ntwo\nthree', false);
    expect(multi).toBeGreaterThan(one);
  });

  it('adds caption lines on top of the media seat', () => {
    const bare = row('alice.near', 'photo', {
      value: JSON.stringify({
        text: 'hi',
        media: ['https://example.test/a.jpg'],
      }),
    });
    const captioned = row('alice.near', 'photo2', {
      value: JSON.stringify({
        text: 'line one\nline two\nline three',
        media: ['https://example.test/a.jpg'],
      }),
    });
    expect(feedBlockEstimatePx({ posts: [captioned] }, {})).toBeGreaterThan(
      feedBlockEstimatePx({ posts: [bare] }, {})
    );
  });

  it('adds fold allowance when a long chain collapses', () => {
    const posts = [1, 2, 3, 4, 5].map((n) =>
      row('alice.near', `p${n}`, {
        value: JSON.stringify({ text: `n${n}` }),
      })
    );
    // Visible: first + last two text cards + fold.
    const short = feedTextEstimatePx('n1', false);
    expect(feedBlockEstimatePx({ posts }, {})).toBe(
      short * 3 + FEED_WINDOW_FOLD_ESTIMATE_PX
    );
  });

  it('sizes scarce/article jackets above media', () => {
    const article = row('alice.near', 'essay', {
      value: JSON.stringify({
        text: 'body',
        x: {
          onsocial: {
            article: {
              title: 'After midnight',
              format: 'essay',
            },
          },
        },
      }),
    });
    expect(feedCardEstimateKind(article, {})).toBe('jacket');
    expect(feedBlockEstimatePx({ posts: [article] }, {})).toBe(
      FEED_WINDOW_JACKET_ESTIMATE_PX
    );
  });

  it('adds quote inset under a media card that also cites', () => {
    const withBoth = row('alice.near', 'cite-photo', {
      refType: 'quote',
      refPath: 'bob.near/post/1',
      value: JSON.stringify({
        text: 'citing',
        media: ['https://example.test/a.jpg'],
      }),
    });
    expect(feedBlockEstimatePx({ posts: [withBoth] }, {})).toBe(
      FEED_WINDOW_MEDIA_ESTIMATE_PX + FEED_WINDOW_QUOTE_INSET_PX
    );
  });

  it('keeps quote-of-media on the quote seat and adds the readable media seat', () => {
    const cited = row('bob.near', '1', {
      value: JSON.stringify({
        text: 'orig',
        media: ['https://example.test/a.jpg'],
      }),
    });
    const cite = row('alice.near', 'cite', {
      refType: 'quote',
      refPath: 'bob.near/post/1',
      value: JSON.stringify({ text: 'citing' }),
    });
    expect(feedCardEstimateKind(cite, {})).toBe('quote');
    expect(feedCardEstimateKind(cite, { 'bob.near/post/1': cited })).toBe(
      'quote'
    );
    expect(feedBlockEstimatePx({ posts: [cite] }, {})).toBe(
      FEED_WINDOW_QUOTE_ESTIMATE_PX
    );
    expect(
      feedBlockEstimatePx({ posts: [cite] }, { 'bob.near/post/1': cited })
    ).toBe(FEED_WINDOW_QUOTE_ESTIMATE_PX + FEED_QUOTE_MEDIA_PX);
  });

  it('keeps quote-of-jacket on the quote seat and adds the readable jacket', () => {
    const cited = row('bob.near', 'drop', {
      value: JSON.stringify({
        text: 'Check this out',
        x: {
          onsocial: { drop: { collectionId: 'drop.near', title: 'Album' } },
        },
      }),
    });
    const cite = row('alice.near', 'cite-drop', {
      refType: 'quote',
      refPath: 'bob.near/post/drop',
      value: JSON.stringify({ text: 'Hello 45' }),
    });
    expect(feedCardEstimateKind(cite, { 'bob.near/post/drop': cited })).toBe(
      'quote'
    );
    expect(
      feedBlockEstimatePx({ posts: [cite] }, { 'bob.near/post/drop': cited })
    ).toBe(FEED_WINDOW_QUOTE_ESTIMATE_PX + FEED_QUOTE_JACKET_PX);
  });

  it('keeps the compact quote seat when the quoting post has its own media', () => {
    const cited = row('bob.near', 'drop', {
      value: JSON.stringify({
        text: 'Check this out',
        x: {
          onsocial: { drop: { collectionId: 'drop.near', title: 'Album' } },
        },
      }),
    });
    const cite = row('alice.near', 'cite-drop-photo', {
      refType: 'quote',
      refPath: 'bob.near/post/drop',
      value: JSON.stringify({
        text: 'Hello 45',
        media: ['https://example.test/a.jpg'],
      }),
    });
    expect(
      feedBlockEstimatePx({ posts: [cite] }, { 'bob.near/post/drop': cited })
    ).toBe(FEED_WINDOW_MEDIA_ESTIMATE_PX + FEED_WINDOW_QUOTE_INSET_PX);
  });

  it('adds the quoted poll seat so options do not jump the quote row', () => {
    const cited = row('bob.near', 'poll', {
      value: pollValue('Favorite color?'),
    });
    const cite = row('alice.near', 'cite-poll', {
      refType: 'quote',
      refPath: 'bob.near/post/poll',
      value: JSON.stringify({ text: 'Hello poll' }),
    });
    expect(feedCardEstimateKind(cite, { 'bob.near/post/poll': cited })).toBe(
      'quote'
    );
    expect(
      feedBlockEstimatePx({ posts: [cite] }, { 'bob.near/post/poll': cited })
    ).toBe(FEED_WINDOW_QUOTE_ESTIMATE_PX + FEED_QUOTE_POLL_PX);
  });

  it('keeps solo polls on the poll estimate; chains are not poll rows', () => {
    const poll = row('alice.near', 'poll', {
      kind: 'poll',
      value: pollValue('Favorite color?'),
    });
    const reply = row('alice.near', 'reply');
    expect(feedBlockIsPollRow({ posts: [poll] }, {})).toBe(true);
    expect(feedBlockEstimatePx({ posts: [poll] }, {})).toBe(
      FEED_WINDOW_POLL_ESTIMATE_PX
    );
    expect(feedBlockIsPollRow({ posts: [poll, reply] }, {})).toBe(false);
    expect(feedWindowRowEstimatePx('quote')).toBe(
      FEED_WINDOW_QUOTE_ESTIMATE_PX
    );
  });
});

describe('threadReplyRowEstimatePx', () => {
  it('sizes a media reply and a fold coil', () => {
    const mediaReply = row('alice.near', 'r1', {
      value: JSON.stringify({
        text: 'pic',
        media: ['https://example.test/a.jpg'],
      }),
    });
    expect(
      threadReplyRowEstimatePx(
        { kind: 'post', post: mediaReply, connectedToPrevious: false },
        {}
      )
    ).toBe(FEED_WINDOW_MEDIA_ESTIMATE_PX);
    expect(
      threadReplyRowEstimatePx({
        kind: 'more',
        parent: mediaReply,
        hiddenCount: 4,
        hidden: [],
      })
    ).toBe(FEED_WINDOW_FOLD_ESTIMATE_PX);
    expect(
      threadReplyRowEstimatePx({
        kind: 'post',
        post: row('alice.near', 'r2', {
          value: JSON.stringify({ text: 'ok' }),
        }),
        connectedToPrevious: true,
      })
    ).toBe(feedTextEstimatePx('ok', false));
  });
});

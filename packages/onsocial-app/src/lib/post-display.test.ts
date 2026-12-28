import { describe, expect, it } from 'vitest';
import {
  amplifyWorkTitle,
  POST_TEXT_MAX_BYTES,
  postTextFits,
  postTextRemaining,
  postTextStoredBytes,
  formatPostPeekExcerpt,
  formatPostTimestamp,
  socialTimeProps,
  formatRelativePostTimestamp,
  formatSocialPeekStamp,
  formatWritingShelfTimestamp,
  parseDropPaintSnapshot,
  parsePostCollectionEmbed,
  parsePostText,
  postFeedBodyOverflows,
  postFeedPreviewLimit,
  postPreviewNeedsExpand,
  postTimestampIso,
  POST_FEED_PREVIEW_CHARS,
  POST_FEED_PREVIEW_CHARS_WITH_MEDIA,
  POST_PEEK_EXCERPT_CHARS,
  POST_QUOTE_PREVIEW_CHARS,
  POST_TEXT_MAX_LENGTH,
  truncatePostPreview,
} from './post-display';

describe('parsePostCollectionEmbed', () => {
  it('reads collection embeds from schema v1 bodies', () => {
    expect(
      parsePostCollectionEmbed(
        JSON.stringify({
          v: 1,
          text: 'my drop',
          embeds: [
            {
              kind: 'collection',
              chain: 'near',
              contract: 'scarces.onsocial.testnet',
              collectionId: 'drop-1',
              tokenId: 'drop-1:3',
            },
          ],
        })
      )
    ).toEqual({
      kind: 'collection',
      chain: 'near',
      contract: 'scarces.onsocial.testnet',
      collectionId: 'drop-1',
      tokenId: 'drop-1:3',
    });
  });

  it('returns null when collectionId is missing', () => {
    expect(
      parsePostCollectionEmbed(
        JSON.stringify({
          v: 1,
          text: 'x',
          embeds: [
            {
              kind: 'collection',
              chain: 'near',
              contract: 'scarces.onsocial.testnet',
            },
          ],
        })
      )
    ).toBeNull();
  });
});

describe('parseDropPaintSnapshot', () => {
  it('reads x.onsocial.drop paint fields', () => {
    expect(
      parseDropPaintSnapshot(
        JSON.stringify({
          v: 1,
          text: '',
          x: {
            onsocial: {
              drop: {
                collectionId: 'drop-1',
                title: 'Night',
                mediaUrl: 'https://ipfs.io/ipfs/bafy',
                mediumKind: 'audio',
              },
            },
          },
        })
      )
    ).toEqual({
      collectionId: 'drop-1',
      title: 'Night',
      mediaUrl: 'https://ipfs.io/ipfs/bafy',
      mediumKind: 'audio',
    });
  });

  it('allows token-only paint without collectionId', () => {
    expect(
      parseDropPaintSnapshot(
        JSON.stringify({
          v: 1,
          text: '',
          x: {
            onsocial: {
              drop: {
                tokenId: 's:post-1',
                title: 'Night',
                sourcePostPath: 'alice.near/post/p1',
              },
            },
          },
        })
      )
    ).toEqual({
      tokenId: 's:post-1',
      title: 'Night',
      sourcePostPath: 'alice.near/post/p1',
    });
  });
});

describe('parsePostText', () => {
  it('reads text from schema v1 post bodies', () => {
    expect(parsePostText(JSON.stringify({ v: 1, text: 'hello world' }))).toBe(
      'hello world'
    );
  });

  it('falls back to raw value when not JSON', () => {
    expect(parsePostText('plain post')).toBe('plain post');
  });
});

describe('post text preview', () => {
  it('exposes feed / quote / compose caps', () => {
    expect(POST_TEXT_MAX_LENGTH).toBe(4000);
    expect(POST_FEED_PREVIEW_CHARS).toBe(280);
    expect(POST_FEED_PREVIEW_CHARS_WITH_MEDIA).toBe(140);
    expect(POST_QUOTE_PREVIEW_CHARS).toBe(120);
    expect(POST_PEEK_EXCERPT_CHARS).toBe(120);
    expect(postFeedPreviewLimit(false)).toBe(280);
    expect(postFeedPreviewLimit(true)).toBe(140);
  });

  it('truncates with ellipsis and detects expand need', () => {
    expect(truncatePostPreview('short', 280)).toBe('short');
    expect(truncatePostPreview('a'.repeat(200), 120).endsWith('…')).toBe(true);
    expect(truncatePostPreview('a'.repeat(200), 120).length).toBe(121);
    expect(postPreviewNeedsExpand('a'.repeat(140), 140)).toBe(false);
    expect(postPreviewNeedsExpand('a'.repeat(141), 140)).toBe(true);
  });

  it('knows a feed body needs Show more before it is measured', () => {
    expect(postFeedBodyOverflows('short', false)).toBe(false);
    expect(postFeedBodyOverflows('a'.repeat(280), false)).toBe(false);
    expect(postFeedBodyOverflows('a'.repeat(281), false)).toBe(true);
    expect(postFeedBodyOverflows('a'.repeat(140), true)).toBe(false);
    expect(postFeedBodyOverflows('a'.repeat(141), true)).toBe(true);
    expect(postFeedBodyOverflows('1\n2\n3\n4\n5\n6', false)).toBe(false);
    expect(postFeedBodyOverflows('1\n2\n3\n4\n5\n6\n7', false)).toBe(true);
    expect(postFeedBodyOverflows('1\n2\n3', true)).toBe(false);
    expect(postFeedBodyOverflows('1\n2\n3\n4', true)).toBe(true);
  });
});

describe('amplifyWorkTitle', () => {
  it('prefers article, poll, then drop title over caption', () => {
    expect(
      amplifyWorkTitle(
        JSON.stringify({
          v: 1,
          text: 'The river at night.',
          x: { onsocial: { article: { title: 'Night drive' } } },
        })
      )
    ).toBe('Night drive');
    expect(
      amplifyWorkTitle(
        JSON.stringify({
          v: 1,
          text: 'vote',
          embeds: [
            {
              kind: 'poll',
              question: 'What is your favourite colour?',
              options: ['Red', 'Blue'],
            },
          ],
        })
      )
    ).toBe('What is your favourite colour?');
    expect(
      amplifyWorkTitle(
        JSON.stringify({
          v: 1,
          text: 'check this',
          x: {
            onsocial: {
              drop: { collectionId: 'drop-1', title: 'Night Drop' },
            },
          },
        })
      )
    ).toBe('Night Drop');
  });

  it('uses the first caption line, then a hydrated fallback', () => {
    expect(
      amplifyWorkTitle(JSON.stringify({ v: 1, text: 'Hello guild\nmore' }))
    ).toBe('Hello guild');
    expect(
      amplifyWorkTitle(JSON.stringify({ v: 1, text: '' }), 'Merwuszek')
    ).toBe('Merwuszek');
  });

  it('stays empty for untitled media — no Photo / Drop fallback', () => {
    expect(amplifyWorkTitle(JSON.stringify({ v: 1, text: '' }))).toBe('');
    expect(
      amplifyWorkTitle(
        JSON.stringify({
          v: 1,
          text: '',
          embeds: [
            {
              kind: 'collection',
              chain: 'near',
              contract: 'scarces.onsocial.testnet',
              collectionId: 'drop-1',
            },
          ],
        })
      )
    ).toBe('');
  });
});

describe('formatPostPeekExcerpt', () => {
  it('prefers article title, then post text, poll, then drop title', () => {
    expect(
      formatPostPeekExcerpt(JSON.stringify({ v: 1, text: 'Hello guild' }))
    ).toBe('Hello guild');
    expect(
      formatPostPeekExcerpt(
        JSON.stringify({
          v: 1,
          text: '',
          embeds: [
            {
              kind: 'poll',
              question: 'What is your favourite colour?',
              options: ['Red', 'Blue'],
            },
          ],
        }),
        { kind: 'poll' }
      )
    ).toBe('What is your favourite colour?');
    expect(
      formatPostPeekExcerpt(
        JSON.stringify({
          v: 1,
          text: '',
          x: {
            onsocial: {
              drop: { collectionId: 'drop-1', title: 'Night Drop' },
            },
          },
        })
      )
    ).toBe('Night Drop');
    expect(
      formatPostPeekExcerpt(
        JSON.stringify({
          v: 1,
          text: 'The river at night.',
          x: { onsocial: { article: { title: 'Night drive' } } },
        })
      )
    ).toBe('Night drive');
  });

  it('falls back to kind labels and post id', () => {
    expect(formatPostPeekExcerpt('', { kind: 'poll' })).toBe('Poll');
    expect(formatPostPeekExcerpt('', { kind: 'image' })).toBe('Photo');
    expect(formatPostPeekExcerpt('', { postId: 'p1' })).toBe('Post p1');
  });

  it('redacts labeled bodies under Safe mode', () => {
    const labeled = JSON.stringify({
      v: 1,
      text: 'secret ending',
      contentWarning: 'Spoilers',
      nsfw: true,
    });
    expect(formatPostPeekExcerpt(labeled)).toBe('secret ending');
    expect(formatPostPeekExcerpt(labeled, { safeMode: true })).toBe('Spoilers');
    expect(
      formatPostPeekExcerpt(
        JSON.stringify({ v: 1, text: 'nsfw body', nsfw: true }),
        { safeMode: true }
      )
    ).toBe('Sensitive content');
  });
});

describe('post timestamps', () => {
  it('formats valid second, millisecond, microsecond, and nanosecond timestamps', () => {
    const expected = new Date(1_783_220_970_000).toISOString();

    expect(postTimestampIso(1_783_220_970)).toBe(expected);
    expect(postTimestampIso(1_783_220_970_000)).toBe(expected);
    expect(postTimestampIso(1_783_220_970_000_000)).toBe(expected);
    expect(postTimestampIso(1_783_220_970_000_000_000)).toBe(expected);
  });

  it('formats numeric timestamp strings from GraphQL bigint values', () => {
    expect(postTimestampIso('1783220970000000000')).toBe(
      new Date(1_783_220_970_000).toISOString()
    );
    // Nanosecond string past Number.MAX_SAFE_INTEGER — keep exact ms via BigInt.
    expect(postTimestampIso('1783220970123456789')).toBe(
      new Date(1_783_220_970_123).toISOString()
    );
  });

  it('does not produce invalid ISO strings for missing timestamps', () => {
    expect(postTimestampIso(0)).toBeUndefined();
    expect(postTimestampIso(Number.NaN)).toBeUndefined();
    expect(formatPostTimestamp(0)).toBe('Unknown time');
  });

  it('formats absolute timestamps in fixed en-US order', () => {
    // Avoid locale hydration drift (server en-US vs client en-GB → "18 Jul").
    expect(formatPostTimestamp(Date.parse('2026-07-18T07:13:29.370Z'))).toMatch(
      /^Jul 18, 2026,/
    );
  });

  it('pairs a short stamp with the absolute hover time', () => {
    const ms = Date.parse('2026-03-12T15:04:00.000Z');
    expect(socialTimeProps(ms)).toEqual({
      dateTime: '2026-03-12T15:04:00.000Z',
      title: formatPostTimestamp(ms),
    });
    expect(socialTimeProps(0)).toEqual({});
  });
});

describe('formatRelativePostTimestamp', () => {
  const now = new Date('2026-07-07T12:00:00Z');

  it('formats sub-minute ages as now', () => {
    expect(formatRelativePostTimestamp(now.getTime() - 30_000, now)).toBe(
      'now'
    );
  });

  it('formats minute, hour, and day ages compactly', () => {
    expect(formatRelativePostTimestamp(now.getTime() - 5 * 60_000, now)).toBe(
      '5m'
    );
    expect(
      formatRelativePostTimestamp(now.getTime() - 2 * 3_600_000, now)
    ).toBe('2h');
    expect(
      formatRelativePostTimestamp(now.getTime() - 3 * 86_400_000, now)
    ).toBe('3d');
  });

  it('falls back to a short date after a week', () => {
    const formatted = formatRelativePostTimestamp(
      now.getTime() - 30 * 86_400_000,
      now
    );
    expect(formatted).not.toMatch(/^\d+[mhd]$/);
    expect(formatted).not.toContain('2026');
    // en-US: "Jun 7" — not locale-dependent "7 Jun".
    expect(formatted).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
  });

  it('includes the year for older years', () => {
    const formatted = formatRelativePostTimestamp(
      new Date('2025-03-10T12:00:00Z').getTime(),
      now
    );
    expect(formatted).toBe("Mar 10 '25");
  });

  it('handles nanosecond timestamps and invalid input', () => {
    expect(
      formatRelativePostTimestamp(
        (now.getTime() - 2 * 3_600_000) * 1_000_000,
        now
      )
    ).toBe('2h');
    expect(formatRelativePostTimestamp(0, now)).toBe('Unknown time');
  });
});

describe('formatSocialPeekStamp', () => {
  const now = new Date('2026-07-07T12:00:00Z');

  it('returns short label, relative title, and ISO dateTime', () => {
    const stamp = formatSocialPeekStamp(now.getTime() - 5 * 60_000, now);
    expect(stamp).toEqual({
      label: '5m',
      title: '5m ago',
      dateTime: new Date(now.getTime() - 5 * 60_000).toISOString(),
    });
  });

  it('returns null for missing instants', () => {
    expect(formatSocialPeekStamp(0, now)).toBeNull();
    expect(formatSocialPeekStamp(null, now)).toBeNull();
  });
});

describe('formatWritingShelfTimestamp', () => {
  const now = new Date('2026-07-07T12:00:00Z');

  it('uses a full calendar date with year', () => {
    expect(
      formatWritingShelfTimestamp(now.getTime() - 10 * 3_600_000, now)
    ).toMatch(/^[A-Z][a-z]{2} \d{1,2}, 2026$/);
    expect(
      formatWritingShelfTimestamp(
        new Date('2025-03-10T12:00:00Z').getTime(),
        now
      )
    ).toContain('2025');
    expect(formatWritingShelfTimestamp(0, now)).toBe('Unknown time');
  });
});

describe('post text size', () => {
  it('counts the bytes the stored JSON takes', () => {
    for (const text of ['plain', 'a"b\\c\n', 'café', '你好', '😀', '\u0001']) {
      const stored = new TextEncoder().encode(JSON.stringify(text)).length - 2;
      expect(postTextStoredBytes(text)).toBe(stored);
    }
  });

  it('uses whichever cap is tighter', () => {
    expect(postTextRemaining('hello')).toBe(POST_TEXT_MAX_LENGTH - 5);
    expect(postTextFits('a'.repeat(POST_TEXT_MAX_LENGTH))).toBe(true);
    expect(postTextFits('你'.repeat(POST_TEXT_MAX_BYTES / 3))).toBe(true);
    expect(postTextFits('你'.repeat(POST_TEXT_MAX_BYTES / 3 + 1))).toBe(false);
  });
});

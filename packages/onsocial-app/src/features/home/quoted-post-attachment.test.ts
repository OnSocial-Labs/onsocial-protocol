import { describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  quotedPostAttachment,
  quotedPostBodyText,
  quotingPostHasOwnMedia,
} from '@/features/home/quoted-post-attachment';

function row(value: unknown): PostRow {
  return {
    accountId: 'alice.near',
    postId: '1',
    blockHeight: 1,
    blockTimestamp: 1,
    value: typeof value === 'string' ? value : JSON.stringify(value),
  } as PostRow;
}

describe('quotedPostAttachment', () => {
  it('keeps a photo ahead of a link', () => {
    expect(
      quotedPostAttachment(
        row({
          text: 'see https://example.com',
          media: ['https://example.test/a.jpg'],
        })
      ).kind
    ).toBe('media');
  });

  it('uses the drop jacket when the post has no still cover', () => {
    expect(
      quotedPostAttachment(
        row({
          text: 'Check this out',
          media: [
            {
              cid: 'https://example.test/a.mp3',
              mime: 'audio/mpeg',
              previewUrl: 'https://example.test/a.mp3',
            },
          ],
          x: {
            onsocial: {
              drop: {
                collectionId: 'drop.near',
                title: 'Album',
                mediumKind: 'audio',
              },
            },
          },
        })
      )
    ).toMatchObject({ kind: 'drop', audio: true });
  });

  it('keeps an article title and cover', () => {
    const attachment = quotedPostAttachment(
      row({
        text: 'Long essay body',
        x: { onsocial: { article: { title: 'A Quiet Miracle' } } },
      })
    );
    expect(attachment).toMatchObject({
      kind: 'article',
      title: 'A Quiet Miracle',
    });
    expect(
      quotedPostBodyText(
        row({
          text: 'Long essay body',
          x: { onsocial: { article: { title: 'A Quiet Miracle' } } },
        })
      )
    ).toBe('A Quiet Miracle');
  });

  it('keeps a poll after jackets and media', () => {
    expect(
      quotedPostAttachment(
        row({
          text: 'Favorite color?',
          embeds: [
            {
              kind: 'poll',
              question: 'Favorite color?',
              options: ['Red', 'Blue'],
            },
          ],
        })
      ).kind
    ).toBe('poll');
  });

  it('hides the primary URL while the quote keeps the link card', () => {
    const post = row({
      text: 'Jump in at 8:01 https://meet.google.com/yke-hftp-yci',
    });
    expect(quotedPostAttachment(post)).toMatchObject({
      kind: 'link',
      dismissed: false,
    });
    expect(quotedPostBodyText(post)).toBe('Jump in at 8:01');
  });

  it('keeps a catalog drop jacket when the post body has no drop snapshot', () => {
    expect(
      quotedPostAttachment(row({ text: "What's up #OnSocial" }), {
        status: 'drop',
        collectionId: 'drop.near',
        mediaUrl: 'https://example.test/cover.jpg',
        events: [],
      })
    ).toMatchObject({
      kind: 'drop',
      mediaUrl: 'https://example.test/cover.jpg',
    });
  });

  it('treats a quoting post with media as compact', () => {
    expect(
      quotingPostHasOwnMedia(
        row({
          text: 'citing',
          media: ['https://example.test/a.jpg'],
        })
      )
    ).toBe(true);
    expect(quotingPostHasOwnMedia(row({ text: 'citing' }))).toBe(false);
  });

  it('keeps the URL when the author dismissed the preview', () => {
    const post = row({
      text: 'Jump in https://example.com',
      x: { onsocial: { linkPreview: false } },
    });
    expect(quotedPostAttachment(post)).toMatchObject({
      kind: 'link',
      dismissed: true,
    });
    expect(quotedPostBodyText(post)).toContain('https://example.com');
  });
});

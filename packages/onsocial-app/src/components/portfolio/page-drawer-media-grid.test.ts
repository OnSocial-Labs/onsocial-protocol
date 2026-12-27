import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  PROFILE_MEDIA_PAGE_SIZE,
  PROFILE_MEDIA_WINDOW_MIN_ROWS,
  PageDrawerMediaGrid,
  profileMediaAdvance,
  profileMediaCovers,
  profileMediaRowKey,
  profileMediaRows,
} from '@/components/portfolio/page-drawer-media-grid';

function row(postId: string, value: string): PostRow {
  return {
    accountId: 'alice.testnet',
    postId,
    value,
    blockHeight: 1,
    blockTimestamp: 1,
  };
}

describe('profileMediaAdvance', () => {
  it('steps forward while a page is full and new', () => {
    expect(
      profileMediaAdvance({
        offset: 0,
        pageSize: PROFILE_MEDIA_PAGE_SIZE,
        itemCount: PROFILE_MEDIA_PAGE_SIZE,
        addedCount: 40,
      })
    ).toEqual({ offset: PROFILE_MEDIA_PAGE_SIZE, hasMore: true });
  });

  it('stops on a short page and on a repeated window', () => {
    expect(
      profileMediaAdvance({
        offset: 72,
        pageSize: 72,
        itemCount: 12,
        addedCount: 12,
      })
    ).toEqual({ offset: 72, hasMore: false });
    expect(
      profileMediaAdvance({
        offset: 144,
        pageSize: 72,
        itemCount: 72,
        addedCount: 0,
      })
    ).toEqual({ offset: 144, hasMore: false });
  });
});

describe('profileMediaCovers', () => {
  it('keeps one cover per post and opens the post', () => {
    const covers = profileMediaCovers([
      row(
        'photo',
        JSON.stringify({
          text: 'Evening light on the river',
          media: [
            { cid: 'https://cdn.example/a.jpg', mime: 'image/jpeg' },
            { cid: 'https://cdn.example/b.jpg', mime: 'image/jpeg' },
          ],
        })
      ),
      row('plain', JSON.stringify({ text: 'No picture' })),
      row(
        'clip',
        JSON.stringify({
          media: [{ cid: 'https://cdn.example/c.mp4', mime: 'video/mp4' }],
        })
      ),
    ]);

    expect(covers).toEqual([
      {
        key: 'alice.testnet:photo',
        href: '/@alice.testnet/posts/photo',
        title: 'Evening light on the river',
        kind: 'Photo',
        coverUrl: 'https://cdn.example/a.jpg',
        count: 2,
      },
      {
        key: 'alice.testnet:clip',
        href: '/@alice.testnet/posts/clip',
        title: 'Video',
        kind: 'Video',
        coverUrl: 'https://cdn.example/c.mp4',
        count: 1,
      },
    ]);
  });

  it('opens a titled article on the piece', () => {
    const covers = profileMediaCovers([
      row(
        'essay',
        JSON.stringify({
          text: 'A longer piece',
          media: [{ cid: 'https://cdn.example/cover.jpg', mime: 'image/jpeg' }],
          x: { onsocial: { article: { title: 'Field notes' } } },
        })
      ),
    ]);

    expect(covers[0]?.href).toBe('/@alice.testnet/writing/essay');
    expect(covers[0]?.title).toBe('Field notes');
  });
});

describe('profileMediaRows', () => {
  it('pairs covers so the window measures two-column rows', () => {
    const covers = profileMediaCovers([
      row(
        'a',
        JSON.stringify({
          media: [{ cid: 'https://cdn.example/a.jpg', mime: 'image/jpeg' }],
        })
      ),
      row(
        'b',
        JSON.stringify({
          media: [{ cid: 'https://cdn.example/b.jpg', mime: 'image/jpeg' }],
        })
      ),
      row(
        'c',
        JSON.stringify({
          media: [{ cid: 'https://cdn.example/c.jpg', mime: 'image/jpeg' }],
        })
      ),
    ]);
    const rows = profileMediaRows(covers);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.map((cover) => cover.key)).toEqual([
      'alice.testnet:a',
      'alice.testnet:b',
    ]);
    expect(rows[1]?.map((cover) => cover.key)).toEqual(['alice.testnet:c']);
    expect(profileMediaRowKey(rows[0]!)).toBe(
      'media:alice.testnet:a\0alice.testnet:b'
    );
    expect(PROFILE_MEDIA_WINDOW_MIN_ROWS).toBe(6);
  });
});

describe('PageDrawerMediaGrid', () => {
  it('keeps the caption and the video pill, and drops the kind word', () => {
    const html = renderToStaticMarkup(
      createElement(PageDrawerMediaGrid, {
        posts: [
          row(
            'photo',
            JSON.stringify({
              text: 'Evening light on the river',
              media: [
                { cid: 'https://cdn.example/a.jpg', mime: 'image/jpeg' },
                { cid: 'https://cdn.example/b.jpg', mime: 'image/jpeg' },
              ],
            })
          ),
          row(
            'clip',
            JSON.stringify({
              media: [{ cid: 'https://cdn.example/c.mp4', mime: 'video/mp4' }],
            })
          ),
        ],
      })
    );

    expect(html).toContain('Evening light on the river');
    expect(html).toContain('×2');
    expect(html).toContain('page-drawer-media-badge');
    expect(html).toContain('M3.196 7.873h17.608');
    expect(html).not.toContain('page-drawer-media-badge">Video');
    expect(html).not.toContain('M16.24 3.5h-8.5');
    expect(html).toContain('href="/@alice.testnet/posts/photo"');
    expect(html).toContain('href="/@alice.testnet/posts/clip"');
    expect(html).toContain(
      'aria-label="Evening light on the river, Photo, 2 items"'
    );
    expect(html).toContain('aria-label="Video"');
    expect(html).not.toContain('page-drawer-media-kind');
    expect(html).not.toContain('>Photo<');
    expect(html).not.toContain('page-drawer-media-title">Video');
    expect(html).not.toContain('page-drawer-media-title">Photo');
  });

  it('shows no title line on a captionless photo', () => {
    const html = renderToStaticMarkup(
      createElement(PageDrawerMediaGrid, {
        posts: [
          row(
            'still',
            JSON.stringify({
              media: [{ cid: 'https://cdn.example/d.jpg', mime: 'image/jpeg' }],
            })
          ),
        ],
      })
    );

    expect(html).toContain('href="/@alice.testnet/posts/still"');
    expect(html).toContain('aria-label="Photo"');
    expect(html).not.toContain('page-drawer-media-body');
    expect(html).not.toContain('page-drawer-media-badge');
    expect(html).not.toContain('>Photo<');
  });
});

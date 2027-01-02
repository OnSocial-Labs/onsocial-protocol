import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DeletedPostPlaceholder } from '@/features/home/deleted-post-placeholder';
import { QuotedPostInsetDeleted } from '@/features/home/post-card-quote';
import {
  THIS_ARTICLE_WAS_DELETED,
  THIS_POST_WAS_DELETED,
} from '@/features/home/personal-post-delete';

describe('deleted post placeholders', () => {
  it('paints the quiet thread placeholder', () => {
    const html = renderToStaticMarkup(createElement(DeletedPostPlaceholder));
    expect(html).toContain(THIS_POST_WAS_DELETED);
    expect(html).toContain('post-thread-deleted');
  });

  it('paints an article label when the reader asks for one', () => {
    const html = renderToStaticMarkup(
      createElement(DeletedPostPlaceholder, {
        label: THIS_ARTICLE_WAS_DELETED,
      })
    );
    expect(html).toContain(THIS_ARTICLE_WAS_DELETED);
    expect(html).not.toContain(THIS_POST_WAS_DELETED);
    expect(html).toContain('post-thread-deleted');
  });

  it('paints the quiet quoted-post inset', () => {
    const html = renderToStaticMarkup(createElement(QuotedPostInsetDeleted));
    expect(html).toContain(THIS_POST_WAS_DELETED);
    expect(html).toContain('post-card-quote-inset--deleted');
  });
});

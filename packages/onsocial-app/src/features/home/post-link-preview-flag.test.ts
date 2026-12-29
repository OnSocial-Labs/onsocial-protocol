import { describe, expect, it } from 'vitest';
import {
  hideLinkPreviewAfterTextChange,
  postHidesLinkPreview,
  postOnsocialX,
} from './post-link-preview-flag';

describe('post link preview flag', () => {
  it('reads a hidden preview from x.onsocial', () => {
    expect(
      postHidesLinkPreview(
        JSON.stringify({
          text: 'see https://example.com',
          x: { onsocial: { linkPreview: false } },
        })
      )
    ).toBe(true);
    expect(
      postHidesLinkPreview(JSON.stringify({ text: 'see https://example.com' }))
    ).toBe(false);
  });

  it('keeps a dismiss until the primary URL changes', () => {
    expect(
      hideLinkPreviewAfterTextChange(
        'see https://example.com/a',
        'see https://example.com/a now',
        true
      )
    ).toBe(true);
    expect(
      hideLinkPreviewAfterTextChange(
        'see https://example.com/a',
        'see https://example.com/b',
        true
      )
    ).toBe(false);
  });

  it('merges a dismiss with an article extra', () => {
    expect(
      postOnsocialX({
        article: { title: 'Night' },
        hideLinkPreview: true,
      })
    ).toEqual({
      onsocial: {
        article: {
          title: 'Night',
          cover: {
            mood: 'thought-night',
            format: 'thought',
            markShape: 'rule',
            markColor: 'auto',
          },
        },
        linkPreview: false,
      },
    });
  });

  it('writes only the dismiss when there is no article or drop', () => {
    expect(postOnsocialX({ hideLinkPreview: true })).toEqual({
      onsocial: { linkPreview: false },
    });
    expect(postOnsocialX({})).toBeUndefined();
  });
});

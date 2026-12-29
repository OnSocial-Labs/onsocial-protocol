import { describe, expect, it } from 'vitest';
import {
  postTextWithoutPrimaryLink,
  primaryPostLink,
} from './post-primary-link';

describe('primaryPostLink', () => {
  it('returns the first URL in post order', () => {
    expect(
      primaryPostLink(
        'Join at https://meet.google.com/yke-hftp-yci and later https://example.com'
      )
    ).toEqual({
      href: 'https://meet.google.com/yke-hftp-yci',
      value: 'https://meet.google.com/yke-hftp-yci',
    });
  });

  it('normalizes a bare host the same way the body autolink does', () => {
    expect(primaryPostLink('see onsocial.id/about')).toEqual({
      href: 'https://onsocial.id/about',
      value: 'onsocial.id/about',
    });
  });

  it('returns null when the body has no link', () => {
    expect(primaryPostLink('Twice a week the room opens.')).toBeNull();
  });
});

describe('postTextWithoutPrimaryLink', () => {
  it('drops the trailing URL and the colon that introduced it', () => {
    expect(
      postTextWithoutPrimaryLink(
        'jump straight in at 8:01: https://meet.google.com/yke-hftp-yci'
      )
    ).toBe('jump straight in at 8:01');
  });

  it('keeps a later URL in the body', () => {
    expect(
      postTextWithoutPrimaryLink(
        'Join at https://meet.google.com/yke-hftp-yci and later https://example.com'
      )
    ).toBe('Join at and later https://example.com');
  });

  it('returns empty when the post is only the URL', () => {
    expect(postTextWithoutPrimaryLink('https://example.com/page')).toBe('');
  });

  it('leaves text with no link unchanged', () => {
    expect(postTextWithoutPrimaryLink('Twice a week the room opens.')).toBe(
      'Twice a week the room opens.'
    );
  });
});

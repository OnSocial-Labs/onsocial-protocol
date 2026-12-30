import { splitPostRichText } from '@/features/home/post-rich-segments';

export type PostPrimaryLink = {
  href: string;
  value: string;
};

/** First autolink in post text — the feed attachment, not extra prose. */
export function primaryPostLink(text: string): PostPrimaryLink | null {
  for (const segment of splitPostRichText(text)) {
    if (segment.type === 'url') {
      return { href: segment.href, value: segment.value };
    }
  }
  return null;
}

const TRAILING_LINK_INTRO_RE = /(?:\s*[:\-–—])+\s*$/u;

/**
 * Feed body while the preview card is the destination. The card owns the
 * first URL; later URLs stay in the text.
 */
export function postTextWithoutPrimaryLink(text: string): string {
  const segments = splitPostRichText(text);
  let removed = false;
  let out = '';
  for (const segment of segments) {
    if (!removed && segment.type === 'url') {
      removed = true;
      continue;
    }
    out += segment.value;
  }
  if (!removed) return text;
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(TRAILING_LINK_INTRO_RE, '')
    .trim();
}

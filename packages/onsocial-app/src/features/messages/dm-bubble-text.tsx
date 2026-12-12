'use client';

import { PostRichText } from '@/features/home/post-rich-text';

/**
 * DM bubble copy. `#` `@` `$` and URLs use the post chips, then
 * `.messages-bubble-text` paints them in `--protocol-green-ink` with an
 * underline so the link is not color alone.
 */
export function DmBubbleText({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p className="messages-bubble-text">
      <PostRichText text={text} emptyFallback="" />
    </p>
  );
}

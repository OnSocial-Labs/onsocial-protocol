'use client';

import Link from 'next/link';
import type { MouseEvent } from 'react';
import type { PostRow } from '@onsocial/sdk';
import {
  isUnmodifiedPrimaryClick,
  usePostThreadLayer,
} from '@/features/home/post-thread-layer';
import type { PostEngagement } from '@/hooks/use-post-engagement';
import type { ThreadSheetContext } from '@/lib/guild-thread-card-context';
import { isAppPostSheetHref } from '@/lib/post-routes';
import { threadFoldLabel } from '@/lib/thread-display';

/**
 * Thread fold. Opens `root` the same way a card does, seeded with what is
 * already on screen. The permalink stays for modified clicks and direct loads.
 */
export function ThreadFoldLink({
  href,
  root,
  count,
  noun = 'reply',
  context = null,
  engagement,
  seedReplies,
}: {
  href: string;
  root: PostRow;
  count: number;
  noun?: 'reply' | 'post';
  context?: ThreadSheetContext | null;
  engagement?: PostEngagement | null;
  seedReplies?: PostRow[] | null;
}) {
  const { openPostThread } = usePostThreadLayer();
  const open = () => {
    if (!isAppPostSheetHref(href)) return false;
    return openPostThread({
      href,
      root,
      context,
      rootEngagement: engagement,
      seedReplies: seedReplies?.length ? seedReplies : null,
    });
  };
  return (
    <Link
      href={href}
      className="post-thread-more"
      scroll={false}
      prefetch={false}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        if (!isUnmodifiedPrimaryClick(event)) return;
        if (!open()) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onNavigate={(event) => {
        if (!open()) return;
        event.preventDefault();
      }}
    >
      <span className="post-thread-more-coil" aria-hidden />
      {threadFoldLabel(count, noun)}
    </Link>
  );
}

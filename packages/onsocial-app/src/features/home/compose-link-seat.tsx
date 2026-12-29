'use client';

import { OsMediaDismiss } from '@onsocial/ui';
import { PostLinkSeat } from '@/features/home/post-link-seat';
import { primaryPostLink } from '@/features/home/post-primary-link';

/** Compose seat — same card as the feed, with the media X to drop the preview. */
export function ComposeLinkSeat({
  text,
  hideLinkPreview = false,
  compact = false,
  disabled = false,
  onHide,
}: {
  text: string;
  hideLinkPreview?: boolean;
  compact?: boolean;
  disabled?: boolean;
  onHide: () => void;
}) {
  const link = primaryPostLink(text);
  if (!link) return null;
  /** Dismiss leaves the URL in the draft. Photo / drop / article keep the host. */
  if (hideLinkPreview && !compact) return null;
  const showPreview = !compact;
  return (
    <div className={`post-compose-link${showPreview ? '' : ' is-compact'}`}>
      <div className="post-compose-link-frame">
        <PostLinkSeat
          href={link.href}
          compact={!showPreview}
          interactive={false}
        />
        {showPreview ? (
          <OsMediaDismiss
            label="Remove link preview"
            disabled={disabled}
            onClick={onHide}
          />
        ) : null}
      </div>
    </div>
  );
}

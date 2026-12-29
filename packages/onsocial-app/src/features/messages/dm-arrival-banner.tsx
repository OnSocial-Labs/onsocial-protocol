'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MultiplyIcon } from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { DM_ARRIVAL_DISMISS_MS } from '@/features/messages/dm-arrival';
import './dm-arrival.css';

export interface DmArrivalNotice {
  messageId: string;
  conversationId: string;
  peerAccountId: string;
  name: string;
  preview: string;
  avatarUrl: string | null;
  /** Public photo lookup has not finished. */
  facePending?: boolean;
}

export function DmArrivalBanner({
  notice,
  onOpen,
  onDismiss,
}: {
  notice: DmArrivalNotice | null;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const onDismissRef = useRef(onDismiss);
  const startY = useRef<number | null>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    if (!notice || paused) return;
    const timer = window.setTimeout(() => {
      onDismissRef.current();
    }, DM_ARRIVAL_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [notice, paused]);

  if (typeof document === 'undefined' || !notice) return null;

  const label = `${notice.name}: ${notice.preview}`;

  return createPortal(
    <div className="dm-arrival-anchor">
      <div
        className="dm-arrival"
        role="status"
        aria-live="polite"
        onPointerEnter={() => setPaused(true)}
        onPointerLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={() => setPaused(false)}
        onPointerDown={(event) => {
          startY.current = event.clientY;
        }}
        onPointerUp={(event) => {
          const start = startY.current;
          startY.current = null;
          if (start != null && start - event.clientY > 36) onDismiss();
        }}
      >
        <button
          type="button"
          className="dm-arrival-open"
          onClick={onOpen}
          aria-label={label}
        >
          <AccountAvatar
            accountId={notice.peerAccountId}
            size="lg"
            src={notice.avatarUrl}
            fallbackInitial={notice.name.slice(0, 1)}
            shellLoading={notice.facePending === true}
          />
          <span className="dm-arrival-copy">
            <span className="dm-arrival-name">{notice.name}</span>
            <span className="dm-arrival-preview">{notice.preview}</span>
          </span>
        </button>
        <button
          type="button"
          className="dm-arrival-dismiss"
          onClick={onDismiss}
          aria-label="Dismiss"
        >
          <MultiplyIcon className="dm-arrival-dismiss-icon" aria-hidden />
        </button>
      </div>
    </div>,
    document.body
  );
}

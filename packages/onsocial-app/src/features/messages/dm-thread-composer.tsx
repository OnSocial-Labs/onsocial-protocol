'use client';

import { useCallback, useMemo, useState } from 'react';
import { DM_V1_MAX_PLAINTEXT_BYTES } from '@onsocial/sdk';
import { OsWriteDockReplyChip } from '@/components/os/os-write-dock';
import { useRegisterWriteDock } from '@/contexts/compose-launcher-context';
import {
  dmMediaAccept,
  dmMediaSizeError,
} from '@/features/messages/dm-plaintext';
import { writeDockDraftKey } from '@/lib/os-write-dock';

export type DmComposerReply = {
  messageId: string;
  preview: string;
};

/**
 * Registers the shared write dock for an open thread on `/messages`.
 * Profile “Message” still uses {@link DmComposeSheet}.
 */
export function DmThreadComposer({
  peerAccountId,
  disabled = false,
  disabledReason = null,
  replyTo = null,
  onCancelReply,
  onSend,
}: {
  peerAccountId: string;
  disabled?: boolean;
  disabledReason?: string | null;
  replyTo?: DmComposerReply | null;
  onCancelReply?: () => void;
  onSend: (input: {
    text: string;
    file: File | null;
    replyToMessageId?: string;
  }) => Promise<void> | void;
}) {
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = useCallback(
    async (payload: { text: string; files: File[] }) => {
      setError(null);
      if (disabled) return false;
      const text = payload.text.trim();
      const file = payload.files[0] ?? null;
      if (!text && !file) return false;
      if (payload.files.length > 1) {
        setError('Attach a photo or video.');
        return false;
      }
      const bytes = new TextEncoder().encode(text).length;
      if (bytes > DM_V1_MAX_PLAINTEXT_BYTES) {
        setError('Messages need to be 64 KB or smaller.');
        return false;
      }
      if (file) {
        const tooLarge = dmMediaSizeError(file.size);
        if (tooLarge) {
          setError(tooLarge);
          return false;
        }
      }
      try {
        await onSend({
          text,
          file,
          ...(replyTo?.messageId
            ? { replyToMessageId: replyTo.messageId }
            : {}),
        });
        onCancelReply?.();
        return true;
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "That message didn't send."
        );
        return false;
      }
    },
    [disabled, onCancelReply, onSend, replyTo?.messageId]
  );

  const peerUnavailable = disabled && Boolean(disabledReason);
  const composeLabel = peerUnavailable
    ? (disabledReason ?? 'Message')
    : replyTo
      ? 'Reply'
      : 'Message';

  const above = useMemo(() => {
    if (!replyTo || !onCancelReply) return null;
    return (
      <OsWriteDockReplyChip label={replyTo.preview} onCancel={onCancelReply} />
    );
  }, [onCancelReply, replyTo]);

  useRegisterWriteDock({
    placeholder: composeLabel,
    ariaLabel: composeLabel,
    disabled,
    error,
    above,
    accept: dmMediaAccept(),
    revision: `${replyTo?.messageId ?? ''}:${peerUnavailable ? '1' : '0'}:${error ?? ''}`,
    draftKey: writeDockDraftKey('dm', peerAccountId),
    onClearReply: replyTo && onCancelReply ? onCancelReply : undefined,
    onSubmit: handleSubmit,
  });

  return null;
}

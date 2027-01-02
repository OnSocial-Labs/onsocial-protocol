'use client';

import { useCallback, useMemo, useState } from 'react';
import { OsWriteDockReplyChip } from '@/components/os/os-write-dock';
import { useRegisterWriteDock } from '@/contexts/compose-launcher-context';
import {
  dmComposePayloadError,
  dmMediaAccept,
} from '@/features/messages/dm-plaintext';
import { DM_TEXT_MAX_LENGTH, writeDockDraftKey } from '@/lib/os-write-dock';

export type DmComposerReply = {
  messageId: string;
  preview: string;
};

/**
 * Registers the shared write dock for an open thread on `/messages`.
 */
export function DmThreadComposer({
  peerAccountId,
  disabled = false,
  disabledReason = null,
  accessPending = false,
  replyTo = null,
  onCancelReply,
  onSend,
}: {
  peerAccountId: string;
  disabled?: boolean;
  disabledReason?: string | null;
  /** Pulsing dots while a write gate resolves. Thread keeps the field. */
  accessPending?: boolean;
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
      if (disabled || accessPending) return false;
      if (payload.text.length > DM_TEXT_MAX_LENGTH) return false;
      const problem = dmComposePayloadError(payload.text, payload.files);
      if (problem === '') return false;
      if (problem) {
        setError(problem);
        return false;
      }
      const text = payload.text.trim();
      const file = payload.files[0] ?? null;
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
        const message = cause instanceof Error ? cause.message : '';
        const known =
          message === 'Attach a photo or video.' ||
          message.startsWith('Photos and videos') ||
          message === 'Messages need to be 64 KB or smaller.' ||
          message ===
            'They need to register a device before they can read this.' ||
          message === 'They have too many devices to message at once.';
        setError(known ? message : "That message didn't send.");
        return false;
      }
    },
    [accessPending, disabled, onCancelReply, onSend, replyTo]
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
      <OsWriteDockReplyChip
        preview={replyTo.preview}
        onCancel={onCancelReply}
      />
    );
  }, [onCancelReply, replyTo]);

  useRegisterWriteDock({
    placeholder: composeLabel,
    ariaLabel: composeLabel,
    disabled,
    accessPending,
    error,
    above,
    accept: dmMediaAccept(),
    revision: `${replyTo?.messageId ?? ''}:${peerUnavailable ? '1' : '0'}:${accessPending ? '1' : '0'}:${error ?? ''}`,
    draftKey: writeDockDraftKey('dm', peerAccountId),
    preserveOverLimitDraft: true,
    onClearReply: replyTo && onCancelReply ? onCancelReply : undefined,
    onSubmit: handleSubmit,
  });

  return null;
}

'use client';

import { useCallback, useMemo, useState, type ReactNode } from 'react';
import type { PostRow } from '@onsocial/sdk';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  useRegisterWriteDock,
  type WriteDockRegistration,
  type WriteDockSubmit,
} from '@/contexts/compose-launcher-context';
import { dispatchPersonalReplyConfirmed } from '@/features/scarces/drop-compose-host';
import { submitPersonalPost } from '@/features/home/submit-personal-post';
import { useOnSocialWriter } from '@/hooks/use-onsocial-writer';
import { useComposeFailure } from '@/hooks/use-compose-failure';
import {
  WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
  writeDockDraftKey,
} from '@/lib/os-write-dock';
import { postKey } from '@/lib/post-display';
import { settleReplyConfirmation } from '@/lib/reply-posted';

export function useReplyWriteDock({
  target,
  enabled,
  disabled = false,
  accessPending = false,
  blockedMessage = null,
  placeholder,
  above,
  revision,
  draftKey,
  onExpand,
  onClearReply,
  onSending,
  onConfirmed,
}: {
  target: PostRow | null;
  enabled: boolean;
  disabled?: boolean;
  accessPending?: boolean;
  blockedMessage?: string | null;
  placeholder?: string;
  above?: ReactNode;
  revision?: string;
  draftKey?: string;
  onExpand?: (payload: WriteDockSubmit) => void;
  onClearReply?: () => void;
  /** The reply in flight, then null once it settles. */
  onSending?: (reply: PostRow | null, target: PostRow) => void;
  onConfirmed?: (reply: PostRow, target: PostRow) => void;
}) {
  const { isConnected, connect, accountId } = useAppWallet();
  const { withClient } = useOnSocialWriter();
  const { trackTransaction, setTxResult } = useAppTransactionFeedback();
  const reportFailure = useComposeFailure();
  const [pending, setPending] = useState(false);
  const blocked = Boolean(blockedMessage?.trim());
  const locked = disabled || blocked || accessPending;
  const gateBusy = pending || accessPending || blocked;

  const submit = useCallback(
    async (payload: { text: string; files: File[] }) => {
      if (!target || gateBusy) return false;
      if (!isConnected || !accountId) {
        await connect();
        return false;
      }
      setPending(true);
      try {
        const { client } = await withClient();
        const result = await submitPersonalPost({
          client,
          accountId,
          mode: 'reply',
          target,
          payload,
          trackTransaction,
          onSending: onSending
            ? (reply) => onSending(reply, target)
            : undefined,
        });
        if (result.confirmed && result.optimisticPost) {
          dispatchPersonalReplyConfirmed({
            parent: target,
            reply: result.optimisticPost,
          });
          onConfirmed?.(result.optimisticPost, target);
          settleReplyConfirmation(
            result.optimisticPost,
            result.txHashes ?? [],
            setTxResult
          );
          return true;
        }
        return false;
      } catch (cause) {
        reportFailure(cause, 'reply');
        return false;
      } finally {
        onSending?.(null, target);
        setPending(false);
      }
    },
    [
      accountId,
      connect,
      gateBusy,
      isConnected,
      onConfirmed,
      onSending,
      reportFailure,
      setTxResult,
      target,
      trackTransaction,
      withClient,
    ]
  );

  const entry = useMemo<WriteDockRegistration | null>(() => {
    if (!enabled || !target) return null;
    const blockedCopy = blockedMessage?.trim() || null;
    return {
      placeholder:
        blockedCopy ?? placeholder ?? WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
      ariaLabel: blockedCopy
        ? blockedCopy
        : accessPending
          ? 'Checking access'
          : (placeholder ?? 'Reply'),
      disabled: locked,
      pending,
      accessPending,
      above,
      revision,
      draftKey:
        blocked || accessPending
          ? undefined
          : (draftKey ?? writeDockDraftKey('post', postKey(target))),
      onExpand: blocked || accessPending ? undefined : onExpand,
      onClearReply,
      onSubmit: blocked || accessPending ? async () => false : submit,
    };
  }, [
    above,
    accessPending,
    blocked,
    blockedMessage,
    draftKey,
    enabled,
    locked,
    onClearReply,
    onExpand,
    pending,
    placeholder,
    revision,
    submit,
    target,
  ]);

  useRegisterWriteDock(entry);
}

'use client';

import { useCallback, useMemo, useState } from 'react';
import type { PostRow } from '@onsocial/sdk';
import { OsWriteDockReplyChip } from '@/components/os/os-write-dock';
import {
  useFocusWriteDock,
  type WriteDockSubmit,
} from '@/contexts/compose-launcher-context';
import { useReplyWriteDock } from '@/hooks/use-reply-write-dock';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { useViewerSafeMode } from '@/hooks/use-viewer-safe-mode';
import {
  WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
  writeDockDraftKey,
  writeDockReplyPreview,
  writeDockReplySpokenName,
} from '@/lib/os-write-dock';
import { clearWriteDockDraft } from '@/lib/os-write-dock-draft';
import { postKey } from '@/lib/post-display';

export function useFeedReplyWriteDock({
  enabled,
  sheetOpen,
  authorNameFor,
  onExpand,
  onConfirmed,
}: {
  enabled?: boolean;
  sheetOpen: boolean;
  authorNameFor?: (accountId: string) => string | null | undefined;
  onExpand: (target: PostRow, payload: WriteDockSubmit) => void;
  onConfirmed?: (reply: PostRow, target: PostRow) => void;
}) {
  const [target, setTarget] = useState<PostRow | null>(null);
  /** Field-seat PulsingDots while membership / room policy resolves. */
  const [accessPending, setAccessPending] = useState(false);
  /**
   * Cold open hides the reply chip during probe. Retarget keeps the chip so
   * the write shell does not collapse to the idle dock pill.
   */
  const [keepChipWhilePending, setKeepChipWhilePending] = useState(false);
  /** Room policy block — field shows the reason; typing stays off. */
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);
  const focusWriteDock = useFocusWriteDock();
  const { safeMode } = useViewerSafeMode();

  const startReply = useCallback(
    (
      post: PostRow,
      opts?: {
        accessPending?: boolean;
        blockedMessage?: string | null;
        /** Retarget — keep reply chip / tools morph while the field probes. */
        keepChip?: boolean;
      }
    ) => {
      const blocked = opts?.blockedMessage?.trim() || null;
      const pending = Boolean(opts?.accessPending) && !blocked;
      setAccessPending(pending);
      setKeepChipWhilePending(pending ? Boolean(opts?.keepChip) : false);
      setBlockedMessage(blocked);
      setTarget(post);
      queueMicrotask(() => focusWriteDock());
    },
    [focusWriteDock]
  );

  const clearReply = useCallback(() => {
    setAccessPending(false);
    setKeepChipWhilePending(false);
    setBlockedMessage(null);
    setTarget((current) => {
      if (current) {
        clearWriteDockDraft(writeDockDraftKey('post', postKey(current)));
      }
      return null;
    });
  }, []);

  /** Lock the field on the current chip — used when already writing. */
  const setReplyAccessPending = useCallback((pending: boolean) => {
    setAccessPending(pending);
    setKeepChipWhilePending(pending);
  }, []);

  const fetchedProfiles = usePostAuthorProfiles(
    target ? [target.accountId] : []
  );
  const name = !target
    ? null
    : writeDockReplySpokenName(
        target.accountId,
        authorNameFor?.(target.accountId) ??
          fetchedProfiles[target.accountId]?.displayName
      );
  // Cold probe: dots only. Retarget probe: keep chip so morph stays tools.
  const above = useMemo(() => {
    if (!target || !name) return null;
    if (accessPending && !keepChipWhilePending) return null;
    return (
      <OsWriteDockReplyChip
        label={name}
        preview={writeDockReplyPreview(target.value, 96, safeMode) || null}
        onCancel={clearReply}
      />
    );
  }, [
    accessPending,
    clearReply,
    keepChipWhilePending,
    name,
    safeMode,
    target,
  ]);

  const handleExpand = useCallback(
    (payload: WriteDockSubmit) => {
      if (!target || blockedMessage || accessPending) return;
      onExpand(target, payload);
    },
    [accessPending, blockedMessage, onExpand, target]
  );

  const revisionPhase = accessPending
    ? 'probing'
    : blockedMessage
      ? 'blocked'
      : 'open';

  useReplyWriteDock({
    target,
    enabled: (enabled ?? true) && Boolean(target) && !sheetOpen,
    accessPending,
    blockedMessage,
    placeholder: blockedMessage ?? WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
    above,
    revision: target ? `${postKey(target)}:${revisionPhase}` : '',
    draftKey:
      target && !blockedMessage && !accessPending
        ? writeDockDraftKey('post', postKey(target))
        : undefined,
    onExpand:
      target && !blockedMessage && !accessPending ? handleExpand : undefined,
    onClearReply: clearReply,
    onConfirmed: (reply, confirmedTarget) => {
      onConfirmed?.(reply, confirmedTarget);
      setAccessPending(false);
      setKeepChipWhilePending(false);
      setBlockedMessage(null);
      setTarget(null);
    },
  });

  return {
    startReply,
    clearReply,
    setReplyAccessPending,
    replyTarget: target,
  };
}

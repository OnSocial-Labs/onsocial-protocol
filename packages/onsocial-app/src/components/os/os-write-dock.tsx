'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  DirectionUpFillIcon,
  Divider,
  ImageIcon,
  MultiplyIcon,
  OsMediaDismiss,
  PulsingDots,
  ScaleUpIcon,
} from '@onsocial/ui';
import {
  useWriteDockChrome,
  type WriteDockMorph,
  type WriteDockSubmit,
} from '@/contexts/compose-launcher-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { ComposeCraftPendingStatus } from '@/components/os/compose-craft-pending-status';
import { useComposerTighten } from '@/hooks/use-composer-tighten';
import { useWriteDockEmptyReplyScrollDismiss } from '@/hooks/use-write-dock-empty-reply-scroll-dismiss';
import {
  OS_KEYBOARD_LIFT_VAR,
  readKeyboardOverlapPx,
  useVisualViewportSheetMetrics,
} from '@/hooks/use-visual-viewport-sheet';
import {
  WRITE_DOCK_MEDIA_ACCEPT,
  writeDockCanSend,
  writeDockDraftPostKey,
  writeDockFooterOpen,
  writeDockInputHeightPx,
  writeDockInputLineHeightPx,
  writeDockInputMaxLines,
  writeDockShowCompactBarTools,
  writeDockShowExpand,
  writeDockShowMedia,
  writeDockShowSend,
  swallowFollowingPointerClick,
  writeDockShouldClearReplyOnDismiss,
  writeDockShowTextCount,
  writeDockTextRemaining,
  writeDockShouldSendOnEnter,
  DM_TEXT_MAX_LENGTH,
  DM_TEXT_OVER_LIMIT_MESSAGE,
} from '@/lib/os-write-dock';
import {
  POST_MEDIA_MAX_FILES,
  appendPostMediaFiles,
  postMediaLocalPreviewUrl,
  postMediaRevokeLocalPreviewUrl,
} from '@/lib/post-media';
import {
  DM_APP_MEDIA_MAX_FILES,
  appendDmMediaFiles,
  dmMediaAccept,
} from '@/features/messages/dm-plaintext';
import {
  POST_TEXT_MAX_LENGTH,
  POST_TEXT_WARN_REMAINING,
} from '@/lib/post-display';
import {
  clearWriteDockDraft,
  emptyWriteDockDraft,
  readWriteDockDraft,
  subscribeWriteDockDraft,
  writeWriteDockDraft,
} from '@/lib/os-write-dock-draft';
import { queryPostCard } from '@/lib/thread-open';
import { ComposeLinkSeat } from '@/features/home/compose-link-seat';
import { hideLinkPreviewAfterTextChange } from '@/features/home/post-link-preview-flag';
import {
  dockRisePx,
  isScrolledToEnd,
  messagesThreadBody,
  pinMessagesToLatest,
  shiftFeedForDock,
} from '@/lib/write-dock-keyboard-hold';

const WRITE_KEYBOARD_LIFT_VAR = OS_KEYBOARD_LIFT_VAR;

function syncWriteKeyboardChrome(
  dock: HTMLElement | null,
  open: boolean,
  lift: number
) {
  if (!dock) return;
  const host = dock.parentElement;
  const screen = dock.closest<HTMLElement>('.os-app-screen');
  if (open) {
    dock.setAttribute('data-keyboard', 'open');
    const liftPx = `${Math.max(0, Math.round(lift))}px`;
    dock.style.setProperty(WRITE_KEYBOARD_LIFT_VAR, liftPx);
    host?.style.setProperty(WRITE_KEYBOARD_LIFT_VAR, liftPx);
    screen?.style.setProperty(WRITE_KEYBOARD_LIFT_VAR, liftPx);
    return;
  }
  dock.removeAttribute('data-keyboard');
  dock.style.removeProperty(WRITE_KEYBOARD_LIFT_VAR);
  host?.style.removeProperty(WRITE_KEYBOARD_LIFT_VAR);
  screen?.style.removeProperty(WRITE_KEYBOARD_LIFT_VAR);
}

export function OsWriteDockReplyChip({
  label,
  preview = null,
  kicker = 'Replying',
  cancelLabel = 'Cancel reply',
  onCancel,
}: {
  label?: string;
  preview?: string | null;
  kicker?: string;
  cancelLabel?: string;
  onCancel: () => void;
}) {
  const pointerDismissedRef = useRef(false);

  return (
    <div className="os-write-dock-reply">
      <p className="os-write-dock-reply-copy">
        <span className="os-write-dock-reply-kicker">{kicker}</span>
        {label ? (
          <span className="os-write-dock-reply-name">{label}</span>
        ) : null}
        {preview ? (
          <span className="os-write-dock-reply-preview">
            {label ? `— ${preview}` : preview}
          </span>
        ) : null}
      </p>
      <button
        type="button"
        className="os-write-dock-reply-cancel"
        aria-label={cancelLabel}
        onPointerDown={(event) => {
          // One tap on mobile — keep focus on the field until we dismiss so
          // the keyboard does not eat the first tap before click fires.
          // Dismiss removes this control before click, which would open the
          // post or article sitting under the dock. Swallow that click.
          event.preventDefault();
          event.stopPropagation();
          pointerDismissedRef.current = true;
          swallowFollowingPointerClick(window);
          onCancel();
        }}
        onClick={(event) => {
          // Keyboard, switch and screen-reader activation arrive as a click.
          event.preventDefault();
          event.stopPropagation();
          if (pointerDismissedRef.current) {
            pointerDismissedRef.current = false;
            return;
          }
          onCancel();
        }}
      >
        <MultiplyIcon className="glass-sheet-close-icon" aria-hidden />
      </button>
    </div>
  );
}

export interface OsWriteDockProps {
  placeholder: string;
  ariaLabel?: string;
  disabled?: boolean;
  pending?: boolean;
  /** Field-seat PulsingDots while a write gate resolves. */
  accessPending?: boolean;
  error?: string | null;
  above?: ReactNode;
  accept?: string;
  draftKey?: string;
  preserveOverLimitDraft?: boolean;
  onExpand?: (payload: WriteDockSubmit) => void;
  /** Empty dismiss — keyboard down or a tap outside drops the reply chip. */
  onClearReply?: () => void;
  onSubmit: (
    payload: WriteDockSubmit
  ) => boolean | void | Promise<boolean | void>;
}

export function OsWriteDock({
  placeholder,
  ariaLabel = 'Compose',
  disabled = false,
  pending = false,
  accessPending = false,
  error = null,
  above,
  accept = WRITE_DOCK_MEDIA_ACCEPT,
  draftKey,
  preserveOverLimitDraft = false,
  onExpand,
  onClearReply,
  onSubmit,
}: OsWriteDockProps) {
  const fieldId = useId();
  const clipDraft = (value: string) =>
    preserveOverLimitDraft ? value : value.slice(0, POST_TEXT_MAX_LENGTH);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const {
    registerWriteFocus,
    setWritePinned,
    setWriteDockMorph,
    setWriteDockHasDraft,
    setWriteDockTighten,
  } = useWriteDockChrome();
  const { accountId, isConnected, connect } = useAppWallet();
  const [initialDraft] = useState(() =>
    draftKey ? readWriteDockDraft(draftKey) : emptyWriteDockDraft()
  );
  const [text, setText] = useState(() => clipDraft(initialDraft.text));
  const [mediaFiles, setMediaFiles] = useState<File[]>(() => [
    ...initialDraft.files,
  ]);
  const [hideLinkPreview, setHideLinkPreview] = useState(() =>
    Boolean(initialDraft.hideLinkPreview)
  );
  const [mediaError, setMediaError] = useState<string | null>(null);
  const mediaFilesRef = useRef(mediaFiles);
  const hideLinkPreviewRef = useRef(hideLinkPreview);
  const seatKeyRef = useRef(draftKey);
  /* Reply target swaps keep this shell mounted — reload the draft seat. */
  const [seatKey, setSeatKey] = useState(draftKey);
  if (seatKey !== draftKey) {
    setSeatKey(draftKey);
    const next = draftKey
      ? readWriteDockDraft(draftKey)
      : emptyWriteDockDraft();
    setText(clipDraft(next.text));
    setMediaFiles([...next.files]);
    setHideLinkPreview(Boolean(next.hideLinkPreview));
    setMediaError(null);
  }
  useEffect(() => {
    if (!draftKey) return;
    return subscribeWriteDockDraft((key) => {
      if (key !== draftKey) return;
      const next = readWriteDockDraft(key);
      setText(
        preserveOverLimitDraft
          ? next.text
          : next.text.slice(0, POST_TEXT_MAX_LENGTH)
      );
      setMediaFiles([...next.files]);
      setHideLinkPreview(Boolean(next.hideLinkPreview));
      setMediaError(null);
    });
  }, [draftKey, preserveOverLimitDraft]);
  const [fieldFocused, setFieldFocused] = useState(false);
  /** Keep vv tracking until keys finish closing after blur. */
  const [trackKeyboard, setTrackKeyboard] = useState(false);
  const submitLockRef = useRef(false);
  const onClearReplyRef = useRef(onClearReply);
  const pendingRef = useRef(pending);
  const accessPendingRef = useRef(accessPending);
  const dismissErrorRef = useRef(false);
  const replyDismissWouldClear = (focusInsideDock: boolean) =>
    writeDockShouldClearReplyOnDismiss({
      text: textRef.current?.value ?? '',
      fileCount: mediaFilesRef.current.length,
      pending: pendingRef.current,
      hasError: dismissErrorRef.current,
      focusInsideDock,
    });
  const viewport = useVisualViewportSheetMetrics(trackKeyboard);
  const dmOverLimit =
    preserveOverLimitDraft && text.length > DM_TEXT_MAX_LENGTH;
  const hasContent = Boolean(text.trim() || mediaFiles.length || dmOverLimit);
  const hasReplyChrome = Boolean(above);
  const hasErrorChrome = Boolean(error) || dmOverLimit;
  const keyboardOpen = fieldFocused && viewport.isMobile && viewport.lift > 0;
  /** Press → tuck immediately; stay tucked until focus ends and keys are down. */
  const keysChromeOpen =
    fieldFocused || (viewport.isMobile && viewport.lift > 0);
  const footerOpen = writeDockFooterOpen({
    hasContent,
    hasError: hasErrorChrome,
    pending,
    keyboardOpen,
  });
  /* Chip alone stays one line; tools/footer track keyboard or draft. */
  const toolsOpen = footerOpen || hasReplyChrome;
  // `is-expanded` is keyboard / error chrome only (same steadiness as reply).
  const isTall = hasErrorChrome || keyboardOpen;
  const nextMorph: WriteDockMorph = isTall
    ? 'expanded'
    : toolsOpen
      ? 'tools'
      : 'idle';
  /* Idle / chip — media + expand on the same line (feed and post match).
     Keyboard or draft opens the footer row with media left. */
  const showCompactBarTools =
    writeDockShowCompactBarTools(footerOpen) && !accessPending;
  const showCompactExpand = showCompactBarTools && Boolean(onExpand);
  const showMedia = writeDockShowMedia(footerOpen) && !accessPending;
  const showExpand =
    writeDockShowExpand(Boolean(onExpand), footerOpen) && !accessPending;
  const directMessage =
    preserveOverLimitDraft || Boolean(draftKey?.startsWith('dm:'));
  const textRemaining = writeDockTextRemaining(text, directMessage);
  const showTextCount = writeDockShowTextCount(text);

  const persistDraft = (
    nextText: string,
    nextFiles: File[],
    nextHide = hideLinkPreviewRef.current
  ) => {
    if (!draftKey) return;
    writeWriteDockDraft(draftKey, {
      text: nextText,
      files: nextFiles,
      hideLinkPreview: nextHide,
    });
  };

  const tighten = useComposerTighten({
    text,
    disabled: disabled || pending || accessPending,
    viewerAccountId: accountId,
    resetKey: draftKey ?? 'write',
    applyText: (next) => {
      const nextHide = hideLinkPreviewAfterTextChange(
        text,
        next,
        hideLinkPreviewRef.current
      );
      setText(next);
      setHideLinkPreview(nextHide);
      persistDraft(next, mediaFilesRef.current, nextHide);
    },
  });
  const tightenBusy = tighten.busy;
  // Craft pending keeps the field enabled so the mobile keyboard stays up.
  // Edits cancel the in-flight pass via tighten.onTextChange.
  const fieldLocked = disabled || pending || accessPending;
  const [craftFanOpen, setCraftFanOpen] = useState(false);
  /* Fan-open must not drop canSend — unmounting send reflows expand/count. */
  const canSend = writeDockCanSend(
    text,
    mediaFiles.length,
    fieldLocked,
    directMessage
  );
  const showSend =
    (writeDockShowSend(canSend, pending) || dmOverLimit) && !accessPending;
  const showTighten = tighten.show && !accessPending;

  if (
    craftFanOpen &&
    (!showTighten || tightenBusy || tighten.phase === 'applied')
  ) {
    setCraftFanOpen(false);
  }

  const currentPayload = (): WriteDockSubmit => ({
    text,
    files: mediaFiles,
    hideLinkPreview,
  });

  const messageMedia = accept === dmMediaAccept();
  const mediaCap = messageMedia ? DM_APP_MEDIA_MAX_FILES : POST_MEDIA_MAX_FILES;

  const attachMediaFiles = async (fileList: FileList | null) => {
    if (!fileList?.length || disabled || pending) return;
    const result = messageMedia
      ? appendDmMediaFiles(mediaFilesRef.current, fileList)
      : await appendPostMediaFiles(mediaFilesRef.current, fileList);
    setMediaError(result.error);
    const unchanged =
      result.files.length === mediaFilesRef.current.length &&
      result.files.every(
        (file, index) => file === mediaFilesRef.current[index]
      );
    if (unchanged) {
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setMediaFiles(result.files);
    persistDraft(text, result.files);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  if (fieldFocused && !trackKeyboard) setTrackKeyboard(true);
  else if (!fieldFocused && trackKeyboard && viewport.lift <= 0) {
    setTrackKeyboard(false);
  }

  /* Empty reply — tap outside, blur, or feed scroll drops the chip.
     A draft keeps the chip. */
  const clearReplyOnDismiss = Boolean(onClearReply);
  useEffect(() => {
    if (!clearReplyOnDismiss) return;
    const onPointerDown = (event: PointerEvent) => {
      const field = textRef.current;
      const dock = field?.closest('.os-write-dock');
      if (!field || !dock) return;
      const target = event.target;
      if (target instanceof Node && dock.contains(target)) return;
      // Under-avatar Stars + craft fan live outside the dock form — still
      // compose chrome. Exempt the wrap so fan chips do not blur the field.
      if (
        target instanceof Element &&
        target.closest('.portfolio-summon-tighten-wrap')
      ) {
        return;
      }
      if (!replyDismissWouldClear(false)) return;
      field.blur();
      onClearReplyRef.current?.();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [clearReplyOnDismiss]);

  useWriteDockEmptyReplyScrollDismiss(
    clearReplyOnDismiss,
    () => ({
      text: textRef.current?.value ?? '',
      fileCount: mediaFilesRef.current.length,
      pending: pendingRef.current,
      hasError: dismissErrorRef.current,
    }),
    () => onClearReplyRef.current?.(),
    () => {
      textRef.current?.blur();
    }
  );

  useEffect(() => {
    setWritePinned?.(toolsOpen || isTall || fieldFocused);
  }, [fieldFocused, isTall, setWritePinned, toolsOpen]);

  useEffect(() => {
    setWriteDockMorph?.(nextMorph);
  }, [nextMorph, setWriteDockMorph]);

  useEffect(() => {
    setWriteDockHasDraft?.(hasContent);
  }, [hasContent, setWriteDockHasDraft]);

  useEffect(() => {
    if (!setWriteDockTighten) return;
    if (!showTighten) {
      setWriteDockTighten(null);
      return;
    }
    setWriteDockTighten({
      phase: tighten.phase,
      pendingMode: tighten.pendingMode,
      fanOpen: craftFanOpen,
      setFanOpen: setCraftFanOpen,
      onToggle: tighten.onToggle,
      onCraft: tighten.onCraft,
    });
  }, [
    craftFanOpen,
    setWriteDockTighten,
    showTighten,
    tighten.onCraft,
    tighten.onToggle,
    tighten.pendingMode,
    tighten.phase,
  ]);

  useEffect(() => {
    return () => {
      setWriteDockMorph?.('idle');
      setWriteDockHasDraft?.(false);
      setWriteDockTighten?.(null);
    };
  }, [setWriteDockHasDraft, setWriteDockMorph, setWriteDockTighten]);

  useEffect(() => {
    if (!registerWriteFocus) return;
    return registerWriteFocus(() => {
      // Write-gate probe — keep the keyboard down until the field is ready.
      if (accessPendingRef.current) return;
      const field = textRef.current;
      if (!field) return;
      field.focus();
      // A tucked dock can take focus without the field's onFocus, so pin here.
      setFieldFocused(true);
      setTrackKeyboard(true);
    });
  }, [registerWriteFocus]);

  // Probe finished — field remounts; pull focus into Add a reply.
  const wasAccessPendingRef = useRef(accessPending);
  useEffect(() => {
    const wasPending = wasAccessPendingRef.current;
    wasAccessPendingRef.current = accessPending;
    if (!wasPending || accessPending || disabled) return;
    const field = textRef.current;
    if (!field) return;
    field.focus();
  }, [accessPending, disabled]);

  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const rootFontSize = parseFloat(
      getComputedStyle(document.documentElement).fontSize || '16'
    );
    const linePx = writeDockInputLineHeightPx(rootFontSize);
    const maxLines = writeDockInputMaxLines(hasReplyChrome);
    const maxPx = linePx * maxLines;
    // Measure uncapped, then apply height + max so rows actually grow
    // (CSS max-height can stay at 1 line if compose-open lags a frame).
    el.style.height = '0px';
    el.style.maxHeight = 'none';
    const scrollHeight = el.scrollHeight;
    const nextHeight = writeDockInputHeightPx(
      scrollHeight,
      maxLines,
      rootFontSize
    );
    el.style.maxHeight = `${maxPx}px`;
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = nextHeight >= maxPx ? 'auto' : 'hidden';
  }, [hasReplyChrome, isTall, text]);

  /*
   * The launcher and the feed move by the same pixels in one frame.
   * A later smooth scroll is the hop: the posts glide while the pill snaps.
   */
  useLayoutEffect(() => {
    if (!viewport.isMobile) return;
    const dock =
      textRef.current?.closest<HTMLElement>('.portfolio-summon-dock') ?? null;
    if (!dock) return;

    let frame = 0;
    let stopped = false;
    let lastTop = dock.getBoundingClientRect().top;
    let stableFrames = 0;

    const follow = () => {
      if (stopped) return;
      const thread = messagesThreadBody(dock);
      const pinned = thread
        ? isScrolledToEnd(
            thread.scrollTop,
            thread.scrollHeight,
            thread.clientHeight
          )
        : false;
      const lift = readKeyboardOverlapPx();
      const open = keysChromeOpen && lift > 0;
      syncWriteKeyboardChrome(dock, open, open ? lift : 0);
      const rise = dockRisePx(lastTop, dock.getBoundingClientRect().top);
      let moved = rise !== 0;
      if (thread) {
        if (pinned) {
          const before = thread.scrollTop;
          pinMessagesToLatest(thread);
          if (thread.scrollTop !== before) moved = true;
        }
      } else if (rise !== 0) {
        shiftFeedForDock(dock, rise);
      }
      lastTop = dock.getBoundingClientRect().top;
      stableFrames = moved ? 0 : stableFrames + 1;
      if (stableFrames < 12) {
        frame = window.requestAnimationFrame(follow);
      }
    };

    follow();
    return () => {
      stopped = true;
      window.cancelAnimationFrame(frame);
      const before = dock.getBoundingClientRect().top;
      const thread = messagesThreadBody(dock);
      const pinned = thread
        ? isScrolledToEnd(
            thread.scrollTop,
            thread.scrollHeight,
            thread.clientHeight
          )
        : false;
      syncWriteKeyboardChrome(dock, false, 0);
      const rise = dockRisePx(before, dock.getBoundingClientRect().top);
      if (thread) {
        if (pinned) pinMessagesToLatest(thread);
      } else if (rise !== 0) {
        shiftFeedForDock(dock, rise);
      }
    };
  }, [viewport.isMobile, keysChromeOpen, viewport.lift]);

  const removeMediaAt = (index: number) => {
    const current = mediaFilesRef.current;
    const removed = current[index];
    if (removed) postMediaRevokeLocalPreviewUrl(removed);
    const next = current.filter((_, i) => i !== index);
    mediaFilesRef.current = next;
    setMediaFiles(next);
    persistDraft(text, next);
    setMediaError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (dmOverLimit || !canSend || submitLockRef.current) return;
    if (!isConnected) {
      await connect();
      return;
    }
    submitLockRef.current = true;
    const outgoingText = text;
    const outgoingMedia = mediaFiles;
    try {
      const result = await onSubmit({
        text: outgoingText,
        files: outgoingMedia,
        hideLinkPreview,
      });
      if (result !== false) {
        for (const file of outgoingMedia) postMediaRevokeLocalPreviewUrl(file);
        if (draftKey) clearWriteDockDraft(draftKey);
        // Confirming can move the dock to another target's draft.
        if (seatKeyRef.current === draftKey) {
          tighten.reset();
          setText('');
          setMediaFiles([]);
          setHideLinkPreview(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
          setMediaError(null);
        }
        setFieldFocused(false);
      }
    } finally {
      submitLockRef.current = false;
    }
  };

  const replyPostKey = writeDockDraftPostKey(draftKey);
  const closeReply = () => {
    if (pending) return;
    const card = replyPostKey ? queryPostCard(replyPostKey) : null;
    const icon = card?.querySelector<HTMLElement>(
      'button.post-card-stat--reply'
    );
    if (icon) icon.focus({ preventScroll: true });
    else textRef.current?.blur();
    setFieldFocused(false);
    onClearReplyRef.current?.();
  };

  const mediaAtMax = mediaFiles.length >= mediaCap;
  const chromeError = dmOverLimit
    ? DM_TEXT_OVER_LIMIT_MESSAGE
    : (error ?? mediaError);
  const craftPending = Boolean(tighten.pendingMode);
  const aboveOpen = Boolean(above || chromeError || craftPending);
  useLayoutEffect(() => {
    mediaFilesRef.current = mediaFiles;
    hideLinkPreviewRef.current = hideLinkPreview;
    seatKeyRef.current = draftKey;
    onClearReplyRef.current = onClearReply;
    pendingRef.current = pending;
    accessPendingRef.current = accessPending;
    dismissErrorRef.current = Boolean(chromeError);
  });

  const mediaButton = (
    <button
      type="button"
      className={`os-write-dock-tool${mediaFiles.length ? ' is-active' : ''}`}
      aria-label="Attach photo or video"
      disabled={
        disabled || pending || tightenBusy || craftFanOpen || mediaAtMax
      }
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => fileInputRef.current?.click()}
    >
      <ImageIcon className="os-write-dock-media-icon" aria-hidden />
    </button>
  );

  const mediaPreviews =
    mediaFiles.length > 0 ? (
      <div
        className="os-write-dock-preview-strip os-scrollbar-none"
        role="list"
      >
        {mediaFiles.map((file, index) => {
          const previewUrl = postMediaLocalPreviewUrl(file);
          return (
            <div
              key={`${file.name}-${file.size}-${file.lastModified}`}
              className="os-write-dock-preview"
              role="listitem"
            >
              {file.type.startsWith('video/') ? (
                <video
                  src={previewUrl}
                  className="os-write-dock-preview-el"
                  muted
                  playsInline
                  preload="metadata"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt=""
                  className="os-write-dock-preview-el"
                />
              )}
              <OsMediaDismiss
                label="Remove attached media"
                disabled={disabled || pending}
                onClick={() => removeMediaAt(index)}
              />
            </div>
          );
        })}
      </div>
    ) : null;

  const expandButton = onExpand ? (
    <button
      type="button"
      className="os-write-dock-tool"
      aria-label="Open full composer"
      disabled={disabled || pending || tightenBusy || craftFanOpen}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        persistDraft(text, mediaFiles);
        onExpand(currentPayload());
      }}
    >
      <ScaleUpIcon className="os-write-dock-expand-icon" aria-hidden />
    </button>
  ) : null;

  const sendButton = showSend ? (
    <button
      type="submit"
      className={`os-write-dock-send os-disabled-ink${pending ? ' is-pending' : ''}`}
      disabled={
        disabled || pending || tightenBusy || craftFanOpen || dmOverLimit
      }
      onMouseDown={(event) => event.preventDefault()}
      aria-describedby={dmOverLimit ? `${fieldId}-limit` : undefined}
      aria-label={
        pending ? 'Sending' : !isConnected ? 'Connect to send' : 'Send'
      }
    >
      {pending ? (
        <span className="os-write-dock-send-spinner" aria-hidden />
      ) : (
        <DirectionUpFillIcon className="os-write-dock-send-icon" aria-hidden />
      )}
    </button>
  ) : null;

  return (
    <form
      className={`os-write-dock${toolsOpen ? ' is-tools-open' : ''}${isTall ? ' is-expanded' : ''}${footerOpen ? ' is-compose-open' : ''}${showCompactBarTools ? ' is-compact-bar-tools' : ''}`}
      onSubmit={(event) => void handleSubmit(event)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !replyPostKey) return;
        if (event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        closeReply();
      }}
      aria-label={ariaLabel}
    >
      {/* Always mounted — the shell collapses to 0fr so reply / craft /
          error chrome glides instead of popping the dock taller.
          With Replying open, craft overlays the field (main) so the chip
          does not reflow. Without it, craft seats in this band. */}
      <div
        className={`os-write-dock-above-shell${aboveOpen ? ' is-open' : ''}`}
        aria-hidden={!aboveOpen}
      >
        <div className="os-write-dock-above">
          {above}
          {craftPending && !above ? (
            <ComposeCraftPendingStatus
              mode={tighten.pendingMode}
              className="os-write-dock-craft-status"
            />
          ) : null}
          {chromeError ? (
            <p
              className={`os-write-dock-error${dmOverLimit ? ' is-dm-limit' : ''}`}
              id={dmOverLimit ? `${fieldId}-limit` : undefined}
              role="alert"
            >
              {chromeError}
            </p>
          ) : null}
        </div>
      </div>

      {/* Outside the bar flex — `hidden` + display:none (WebKit paints
          "No file chosen" through sr-only and inflates the dock). */}
      <input
        ref={fileInputRef}
        id={`${fieldId}-media`}
        type="file"
        accept={accept}
        className="os-write-dock-file-input"
        hidden
        tabIndex={-1}
        aria-hidden
        multiple={!messageMedia}
        disabled={
          disabled || pending || tightenBusy || craftFanOpen || mediaAtMax
        }
        onChange={(event) => {
          void attachMediaFiles(event.target.files);
        }}
      />

      <div className="os-write-dock-bar">
        <div className="os-write-dock-field">
          {accessPending ? (
            <div
              className="os-write-dock-access-pending"
              role="status"
              aria-live="polite"
              aria-label="Checking access"
            >
              <PulsingDots size="sm" label="Checking access" />
            </div>
          ) : (
            <>
              {craftPending && above ? (
                <ComposeCraftPendingStatus
                  mode={tighten.pendingMode}
                  className="os-write-dock-craft-status os-write-dock-craft-status--overlay"
                />
              ) : null}
              <textarea
                ref={textRef}
                id={`${fieldId}-text`}
                className={`os-write-dock-input${
                  tightenBusy ? ' is-craft-pending' : ''
                }`}
                value={text}
                disabled={fieldLocked}
                placeholder={placeholder}
                aria-label={ariaLabel || placeholder}
                aria-invalid={dmOverLimit || undefined}
                aria-describedby={dmOverLimit ? `${fieldId}-limit` : undefined}
                maxLength={
                  preserveOverLimitDraft ? undefined : POST_TEXT_MAX_LENGTH
                }
                enterKeyHint="send"
                autoComplete="off"
                autoCorrect="on"
                rows={1}
                onChange={(event) => {
                  const next = preserveOverLimitDraft
                    ? event.target.value
                    : event.target.value.slice(0, POST_TEXT_MAX_LENGTH);
                  tighten.onTextChange(text, next);
                  setText(next);
                  if (mediaError) setMediaError(null);
                  const nextHide = hideLinkPreviewAfterTextChange(
                    text,
                    next,
                    hideLinkPreview
                  );
                  setHideLinkPreview(nextHide);
                  persistDraft(next, mediaFiles, nextHide);
                }}
                onFocus={() => {
                  setFieldFocused(true);
                  setTrackKeyboard(true);
                }}
                onBlur={() => {
                  const field = textRef.current;
                  window.setTimeout(() => {
                    if (!field?.isConnected) return;
                    if (field === document.activeElement) return;
                    setFieldFocused(false);
                    const dock = field.closest('.os-write-dock');
                    const active = document.activeElement;
                    const focusInsideDock = Boolean(
                      active instanceof Node && dock?.contains(active)
                    );
                    if (!replyDismissWouldClear(focusInsideDock)) return;
                    onClearReplyRef.current?.();
                  }, 0);
                }}
                onKeyDown={(event) => {
                  if (
                    event.key !== 'Enter' ||
                    event.shiftKey ||
                    event.nativeEvent.isComposing ||
                    !writeDockShouldSendOnEnter()
                  ) {
                    return;
                  }
                  event.preventDefault();
                  void handleSubmit();
                }}
              />
            </>
          )}
        </div>
        {showCompactBarTools ? (
          <div
            className="os-write-dock-bar-actions"
            role="group"
            aria-label="Compose shortcuts"
          >
            {mediaButton}
            {showCompactExpand ? (
              <Divider
                orientation="vertical"
                variant="detail"
                className="os-write-dock-bar-actions-divider self-center"
              />
            ) : null}
            {showCompactExpand ? expandButton : null}
          </div>
        ) : null}
      </div>
      {!directMessage ? (
        <ComposeLinkSeat
          text={text}
          hideLinkPreview={hideLinkPreview}
          compact={mediaFiles.length > 0}
          disabled={fieldLocked}
          onHide={() => {
            setHideLinkPreview(true);
            persistDraft(text, mediaFiles, true);
          }}
        />
      ) : null}
      {/* Always mounted like the chip shell — the toolbar rises with
          keyboard or draft and settles when both are gone. */}
      <div
        className={`os-write-dock-footer-shell${footerOpen ? ' is-open' : ''}`}
        aria-hidden={!footerOpen}
      >
        <div className="os-write-dock-footer-clip">
          <Divider
            orientation="horizontal"
            variant="detail"
            className="os-write-dock-footer-divider"
          />
          <div
            className="os-write-dock-footer"
            role="toolbar"
            aria-label="Compose"
          >
            <div
              className="os-write-dock-footer-tools"
              role="group"
              aria-label={directMessage ? 'Add to message' : 'Reply tools'}
            >
              {showMedia ? mediaButton : null}
              {showMedia && mediaPreviews ? (
                <>
                  <Divider
                    orientation="vertical"
                    variant="detail"
                    className="portfolio-summon-divider os-write-dock-divider os-write-dock-footer-tools-divider"
                  />
                  {mediaPreviews}
                </>
              ) : null}
            </div>
            <div className="os-write-dock-footer-actions">
              <span
                className={[
                  'os-write-dock-char-count',
                  showTextCount ? '' : 'is-idle',
                  showTextCount &&
                  textRemaining <= POST_TEXT_WARN_REMAINING &&
                  textRemaining >= 0
                    ? 'is-warn'
                    : '',
                  dmOverLimit ? 'is-error' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                aria-live="polite"
                aria-hidden={!showTextCount}
                aria-label={
                  showTextCount
                    ? dmOverLimit
                      ? `${-textRemaining} characters over the limit`
                      : `${textRemaining} characters remaining`
                    : undefined
                }
              >
                {showTextCount ? textRemaining : '\u00a0'}
              </span>
              {showExpand ? expandButton : null}
              {showExpand && expandButton && sendButton ? (
                <Divider
                  orientation="vertical"
                  variant="detail"
                  className="portfolio-summon-divider os-write-dock-divider"
                />
              ) : null}
              {sendButton}
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}

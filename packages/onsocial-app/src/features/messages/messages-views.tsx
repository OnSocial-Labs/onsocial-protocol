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
import { DM_V1_MAX_PLAINTEXT_BYTES, isDmMediaContentType } from '@onsocial/sdk';
import {
  DirectionUpFillIcon,
  ImageIcon,
  OsField,
  OsIconAction,
  OsMediaDismiss,
  OsNoticeCard,
  OsSheetAction,
  OsSheetActions,
  OsSurfaceRow,
  OsSurfaceRowList,
  PulsingDots,
  osFieldSoftClassName,
} from '@onsocial/ui';
import { ListLoadError } from '@/components/panels/list-load-error';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { DmBubbleText } from '@/features/messages/dm-bubble-text';
import { DM_REGISTER_DEVICE_COPY } from '@/features/messages/dm-device-gate';
import {
  dmMediaAccept,
  dmMediaSizeError,
} from '@/features/messages/dm-plaintext';
import {
  dmLocalDayKey,
  formatAbsoluteDmTime,
  formatDmBubbleTime,
  formatDmDaySeparator,
  formatRelativeDmTime,
} from '@/features/messages/dm-time';

export interface DmInboxRow {
  id: string;
  peerAccountId: string;
  title: string;
  preview: string;
  at: string;
  avatarUrl: string | null;
  /** Peer has no live messaging device. Text, not colour alone. */
  notOnMessages?: boolean;
  /** People search hit with no device. The row does not open a thread. */
  nonStartable?: boolean;
  /** Peer message newer than the local read cursor. */
  unread?: boolean;
  /** People results have no conversation time. */
  hideTime?: boolean;
}

export interface DmThreadMedia {
  id: string;
  contentType: string;
  url: string | null;
  failed: boolean;
}

export interface DmThreadRow {
  id: string;
  mine: boolean;
  text: string;
  sealed: boolean;
  at: string;
  media: DmThreadMedia[];
  senderUnverified?: boolean;
  /** Optimistic send. Absent once the mailbox copy is stored. */
  sendState?: 'pending' | 'failed';
}

export function DmInbox({
  rows,
  onOpen,
  label = 'Messages',
}: {
  rows: DmInboxRow[];
  onOpen: (conversationId: string) => void;
  label?: string;
}) {
  return (
    <OsSurfaceRowList aria-label={label}>
      {rows.map((row) => (
        <OsSurfaceRow
          key={row.id}
          label={
            row.unread ? (
              <>
                {row.title}
                <span className="sr-only"> unread</span>
              </>
            ) : (
              row.title
            )
          }
          description={row.preview}
          disabled={row.nonStartable === true}
          leading={
            <AccountAvatar
              accountId={row.peerAccountId}
              size="lg"
              src={row.avatarUrl}
              fallbackInitial={row.title.slice(0, 1)}
            />
          }
          trailing={
            <span className="messages-inbox-aside">
              {row.unread ? (
                <span className="messages-unread-pip" aria-hidden="true" />
              ) : null}
              {row.notOnMessages ? (
                <span className="messages-inbox-unavailable">
                  Not on messages yet
                </span>
              ) : null}
              {row.hideTime ? null : (
                <time
                  className="messages-inbox-time"
                  dateTime={row.at}
                  title={formatAbsoluteDmTime(row.at)}
                >
                  {formatRelativeDmTime(row.at)}
                </time>
              )}
            </span>
          }
          onClick={row.nonStartable ? undefined : () => onOpen(row.id)}
        />
      ))}
    </OsSurfaceRowList>
  );
}

/** Thread list clearance tracks the absolute composer footer as it grows. */
export function DmThreadClearance() {
  const anchorRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const screen = anchor?.closest<HTMLElement>('.os-app-screen');
    const footer = screen?.querySelector<HTMLElement>('.os-app-screen-footer');
    if (!screen || !footer) return;
    const sync = () => {
      const height = Math.ceil(footer.getBoundingClientRect().height);
      screen.style.setProperty('--messages-composer-height', `${height}px`);
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(footer);
    return () => {
      observer.disconnect();
      screen.style.removeProperty('--messages-composer-height');
    };
  }, []);

  return <div ref={anchorRef} hidden />;
}

export function DmThreadTimeline({
  rows,
  peerLabel,
  onRetry,
}: {
  rows: DmThreadRow[];
  peerLabel: string;
  onRetry?: (id: string) => void;
}) {
  return (
    <ol className="messages-thread" aria-label="Conversation">
      {rows.map((row, index) => {
        const dayKey = dmLocalDayKey(row.at);
        const previous = index > 0 ? dmLocalDayKey(rows[index - 1]?.at) : null;
        const showDay = dayKey !== previous;
        return (
          <li key={row.id}>
            {showDay ? (
              <p className="messages-day">{formatDmDaySeparator(row.at)}</p>
            ) : null}
            <article className={`messages-bubble${row.mine ? ' is-mine' : ''}`}>
              {row.sealed ? (
                <p className="messages-bubble-text">
                  Couldn&apos;t open this message.
                </p>
              ) : (
                <DmBubbleText text={row.text} />
              )}
              {row.senderUnverified ? (
                <p className="messages-device-badge">Unverified sender</p>
              ) : null}
              {row.media.map((item) => (
                <DmMediaPreview
                  key={item.id}
                  item={item}
                  mine={row.mine}
                  peerLabel={peerLabel}
                />
              ))}
              {row.sendState === 'pending' ? (
                <span className="messages-bubble-pending">Sending</span>
              ) : row.sendState === 'failed' ? (
                <>
                  <p className="sr-only" role="alert">
                    Couldn&apos;t send. Retry.
                  </p>
                  <button
                    type="button"
                    className="messages-send-retry"
                    onClick={() => onRetry?.(row.id)}
                  >
                    Couldn&apos;t send · Retry
                  </button>
                </>
              ) : (
                <time dateTime={row.at} title={formatAbsoluteDmTime(row.at)}>
                  {formatDmBubbleTime(row.at)}
                </time>
              )}
            </article>
          </li>
        );
      })}
    </ol>
  );
}

function mediaExtension(contentType: string): string {
  switch (contentType) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
    case 'video/mp4':
      return 'mp4';
    case 'video/webm':
      return 'webm';
    case 'video/quicktime':
      return 'mov';
    default:
      return 'bin';
  }
}

function DmMediaPreview({
  item,
  mine,
  peerLabel,
}: {
  item: DmThreadMedia;
  mine: boolean;
  peerLabel: string;
}) {
  const video = item.contentType.startsWith('video/');
  const label = video ? 'Download video' : 'Download photo';
  const alt = mine
    ? video
      ? 'Video'
      : 'Photo'
    : video
      ? `Video from ${peerLabel}`
      : `Photo from ${peerLabel}`;
  if (item.failed) {
    return (
      <p className="messages-bubble-text" role="alert">
        {video ? "Couldn't open this video." : "Couldn't open this photo."}
      </p>
    );
  }
  if (!item.url) {
    return (
      <div className="messages-media messages-media-frame" aria-hidden>
        <PulsingDots size="sm" label="Opening media" />
      </div>
    );
  }
  return (
    <>
      {video ? (
        <video
          className="messages-media"
          src={item.url}
          controls
          playsInline
          preload="metadata"
          aria-label={alt}
        />
      ) : (
        <img className="messages-media" src={item.url} alt={alt} />
      )}
      <a
        className="messages-media-download"
        href={item.url}
        download={`${item.id}.${mediaExtension(item.contentType)}`}
      >
        {label}
      </a>
    </>
  );
}

export function DmEmptyCopy({
  primary,
  secondary,
  action,
}: {
  primary: string;
  secondary?: string;
  action?: ReactNode;
}) {
  return (
    <div className="standing-panel-empty-block is-centered">
      <div className="standing-panel-empty-state">
        <p className="standing-panel-empty-primary">{primary}</p>
        {secondary ? (
          <p className="standing-panel-empty-secondary">{secondary}</p>
        ) : null}
        {action ? (
          <div className="standing-panel-empty-actions">{action}</div>
        ) : null}
      </div>
    </div>
  );
}

export function DmRegisterCard({
  registering,
  error,
  onRegister,
}: {
  registering: boolean;
  error: string | null;
  onRegister: () => void;
}) {
  return (
    <OsNoticeCard
      align="start"
      title="Set up this device"
      body={`Messages stay encrypted. ${DM_REGISTER_DEVICE_COPY}`}
      {...(error
        ? {
            children: <ListLoadError message={error} onRetry={onRegister} />,
          }
        : {})}
      footer={
        <OsSheetActions layout="stack" tone="frosted-primary" borderless>
          <OsSheetAction
            type="button"
            variant="primary"
            ready
            pending={registering}
            pendingLabel="Registering"
            onClick={onRegister}
          >
            Register this device
          </OsSheetAction>
        </OsSheetActions>
      }
    />
  );
}

const DM_COMPOSER_LINE_FALLBACK = 1.35;

export type DmComposerVariant = 'thread' | 'sheet';

function dmComposerLines(variant: DmComposerVariant): {
  min: number;
  max: number;
} {
  return variant === 'sheet' ? { min: 3, max: 6 } : { min: 1, max: 4 };
}

/** Used line box plus the field's padding, so height snaps to whole lines. */
function dmComposerLineBox(style: CSSStyleDeclaration): {
  linePx: number;
  chromePx: number;
} {
  const fontSize = parseFloat(style.fontSize);
  const fontPx = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 16;
  const raw = style.lineHeight.trim();
  const parsed = parseFloat(raw);
  let linePx = fontPx * DM_COMPOSER_LINE_FALLBACK;
  if (Number.isFinite(parsed) && parsed > 0) {
    linePx = raw.endsWith('px') ? parsed : parsed * fontPx;
  }
  const pad =
    (parseFloat(style.paddingTop) || 0) +
    (parseFloat(style.paddingBottom) || 0);
  const border =
    (parseFloat(style.borderTopWidth) || 0) +
    (parseFloat(style.borderBottomWidth) || 0);
  return { linePx, chromePx: pad + border };
}

function dmComposerHeightPx(
  scrollHeight: number,
  minLines: number,
  maxLines: number,
  linePx: number,
  chromePx: number
): { height: number; max: number; scroll: boolean } {
  const content = Math.max(0, scrollHeight - chromePx);
  const lines = Math.min(
    maxLines,
    Math.max(minLines, Math.ceil(Math.max(0, content - 1) / linePx))
  );
  const height = Math.round(lines * linePx + chromePx);
  const max = Math.round(maxLines * linePx + chromePx);
  return { height, max, scroll: height >= max };
}

function dmAttachmentName(file: File): string {
  const base = file.name.split(/[/\\]/).pop()?.trim() ?? '';
  if (base) return base;
  return file.type.startsWith('video/') ? 'Video' : 'Photo';
}

function syncDmComposerHeight(
  el: HTMLTextAreaElement,
  variant: DmComposerVariant
) {
  const { min, max } = dmComposerLines(variant);
  const { linePx, chromePx } = dmComposerLineBox(getComputedStyle(el));
  el.style.height = '0px';
  el.style.minHeight = '0px';
  el.style.maxHeight = 'none';
  const next = dmComposerHeightPx(el.scrollHeight, min, max, linePx, chromePx);
  el.style.minHeight = '';
  el.style.maxHeight = `${next.max}px`;
  el.style.height = `${next.height}px`;
  el.style.overflowY = next.scroll ? 'auto' : 'hidden';
}

function DmComposerAttachment({
  file,
  previewUrl,
  disabled,
  onRemove,
}: {
  file: File;
  previewUrl: string | null;
  disabled: boolean;
  onRemove: () => void;
}) {
  const name = dmAttachmentName(file);
  const image = file.type.startsWith('image/') && previewUrl;
  return (
    <div className="messages-attach-preview">
      {image ? (
        <img className="messages-attach-thumb" src={previewUrl} alt={name} />
      ) : (
        <div className="messages-attach-chip">
          <span className="messages-attach-chip-name">{name}</span>
        </div>
      )}
      <OsMediaDismiss
        label="Remove attachment"
        disabled={disabled}
        onClick={onRemove}
      />
    </div>
  );
}

export function DmComposer({
  variant = 'thread',
  pending,
  error,
  sendBlockedReason = null,
  sendLocked = false,
  onDraftChange,
  onSend,
}: {
  variant?: DmComposerVariant;
  pending: boolean;
  error: string | null;
  /** Peer cannot read a message. Shown before Send, and Send stays off. */
  sendBlockedReason?: string | null;
  /** Check still running — Send stays off, with no unreachable copy yet. */
  sendLocked?: boolean;
  onDraftChange?: (dirty: boolean) => void;
  onSend: (input: { text: string; file: File | null }) => Promise<void> | void;
}) {
  const fieldId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(
    null
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const textBytes = new TextEncoder().encode(text).length;
  const tooLong = textBytes > DM_V1_MAX_PLAINTEXT_BYTES;
  const blocked = Boolean(sendBlockedReason) || sendLocked;
  const busy = pending || submitting;
  const canSend =
    !blocked && (text.trim().length > 0 || file !== null) && !busy && !tooLong;
  const fieldAlert = tooLong
    ? 'Messages need to be 64 KB or smaller.'
    : (localError ?? (sendBlockedReason ? null : error));
  const dirty = text.trim().length > 0 || file !== null;
  const lines = dmComposerLines(variant);
  const previewUrl = preview?.file === file ? preview.url : null;

  useEffect(() => {
    onDraftChange?.(dirty);
  }, [dirty, onDraftChange]);

  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    syncDmComposerHeight(el, variant);
  }, [text, variant]);

  useLayoutEffect(() => {
    if (!file || !file.type.startsWith('image/')) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview({ file, url });
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const clearFileInput = () => {
    if (fileRef.current) fileRef.current.value = '';
  };

  const attach = (list: FileList | null) => {
    const next = list?.[0];
    if (!next) return;
    clearFileInput();
    if (!isDmMediaContentType(next.type)) {
      setLocalError('Attach a photo or video.');
      setFile(null);
      return;
    }
    const tooLarge = dmMediaSizeError(next.size);
    if (tooLarge) {
      setLocalError(tooLarge);
      setFile(null);
      return;
    }
    setLocalError(null);
    setFile(next);
  };

  const clearAttachment = () => {
    setFile(null);
    clearFileInput();
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) return;
    setSubmitting(true);
    try {
      await onSend({ text: text.trim(), file });
    } catch {
      return;
    } finally {
      setSubmitting(false);
    }
    setText('');
    setFile(null);
    clearFileInput();
  };

  return (
    <div className="messages-composer-block">
      {file ? (
        <DmComposerAttachment
          file={file}
          previewUrl={previewUrl}
          disabled={busy}
          onRemove={clearAttachment}
        />
      ) : null}
      <form
        className={`messages-composer messages-composer--${variant}`}
        aria-label="Message"
        onSubmit={(event) => void submit(event)}
      >
        <input
          ref={fileRef}
          className="messages-file-input"
          type="file"
          accept={dmMediaAccept()}
          hidden
          tabIndex={-1}
          aria-hidden
          disabled={busy}
          onChange={(event) => attach(event.target.files)}
        />
        <OsField className="messages-composer-field">
          <textarea
            ref={textRef}
            id={fieldId}
            className={`${osFieldSoftClassName} messages-composer-input`}
            aria-label="Message"
            placeholder="Message"
            rows={lines.min}
            value={text}
            disabled={busy}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void submit();
              }
            }}
          />
        </OsField>
        <OsIconAction
          ariaLabel="Attach photo or video"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
        >
          <ImageIcon className="glass-sheet-icon-action-glyph" aria-hidden />
        </OsIconAction>
        <button
          type="submit"
          className="messages-composer-send"
          disabled={!canSend}
          aria-label={busy ? 'Sending' : 'Send'}
          aria-busy={busy}
        >
          <DirectionUpFillIcon
            className="messages-composer-send-icon"
            aria-hidden
          />
        </button>
      </form>
      {fieldAlert ? (
        <p className="messages-composer-blocked" role="alert">
          {fieldAlert}
        </p>
      ) : null}
      {sendBlockedReason ? (
        <p className="messages-composer-blocked" role="alert">
          {sendBlockedReason}
        </p>
      ) : null}
    </div>
  );
}

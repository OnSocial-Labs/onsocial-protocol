'use client';

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { DM_V1_MAX_PLAINTEXT_BYTES, isDmMediaContentType } from '@onsocial/sdk';
import {
  ImageIcon,
  OsField,
  OsIconAction,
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
}

export function DmInbox({
  rows,
  onOpen,
}: {
  rows: DmInboxRow[];
  onOpen: (conversationId: string) => void;
}) {
  return (
    <OsSurfaceRowList aria-label="Messages">
      {rows.map((row) => (
        <OsSurfaceRow
          key={row.id}
          label={row.title}
          description={row.preview}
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
              {row.notOnMessages ? (
                <span className="messages-inbox-unavailable">
                  Not on messages yet
                </span>
              ) : null}
              <time
                className="messages-inbox-time"
                dateTime={row.at}
                title={formatAbsoluteDmTime(row.at)}
              >
                {formatRelativeDmTime(row.at)}
              </time>
            </span>
          }
          onClick={() => onOpen(row.id)}
        />
      ))}
    </OsSurfaceRowList>
  );
}

export function DmThreadTimeline({
  rows,
  peerLabel,
}: {
  rows: DmThreadRow[];
  peerLabel: string;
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
              ) : row.text ? (
                <p className="messages-bubble-text">{row.text}</p>
              ) : null}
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
              <time dateTime={row.at} title={formatAbsoluteDmTime(row.at)}>
                {formatDmBubbleTime(row.at)}
              </time>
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
  action,
}: {
  primary: string;
  action?: ReactNode;
}) {
  return (
    <div className="standing-panel-empty-block is-centered">
      <div className="standing-panel-empty-state">
        <p className="standing-panel-empty-primary">{primary}</p>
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

export function DmComposer({
  pending,
  error,
  sendBlockedReason = null,
  sendLocked = false,
  onDraftChange,
  onSend,
}: {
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
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const textBytes = new TextEncoder().encode(text).length;
  const tooLong = textBytes > DM_V1_MAX_PLAINTEXT_BYTES;
  const blocked = Boolean(sendBlockedReason) || sendLocked;
  const canSend =
    !blocked &&
    (text.trim().length > 0 || file !== null) &&
    !pending &&
    !tooLong;
  const fieldAlert = tooLong
    ? 'Messages need to be 64 KB or smaller.'
    : (localError ?? (sendBlockedReason ? null : error));
  const dirty = text.trim().length > 0 || file !== null;

  useEffect(() => {
    onDraftChange?.(dirty);
  }, [dirty, onDraftChange]);

  const attach = (list: FileList | null) => {
    const next = list?.[0];
    if (!next) return;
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

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) return;
    try {
      await onSend({ text: text.trim(), file });
    } catch {
      return;
    }
    setText('');
    setFile(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <div className="messages-composer-block">
      <form
        className="messages-composer"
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
          disabled={pending}
          onChange={(event) => attach(event.target.files)}
        />
        <OsField
          className="messages-composer-field"
          hint={fieldAlert ? <span role="alert">{fieldAlert}</span> : undefined}
        >
          <textarea
            id={fieldId}
            className={`${osFieldSoftClassName} messages-composer-input`}
            aria-label="Message"
            placeholder="Message"
            rows={1}
            value={text}
            disabled={pending}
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
          {file ? <p className="messages-attach-name">{file.name}</p> : null}
        </OsField>
        <OsIconAction
          ariaLabel="Attach photo or video"
          disabled={pending}
          onClick={() => fileRef.current?.click()}
        >
          <ImageIcon className="glass-sheet-icon-action-glyph" aria-hidden />
        </OsIconAction>
        <OsSheetActions layout="row-compact" size="sm" borderless>
          <OsSheetAction
            type="submit"
            variant="primary"
            ready={canSend}
            pending={pending}
            pendingLabel="Sending"
            disabled={!canSend}
            aria-label={pending ? 'Sending' : 'Send'}
          >
            Send
          </OsSheetAction>
        </OsSheetActions>
      </form>
      {sendBlockedReason ? (
        <p className="messages-composer-blocked" role="alert">
          {sendBlockedReason}
        </p>
      ) : null}
    </div>
  );
}

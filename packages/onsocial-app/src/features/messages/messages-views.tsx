'use client';

import { Fragment, useLayoutEffect, useRef, type ReactNode } from 'react';
import {
  OsNoticeCard,
  OsSheetAction,
  OsSheetActions,
  OsSurfaceRow,
  OsSurfaceRowList,
  PulsingDots,
} from '@onsocial/ui';
import { ListLoadError } from '@/components/panels/list-load-error';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { DmBubbleText } from '@/features/messages/dm-bubble-text';
import { DM_REGISTER_DEVICE_COPY } from '@/features/messages/dm-device-gate';
import {
  dmQuoteJumpLabel,
  dmReplyActionLabel,
  formatDmReplyPreview,
} from '@/features/messages/dm-reply-gesture';
import { DmThreadBubble } from '@/features/messages/dm-thread-bubble';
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
  replyToMessageId?: string;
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

/** Keep the last bubble above the shared write dock, including the reply chip. */
export function DmThreadClearance() {
  const anchorRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const screen = anchor?.closest<HTMLElement>('.os-app-screen');
    if (!screen) return;
    const findDock = () =>
      document.querySelector<HTMLElement>(
        '.portfolio-summon-dock .os-write-dock, .os-write-dock'
      );
    let observed: HTMLElement | null = null;
    const observer = new ResizeObserver(() => sync());
    const sync = () => {
      const dock = findDock();
      if (dock !== observed) {
        if (observed) observer.unobserve(observed);
        observed = dock;
        if (dock) observer.observe(dock);
      }
      if (!dock) {
        screen.style.removeProperty('--messages-composer-height');
        return;
      }
      const chip = dock.querySelector<HTMLElement>('.os-write-dock-reply');
      const top = Math.min(
        dock.getBoundingClientRect().top,
        chip?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY
      );
      const gapRaw = getComputedStyle(document.documentElement)
        .getPropertyValue('--os-dock-clearance-gap')
        .trim();
      const rootPx = Number.parseFloat(
        getComputedStyle(document.documentElement).fontSize
      );
      const gapPx = gapRaw.endsWith('rem')
        ? Number.parseFloat(gapRaw) * rootPx
        : Number.parseFloat(gapRaw) || 0;
      const height = Math.ceil(window.innerHeight - top + gapPx);
      screen.style.setProperty('--messages-composer-height', `${height}px`);
    };
    sync();
    const mutations = new MutationObserver(sync);
    mutations.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    window.addEventListener('resize', sync);
    return () => {
      observer.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', sync);
      screen.style.removeProperty('--messages-composer-height');
    };
  }, []);

  return <div ref={anchorRef} hidden />;
}

export function DmThreadTimeline({
  rows,
  peerLabel,
  quoteFlashId = null,
  onRetry,
  onReply,
  onJumpQuote,
}: {
  rows: DmThreadRow[];
  peerLabel: string;
  quoteFlashId?: string | null;
  onRetry?: (id: string) => void;
  onReply?: (messageId: string, preview: string) => void;
  onJumpQuote?: (messageId: string) => void;
}) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return (
    <ol className="messages-thread" aria-label="Conversation">
      {rows.map((row, index) => {
        const dayKey = dmLocalDayKey(row.at);
        const previous = index > 0 ? dmLocalDayKey(rows[index - 1]?.at) : null;
        const showDay = dayKey !== previous;
        const parent = row.replyToMessageId
          ? byId.get(row.replyToMessageId)
          : undefined;
        const parentPreview = parent
          ? formatDmReplyPreview(parent.text, parent.media.length > 0)
          : 'Earlier message';
        const canReply =
          Boolean(onReply) &&
          !row.sealed &&
          row.sendState == null &&
          !row.id.startsWith('local-');
        const replyPreview = formatDmReplyPreview(
          row.text,
          row.media.length > 0
        );
        const quote = row.replyToMessageId ? (
          <>
            <span>
              {parent
                ? parent.mine
                  ? 'You'
                  : peerLabel || 'Them'
                : 'Earlier message'}
            </span>
            {parent && !parent.sealed ? <p>{parentPreview}</p> : null}
          </>
        ) : null;
        return (
          <Fragment key={row.id}>
            {showDay ? (
              <li className="messages-day-rule">
                <p className="messages-day">{formatDmDaySeparator(row.at)}</p>
              </li>
            ) : null}
            <DmThreadBubble
              rowKey={row.id}
              mine={row.mine}
              pending={row.sendState === 'pending'}
              failed={row.sendState === 'failed'}
              flash={quoteFlashId === row.id}
              canReply={canReply}
              replyLabel={dmReplyActionLabel(replyPreview)}
              onReply={() => onReply?.(row.id, replyPreview)}
            >
              {row.replyToMessageId ? (
                parent && onJumpQuote ? (
                  <button
                    type="button"
                    className="messages-bubble-quote"
                    aria-label={dmQuoteJumpLabel({
                      mine: parent.mine,
                      peerName: peerLabel || 'Them',
                      preview: parentPreview,
                    })}
                    onClick={() => onJumpQuote(parent.id)}
                  >
                    {quote}
                  </button>
                ) : (
                  <blockquote className="messages-bubble-quote">
                    {quote}
                  </blockquote>
                )
              ) : null}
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
            </DmThreadBubble>
          </Fragment>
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

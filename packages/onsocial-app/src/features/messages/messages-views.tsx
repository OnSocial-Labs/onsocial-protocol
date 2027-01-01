'use client';

import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Divider,
  DownloadIcon,
  OsIconAction,
  OsNoticeCard,
  OsSheetAction,
  OsSheetActions,
  PulsingDots,
  profileAvatarPriorityForIndex,
} from '@onsocial/ui';
import { ListLoadError } from '@/components/panels/list-load-error';
import { OsMediaFaceShell } from '@/components/os/os-media-face-shell';
import { StandingIdentity } from '@/components/profile/standing-identity';
import { onPressIntent } from '@/lib/press-intent';
import { prefetchProfilePlace } from '@/lib/profile-place-prefetch';
import { seedPublicProfileFace } from '@/lib/public-profile-face-seed';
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
import {
  findFeedWindowScrollRoot,
  useFeedWindow,
} from '@/features/home/use-feed-window';
import {
  dmDayRuleIsCovered,
  dmDayStickShift,
  dmStuckDayKey,
} from '@/features/messages/dm-thread-day';
import {
  DM_ANCHOR_QUERY,
  MESSAGES_INBOX_ANCHOR_QUERY,
} from '@/features/home/home-feed-scroll-anchor';
import { SHEET_Z } from '@/lib/sheet-z';

function dayStickRestBottom(frame: HTMLElement, stuck: HTMLElement): number {
  const applied =
    Number.parseFloat(
      frame.style.getPropertyValue('--messages-day-stick-shift')
    ) || 0;
  return stuck.getBoundingClientRect().bottom - applied;
}

function dayStickGap(frame: HTMLElement): number {
  const raw = getComputedStyle(frame).getPropertyValue('--os-gutter').trim();
  const root = Number.parseFloat(
    getComputedStyle(document.documentElement).fontSize
  );
  if (raw.endsWith('rem') && Number.isFinite(root)) {
    return Number.parseFloat(raw) * root;
  }
  const px = Number.parseFloat(raw);
  if (Number.isFinite(px)) return px;
  return Number.isFinite(root) ? root * 0.75 : 12;
}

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
  /** Public name and photo have not landed yet. */
  facePending?: boolean;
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
  reactions?: { emoji: string; mine: boolean; count: number }[];
  received?: boolean;
  /** Failed reaction send. Retry uses this outgoing id. */
  reactionRetryId?: string;
}

function DmInboxSkeletonRow() {
  return (
    <div
      className="standing-row standing-row--skeleton messages-inbox-row"
      aria-hidden
    >
      <div className="standing-row-main">
        <div className="standing-row-avatar standing-row-shimmer" />
        <div className="standing-row-copy">
          <div className="standing-row-name-row standing-row-skeleton-name">
            <div className="standing-row-shimmer standing-row-shimmer-line" />
          </div>
          <div className="standing-row-skeleton-handle">
            <div className="standing-row-shimmer standing-row-shimmer-line-sm" />
          </div>
        </div>
      </div>
      <div className="standing-row-aside">
        <div className="standing-row-shimmer standing-row-shimmer-time" />
      </div>
    </div>
  );
}

export function DmInboxSkeleton() {
  return (
    <div
      className="standing-list messages-inbox-list standing-list-skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading messages"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index}>
          {index > 0 ? <Divider variant="item" /> : null}
          <DmInboxSkeletonRow />
        </div>
      ))}
    </div>
  );
}

export function DmThreadSkeleton() {
  return (
    <div role="status" aria-label="Loading messages">
      <ul className="messages-thread" aria-hidden>
        <li className="messages-bubble-row">
          <span className="messages-bubble messages-bubble-skel standing-row-shimmer" />
        </li>
        <li className="messages-bubble-row is-mine">
          <span className="messages-bubble messages-bubble-skel is-mine standing-row-shimmer" />
        </li>
        <li className="messages-bubble-row">
          <span className="messages-bubble messages-bubble-skel standing-row-shimmer" />
        </li>
      </ul>
    </div>
  );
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
  const hostRef = useRef<HTMLDivElement | null>(null);
  const keys = useMemo(() => rows.map((row) => row.id), [rows]);
  const { windowed, start, end, topSpacer, bottomSpacer, registerRow } =
    useFeedWindow({
      keys,
      hostRef,
      anchorQuery: MESSAGES_INBOX_ANCHOR_QUERY,
      estimate: 76,
    });
  return (
    <div
      ref={hostRef}
      className="standing-list messages-inbox-list"
      role="list"
      aria-label={label}
    >
      {windowed && topSpacer > 0 ? (
        <div
          style={{ height: topSpacer }}
          aria-hidden="true"
          data-feed-window-spacer="top"
        />
      ) : null}
      {rows.slice(start, end).map((row, sliceIndex) => {
        const index = start + sliceIndex;
        const named =
          row.title.trim() &&
          row.title.trim().toLowerCase() !== row.peerAccountId.toLowerCase()
            ? row.title
            : null;
        const preview =
          row.preview &&
          row.preview !== row.peerAccountId &&
          row.preview !== `@${row.peerAccountId}`
            ? row.preview
            : '';
        const when = row.hideTime ? '' : formatRelativeDmTime(row.at);
        const aria = [
          row.unread ? 'Unread' : null,
          named || row.peerAccountId,
          preview || null,
          row.notOnMessages ? 'Not on messages yet' : null,
          when || null,
        ]
          .filter(Boolean)
          .join(', ');
        const warmPeerProfile = () => {
          if (row.nonStartable || !row.peerAccountId) return;
          seedPublicProfileFace({
            accountId: row.peerAccountId,
            displayName: named,
            avatarUrl: row.avatarUrl ?? null,
          });
          void prefetchProfilePlace(row.peerAccountId);
        };
        return (
          <div
            key={row.id}
            ref={registerRow(row.id)}
            data-inbox-thread-key={row.id}
            role="listitem"
          >
            {index > 0 ? <Divider variant="item" /> : null}
            <div className="standing-row messages-inbox-row">
              <div className="standing-row-main">
                <button
                  type="button"
                  className="standing-row-hit"
                  aria-label={aria}
                  disabled={row.nonStartable === true}
                  onPointerEnter={
                    row.nonStartable ? undefined : warmPeerProfile
                  }
                  onFocus={row.nonStartable ? undefined : warmPeerProfile}
                  onPointerDown={
                    row.nonStartable
                      ? undefined
                      : (event) => {
                          onPressIntent(event.nativeEvent, warmPeerProfile);
                        }
                  }
                  onClick={row.nonStartable ? undefined : () => onOpen(row.id)}
                >
                  {row.unread ? <span className="sr-only"> unread</span> : null}
                </button>
                <StandingIdentity
                  accountId={row.peerAccountId}
                  profileName={named}
                  avatarUrl={row.avatarUrl}
                  shellLoading={row.facePending === true}
                  priority={profileAvatarPriorityForIndex(index)}
                >
                  {preview ? (
                    <span className="standing-row-bio">{preview}</span>
                  ) : null}
                </StandingIdentity>
              </div>
              <div
                className={`standing-row-aside${
                  !row.unread && !row.notOnMessages && row.hideTime
                    ? ' is-empty'
                    : ''
                }`}
              >
                {row.notOnMessages ? (
                  <span className="messages-inbox-unavailable">
                    Not on messages yet
                  </span>
                ) : null}
                {row.hideTime ? null : (
                  <time
                    className="standing-row-time"
                    dateTime={row.at}
                    title={formatAbsoluteDmTime(row.at)}
                  >
                    {when}
                  </time>
                )}
                {row.unread ? (
                  <span className="messages-unread-pip" aria-hidden="true" />
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
      {windowed && bottomSpacer > 0 ? (
        <div
          style={{ height: bottomSpacer }}
          aria-hidden="true"
          data-feed-window-spacer="bottom"
        />
      ) : null}
    </div>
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

type DmThreadBlock =
  | { kind: 'day'; key: string; at: string }
  | { kind: 'row'; key: string; row: DmThreadRow; index: number };

function dmThreadBlocks(rows: readonly DmThreadRow[]): DmThreadBlock[] {
  const blocks: DmThreadBlock[] = [];
  rows.forEach((row, index) => {
    const dayKey = dmLocalDayKey(row.at);
    const previous = index > 0 ? dmLocalDayKey(rows[index - 1]?.at) : null;
    if (dayKey !== previous) {
      blocks.push({ kind: 'day', key: `day:${dayKey}`, at: row.at });
    }
    blocks.push({ kind: 'row', key: row.id, row, index });
  });
  return blocks;
}

export function DmThreadTimeline({
  rows,
  peerLabel,
  quoteFlashId = null,
  pinnedKey = null,
  onRetry,
  onReply,
  onJumpQuote,
  onHold,
}: {
  rows: DmThreadRow[];
  peerLabel: string;
  quoteFlashId?: string | null;
  pinnedKey?: string | null;
  onRetry?: (id: string) => void;
  onReply?: (messageId: string, preview: string) => void;
  onJumpQuote?: (messageId: string) => void;
  onHold?: (messageId: string) => void;
}) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const blocks = useMemo(() => dmThreadBlocks(rows), [rows]);
  const keys = useMemo(() => blocks.map((block) => block.key), [blocks]);
  const dayLabels = useMemo(() => {
    const labels = new Map<string, string>();
    for (const row of rows) {
      const day = dmLocalDayKey(row.at);
      if (day && !labels.has(day)) {
        labels.set(day, formatDmDaySeparator(row.at));
      }
    }
    return labels;
  }, [rows]);
  const hostRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [stuckDay, setStuckDay] = useState<string | null>(null);
  const [coveredDay, setCoveredDay] = useState<string | null>(null);
  const {
    windowed,
    start,
    end,
    topSpacer,
    bottomSpacer,
    registerRow,
    revealRow,
  } = useFeedWindow({
    keys,
    hostRef,
    pinnedKey: quoteFlashId ?? pinnedKey,
    anchorQuery: DM_ANCHOR_QUERY,
    estimate: 96,
  });
  useLayoutEffect(() => {
    if (!quoteFlashId) return;
    revealRow(quoteFlashId);
  }, [quoteFlashId, revealRow]);
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const root = findFeedWindowScrollRoot(host);
    const sync = () => {
      const stickTop = (root ?? host).getBoundingClientRect().top;
      const anchors = [
        ...host.querySelectorAll<HTMLElement>('[data-dm-day]'),
      ].flatMap((node) => {
        const day = node.dataset.dmDay;
        if (!day) return [];
        return [{ day, top: node.getBoundingClientRect().top }];
      });
      const next = dmStuckDayKey(anchors, stickTop);
      const rules = [
        ...host.querySelectorAll<HTMLElement>('.messages-day-rule'),
      ];
      const ruleIndex = next
        ? rules.findIndex((node) => node.dataset.dmDay === next)
        : -1;
      const rule = ruleIndex >= 0 ? (rules[ruleIndex] ?? null) : null;
      const covered =
        next &&
        dmDayRuleIsCovered(rule?.getBoundingClientRect().top ?? null, stickTop)
          ? next
          : null;
      const show = Boolean(next && (covered || !rule));
      setStuckDay(show ? next : null);
      setCoveredDay(covered);
      const frame = frameRef.current;
      const stuck = frame?.querySelector<HTMLElement>(
        '.messages-day-rule.is-stuck'
      );
      if (!frame || !stuck || !show) {
        frame?.style.removeProperty('--messages-day-stick-shift');
        return;
      }
      const nextRule = ruleIndex >= 0 ? (rules[ruleIndex + 1] ?? null) : null;
      const shift = dmDayStickShift({
        stuckBottom: dayStickRestBottom(frame, stuck),
        gap: dayStickGap(frame),
        nextRuleTop: nextRule?.getBoundingClientRect().top ?? null,
      });
      frame.style.setProperty('--messages-day-stick-shift', `${shift}px`);
    };
    sync();
    root?.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    return () => {
      root?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
    };
  }, [rows, start, end, dayLabels]);
  const stuckLabel = stuckDay ? (dayLabels.get(stuckDay) ?? '') : '';
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const stuck = frame.querySelector<HTMLElement>(
      '.messages-day-rule.is-stuck'
    );
    if (!stuck || !coveredDay) {
      frame.style.removeProperty('--messages-day-stick-pull');
      return;
    }
    frame.style.setProperty(
      '--messages-day-stick-pull',
      `${stuck.getBoundingClientRect().height}px`
    );
    const host = hostRef.current;
    const rules = host
      ? [...host.querySelectorAll<HTMLElement>('.messages-day-rule')]
      : [];
    const ruleIndex = rules.findIndex(
      (node) => node.dataset.dmDay === coveredDay
    );
    const nextRule = ruleIndex >= 0 ? (rules[ruleIndex + 1] ?? null) : null;
    const shift = dmDayStickShift({
      stuckBottom: dayStickRestBottom(frame, stuck),
      gap: dayStickGap(frame),
      nextRuleTop: nextRule?.getBoundingClientRect().top ?? null,
    });
    frame.style.setProperty('--messages-day-stick-shift', `${shift}px`);
  }, [coveredDay, stuckLabel]);
  return (
    <div
      ref={frameRef}
      className={
        coveredDay
          ? 'messages-thread-frame is-day-covered'
          : 'messages-thread-frame'
      }
    >
      {stuckLabel ? (
        <div className="messages-day-rule is-stuck">
          <p className="messages-day">{stuckLabel}</p>
        </div>
      ) : null}
      <ol
        ref={hostRef as never}
        className="messages-thread"
        aria-label="Conversation"
      >
        {windowed && topSpacer > 0 ? (
          <li
            style={{ height: topSpacer }}
            aria-hidden="true"
            data-feed-window-spacer="top"
          />
        ) : null}
        {blocks.slice(start, end).map((block) => {
          if (block.kind === 'day') {
            return (
              <li
                key={block.key}
                ref={registerRow(block.key)}
                className={
                  coveredDay === dmLocalDayKey(block.at)
                    ? 'messages-day-rule is-covered'
                    : 'messages-day-rule'
                }
                aria-hidden={
                  coveredDay === dmLocalDayKey(block.at) ? true : undefined
                }
                data-dm-row-key={block.key}
                data-dm-day={dmLocalDayKey(block.at) ?? undefined}
              >
                <p className="messages-day">{formatDmDaySeparator(block.at)}</p>
              </li>
            );
          }
          const row = block.row;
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
          const canHold =
            Boolean(onHold) &&
            row.sendState == null &&
            !row.id.startsWith('local-') &&
            (!row.sealed || row.mine);
          const replyPreview = formatDmReplyPreview(
            row.text,
            row.media.length > 0
          );
          const quote = row.replyToMessageId ? (
            <>
              <span className="messages-bubble-quote-name">
                {parent
                  ? parent.mine
                    ? 'You'
                    : peerLabel || 'Them'
                  : 'Earlier message'}
              </span>
              {parent && !parent.sealed ? (
                <span className="messages-bubble-quote-preview">
                  {parentPreview}
                </span>
              ) : null}
            </>
          ) : null;
          return (
            <DmThreadBubble
              key={row.id}
              rowKey={row.id}
              registerRow={registerRow(row.id)}
              day={dmLocalDayKey(row.at) ?? undefined}
              mine={row.mine}
              pending={row.sendState === 'pending'}
              failed={row.sendState === 'failed'}
              flash={quoteFlashId === row.id}
              canReply={canReply}
              replyLabel={dmReplyActionLabel(replyPreview)}
              onReply={() => onReply?.(row.id, replyPreview)}
              onHold={canHold ? () => onHold?.(row.id) : undefined}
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
              ) : row.sendState === 'failed' || row.reactionRetryId ? (
                <>
                  <p className="sr-only" role="alert">
                    {row.reactionRetryId && row.sendState !== 'failed'
                      ? "Couldn't react. Retry."
                      : "Couldn't send. Retry."}
                  </p>
                  <button
                    type="button"
                    className="messages-send-retry"
                    onClick={() => onRetry?.(row.reactionRetryId ?? row.id)}
                  >
                    {row.reactionRetryId && row.sendState !== 'failed'
                      ? "Couldn't react · Retry"
                      : "Couldn't send · Retry"}
                  </button>
                </>
              ) : (
                <time dateTime={row.at} title={formatAbsoluteDmTime(row.at)}>
                  {formatDmBubbleTime(row.at)}
                  {row.mine && row.received ? ' · Received' : ''}
                </time>
              )}
              {row.reactions && row.reactions.length > 0 ? (
                <div
                  className="messages-bubble-reactions"
                  role="group"
                  aria-label="Reactions"
                >
                  {row.reactions.map((reaction) => {
                    const count =
                      reaction.count > 1 ? String(reaction.count) : null;
                    const body = (
                      <>
                        <span aria-hidden="true">{reaction.emoji}</span>
                        {count ? <span>{count}</span> : null}
                      </>
                    );
                    if (canHold) {
                      return (
                        <button
                          key={reaction.emoji}
                          type="button"
                          className={
                            reaction.mine
                              ? 'messages-bubble-reaction is-mine'
                              : 'messages-bubble-reaction'
                          }
                          aria-label={
                            count
                              ? `${reaction.emoji}, ${count} reactions`
                              : `${reaction.emoji} reactions`
                          }
                          onClick={() => onHold?.(row.id)}
                        >
                          {body}
                        </button>
                      );
                    }
                    return (
                      <span
                        key={reaction.emoji}
                        className="messages-bubble-reaction"
                        aria-label={
                          count ? `${reaction.emoji} ${count}` : reaction.emoji
                        }
                      >
                        {body}
                      </span>
                    );
                  })}
                </div>
              ) : null}
            </DmThreadBubble>
          );
        })}
        {windowed && bottomSpacer > 0 ? (
          <li
            style={{ height: bottomSpacer }}
            aria-hidden="true"
            data-feed-window-spacer="bottom"
          />
        ) : null}
      </ol>
    </div>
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
  const [open, setOpen] = useState(false);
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
      <button
        type="button"
        className="messages-media-open"
        aria-label={`Open ${alt}`}
        onClick={() => setOpen(true)}
      >
        {video ? (
          <video
            className="messages-media"
            src={item.url}
            playsInline
            preload="metadata"
            muted
            aria-hidden
          />
        ) : (
          <img className="messages-media" src={item.url} alt="" />
        )}
      </button>
      {open ? (
        <OsMediaFaceShell
          open={open}
          onClose={() => setOpen(false)}
          title={alt}
          closeAriaLabel={video ? 'Back from video' : 'Back from photo'}
          zIndex={SHEET_Z.shell}
          stageLayout="fixed"
          className="feed-photo-slide"
          contentClassName="feed-photo-slide-body"
          trailing={
            <OsIconAction asChild ariaLabel={label}>
              <a
                href={item.url}
                download={`${item.id}.${mediaExtension(item.contentType)}`}
              >
                <DownloadIcon className="glass-sheet-close-icon" aria-hidden />
              </a>
            </OsIconAction>
          }
        >
          <div className="messages-media-face">
            {video ? (
              <video
                className="messages-media-face-el"
                src={item.url}
                controls
                playsInline
                autoPlay
                aria-label={alt}
              />
            ) : (
              <img
                className="messages-media-face-el"
                src={item.url}
                alt={alt}
              />
            )}
          </div>
        </OsMediaFaceShell>
      ) : null}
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

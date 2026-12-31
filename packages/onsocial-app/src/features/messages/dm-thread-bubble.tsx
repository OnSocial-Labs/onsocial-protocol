'use client';

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { LArrowUpRightIcon } from '@onsocial/ui';
import {
  DM_REPLY_SWIPE_COMMIT_PX,
  dmReplySwipeBlockedTarget,
  dmReplySwipeFrame,
  type DmReplySwipeAxis,
} from '@/features/messages/dm-reply-gesture';

/** Hold long enough to mean the menu, short enough to feel immediate. */
export const DM_MESSAGE_HOLD_MS = 480;

type DmThreadBubbleProps = {
  rowKey: string;
  registerRow?: Ref<HTMLLIElement>;
  day?: string;
  mine: boolean;
  pending: boolean;
  failed: boolean;
  flash: boolean;
  canReply: boolean;
  replyLabel: string;
  onReply: () => void;
  onHold?: () => void;
  children: ReactNode;
};

/**
 * One thread row. Touch swipes the bubble right to reply. A hold, a
 * right-click, or Enter on the bubble opens the message actions. A pointer
 * shows the reply arrow only while the row is hovered or the bubble is focused.
 */
export function DmThreadBubble({
  rowKey,
  registerRow,
  day,
  mine,
  pending,
  failed,
  flash,
  canReply,
  replyLabel,
  onReply,
  onHold,
  children,
}: DmThreadBubbleProps) {
  const [offset, setOffset] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const gesture = useRef({
    pointerId: -1,
    startX: 0,
    startY: 0,
    axis: null as DmReplySwipeAxis,
    dragged: false,
  });
  const suppressClick = useRef(false);
  const holdTimer = useRef<number | null>(null);
  const held = useRef(false);
  const holdOrigin = useRef({ x: 0, y: 0 });

  const clearHold = () => {
    if (holdTimer.current != null) {
      window.clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  };

  useEffect(() => () => clearHold(), []);

  const resetGesture = () => {
    gesture.current.pointerId = -1;
    gesture.current.axis = null;
    gesture.current.dragged = false;
    setSwiping(false);
    setOffset(0);
  };

  const markHeld = () => {
    if (!onHold) return;
    held.current = true;
    suppressClick.current = true;
    clearHold();
  };

  const openHold = () => {
    if (!onHold) return;
    markHeld();
    onHold();
  };

  const onPointerDown = (event: PointerEvent<HTMLLIElement>) => {
    if (!event.isPrimary) return;
    if (dmReplySwipeBlockedTarget(event.target)) return;
    held.current = false;
    holdOrigin.current = { x: event.clientX, y: event.clientY };
    if (onHold) {
      clearHold();
      holdTimer.current = window.setTimeout(markHeld, DM_MESSAGE_HOLD_MS);
    }
    if (!canReply || event.pointerType === 'mouse') return;
    const g = gesture.current;
    g.pointerId = event.pointerId;
    g.startX = event.clientX;
    g.startY = event.clientY;
    g.axis = null;
    g.dragged = false;
  };

  const onPointerMove = (event: PointerEvent<HTMLLIElement>) => {
    const g = gesture.current;
    if (
      holdTimer.current != null &&
      (Math.abs(event.clientX - holdOrigin.current.x) > 8 ||
        Math.abs(event.clientY - holdOrigin.current.y) > 8)
    ) {
      clearHold();
    }
    if (g.pointerId !== event.pointerId) return;
    const frame = dmReplySwipeFrame(
      {
        dx: event.clientX - g.startX,
        dy: event.clientY - g.startY,
        axis: g.axis,
      },
      'move'
    );
    g.axis = frame.axis;
    if (frame.axis === 'y' || frame.axis === 'x') clearHold();
    if (frame.axis === 'y') {
      resetGesture();
      return;
    }
    if (frame.axis !== 'x') return;
    g.dragged = true;
    const el = event.currentTarget;
    try {
      if (!el.hasPointerCapture(event.pointerId)) {
        el.setPointerCapture(event.pointerId);
      }
    } catch {
      // A synthetic pointer has nothing to capture; the element still
      // receives the rest of the gesture.
    }
    setSwiping(true);
    setOffset(frame.offset);
  };

  const finishGesture = (
    event: PointerEvent<HTMLLIElement>,
    allowCommit: boolean
  ) => {
    clearHold();
    if (held.current) {
      suppressClick.current = true;
      resetGesture();
      onHold?.();
      return;
    }
    const g = gesture.current;
    if (g.pointerId !== event.pointerId) return;
    const frame = dmReplySwipeFrame(
      {
        dx: event.clientX - g.startX,
        dy: event.clientY - g.startY,
        axis: g.axis,
      },
      'end'
    );
    if (g.dragged) suppressClick.current = true;
    resetGesture();
    if (allowCommit && frame.commit) onReply();
  };

  const onBubbleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onHold) return;
    if (event.target !== event.currentTarget) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onHold();
  };

  const rowClass = [
    'messages-bubble-row',
    mine ? 'is-mine' : '',
    swiping ? 'is-reply-swiping' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const bubbleClass = [
    'messages-bubble',
    mine ? 'is-mine' : '',
    pending ? 'is-pending' : '',
    failed ? 'is-failed' : '',
    flash ? 'is-quote-flash' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <li
      ref={registerRow}
      data-dm-row-key={rowKey}
      data-dm-day={day || undefined}
      className={rowClass}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => finishGesture(event, true)}
      onPointerCancel={(event) => finishGesture(event, false)}
      onContextMenu={(event) => {
        if (!onHold) return;
        event.preventDefault();
        openHold();
      }}
      onClickCapture={(event) => {
        if (!suppressClick.current) return;
        suppressClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {canReply ? (
        <span
          className="messages-bubble-swipe-hint"
          aria-hidden="true"
          style={{
            opacity: Math.min(1, offset / DM_REPLY_SWIPE_COMMIT_PX),
          }}
        >
          <LArrowUpRightIcon />
        </span>
      ) : null}
      <div
        className={bubbleClass}
        tabIndex={onHold ? 0 : -1}
        onKeyDown={onBubbleKey}
        style={
          offset > 0
            ? { transform: `translate3d(${offset}px, 0, 0)` }
            : undefined
        }
      >
        {children}
        {canReply ? (
          <button
            type="button"
            className="messages-bubble-reply"
            aria-label={replyLabel}
            onClick={onReply}
          >
            <LArrowUpRightIcon />
          </button>
        ) : null}
      </div>
    </li>
  );
}

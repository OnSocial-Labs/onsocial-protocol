'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckIcon,
  ExclamationTriangleIcon,
  ExternalLinkIcon,
  InformationCircleIcon,
  MultiplyIcon,
  PulsingDots,
} from '@onsocial/ui';
import { useToastDismissTimer } from '@/hooks/use-toast-dismiss-timer';
import { useToastSheetClearance } from '@/hooks/use-toast-sheet-clearance';

export type TransactionFeedback = {
  type: 'success' | 'error' | 'pending' | 'info';
  msg: string;
  /** Optional bold line above the message. Absent types stay one line. */
  title?: string;
  /** Session setup: wallet = sheet open; chain = gift or grant confirm. */
  pendingPhase?: 'wallet' | 'chain';
  /** Nearblocks tx link — icon only; omit when an in-app action is shown. */
  explorerHref?: string | null;
  /** In-app retry / continue — text control under the message. */
  onAction?: () => void;
  actionLabel?: string | null;
};

const DISMISS_MS = { success: 3500, error: 7000, info: 3500 } as const;

function ToastStatusIcon({ type }: { type: TransactionFeedback['type'] }) {
  if (type === 'success') {
    return (
      <CheckIcon
        className="app-tx-toast-icon app-tx-toast-icon--success"
        aria-hidden
      />
    );
  }
  if (type === 'pending') {
    return (
      <PulsingDots
        size="sm"
        className="app-tx-toast-pending-dots"
        label="Confirming"
      />
    );
  }
  if (type === 'info') {
    return (
      <InformationCircleIcon
        className="app-tx-toast-icon app-tx-toast-icon--info"
        aria-hidden
      />
    );
  }
  return (
    <ExclamationTriangleIcon
      className="app-tx-toast-icon app-tx-toast-icon--error"
      aria-hidden
    />
  );
}

export function TransactionFeedbackToast({
  result,
  onClose,
}: {
  result: TransactionFeedback | null;
  onClose: () => void;
}) {
  const onCloseRef = useRef(onClose);
  const restoreRef = useRef<HTMLElement | null>(null);
  const swipeRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const canDismiss = Boolean(result && result.type !== 'pending');
  const dismissMs =
    result && result.type !== 'pending'
      ? result.onAction || result.type === 'error'
        ? DISMISS_MS.error
        : DISMISS_MS[result.type]
      : 0;
  const { paused, barRef, hostRef, pauseProps } = useToastDismissTimer({
    active: canDismiss,
    durationMs: dismissMs,
    resetKey: result ? `${result.type}:${result.msg}` : '',
    onDone: () => onCloseRef.current(),
  });

  const sessionSetup = Boolean(result?.pendingPhase);
  const anchorRef = useToastSheetClearance(Boolean(result) && !sessionSetup);

  useEffect(() => {
    if (!result) return;
    const active = document.activeElement;
    restoreRef.current =
      typeof HTMLElement !== 'undefined' &&
      active instanceof HTMLElement &&
      active !== document.body
        ? active
        : null;
  }, [result]);

  if (typeof document === 'undefined' || !result) return null;

  const close = () => {
    const restore = restoreRef.current;
    onClose();
    if (restore && document.contains(restore)) {
      restore.focus({ preventScroll: true });
    }
  };

  const runAction = () => {
    const action = result.onAction;
    close();
    action?.();
  };

  return createPortal(
    <div
      ref={anchorRef}
      className={`app-tx-toast-anchor${sessionSetup ? ' is-session-setup' : ''}`}
      role="presentation"
    >
      <div
        ref={hostRef}
        className={`app-tx-toast is-${result.type}${paused ? ' is-paused' : ''}`}
        role={result.type === 'error' ? 'alert' : 'status'}
        aria-live={result.type === 'error' ? 'assertive' : 'polite'}
        {...pauseProps}
        onPointerDown={(event) => {
          pauseProps.onPointerDown(event);
          swipeRef.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={(event) => {
          pauseProps.onPointerUp(event);
          const start = swipeRef.current;
          swipeRef.current = null;
          if (!start || result.type === 'pending') return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (dy > 36 && Math.abs(dy) > Math.abs(dx)) close();
        }}
      >
        <div className="app-tx-toast-row">
          <div className="app-tx-toast-icon-wrap">
            <ToastStatusIcon type={result.type} />
          </div>
          <div className="app-tx-toast-copy">
            {result.title ? (
              <span className="app-tx-toast-title">{result.title}</span>
            ) : null}
            <span className="app-tx-toast-message">{result.msg}</span>
            {result.onAction && result.actionLabel ? (
              <button
                type="button"
                className="app-tx-toast-action"
                onClick={runAction}
              >
                {result.actionLabel}
              </button>
            ) : null}
          </div>
          {result.explorerHref ? (
            <a
              className="app-tx-toast-explorer"
              href={result.explorerHref}
              target="_blank"
              rel="noreferrer"
              aria-label="View transaction"
              title="View transaction"
            >
              <ExternalLinkIcon
                className="app-tx-toast-explorer-icon"
                aria-hidden
              />
            </a>
          ) : null}
          {result.type === 'pending' ? null : (
            <button
              type="button"
              className="app-tx-toast-close"
              onClick={close}
              aria-label="Dismiss"
            >
              <MultiplyIcon className="app-tx-toast-close-icon" aria-hidden />
            </button>
          )}
        </div>
        {result.type === 'pending' ? null : (
          <div
            ref={barRef}
            className={`app-tx-toast-progress app-tx-toast-progress--${result.type}`}
            aria-hidden
          />
        )}
      </div>
    </div>,
    document.body
  );
}

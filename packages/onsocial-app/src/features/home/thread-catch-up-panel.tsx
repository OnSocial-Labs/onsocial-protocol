'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { OsChromeWhisper } from '@/components/chrome/os-chrome-whisper';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { OsSheetAction, OsSheetActions, PulsingDots } from '@onsocial/ui';
import {
  REPLY_PAGE_ERROR,
  REPLY_UNAVAILABLE,
  REPLY_UNREACHABLE,
  THREAD_CATCH_UP_EMPTY,
  THREAD_CATCH_UP_ERROR,
  THREAD_CATCH_UP_REGION_ID,
  requestThreadSummary,
  type ThreadCatchUpBullet,
} from '@/features/home/thread-catch-up';

export type ThreadCatchUpPhase = 'loading' | 'ready' | 'empty' | 'error';

const SWIPE_UP_PX = 48;

export function isCatchUpSwipeUp(
  start: { x: number; y: number },
  end: { x: number; y: number }
): boolean {
  const dx = Math.abs(end.x - start.x);
  const dy = start.y - end.y;
  return dy >= SWIPE_UP_PX && dx < SWIPE_UP_PX;
}

export function useThreadCatchUp(input: {
  author: string;
  postId: string;
  enabled: boolean;
  viewerAccountId?: string | null;
  onOpen?: () => void;
}) {
  const { author, postId, enabled, viewerAccountId, onOpen } = input;
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<ThreadCatchUpPhase>('loading');
  const [bullets, setBullets] = useState<ThreadCatchUpBullet[]>([]);
  const [threadKey, setThreadKey] = useState(`${author}\0${postId}`);
  const abortRef = useRef<AbortController | null>(null);
  const requestRef = useRef(0);
  const nextThreadKey = `${author}\0${postId}`;
  if (threadKey !== nextThreadKey || (!enabled && open)) {
    if (threadKey !== nextThreadKey) setThreadKey(nextThreadKey);
    setOpen(false);
    setPhase('loading');
    setBullets([]);
  }

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const collapse = useCallback(() => {
    stop();
    requestRef.current += 1;
    setOpen(false);
  }, [stop]);

  const load = useCallback(async () => {
    stop();
    const requestId = ++requestRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('loading');
    setBullets([]);
    try {
      const result = await requestThreadSummary(
        author,
        postId,
        controller.signal,
        viewerAccountId
      );
      if (requestId !== requestRef.current) return;
      if (!result.ok) {
        setPhase('error');
        return;
      }
      setBullets(result.bullets);
      setPhase(result.bullets.length === 0 ? 'empty' : 'ready');
    } catch {
      if (controller.signal.aborted) return;
      if (requestId !== requestRef.current) return;
      setPhase('error');
    }
  }, [author, postId, viewerAccountId, stop]);

  const toggle = useCallback(() => {
    if (open) {
      collapse();
      return;
    }
    onOpen?.();
    setOpen(true);
    void load();
  }, [open, collapse, load, onOpen]);

  const retry = useCallback(() => {
    if (!open) setOpen(true);
    void load();
  }, [open, load]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [threadKey]);

  return {
    open: enabled && open,
    phase,
    bullets,
    toggle,
    retry,
    collapse,
  };
}

/**
 * Same commit pill as the composer Post button
 * (`guild-composer-header-post` + `os-header-commit`).
 */
export const THREAD_CATCH_UP_CHIP_CLASS =
  'guild-composer-toolbar-post guild-composer-header-post os-header-commit thread-catch-up-chip';

const ThreadCatchUpHeaderHostContext = createContext<HTMLElement | null>(null);

/** Sheet header slot. The panel portals the chip here so the sheet does not own summary state. */
export function ThreadCatchUpHeaderHost({
  host,
  children,
}: PropsWithChildren<{
  host: HTMLElement | null;
}>) {
  return (
    <ThreadCatchUpHeaderHostContext.Provider value={host}>
      {children}
    </ThreadCatchUpHeaderHostContext.Provider>
  );
}

export function ThreadCatchUpHeaderSlot({ children }: { children: ReactNode }) {
  const host = useContext(ThreadCatchUpHeaderHostContext);
  if (!host) return null;
  return createPortal(children, host);
}

export function ThreadCatchUpChip({
  expanded,
  pending = false,
  disabled = false,
  onToggle,
}: {
  expanded: boolean;
  pending?: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <OsSheetActions
      layout="row-compact"
      size="sm"
      tone="frosted-primary"
      borderless
      className={THREAD_CATCH_UP_CHIP_CLASS}
    >
      <OsSheetAction
        type="button"
        variant="primary"
        ready={!disabled}
        pending={pending}
        pendingLabel="Summarizing"
        disabled={disabled}
        aria-expanded={expanded}
        aria-controls={THREAD_CATCH_UP_REGION_ID}
        onClick={onToggle}
      >
        Catch me up
      </OsSheetAction>
    </OsSheetActions>
  );
}

export function ThreadCatchUpPanel({
  phase,
  bullets,
  onRetry,
  onCollapse,
  onCite,
  citeNote = null,
  pendingReplyId = null,
  onCiteRetry,
}: {
  phase: ThreadCatchUpPhase;
  bullets: readonly ThreadCatchUpBullet[];
  onRetry: () => void;
  onCollapse: () => void;
  onCite: (bullet: ThreadCatchUpBullet) => void;
  citeNote?: 'unavailable' | 'unreachable' | 'error' | null;
  pendingReplyId?: string | null;
  onCiteRetry?: () => void;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    node.scrollIntoView({
      block: 'start',
      behavior: reduced ? 'auto' : 'smooth',
    });
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    startRef.current = { x: event.clientX, y: event.clientY };
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    const start = startRef.current;
    startRef.current = null;
    if (!start) return;
    if (isCatchUpSwipeUp(start, { x: event.clientX, y: event.clientY })) {
      onCollapse();
    }
  };

  return (
    <section
      ref={ref}
      id={THREAD_CATCH_UP_REGION_ID}
      className="thread-catch-up-panel"
      role="region"
      aria-label="Catch me up"
      aria-busy={phase === 'loading' || undefined}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        startRef.current = null;
      }}
    >
      {citeNote === 'unavailable' ? (
        <OsChromeWhisper role="status">{REPLY_UNAVAILABLE}</OsChromeWhisper>
      ) : null}
      {citeNote === 'unreachable' ? (
        <OsChromeWhisper role="status">{REPLY_UNREACHABLE}</OsChromeWhisper>
      ) : null}
      {citeNote === 'error' ? (
        <div className="thread-catch-up-status">
          <p>{REPLY_PAGE_ERROR}</p>
          <OsEmptyAction onClick={onCiteRetry}>Try again</OsEmptyAction>
        </div>
      ) : null}
      {phase === 'loading' ? (
        <div className="thread-catch-up-shimmer">
          <p className="sr-only">Summarizing the thread</p>
          <span className="standing-row-shimmer standing-row-shimmer-line" />
          <span className="standing-row-shimmer standing-row-shimmer-line" />
          <span className="standing-row-shimmer standing-row-shimmer-line thread-catch-up-shimmer-short" />
        </div>
      ) : null}

      {phase === 'error' ? (
        <div className="thread-catch-up-status">
          <p>{THREAD_CATCH_UP_ERROR}</p>
          <OsEmptyAction onClick={onRetry}>Try again</OsEmptyAction>
        </div>
      ) : null}

      {phase === 'empty' ? (
        <p className="thread-catch-up-status">{THREAD_CATCH_UP_EMPTY}</p>
      ) : null}

      {phase === 'ready' ? (
        <ul className="thread-catch-up-list">
          {bullets.slice(0, 3).map((bullet) => {
            const pending = pendingReplyId === bullet.replyId;
            return (
              <li
                key={`${bullet.replyId}:${bullet.text}`}
                className="thread-catch-up-item"
              >
                <span className="thread-catch-up-text">{bullet.text}</span>
                <button
                  type="button"
                  className="os-surface-chip thread-catch-up-author"
                  disabled={pending}
                  aria-busy={pending || undefined}
                  onClick={() => onCite(bullet)}
                >
                  {pending ? (
                    <PulsingDots size="sm" label="Opening reply" />
                  ) : (
                    `@${bullet.author}`
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

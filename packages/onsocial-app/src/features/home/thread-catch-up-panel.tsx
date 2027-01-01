'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type PropsWithChildren,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import type { PostRow } from '@onsocial/sdk';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { usePersonPeek } from '@/components/profile/person-peek-host';
import { personPeekTargetFromAuthorProfile } from '@/lib/person-peek-target';
import {
  prefetchPostAuthorProfiles,
  type PostAuthorProfile,
} from '@/hooks/use-post-author-profiles';
import type { ProfileKind } from '@onsocial/sdk';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { displayName } from '@/lib/profile-display';
import { splitPostRichText } from '@/features/home/post-rich-segments';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import {
  OsSheetAction,
  OsSheetActions,
  PulsingDots,
  SheetHeader,
  osNoticeCardClassName,
  useOsReveal,
} from '@onsocial/ui';
import {
  REPLY_PAGE_ERROR,
  THREAD_CATCH_UP_AI_LABEL,
  THREAD_CATCH_UP_CLOSE,
  THREAD_CATCH_UP_ERROR,
  THREAD_CATCH_UP_HEADING,
  THREAD_CATCH_UP_LOADING,
  THREAD_CATCH_UP_REGION_ID,
  catchUpMentionAccountIds,
  catchUpPieceChipVisible,
  catchUpRootTextLength,
  catchUpScopeLabel,
  requestThreadSummary,
  type CatchUpSummaryScope,
  type ThreadCatchUpBullet,
} from '@/features/home/thread-catch-up';

export interface ThreadCatchUpProfile {
  displayName?: string | null;
  avatarUrl?: string | null;
  kind?: ProfileKind | null;
  bio?: string | null;
  industry?: string | null;
}

export type ThreadCatchUpPhase = 'loading' | 'ready';

/** Bullet prose — @mentions resolve to display names; tap opens PersonPeek. */
export function CatchUpBulletText({
  text,
  profiles,
  /** Inside a cite `<button>` row — use link role so peeks stay valid HTML. */
  mentionAs = 'button',
}: {
  text: string;
  profiles?: Readonly<Record<string, ThreadCatchUpProfile | undefined>>;
  mentionAs?: 'button' | 'link';
}) {
  const { openPersonPeek } = usePersonPeek();
  return (
    <>
      {splitPostRichText(text).map((segment, index) => {
        if (segment.type === 'mention') {
          const accountId = segment.accountId.trim() || segment.value.slice(1);
          const profile = profiles?.[accountId];
          const label = displayName(accountId, profile?.displayName);
          const openPeek = (event: { stopPropagation: () => void }) => {
            event.stopPropagation();
            void prefetchPostAuthorProfiles([accountId]);
            const seeded: PostAuthorProfile = {
              accountId,
              displayName: profile?.displayName?.trim() ?? '',
              avatarUrl: profile?.avatarUrl ?? null,
              kind: profile?.kind ?? null,
              bio: profile?.bio ?? null,
              industry: profile?.industry ?? null,
            };
            openPersonPeek(personPeekTargetFromAuthorProfile(seeded));
          };
          if (mentionAs === 'link') {
            return (
              <span
                key={`m-${index}`}
                role="link"
                tabIndex={0}
                className="os-mention"
                onClick={openPeek}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  openPeek(event);
                }}
              >
                {label}
              </span>
            );
          }
          return (
            <button
              key={`m-${index}`}
              type="button"
              className="os-mention"
              onClick={openPeek}
            >
              {label}
            </button>
          );
        }
        if (segment.type === 'text') {
          return <span key={`t-${index}`}>{segment.value}</span>;
        }
        // Catch me up prompt bans hashtags/urls/tickers — keep tokens readable.
        return <span key={`x-${index}`}>{segment.value}</span>;
      })}
    </>
  );
}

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
  /** Default `thread`. Readers pass `piece`. */
  scope?: CatchUpSummaryScope;
  onOpen?: () => void;
  /** Fail toast — panel closes; Catch me up is the retry. */
  onError?: (message: string) => void;
}) {
  const {
    author,
    postId,
    enabled,
    viewerAccountId,
    scope = 'thread',
    onOpen,
    onError,
  } = input;
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<ThreadCatchUpPhase>('loading');
  const [bullets, setBullets] = useState<ThreadCatchUpBullet[]>([]);
  const [replyCount, setReplyCount] = useState<number | null>(null);
  const [postOnly, setPostOnly] = useState(false);
  const [threadKey, setThreadKey] = useState(`${scope}\0${author}\0${postId}`);
  const abortRef = useRef<AbortController | null>(null);
  const requestRef = useRef(0);
  const nextThreadKey = `${scope}\0${author}\0${postId}`;
  if (threadKey !== nextThreadKey || (!enabled && open)) {
    if (threadKey !== nextThreadKey) setThreadKey(nextThreadKey);
    setOpen(false);
    setPhase('loading');
    setBullets([]);
    setReplyCount(null);
    setPostOnly(false);
  }

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  /** The chip that opened the summary gets focus back when it closes. */
  const openerRef = useRef<HTMLElement | null>(null);
  const restoreFocusRef = useRef(false);
  useEffect(() => {
    if (open || !restoreFocusRef.current) return;
    restoreFocusRef.current = false;
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }, [open]);

  const collapse = useCallback(() => {
    stop();
    requestRef.current += 1;
    restoreFocusRef.current = true;
    setOpen(false);
  }, [stop]);

  const fail = useCallback(() => {
    onError?.(THREAD_CATCH_UP_ERROR);
    stop();
    requestRef.current += 1;
    restoreFocusRef.current = true;
    setOpen(false);
    setPhase('loading');
    setBullets([]);
    setReplyCount(null);
    setPostOnly(false);
  }, [onError, stop]);

  const load = useCallback(async () => {
    stop();
    const requestId = ++requestRef.current;
    setPostOnly(false);
    setPhase('loading');
    setBullets([]);
    setReplyCount(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await requestThreadSummary(
        author,
        postId,
        controller.signal,
        viewerAccountId,
        scope
      );
      if (requestId !== requestRef.current) return;
      if (!result.ok) {
        fail();
        return;
      }
      // Zero bullets is a model miss — toast and close, never empty theatre.
      if (result.bullets.length === 0) {
        fail();
        return;
      }
      setBullets(result.bullets);
      setReplyCount(scope === 'piece' ? 0 : result.replyCount);
      setPostOnly(
        scope === 'piece' || result.replyCount == null || result.replyCount <= 0
      );
      setPhase('ready');
    } catch {
      if (controller.signal.aborted) return;
      if (requestId !== requestRef.current) return;
      fail();
    }
  }, [author, postId, viewerAccountId, scope, stop, fail]);

  const toggle = useCallback(
    (opener?: HTMLElement | null) => {
      if (open) {
        collapse();
        return;
      }
      openerRef.current = opener ?? null;
      onOpen?.();
      setOpen(true);
      void load();
    },
    [open, collapse, load, onOpen]
  );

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
    replyCount,
    postOnly,
    piece: scope === 'piece',
    toggle,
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
  onToggle,
}: {
  /** While open the panel owns dismiss; the chip keeps its seat. */
  expanded: boolean;
  onToggle: (opener: HTMLElement) => void;
}) {
  const hidden = expanded;
  return (
    <OsSheetActions
      layout="row-compact"
      size="sm"
      tone="frosted-primary"
      borderless
      className={`${THREAD_CATCH_UP_CHIP_CLASS}${hidden ? ' is-reader-open' : ''}`}
      aria-hidden={hidden || undefined}
    >
      <OsSheetAction
        type="button"
        variant="primary"
        ready={!hidden}
        disabled={hidden}
        tabIndex={hidden ? -1 : undefined}
        aria-expanded={expanded}
        aria-controls={THREAD_CATCH_UP_REGION_ID}
        onClick={(event) => onToggle(event.currentTarget)}
      >
        {THREAD_CATCH_UP_HEADING}
      </OsSheetAction>
    </OsSheetActions>
  );
}

/**
 * Loading height is the closed seat. Settled copy is the open seat.
 * `useOsReveal` writes the px vars; `.is-open` runs the shared height ease.
 */
function useCatchUpMainReveal(phase: ThreadCatchUpPhase, contentKey: string) {
  const {
    hostRef,
    clipRef: clipElementRef,
    innerRef: innerElementRef,
    measure,
  } = useOsReveal<HTMLDivElement>();
  const clipRef = clipElementRef as RefObject<HTMLDivElement | null>;
  const innerRef = innerElementRef as RefObject<HTMLDivElement | null>;
  const reservedRef = useRef<number | null>(null);

  const sync = useCallback(() => {
    const inner = innerRef.current;
    if (!inner) return;
    const full = Math.ceil(inner.scrollHeight);
    if (full <= 0) return;
    if (phase === 'loading') {
      reservedRef.current = full;
      measure({ closedPx: full });
      return;
    }
    measure({ closedPx: reservedRef.current ?? full });
  }, [innerRef, measure, phase]);

  useLayoutEffect(() => {
    sync();
  }, [sync, contentKey]);

  useEffect(() => {
    const inner = innerRef.current;
    if (!inner || typeof ResizeObserver === 'undefined') return;
    let last = 0;
    const observer = new ResizeObserver(() => {
      const next = Math.ceil(inner.scrollHeight);
      if (next === last) return;
      last = next;
      sync();
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, [innerRef, sync]);

  return {
    hostRef,
    clipRef,
    innerRef,
    settled: phase !== 'loading',
  };
}

export function ThreadCatchUpPanel({
  phase,
  bullets,
  onCollapse,
  onCite,
  citeNote = null,
  pendingReplyId = null,
  onCiteRetry,
  profiles,
  replyCount = null,
  postOnly = false,
  piece = false,
}: {
  phase: ThreadCatchUpPhase;
  bullets: readonly ThreadCatchUpBullet[];
  onCollapse: () => void;
  /** Thread cites only — omit for piece skim. */
  onCite?: (bullet: ThreadCatchUpBullet) => void;
  citeNote?: 'error' | null;
  pendingReplyId?: string | null;
  onCiteRetry?: () => void;
  profiles?: Readonly<Record<string, ThreadCatchUpProfile | undefined>>;
  replyCount?: number | null;
  postOnly?: boolean;
  /** Reader piece mode — scope label ignores reply count. */
  piece?: boolean;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const contentKey = `${phase}:${bullets
    .slice(0, 3)
    .map((bullet) => `${bullet.replyId}\0${bullet.text}`)
    .join('\n')}`;
  const { hostRef, clipRef, innerRef, settled } = useCatchUpMainReveal(
    phase,
    contentKey
  );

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
    // The chip is hidden while open, so focus moves into the summary.
    node.focus({ preventScroll: true });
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

  const scopeLabel =
    phase === 'loading'
      ? ''
      : catchUpScopeLabel({ replyCount, postOnly, piece });
  const showCoverage = Boolean(scopeLabel);
  const showAiLabel = phase !== 'loading';

  return (
    <section
      ref={ref}
      id={THREAD_CATCH_UP_REGION_ID}
      className={`${osNoticeCardClassName} thread-catch-up-panel`}
      role="region"
      tabIndex={-1}
      aria-label={THREAD_CATCH_UP_HEADING}
      aria-busy={phase === 'loading' || undefined}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        startRef.current = null;
      }}
    >
      <SheetHeader
        className="thread-catch-up-header"
        title={THREAD_CATCH_UP_HEADING}
        titleId="thread-catch-up-title"
        onClose={onCollapse}
        closeAriaLabel={THREAD_CATCH_UP_CLOSE}
      />
      {citeNote === 'error' ? (
        <OsChromeListAlert message={REPLY_PAGE_ERROR} onRetry={onCiteRetry} />
      ) : null}
      <div className="thread-catch-up-main">
        <div
          ref={hostRef}
          className={settled ? 'os-reveal is-open' : 'os-reveal'}
        >
          <div ref={clipRef} className="os-reveal-clip">
            <div ref={innerRef} className="os-reveal-inner">
              {phase === 'loading' ? (
                <>
                  {/* Shimmer is the visible wait; status is AT-only. */}
                  <p className="sr-only" role="status">
                    {THREAD_CATCH_UP_LOADING}
                  </p>
                  <div className="thread-catch-up-shimmer" aria-hidden="true">
                    <span className="standing-row-shimmer standing-row-shimmer-line" />
                    <span className="standing-row-shimmer standing-row-shimmer-line" />
                    <span className="standing-row-shimmer standing-row-shimmer-line thread-catch-up-shimmer-short" />
                  </div>
                </>
              ) : null}

              {phase === 'ready' ? (
                <ul
                  className={`thread-catch-up-list${
                    piece ? ' is-piece' : ''
                  }${pendingReplyId ? ' is-citing' : ''}`}
                >
                  {bullets.slice(0, 3).map((bullet) => {
                    if (piece) {
                      return (
                        <li
                          key={`${bullet.replyId}:${bullet.text}`}
                          className="thread-catch-up-item thread-catch-up-item--piece"
                        >
                          <span className="thread-catch-up-text">
                            <CatchUpBulletText
                              text={bullet.text}
                              profiles={profiles}
                            />
                          </span>
                        </li>
                      );
                    }
                    const pending = pendingReplyId === bullet.replyId;
                    const canCite =
                      Boolean(onCite) && !pending && !pendingReplyId;
                    const profile = profiles?.[bullet.author];
                    const name = displayName(
                      bullet.author,
                      profile?.displayName
                    );
                    const citeLabel = pending
                      ? 'Opening reply'
                      : `Open reply from ${name}: ${bullet.text}`;
                    const handleLabel = `@${bullet.author}`;
                    const body = (
                      <>
                        <span className="thread-catch-up-byline">
                          <AccountAvatar
                            accountId={bullet.author}
                            kind={profile?.kind}
                            size="sm"
                            priority="eager"
                            src={profile?.avatarUrl ?? null}
                            fallbackInitial={name}
                          />
                          <span className="post-identity-inline-cluster">
                            <span className="post-identity-name-cluster">
                              <span className="post-identity-name-wrap">
                                <span
                                  className="post-identity-name"
                                  title={name}
                                >
                                  {name}
                                </span>
                              </span>
                            </span>
                            <span
                              className="post-identity-handle"
                              title={handleLabel}
                            >
                              {handleLabel}
                            </span>
                            {pending ? (
                              <PulsingDots size="sm" label="Opening reply" />
                            ) : null}
                          </span>
                        </span>
                        <span className="thread-catch-up-text">
                          <CatchUpBulletText
                            text={bullet.text}
                            profiles={profiles}
                            mentionAs={onCite ? 'link' : 'button'}
                          />
                        </span>
                      </>
                    );
                    if (!onCite) {
                      return (
                        <li
                          key={`${bullet.replyId}:${bullet.text}`}
                          className="thread-catch-up-item"
                        >
                          {body}
                        </li>
                      );
                    }
                    return (
                      <li
                        key={`${bullet.replyId}:${bullet.text}`}
                        className="thread-catch-up-item"
                      >
                        <button
                          type="button"
                          className={`thread-catch-up-cite${
                            pending ? ' is-pending' : ''
                          }`}
                          disabled={pending}
                          aria-busy={pending || undefined}
                          aria-label={citeLabel}
                          onClick={() => {
                            if (!canCite) return;
                            onCite(bullet);
                          }}
                        >
                          {body}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <p
        className="thread-catch-up-trust"
        aria-hidden={phase === 'loading' || undefined}
      >
        <span
          className={showCoverage ? undefined : 'thread-catch-up-trust-reserve'}
        >
          {showCoverage ? scopeLabel : '\u00a0'}
        </span>
        <span
          className={
            showAiLabel ? 'thread-catch-up-ai' : 'thread-catch-up-trust-reserve'
          }
        >
          {showAiLabel ? THREAD_CATCH_UP_AI_LABEL : '\u00a0'}
        </span>
      </p>
    </section>
  );
}

/**
 * Article / writing reader Catch me up — always piece scope.
 * Chip for the header actions; panel above the essay body.
 */
export function useArticleReaderCatchUp(input: {
  post: PostRow | null | undefined;
  open: boolean;
}) {
  const { post, open } = input;
  const { accountId } = useAppWallet();
  const { setTxResult } = useAppTransactionFeedback();
  const rootTextLength = catchUpRootTextLength(post?.value);
  const showCatchUp = catchUpPieceChipVisible({
    ready: open && Boolean(post),
    post: post ?? null,
    rootTextLength,
  });
  const catchUp = useThreadCatchUp({
    author: post?.accountId ?? '',
    postId: post?.postId ?? '',
    enabled: showCatchUp,
    scope: 'piece',
    viewerAccountId: accountId,
    onError: (message) => setTxResult({ type: 'error', msg: message }),
  });
  // Piece list has no author bylines — only resolve @mentions in the prose.
  const catchUpAuthorIds = useMemo(() => {
    if (!catchUp.open) return [];
    return catchUpMentionAccountIds(
      catchUp.bullets.map((bullet) => bullet.text)
    );
  }, [catchUp.open, catchUp.bullets]);
  const catchUpProfiles = usePostAuthorProfiles(catchUpAuthorIds);

  // Panel owns dismiss — keep the pill’s seat so ⋮ does not jump.
  const chip = showCatchUp ? (
    <ThreadCatchUpChip expanded={catchUp.open} onToggle={catchUp.toggle} />
  ) : null;

  const panel =
    showCatchUp && catchUp.open ? (
      <ThreadCatchUpPanel
        phase={catchUp.phase}
        bullets={catchUp.bullets}
        profiles={catchUpProfiles}
        replyCount={catchUp.replyCount}
        postOnly={catchUp.postOnly}
        piece
        onCollapse={catchUp.collapse}
      />
    ) : null;

  return { chip, panel, open: catchUp.open };
}

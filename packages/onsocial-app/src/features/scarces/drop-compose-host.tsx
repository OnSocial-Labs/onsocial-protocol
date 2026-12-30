'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { usePathname } from 'next/navigation';
import type { PostRow } from '@onsocial/sdk';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  ComposerSheet,
  type ComposerDropDraft,
  type ComposerSubmit,
} from '@/features/guilds/guild-composer-sheet';
import {
  COMPOSER_PERSONAL_TARGET,
  useComposerFeedTargets,
} from '@/features/guilds/use-composer-feed-targets';
import { submitPersonalPost } from '@/features/home/submit-personal-post';
import {
  clearDropComposeDraft,
  isDropComposeDraftReady,
  peekDropComposeDraft,
  subscribeDropComposeDraft,
  takeDropComposeDraft,
  type DropComposeDraft,
} from '@/features/scarces/drop-compose-draft';
import {
  dispatchGuildPostConfirmed,
  submitGuildRootPost,
} from '@/features/scarces/submit-guild-drop-post';
import { useOnSocialWriter } from '@/hooks/use-onsocial-writer';
import { createAppCache } from '@/lib/app-cache';
import { isPersonalPostDeleted } from '@/features/home/personal-post-delete';
import { postKey } from '@/lib/post-display';
import { useComposeFailure } from '@/hooks/use-compose-failure';
import { SHEET_Z } from '@/lib/sheet-z';

function draftToComposer(draft: DropComposeDraft): ComposerDropDraft {
  return {
    ...(draft.collectionId ? { collectionId: draft.collectionId } : {}),
    ...(draft.tokenId ? { tokenId: draft.tokenId } : {}),
    title: draft.title,
    ...(draft.mediaUrl ? { mediaUrl: draft.mediaUrl } : {}),
    ...(draft.mediumKind ? { mediumKind: draft.mediumKind } : {}),
    ...(draft.sourcePostPath ? { sourcePostPath: draft.sourcePostPath } : {}),
  };
}

function guildIdFromPath(pathname: string | null): string | null {
  if (!pathname) return null;
  const match = pathname.match(/^\/groups\/([^/]+)/);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]).trim() || null;
  } catch {
    return match[1].trim() || null;
  }
}

/**
 * Global host for “Post this Drop” / resale announce — opens the composer with
 * Public or a joined guild as destination. Collection or token embed on both.
 */
export function DropComposeHost() {
  const pathname = usePathname();
  const { isConnected, connect, accountId } = useAppWallet();
  const { withClient } = useOnSocialWriter();
  const { trackTransaction } = useAppTransactionFeedback();
  const reportFailure = useComposeFailure();
  const draft = useSyncExternalStore(
    subscribeDropComposeDraft,
    peekDropComposeDraft,
    () => null
  );
  const [openDraft, setOpenDraft] = useState<DropComposeDraft | null>(null);
  const [pending, setPending] = useState(false);
  const [needsDrop, setNeedsDrop] = useState(false);
  const [targetId, setTargetId] = useState(COMPOSER_PERSONAL_TARGET);
  const defaultedTargetRef = useRef(false);

  const {
    memberships,
    feedTargetOptions,
    destination,
    selectedSpace,
    guildLoading,
    roomsError,
    resetGuildState,
  } = useComposerFeedTargets({
    active: Boolean(openDraft),
    accountId,
    targetId,
  });

  useEffect(() => {
    if (!draft || openDraft) return;
    const next = takeDropComposeDraft();
    if (!next) return;
    setNeedsDrop(false);
    setOpenDraft(next);
    defaultedTargetRef.current = false;
    const pathGuild = guildIdFromPath(pathname);
    setTargetId(pathGuild ?? COMPOSER_PERSONAL_TARGET);
    resetGuildState();
  }, [draft, openDraft, pathname, resetGuildState]);

  // Once memberships land, prefer the guild you’re viewing (one-shot).
  useEffect(() => {
    if (!openDraft || defaultedTargetRef.current || memberships.length === 0) {
      return;
    }
    const pathGuild = guildIdFromPath(pathname);
    defaultedTargetRef.current = true;
    if (!pathGuild) return;
    if (!memberships.some((row) => row.groupId === pathGuild)) return;
    setTargetId(pathGuild);
  }, [openDraft, memberships, pathname]);

  const handleClose = useCallback(() => {
    if (pending) return;
    setOpenDraft(null);
    clearDropComposeDraft();
    setNeedsDrop(false);
    setTargetId(COMPOSER_PERSONAL_TARGET);
    resetGuildState();
  }, [pending, resetGuildState]);

  const handleSubmit = useCallback(
    async (payload: ComposerSubmit) => {
      if (pending) return;
      const drop = payload.drop;
      if (!isDropComposeDraftReady(drop) && !payload.text.trim()) return;

      if (!isConnected || !accountId) {
        await connect();
        return;
      }

      setNeedsDrop(false);
      setPending(true);
      try {
        const { client } = await withClient();

        if (targetId !== COMPOSER_PERSONAL_TARGET) {
          if (!isDropComposeDraftReady(drop)) {
            setNeedsDrop(true);
            return;
          }
          if (guildLoading || !selectedSpace) return;
          const result = await submitGuildRootPost({
            client,
            accountId,
            groupId: targetId,
            space: selectedSpace,
            payload,
            trackTransaction,
          });
          if (result.optimisticPost) {
            dispatchGuildPostConfirmed({
              groupId: result.groupId,
              post: result.optimisticPost,
            });
          }
          if (result.confirmed) {
            setOpenDraft(null);
            clearDropComposeDraft();
          }
          return result;
        }

        const result = await submitPersonalPost({
          client,
          accountId,
          mode: 'post',
          target: null,
          payload,
          trackTransaction,
        });
        if (result.optimisticPost) {
          dispatchPersonalPostConfirmed(result.optimisticPost);
        }
        if (result.confirmed) {
          setOpenDraft(null);
          clearDropComposeDraft();
        }
        return result;
      } catch (cause) {
        reportFailure(
          cause,
          targetId !== COMPOSER_PERSONAL_TARGET ? 'guildPost' : 'post'
        );
      } finally {
        setPending(false);
      }
    },
    [
      accountId,
      connect,
      guildLoading,
      isConnected,
      pending,
      reportFailure,
      selectedSpace,
      targetId,
      trackTransaction,
      withClient,
    ]
  );

  if (!openDraft) return null;

  return (
    <ComposerSheet
      open
      mode="post"
      zIndex={SHEET_Z.overShell}
      initialDrop={draftToComposer(openDraft)}
      initialText={openDraft.text ?? ''}
      destination={destination}
      feedTargets={{
        options: feedTargetOptions,
        selectedId: targetId,
        onChange: (id) => {
          setNeedsDrop(false);
          setTargetId(id);
        },
      }}
      pending={
        pending || (targetId !== COMPOSER_PERSONAL_TARGET && guildLoading)
      }
      destinationError={roomsError}
      missingDropError={
        needsDrop ? 'Attach a Drop to post to a guild from here.' : null
      }
      onClose={handleClose}
      onSubmit={handleSubmit}
    />
  );
}

const PERSONAL_POST_CONFIRMED = 'onsocial:personal-post-confirmed';
const PERSONAL_POST_CONFIRMED_BUFFER_MAX = 24;

const personalPostConfirmedBuffer = createAppCache<PostRow>({
  name: 'personal-post-confirmed',
  max: PERSONAL_POST_CONFIRMED_BUFFER_MAX,
  viewer: true,
});

/** Newest confirmed personal root/quote first. Survives a late Posts-tab mount. */
export function listBufferedPersonalPostsConfirmed(): PostRow[] {
  return personalPostConfirmedBuffer
    .keys()
    .map((key) => personalPostConfirmedBuffer.peek(key))
    .filter((post): post is PostRow => Boolean(post))
    .filter((post) => !isPersonalPostDeleted(post))
    .reverse();
}

export function clearPersonalPostConfirmedBuffer(): void {
  personalPostConfirmedBuffer.clear();
}

/** Drop a confirmed row so a later Posts-tab replay cannot resurrect a delete. */
export function forgetBufferedPersonalPostConfirmed(
  post: Pick<PostRow, 'accountId' | 'postId'>
): void {
  personalPostConfirmedBuffer.delete(postKey(post as PostRow));
}

export function restoreBufferedPersonalPostConfirmed(post: PostRow): void {
  personalPostConfirmedBuffer.set(postKey(post), post);
}

export function dispatchPersonalPostConfirmed(post: PostRow) {
  personalPostConfirmedBuffer.set(postKey(post), post);
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(PERSONAL_POST_CONFIRMED, { detail: post })
  );
}

export function subscribePersonalPostConfirmed(
  listener: (post: PostRow) => void
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<PostRow>).detail;
    if (detail) listener(detail);
  };
  window.addEventListener(PERSONAL_POST_CONFIRMED, handler);
  return () => window.removeEventListener(PERSONAL_POST_CONFIRMED, handler);
}

const PERSONAL_REPLY_CONFIRMED = 'onsocial:personal-reply-confirmed';

export type PersonalReplyConfirmedDetail = {
  parent: PostRow;
  reply: PostRow;
};

function dispatchPersonalReplyConfirmed(detail: PersonalReplyConfirmedDetail) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(PERSONAL_REPLY_CONFIRMED, { detail }));
}

export function subscribePersonalReplyConfirmed(
  listener: (detail: PersonalReplyConfirmedDetail) => void
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<PersonalReplyConfirmedDetail>).detail;
    if (detail?.parent) listener(detail);
  };
  window.addEventListener(PERSONAL_REPLY_CONFIRMED, handler);
  return () => window.removeEventListener(PERSONAL_REPLY_CONFIRMED, handler);
}

export { dispatchPersonalReplyConfirmed };

const PERSONAL_REPLY_SEND_FAILED = 'onsocial:personal-reply-send-failed';

export function dispatchPersonalReplySendFailed(replyKey: string) {
  if (typeof window === 'undefined' || !replyKey) return;
  window.dispatchEvent(
    new CustomEvent(PERSONAL_REPLY_SEND_FAILED, { detail: replyKey })
  );
}

export function subscribePersonalReplySendFailed(
  listener: (replyKey: string) => void
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<string>).detail;
    if (detail) listener(detail);
  };
  window.addEventListener(PERSONAL_REPLY_SEND_FAILED, handler);
  return () => window.removeEventListener(PERSONAL_REPLY_SEND_FAILED, handler);
}

const PERSONAL_QUOTE_CONFIRMED = 'onsocial:personal-quote-confirmed';

function dispatchPersonalQuoteConfirmed(parent: PostRow) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(PERSONAL_QUOTE_CONFIRMED, { detail: parent })
  );
}

export function subscribePersonalQuoteConfirmed(
  listener: (parent: PostRow) => void
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<PostRow>).detail;
    if (detail) listener(detail);
  };
  window.addEventListener(PERSONAL_QUOTE_CONFIRMED, handler);
  return () => window.removeEventListener(PERSONAL_QUOTE_CONFIRMED, handler);
}

export { dispatchPersonalQuoteConfirmed };

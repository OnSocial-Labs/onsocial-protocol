'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import type { PostRow } from '@onsocial/sdk';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  useRegisterComposeAction,
  type WriteDockSubmit,
} from '@/contexts/compose-launcher-context';
import { useFeedReplyWriteDock } from '@/hooks/use-feed-reply-write-dock';
import { writeDockDraftKey } from '@/lib/os-write-dock';
import {
  clearWriteDockDraft,
  writeDockDraftFromComposer,
  writeDockExpandSeed,
  writeWriteDockDraft,
} from '@/lib/os-write-dock-draft';
import { APP_HOME_PATH } from '@/lib/app-routes';
import { postKey } from '@/lib/post-display';
import { usePortfolioMoodPreviewOptional } from '@/contexts/portfolio-mood-preview-context';
import {
  ComposerSheet,
  type ComposerMode,
  type ComposerSubmit,
} from '@/features/guilds/guild-composer-sheet';
import type { ComposerBeat } from '@/lib/composer-thread';
import {
  clearComposerThreadDraft,
  composerNewPostDraftKey,
  readComposerThreadDraft,
  writeComposerThreadDraft,
} from '@/lib/composer-thread-draft';
import {
  COMPOSER_AUTHOR_DAO,
  COMPOSER_AUTHOR_ME,
  useComposerDaoAuthors,
  type ComposerAuthorMode,
} from '@/features/guilds/use-composer-dao-authors';
import {
  COMPOSER_PERSONAL_TARGET,
  useComposerFeedTargets,
} from '@/features/guilds/use-composer-feed-targets';
import { DaoProposeConfirmSheet } from '@/features/protocol/dao-propose-confirm-sheet';
import {
  probeGuildPostWriteAccess,
  type GuildPostWriteProbe,
} from '@/features/home/assert-can-reply-to-guild-post';
import { submitDaoPostProposal } from '@/features/home/submit-dao-post-proposal';
import {
  submitPersonalPost,
  submitPersonalRepost,
  submitPersonalUnrepost,
  optimisticPostsFromResult,
  type PersonalPostSubmitResult,
} from '@/features/home/submit-personal-post';
import {
  dispatchGuildPostConfirmed,
  submitGuildRootPost,
} from '@/features/scarces/submit-guild-drop-post';
import {
  dispatchPersonalPostConfirmed,
  dispatchPersonalQuoteConfirmed,
  dispatchPersonalReplyConfirmed,
} from '@/features/scarces/drop-compose-host';
import { isDropComposeDraftReady } from '@/features/scarces/drop-compose-draft';
import {
  usePostAuthorProfiles,
  type PostAuthorProfile,
} from '@/hooks/use-post-author-profiles';
import { useOnSocialWriter } from '@/hooks/use-onsocial-writer';
import { daoPath } from '@/lib/app-routes';
import { SHEET_Z } from '@/lib/sheet-z';
import { scarceNestZIndex } from '@/features/scarces/scarce-overlay-z';
import { txToastInfo } from '@/lib/transaction-toast-copy';
import { isRepostRefType } from '@/lib/post-relation';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

const COMPOSER_CONFIRM_Z = scarceNestZIndex(SHEET_Z.list);

interface UsePersonalComposerOptions {
  /** When true, dock pen opens a new personal post. */
  registerPen: boolean;
  /** Writing shelf opens the composer already in article mode. */
  dockPen?: 'post' | 'article';
  /**
   * Fallback whisper when destination menus are unavailable.
   * Kept for call-site compatibility; menus replace the identity line.
   */
  destinationLabel?: string;
  /** Optional author map already loaded by the host feed. */
  authorProfiles?: Record<string, PostAuthorProfile>;
  /**
   * Reply message field on the dock. Home passes this only on /home so a
   * covered home feed does not keep the field. The portfolio drawer passes
   * it live. Omitted callers stay on the home path.
   */
  replyDockEnabled?: boolean;
  /**
   * DAO face the viewer can propose Call on — seeds As DAO + defaults the
   * author menu to that DAO (Writing shelf + face pen).
   */
  faceDaoAccountId?: string | null;
  faceDaoLabel?: string | null;
  onConfirmed?: (post: PostRow, parent?: PostRow | null) => void;
  onUnreposted?: (target: PostRow) => void;
}

/**
 * Shared personal compose controller — same sheet UX as guild / Drop, with
 * Public + joined-guild destination menus on new posts, and As Me / DAO
 * for council proposers.
 */
export function usePersonalComposer({
  registerPen,
  dockPen = 'post',
  authorProfiles,
  replyDockEnabled,
  faceDaoAccountId = null,
  faceDaoLabel = null,
  onConfirmed,
  onUnreposted,
}: UsePersonalComposerOptions) {
  const router = useRouter();
  const pathname = usePathname();
  const { isConnected, connect, accountId, getSigningWallet } = useAppWallet();
  const { withClient } = useOnSocialWriter();
  const { setTxResult, trackTransaction } = useAppTransactionFeedback();
  const moodPreview = usePortfolioMoodPreviewOptional();
  const newPostDraftKey = composerNewPostDraftKey();
  const replyGateBusyRef = useRef(false);
  const startReplyRef = useRef<
    (
      post: PostRow,
      opts?: {
        accessPending?: boolean;
        blockedMessage?: string | null;
        keepChip?: boolean;
      }
    ) => void
  >(() => {});
  const clearReplyRef = useRef<() => void>(() => {});
  const [composer, setComposer] = useState<{
    mode: ComposerMode;
    target: PostRow | null;
    initialText?: string;
    initialFiles?: File[];
    initialArticleMode?: boolean;
    initialBeats?: ComposerBeat[];
    /** Writing CTA — leave the new-post thread draft untouched on cancel. */
    skipNewPostDraft?: boolean;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [targetId, setTargetId] = useState(COMPOSER_PERSONAL_TARGET);
  const [authorMode, setAuthorMode] =
    useState<ComposerAuthorMode>(COMPOSER_AUTHOR_ME);
  const [selectedDaoId, setSelectedDaoId] = useState<string | null>(null);
  const [proposeConfirmOpen, setProposeConfirmOpen] = useState(false);
  const [pendingDaoPayload, setPendingDaoPayload] =
    useState<ComposerSubmit | null>(null);

  const reportError = useCallback((message: string) => {
    setError(message);
  }, []);

  const composingPost = Boolean(composer && composer.mode === 'post');
  const {
    feedTargetOptions,
    destination,
    selectedSpace,
    guildLoading,
    resetGuildState,
  } = useComposerFeedTargets({
    active: composingPost,
    accountId,
    targetId,
    onError: reportError,
  });

  const {
    loading: daoAuthorsLoading,
    eligible: fetchedDaoAuthors,
    eligibilityByDao,
    hasEligible: hasFetchedEligibleDaos,
  } = useComposerDaoAuthors({
    active: composingPost && Boolean(accountId),
    accountId,
  });

  const faceDaoId = faceDaoAccountId?.trim() || null;
  const daoAuthors = useMemo(() => {
    if (!faceDaoId) return fetchedDaoAuthors;
    if (
      fetchedDaoAuthors.some(
        (row) =>
          row.daoAccountId.trim().toLowerCase() === faceDaoId.toLowerCase()
      )
    ) {
      return fetchedDaoAuthors;
    }
    return [
      {
        daoAccountId: faceDaoId,
        label: faceDaoLabel?.trim() || faceDaoId,
      },
      ...fetchedDaoAuthors,
    ];
  }, [faceDaoId, faceDaoLabel, fetchedDaoAuthors]);
  const hasEligibleDaos = hasFetchedEligibleDaos || Boolean(faceDaoId);

  useEffect(() => {
    if (!hasEligibleDaos && authorMode === COMPOSER_AUTHOR_DAO) {
      setAuthorMode(COMPOSER_AUTHOR_ME);
      setSelectedDaoId(null);
    }
  }, [authorMode, hasEligibleDaos]);

  useEffect(() => {
    if (authorMode !== COMPOSER_AUTHOR_DAO) return;
    if (
      selectedDaoId &&
      daoAuthors.some((row) => row.daoAccountId === selectedDaoId)
    ) {
      return;
    }
    setSelectedDaoId(
      (faceDaoId && daoAuthors.some((row) => row.daoAccountId === faceDaoId)
        ? faceDaoId
        : null) ??
        daoAuthors[0]?.daoAccountId ??
        null
    );
  }, [authorMode, daoAuthors, faceDaoId, selectedDaoId]);

  useEffect(() => {
    if (authorMode === COMPOSER_AUTHOR_DAO) {
      setTargetId(COMPOSER_PERSONAL_TARGET);
    }
  }, [authorMode]);

  /**
   * Guild posts in mixed feeds — probe at intent. Room deny opens a locked
   * dock; join/load use a neutral info toast. Submit assert stays the backstop.
   */
  const probeGuildPostWrite = useCallback(
    async (target: PostRow): Promise<GuildPostWriteProbe | null> => {
      if (!target.groupId) return { ok: true };
      if (!isConnected || !accountId) {
        await connect();
        return null;
      }
      try {
        const { client } = await withClient();
        return await probeGuildPostWriteAccess(client, accountId, target);
      } catch {
        return {
          ok: false,
          message: txToastInfo.guildLoadFailed,
          kind: 'load',
        };
      }
    },
    [accountId, connect, isConnected, withClient]
  );

  const denyGuildWrite = useCallback(
    (
      target: PostRow,
      probe: Extract<GuildPostWriteProbe, { ok: false }>,
      mode: 'reply' | 'sheet'
    ): void => {
      // Reply — lock the field in place (join / room / load). No toast, no navigate.
      if (mode === 'reply') {
        startReplyRef.current(target, {
          blockedMessage:
            probe.kind === 'join'
              ? txToastInfo.guildJoinToReply
              : probe.message,
        });
        return;
      }
      // Quote / repost — stay on the feed; info only (Join lives on the guild page).
      clearReplyRef.current();
      setTxResult({ type: 'info', msg: probe.message });
    },
    [setTxResult]
  );

  const openFullReply = useCallback(
    (target: PostRow, draft?: WriteDockSubmit) => {
      // Dock open already passed the guild write probe — do not re-fetch.
      setError(null);
      setTargetId(COMPOSER_PERSONAL_TARGET);
      setAuthorMode(COMPOSER_AUTHOR_ME);
      setSelectedDaoId(null);
      const seed = writeDockExpandSeed(
        writeDockDraftKey('post', postKey(target)),
        { text: draft?.text ?? '', files: draft?.files ?? [] }
      );
      setComposer({
        mode: 'reply',
        target,
        initialText: seed.initialText,
        initialFiles: seed.initialFiles,
      });
    },
    []
  );

  const { startReply, clearReply, setReplyAccessPending, replyTarget } =
    useFeedReplyWriteDock({
      enabled: replyDockEnabled ?? pathname === APP_HOME_PATH,
      sheetOpen: Boolean(composer),
      authorNameFor: (accountId) => authorProfiles?.[accountId]?.displayName,
      onExpand: openFullReply,
      onConfirmed,
    });
  startReplyRef.current = startReply;
  clearReplyRef.current = clearReply;

  const targetAuthorIds = useMemo(() => {
    const ids: string[] = [];
    if (composer?.target) ids.push(composer.target.accountId);
    if (replyTarget) ids.push(replyTarget.accountId);
    return ids;
  }, [composer, replyTarget]);
  const fetchedProfiles = usePostAuthorProfiles(targetAuthorIds);
  const targetAuthorProfile = composer?.target
    ? (authorProfiles?.[composer.target.accountId] ??
      fetchedProfiles[composer.target.accountId])
    : undefined;

  const resetComposerState = useCallback(() => {
    setComposer(null);
    setTargetId(COMPOSER_PERSONAL_TARGET);
    setAuthorMode(COMPOSER_AUTHOR_ME);
    setSelectedDaoId(null);
    setProposeConfirmOpen(false);
    setPendingDaoPayload(null);
    resetGuildState();
  }, [resetGuildState]);

  const composerAccountRef = useRef(accountId);
  useEffect(() => {
    const prev = composerAccountRef.current;
    composerAccountRef.current = accountId;
    if ((prev ?? null) === (accountId ?? null)) return;
    if (
      prev &&
      accountId &&
      prev.trim().toLowerCase() === accountId.trim().toLowerCase()
    ) {
      return;
    }
    // Drop the open sheet. Do not write this draft through onClose — that
    // would land the previous viewer's text on the next viewer's key.
    resetComposerState();
  }, [accountId, resetComposerState]);

  const openPost = useCallback(
    (opts?: { article?: boolean }) => {
      setError(null);
      setTargetId(COMPOSER_PERSONAL_TARGET);
      if (faceDaoId) {
        setAuthorMode(COMPOSER_AUTHOR_DAO);
        setSelectedDaoId(faceDaoId);
      } else {
        setAuthorMode(COMPOSER_AUTHOR_ME);
        setSelectedDaoId(null);
      }
      setProposeConfirmOpen(false);
      setPendingDaoPayload(null);
      resetGuildState();
      clearReply();
      if (opts?.article) {
        setComposer({
          mode: 'post',
          target: null,
          initialArticleMode: true,
          skipNewPostDraft: true,
        });
        return;
      }
      const draft = readComposerThreadDraft(newPostDraftKey);
      setComposer({
        mode: 'post',
        target: null,
        ...(draft.length > 0 ? { initialBeats: draft } : {}),
      });
    },
    [clearReply, faceDaoId, newPostDraftKey, resetGuildState]
  );

  const openReply = useCallback(
    (post: PostRow) => {
      void (async () => {
        if (replyGateBusyRef.current) return;
        if (!post.groupId) {
          startReply(post);
          return;
        }
        replyGateBusyRef.current = true;
        const retarget = Boolean(replyTarget);
        if (retarget) {
          // Already writing — lock the field on the current chip; no idle-pill collapse.
          setReplyAccessPending(true);
        } else {
          // Cold open — dots-only seat until policy resolves.
          startReply(post, { accessPending: true });
        }
        try {
          const probe = await probeGuildPostWrite(post);
          if (!probe) {
            clearReply();
            return;
          }
          if (!probe.ok) {
            denyGuildWrite(post, probe, 'reply');
            return;
          }
          startReply(post);
        } finally {
          replyGateBusyRef.current = false;
        }
      })();
    },
    [
      clearReply,
      denyGuildWrite,
      probeGuildPostWrite,
      replyTarget,
      setReplyAccessPending,
      startReply,
    ]
  );

  const openQuote = useCallback(
    (target: PostRow) => {
      void (async () => {
        const probe = await probeGuildPostWrite(target);
        if (!probe) return;
        if (!probe.ok) {
          denyGuildWrite(target, probe, 'sheet');
          return;
        }
        setError(null);
        setTargetId(COMPOSER_PERSONAL_TARGET);
        setAuthorMode(COMPOSER_AUTHOR_ME);
        setSelectedDaoId(null);
        clearReply();
        setComposer({ mode: 'quote', target });
      })();
    },
    [clearReply, denyGuildWrite, probeGuildPostWrite]
  );

  const openRepost = useCallback(
    async (target: PostRow): Promise<PersonalPostSubmitResult | void> => {
      const probe = await probeGuildPostWrite(target);
      if (!probe) return;
      if (!probe.ok) {
        denyGuildWrite(target, probe, 'sheet');
        return;
      }
      if (!accountId) {
        if (!isConnected) await connect();
        return;
      }
      setError(null);
      setPending(true);
      try {
        const { client } = await withClient();
        const result = await submitPersonalRepost({
          client,
          accountId,
          target,
          trackTransaction,
        });
        if (result.confirmed && result.optimisticPost) {
          onConfirmed?.(result.optimisticPost);
        }
        return result;
      } catch (err) {
        if (!isWalletUserCancellation(err)) {
          setError(err instanceof Error ? err.message : 'Could not repost.');
        }
      } finally {
        setPending(false);
      }
    },
    [
      accountId,
      connect,
      denyGuildWrite,
      isConnected,
      onConfirmed,
      probeGuildPostWrite,
      trackTransaction,
      withClient,
    ]
  );

  const openUndoRepost = useCallback(
    async (
      target: PostRow,
      viewerRepost: { postId: string; groupId?: string | null }
    ): Promise<PersonalPostSubmitResult | void> => {
      if (!accountId) {
        if (!isConnected) await connect();
        return;
      }
      setError(null);
      setPending(true);
      try {
        const { client } = await withClient();
        const result = await submitPersonalUnrepost({
          client,
          accountId,
          target,
          viewerRepost,
          trackTransaction,
        });
        if (result.confirmed) {
          onUnreposted?.(target);
        }
        return result;
      } catch (err) {
        if (!isWalletUserCancellation(err)) {
          setError(
            err instanceof Error ? err.message : 'Could not undo repost.'
          );
        }
      } finally {
        setPending(false);
      }
    },
    [
      accountId,
      connect,
      isConnected,
      onUnreposted,
      trackTransaction,
      withClient,
    ]
  );

  const openDockPen = useCallback(() => {
    openPost(dockPen === 'article' ? { article: true } : undefined);
  }, [dockPen, openPost]);

  useRegisterComposeAction(
    registerPen ? openDockPen : null,
    dockPen === 'article' ? 'article' : 'post'
  );

  const submitDaoProposal = useCallback(async () => {
    if (!pendingDaoPayload || !selectedDaoId || pending) return;
    const daoLabel =
      daoAuthors.find((row) => row.daoAccountId === selectedDaoId)?.label ??
      selectedDaoId;
    setPending(true);
    setError(null);
    try {
      const { client } = await withClient();
      const { accountId: signerId, wallet } = await getSigningWallet();
      const result = await submitDaoPostProposal({
        client,
        daoAccountId: selectedDaoId,
        daoLabel,
        accountId: signerId,
        wallet,
        payload: pendingDaoPayload,
        trackTransaction,
      });
      if (result.confirmed) {
        clearComposerThreadDraft(newPostDraftKey);
        setProposeConfirmOpen(false);
        setPendingDaoPayload(null);
        resetComposerState();
      }
    } catch (cause) {
      if (isWalletUserCancellation(cause)) return;
      setError(
        cause instanceof Error ? cause.message : 'Could not propose DAO post.'
      );
    } finally {
      setPending(false);
    }
  }, [
    daoAuthors,
    getSigningWallet,
    pending,
    pendingDaoPayload,
    newPostDraftKey,
    resetComposerState,
    selectedDaoId,
    trackTransaction,
    withClient,
  ]);

  const submit = useCallback(
    async (payload: ComposerSubmit) => {
      if (!composer || pending) return;
      const { mode, target } = composer;
      if (
        !payload.text.trim() &&
        !payload.files?.length &&
        !isDropComposeDraftReady(payload.drop) &&
        !payload.article?.title?.trim()
      ) {
        return;
      }
      if (mode !== 'post' && !target) return;

      if (!isConnected || !accountId) {
        await connect();
        return;
      }

      if (mode === 'post' && authorMode === COMPOSER_AUTHOR_DAO) {
        if (!selectedDaoId) {
          setError('Choose a DAO to propose as.');
          return;
        }
        setError(null);
        setPendingDaoPayload(payload);
        setProposeConfirmOpen(true);
        return;
      }

      setError(null);
      setPending(true);
      try {
        const { client } = await withClient();

        if (mode === 'post' && targetId !== COMPOSER_PERSONAL_TARGET) {
          if (guildLoading) {
            setError('Loading guild rooms…');
            return;
          }
          if (!selectedSpace) {
            setError('Choose a room you can post in.');
            return;
          }
          const result = await submitGuildRootPost({
            client,
            accountId,
            groupId: targetId,
            space: selectedSpace,
            payload,
            trackTransaction,
          });
          const landed = optimisticPostsFromResult(result);
          for (const post of landed) {
            dispatchGuildPostConfirmed({
              groupId: result.groupId,
              post,
            });
            onConfirmed?.(post);
          }
          if (result.confirmed) {
            clearComposerThreadDraft(newPostDraftKey);
            resetComposerState();
          }
          return result;
        }

        const result = await submitPersonalPost({
          client,
          accountId,
          mode,
          target,
          payload,
          trackTransaction,
        });
        const landed = optimisticPostsFromResult(result);
        if (result.optimisticPost && mode === 'reply' && target) {
          dispatchPersonalReplyConfirmed({
            parent: target,
            reply: result.optimisticPost,
          });
          clearWriteDockDraft(writeDockDraftKey('post', postKey(target)));
          clearReply();
        }
        if (result.optimisticPost && mode === 'quote' && target) {
          dispatchPersonalQuoteConfirmed(target);
        }
        if (result.confirmed) {
          for (const post of landed) {
            if (post.parentPath) continue;
            if (isRepostRefType(post.refType)) continue;
            if (post.groupId || post.isGroupContent) continue;
            dispatchPersonalPostConfirmed(post);
          }
        }
        for (const post of landed) {
          onConfirmed?.(post, mode === 'reply' ? target : undefined);
        }
        if (result.confirmed) {
          if (mode === 'post') {
            clearComposerThreadDraft(newPostDraftKey);
          }
          resetComposerState();
        }
        return result;
      } catch (cause) {
        if (isWalletUserCancellation(cause)) return;
        setError(
          cause instanceof Error
            ? cause.message
            : mode === 'quote'
              ? 'Could not quote this post.'
              : mode === 'reply'
                ? 'Could not reply to this post.'
                : 'Could not publish post.'
        );
      } finally {
        setPending(false);
      }
    },
    [
      accountId,
      authorMode,
      clearReply,
      composer,
      connect,
      guildLoading,
      newPostDraftKey,
      isConnected,
      onConfirmed,
      pending,
      resetComposerState,
      selectedDaoId,
      selectedSpace,
      targetId,
      trackTransaction,
      withClient,
    ]
  );

  const selectedDaoEligibility =
    selectedDaoId != null ? (eligibilityByDao[selectedDaoId] ?? null) : null;

  const sheet = composer ? (
    <>
      <ComposerSheet
        open
        mode={composer.mode}
        target={composer.target}
        targetAuthorProfile={targetAuthorProfile}
        initialText={composer.initialText ?? ''}
        initialFiles={composer.initialFiles}
        initialArticleMode={composer.initialArticleMode}
        initialBeats={composer.initialBeats}
        onModeChange={
          composer.target
            ? (mode) =>
                setComposer((current) =>
                  current ? { ...current, mode } : current
                )
            : undefined
        }
        destination={
          composer.mode === 'post' && authorMode !== COMPOSER_AUTHOR_DAO
            ? destination
            : undefined
        }
        feedTargets={
          composer.mode === 'post'
            ? {
                options: feedTargetOptions,
                selectedId: targetId,
                onChange: (id) => {
                  setError(null);
                  setTargetId(id);
                },
              }
            : undefined
        }
        authorTargets={
          composer.mode === 'post' && hasEligibleDaos
            ? {
                mode: authorMode,
                onModeChange: (mode) => {
                  setError(null);
                  setAuthorMode(mode);
                  if (mode === COMPOSER_AUTHOR_ME) {
                    setSelectedDaoId(null);
                  }
                },
                daoOptions: daoAuthors.map((row) => ({
                  id: row.daoAccountId,
                  label: row.label,
                })),
                selectedDaoId,
                onDaoChange: (daoAccountId) => {
                  setError(null);
                  setSelectedDaoId(daoAccountId);
                },
                daoLoading: daoAuthorsLoading,
              }
            : undefined
        }
        pending={
          pending ||
          (composer.mode === 'post' &&
            authorMode !== COMPOSER_AUTHOR_DAO &&
            targetId !== COMPOSER_PERSONAL_TARGET &&
            guildLoading)
        }
        error={error}
        onClose={(draft) => {
          if (pending) return;
          if (
            composer.mode === 'post' &&
            !composer.skipNewPostDraft &&
            draft?.beats
          ) {
            writeComposerThreadDraft(newPostDraftKey, draft.beats);
          } else if (composer.mode === 'reply' && composer.target && draft) {
            writeWriteDockDraft(
              writeDockDraftKey('post', postKey(composer.target)),
              writeDockDraftFromComposer(draft)
            );
          }
          resetComposerState();
        }}
        onSubmit={submit}
      />
      <DaoProposeConfirmSheet
        open={proposeConfirmOpen}
        title={
          composer.initialArticleMode
            ? 'Propose article as DAO?'
            : 'Propose post as DAO?'
        }
        body={
          composer.initialArticleMode
            ? 'Council reviews a Call that publishes this article under the DAO account.'
            : 'Council reviews a Call that publishes this post under the DAO account.'
        }
        eligibility={selectedDaoEligibility}
        eligibilityLoading={
          Boolean(selectedDaoId) && !selectedDaoEligibility && daoAuthorsLoading
        }
        pending={pending}
        proposeLabel="Propose"
        zIndex={COMPOSER_CONFIRM_Z}
        onDiscard={() => {
          setProposeConfirmOpen(false);
          setPendingDaoPayload(null);
        }}
        onPropose={() => {
          void submitDaoProposal();
        }}
        onStake={() => {
          setProposeConfirmOpen(false);
          if (moodPreview?.requestDaoStake) {
            moodPreview.requestDaoStake();
            return;
          }
          if (selectedDaoId) {
            router.push(daoPath(selectedDaoId));
          }
        }}
      />
    </>
  ) : null;

  return {
    openPost,
    openReply,
    openFullReply,
    openQuote,
    openRepost,
    openUndoRepost,
    sheet,
    isOpen: Boolean(composer),
  };
}

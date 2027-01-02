'use client';

import { plainCaughtFailure } from '@/lib/plain-caught-failure';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  CopyIcon,
  ExternalLinkIcon,
  DotsVerticalIcon,
  DownloadIcon,
  EditPenIcon,
  GiftIcon,
  NoteTextIcon,
  PinIcon,
  TagIcon,
  TrashIcon,
  UserCheckIcon,
  UserCrossIcon,
  UserIcon,
  UserMinusIcon,
  UserPlusIcon,
  VolumeMuteIcon,
  VolumeUpIcon,
  replaceSheet,
  useScrollLock,
} from '@onsocial/ui';
import {
  ActionDrawer,
  type ActionDrawerItem,
} from '@/components/ui/action-drawer';
import { BlockConfirmPanel } from '@/components/wallet/block-confirm-panel';
import { MuteConfirmPanel } from '@/components/wallet/mute-confirm-panel';
import { EndorseComposeSheet } from '@/components/panels/endorse-compose-sheet';
import { ProfileSupportSheet } from '@/components/portfolio/profile-support-sheet';
import { blockConfirmCopy, muteConfirmCopy } from '@/lib/block-confirm-copy';
import { displayName } from '@/lib/profile-display';
import { isDownloadAbort } from '@/lib/media-download';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { accountIdsEqual } from '@/lib/account-match';
import { portfolioPath } from '@/lib/overlay-routes';
import { postChainExplorerHref } from '@/lib/post-tx-hash';
import { txToastError, txToastSuccess } from '@/lib/transaction-toast-copy';
import { isBlockEitherWay } from '@/lib/viewer-mute-block-filter';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import { useSheetMounted } from '@/hooks/use-sheet-mounted';
import { useViewerBlock } from '@/hooks/use-viewer-block';
import { useViewerEndorsement } from '@/hooks/use-viewer-endorsement';
import { useViewerMute } from '@/hooks/use-viewer-mute';
import { useViewerRelationship } from '@/hooks/use-viewer-relationship';
import { useStepBackArm } from '@/hooks/use-step-back-arm';
import { useViewerStanding } from '@/hooks/use-viewer-standing';
import { useOptionalProfilePinMenu } from '@/contexts/profile-pin-menu-context';
import { OsActionDrawerConfirm } from '@onsocial/ui';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  submitGroupPostRemove,
  submitPersonalPostDelete,
} from '@/features/home/submit-personal-post';
import {
  DELETE_ARTICLE_CONFIRM_BODY,
  DELETE_ARTICLE_CONFIRM_TITLE,
  DELETE_GROUP_POST_CONFIRM_BODY,
  DELETE_POST_CONFIRM_BODY,
  DELETE_POST_CONFIRM_TITLE,
  removeGroupPostConfirmBody,
  removeGroupPostConfirmTitle,
  dispatchPersonalPostDeleted,
  dispatchPersonalPostDeleteFailed,
  personalPostDeleteFailedMessage,
} from '@/features/home/personal-post-delete';
import { isArticlePost } from '@/lib/article-post-payload';
import {
  loadGuildModerate,
  peekGuildModerate,
} from '@/features/home/guild-moderate-cache';
import {
  forgetBufferedPersonalPostConfirmed,
  restoreBufferedPersonalPostConfirmed,
} from '@/features/scarces/drop-compose-host';
import {
  forgetQuotedPostLookup,
  rememberQuotedPostMissing,
} from '@/hooks/use-quoted-posts';
import { postContentPath, type PostRow } from '@onsocial/sdk';

/** Identity + cancel-scarce wiring every menu on the card shares. */
export type PostCardMenuPostProps = {
  href?: string;
  postId?: string;
  receiptId?: string | null;
  accountId: string;
  authorProfile?: PostAuthorProfile;
  canCreateDrop?: boolean;
  onCreateDrop?: () => void;
  canCancelScarce?: boolean;
  onCancelScarce?: () => void;
  cancelScarcePending?: boolean;
  /** Default off. Article cards and readers opt in. */
  allowArticleDelete?: boolean;
  /** Author personal post/reply after the scarce check settled clean. */
  deleteEligible?: boolean;
  /** Moderator remove after the scarce check settled clean. */
  removeEligible?: boolean;
  deletePost?: PostRow;
};

export type PostCardMenuProps = PostCardMenuPostProps & {
  /** Thread page — enlarge ⋯ “Open post”. */
  openPostHref?: string;
  onOpenPost?: () => void;
  /**
   * Feed Read owns the navigation. The item is a button so the link
   * cannot race a history Back.
   */
  onOpenPostHref?: (href: string) => void;
  /**
   * The face already shows Stand and the name. The menu keeps the actions
   * that are not already on the page.
   */
  besideStand?: boolean;
  onDownload?: () => void | Promise<void>;
  onMenuOpen?: () => void;
  zIndex?: number;
  /** Profile Posts tab pin target. Other menus leave this unset. */
  pinPostId?: string;
  /** True only for the owner's personal root posts. */
  pinEligible?: boolean;
  /** Keep the confirm drawer mounted while the ⋯ is hidden. */
  suppressTrigger?: boolean;
};

export const PostCardMenu = memo(function PostCardMenu({
  href,
  postId,
  receiptId,
  openPostHref,
  onOpenPost,
  onOpenPostHref,
  besideStand = false,
  onDownload,
  accountId,
  authorProfile,
  canCreateDrop = false,
  onCreateDrop,
  canCancelScarce = false,
  onCancelScarce,
  cancelScarcePending = false,
  onMenuOpen,
  zIndex,
  pinPostId,
  pinEligible = false,
  deleteEligible = false,
  removeEligible = false,
  deletePost,
  allowArticleDelete = false,
  suppressTrigger = false,
}: PostCardMenuProps) {
  const profilePin = useOptionalProfilePinMenu();
  const { accountId: viewerAccountId, isConnected } = useAppWallet();
  const { setTxResult, trackTransaction } = useAppTransactionFeedback();
  const { getClient } = useAppOnSocialClient();
  // Arm relationship fetch only after the menu opens — avoids N fetches per feed.
  const [gesturesArmed, setGesturesArmed] = useState(false);
  const relationshipAccountId = gesturesArmed ? accountId : '';
  const { viewerStanding, viewerEndorsed, isLoading } = useViewerRelationship(
    relationshipAccountId
  );
  const { updateStanding, isStandingPendingForTarget } = useViewerStanding(
    relationshipAccountId || accountId
  );
  const { isEndorsePendingForTarget } = useViewerEndorsement(
    relationshipAccountId || accountId
  );
  const { updateMute, isMuting, isMutePendingForTarget } = useViewerMute();
  const { updateBlock, isBlocking, isBlockPendingForTarget } = useViewerBlock();
  const [supportOpen, setSupportOpen] = useState(false);
  const [endorseOpen, setEndorseOpen] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [confirmMute, setConfirmMute] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const [moderatorRemove, setModeratorRemove] = useState(false);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const isOpen = open && !closing;
  useScrollLock(open || closing);
  const menuDrawer = useSheetMounted(isOpen);
  const blockDrawer = useSheetMounted(confirmBlock);
  const muteDrawer = useSheetMounted(confirmMute);
  const deleteDrawer = useSheetMounted(confirmDelete);
  const endorseSheet = useSheetMounted(endorseOpen);
  const supportSheet = useSheetMounted(supportOpen);
  const releaseMenu = menuDrawer.onClosed;
  const releaseBlock = blockDrawer.onClosed;
  const releaseMute = muteDrawer.onClosed;
  const releaseDelete = deleteDrawer.onClosed;
  const releaseEndorse = endorseSheet.onClosed;
  const releaseSupport = supportSheet.onClosed;
  const requestClose = useCallback(() => {
    setClosing(true);
  }, []);
  const handleClosed = useCallback(() => {
    setClosing(false);
    setOpen(false);
    releaseMenu();
  }, [releaseMenu]);
  const close = requestClose;
  const authorLabel = displayName(accountId, authorProfile?.displayName);

  const isSelf =
    Boolean(viewerAccountId) && accountIdsEqual(viewerAccountId!, accountId);

  useEffect(() => {
    const group = deletePost?.groupId?.trim() ?? '';
    if (!open || !viewerAccountId || !group || isSelf) {
      setModeratorRemove(false);
      return;
    }
    const cached = peekGuildModerate(viewerAccountId, group);
    if (cached != null) {
      setModeratorRemove(cached);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const client = createReadOnlyOnSocialClient();
        const allowed = await loadGuildModerate(viewerAccountId, group, () =>
          client.groups.canModerate(group, viewerAccountId)
        );
        if (!cancelled) setModeratorRemove(allowed);
      } catch {
        if (!cancelled) setModeratorRemove(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, viewerAccountId, deletePost?.groupId, isSelf]);
  const showGestures = isConnected && !isSelf;
  const showCreateDrop = isConnected && isSelf && canCreateDrop && onCreateDrop;
  const showCancelScarce =
    isConnected && isSelf && canCancelScarce && onCancelScarce;
  const articleDelete =
    Boolean(allowArticleDelete) && Boolean(deletePost) && isArticlePost(deletePost!);
  const showDelete =
    isConnected &&
    isSelf &&
    deleteEligible &&
    Boolean(deletePost) &&
    (!deletePost || !isArticlePost(deletePost) || allowArticleDelete);
  const groupId = deletePost?.groupId?.trim() ?? '';
  const showRemove =
    isConnected &&
    !isSelf &&
    Boolean(groupId) &&
    removeEligible &&
    moderatorRemove;
  const deleteConfirmTitle = showRemove
    ? removeGroupPostConfirmTitle(authorLabel)
    : articleDelete
      ? DELETE_ARTICLE_CONFIRM_TITLE
      : DELETE_POST_CONFIRM_TITLE;
  const deleteConfirmBody = showRemove
    ? removeGroupPostConfirmBody(authorLabel)
    : articleDelete
      ? DELETE_ARTICLE_CONFIRM_BODY
      : groupId
        ? DELETE_GROUP_POST_CONFIRM_BODY
        : DELETE_POST_CONFIRM_BODY;
  const showProfilePin =
    Boolean(profilePin) &&
    isConnected &&
    isSelf &&
    pinEligible &&
    Boolean(pinPostId?.trim()) &&
    accountIdsEqual(profilePin!.pageAccountId, accountId);
  const profilePinPending =
    showProfilePin &&
    Boolean(profilePin?.pendingPostId) &&
    (profilePin?.pendingKind === 'unpin' ||
      profilePin?.pendingPostId === pinPostId);
  const profilePinned =
    showProfilePin && profilePin?.pinnedPostId === pinPostId;
  const pending = isStandingPendingForTarget(accountId);
  const { armedStepBack, armStepBack, clearStepBackArm } =
    useStepBackArm(viewerStanding);
  useEffect(() => {
    if (!isOpen) clearStepBackArm();
  }, [clearStepBackArm, isOpen]);
  const endorsePending = isEndorsePendingForTarget(accountId);
  const profileHref = portfolioPath(accountId);

  const copyLink = async () => {
    if (!href || typeof window === 'undefined') return;
    const url = new URL(href, window.location.origin).toString();
    let copied = false;
    try {
      if (!document.hasFocus()) window.focus?.();
      if (document.hasFocus()) {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      // Clipboard can fail when unfocused or insecure — still close the menu.
    }
    if (copied) {
      setTxResult({ type: 'success', msg: txToastSuccess.linkCopied });
    }
    close();
  };

  async function handleDownload() {
    if (!onDownload || downloading) return;
    setDownloading(true);
    try {
      await onDownload();
      requestClose();
    } catch (error) {
      if (isDownloadAbort(error)) return;
      setTxResult({
        type: 'error',
        msg: 'Could not download this file.',
      });
    } finally {
      setDownloading(false);
    }
  }

  async function handleStandToggle() {
    if (pending || isLoading || !gesturesArmed) return;
    if (isBlockEitherWay(accountId)) {
      setTxResult({
        type: 'error',
        msg: 'Unblock to stand.',
      });
      close();
      return;
    }
    if (!viewerStanding) {
      clearStepBackArm();
      try {
        await updateStanding(
          {
            accountId,
            name: authorProfile?.displayName?.trim() || null,
            bio: null,
            avatarUrl: authorProfile?.avatarUrl ?? null,
          },
          true
        );
      } catch (error) {
        if (isWalletUserCancellation(error)) return;
        setTxResult({
          type: 'error',
          msg: plainCaughtFailure('Could not update standing.'),
        });
      } finally {
        close();
      }
      return;
    }
    if (!armedStepBack) {
      armStepBack();
      return;
    }
    clearStepBackArm();
    try {
      await updateStanding(
        {
          accountId,
          name: authorProfile?.displayName?.trim() || null,
          bio: null,
          avatarUrl: authorProfile?.avatarUrl ?? null,
        },
        false
      );
    } catch (error) {
      if (isWalletUserCancellation(error)) return;
      setTxResult({
        type: 'error',
        msg: plainCaughtFailure('Could not update standing.'),
      });
    } finally {
      close();
    }
  }

  async function handleMute(shouldMute: boolean) {
    if (isMutePendingForTarget(accountId)) return;
    try {
      await updateMute(accountId, shouldMute);
      setTxResult({
        type: 'success',
        msg: shouldMute
          ? txToastSuccess.accountMuted
          : txToastSuccess.accountUnmuted,
      });
    } catch (error) {
      if (isWalletUserCancellation(error)) return;
      setTxResult({
        type: 'error',
        msg: plainCaughtFailure(
          shouldMute
            ? txToastError.muteAccountFailed
            : txToastError.unmuteAccountFailed
        ),
      });
    } finally {
      setConfirmMute(false);
      if (shouldMute) {
        setClosing(false);
        setOpen(false);
      } else {
        close();
      }
    }
  }

  async function handleDelete() {
    if (!deletePost || deletePending) return;
    setDeletePending(true);
    dispatchPersonalPostDeleted(deletePost);
    forgetBufferedPersonalPostConfirmed(deletePost);
    rememberQuotedPostMissing(postContentPath(deletePost));
    try {
      const { client } = await getClient();
      const result = showRemove
        ? await submitGroupPostRemove({
            client,
            post: deletePost,
            viewerAccountId: viewerAccountId ?? '',
            trackTransaction,
          })
        : await submitPersonalPostDelete({
            client,
            post: deletePost,
            viewerAccountId: viewerAccountId ?? '',
            trackTransaction,
            allowArticles: articleDelete,
          });
      if (!result.confirmed) {
        throw new Error(personalPostDeleteFailedMessage(deletePost));
      }
      setConfirmDelete(false);
      setClosing(false);
      setOpen(false);
    } catch {
      restoreBufferedPersonalPostConfirmed(deletePost);
      forgetQuotedPostLookup(postContentPath(deletePost));
      dispatchPersonalPostDeleteFailed(
        deletePost,
        personalPostDeleteFailedMessage(deletePost)
      );
      setConfirmDelete(false);
      if (articleDelete) {
        setClosing(false);
        setOpen(false);
      }
    } finally {
      setDeletePending(false);
    }
  }

  async function handleBlockToggle(shouldBlock: boolean) {
    if (isBlockPendingForTarget(accountId)) return;
    try {
      await updateBlock(accountId, shouldBlock);
    } catch (error) {
      if (isWalletUserCancellation(error)) return;
      setTxResult({
        type: 'error',
        msg: plainCaughtFailure(
          shouldBlock
            ? txToastError.blockAccountFailed
            : txToastError.unblockAccountFailed
        ),
      });
    } finally {
      setConfirmBlock(false);
      if (shouldBlock) {
        setClosing(false);
        setOpen(false);
      } else {
        close();
      }
    }
  }

  const standLabel = isLoading
    ? '…'
    : pending
      ? viewerStanding
        ? 'Stepping back…'
        : 'Standing…'
      : viewerStanding
        ? armedStepBack
          ? 'Step back'
          : 'Standing'
        : 'Stand with';

  const endorseLabel = isLoading
    ? '…'
    : endorsePending
      ? viewerEndorsed
        ? 'Updating…'
        : 'Endorsing…'
      : viewerEndorsed
        ? 'Edit endorsement'
        : 'Endorse';

  const muted = isMuting(accountId);
  const blocked = isBlocking(accountId);
  const mutePending = isMutePendingForTarget(accountId);
  const blockPending = isBlockPendingForTarget(accountId);

  const menuItems = useMemo<ActionDrawerItem[]>(() => {
    const items: ActionDrawerItem[] = [];
    if (openPostHref) {
      items.push({
        id: 'open-post',
        label: 'Open post',
        ...(onOpenPostHref ? {} : { href: openPostHref }),
        leading: <NoteTextIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          requestClose();
          if (onOpenPostHref) onOpenPostHref(openPostHref);
          else onOpenPost?.();
        },
      });
    }
    if (showGestures) {
      if (!besideStand) {
        items.push({
          id: 'stand',
          label: standLabel,
          disabled: pending || isLoading || isBlockEitherWay(accountId),
          leading: viewerStanding ? (
            <UserMinusIcon className="os-action-drawer-icon" aria-hidden />
          ) : (
            <UserPlusIcon className="os-action-drawer-icon" aria-hidden />
          ),
          onSelect: () => void handleStandToggle(),
        });
      }
      items.push({
        id: 'support',
        label: 'Support',
        leading: <GiftIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          replaceSheet();
          setSupportOpen(true);
          setClosing(false);
          setOpen(false);
        },
      });
      items.push({
        id: 'endorse',
        label: endorseLabel,
        disabled: endorsePending || isLoading,
        leading: viewerEndorsed ? (
          <EditPenIcon className="os-action-drawer-icon" aria-hidden />
        ) : (
          <UserCheckIcon className="os-action-drawer-icon" aria-hidden />
        ),
        onSelect: () => {
          if (isBlockEitherWay(accountId)) {
            setTxResult({
              type: 'error',
              msg: 'Unblock to endorse.',
            });
            requestClose();
            return;
          }
          replaceSheet();
          setEndorseOpen(true);
          setClosing(false);
          setOpen(false);
        },
      });
      items.push({
        id: 'mute',
        label: mutePending
          ? muted
            ? 'Unmuting…'
            : 'Muting…'
          : muted
            ? 'Unmute'
            : 'Mute',
        disabled: mutePending,
        leading: muted ? (
          <VolumeUpIcon className="os-action-drawer-icon" aria-hidden />
        ) : (
          <VolumeMuteIcon className="os-action-drawer-icon" aria-hidden />
        ),
        onSelect: () => {
          if (muted) {
            void handleMute(false);
            return;
          }
          setConfirmMute(true);
        },
      });
      items.push({
        id: 'block',
        label: blockPending
          ? blocked
            ? 'Unblocking…'
            : 'Blocking…'
          : blocked
            ? 'Unblock'
            : 'Block',
        destructive: !blocked,
        disabled: blockPending,
        leading: (
          <UserCrossIcon className="os-action-drawer-icon" aria-hidden />
        ),
        onSelect: () => {
          if (blocked) {
            void handleBlockToggle(false);
            return;
          }
          setConfirmBlock(true);
        },
      });
    }
    if (showCreateDrop) {
      items.push({
        id: 'create-drop',
        label: 'Create Drop',
        leading: <TagIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          replaceSheet();
          setClosing(false);
          setOpen(false);
          onCreateDrop();
        },
      });
    }
    if (showCancelScarce) {
      items.push({
        id: 'cancel-scarce',
        label: cancelScarcePending ? 'Canceling…' : 'Cancel listing',
        destructive: true,
        disabled: cancelScarcePending,
        leading: <TrashIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          requestClose();
          onCancelScarce();
        },
      });
    }
    if (showDelete) {
      items.push({
        id: 'delete-post',
        label: deletePending ? 'Deleting…' : 'Delete',
        destructive: true,
        disabled: deletePending,
        leading: <TrashIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          setConfirmDelete(true);
        },
      });
    }
    if (showProfilePin && pinPostId && profilePin) {
      items.push({
        id: 'pin-profile',
        label: profilePinPending
          ? profilePin.pendingKind === 'unpin'
            ? 'Unpinning…'
            : 'Pinning…'
          : profilePinned
            ? 'Unpin from profile'
            : 'Pin to profile',
        disabled: Boolean(profilePinPending),
        leading: <PinIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          if (profilePinPending) return;
          if (profilePinned) profilePin.unpinPost();
          else profilePin.pinPost(pinPostId);
        },
      });
    }
    if (!besideStand) {
      items.push({
        id: 'view-profile',
        label: 'View profile',
        href: profileHref,
        leading: <UserIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => requestClose(),
      });
    }
    if (href) {
      items.push({
        id: 'copy-link',
        label: 'Copy link',
        leading: <CopyIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => void copyLink(),
      });
    }
    const txHref =
      postId != null
        ? postChainExplorerHref({ accountId, postId, receiptId })
        : null;
    if (txHref) {
      items.push({
        id: 'view-transaction',
        label: 'View on chain',
        leading: (
          <ExternalLinkIcon className="os-action-drawer-icon" aria-hidden />
        ),
        onSelect: () => {
          requestClose();
          window.open(txHref, '_blank', 'noopener,noreferrer');
        },
      });
    }
    if (onDownload) {
      items.push({
        id: 'download',
        label: downloading ? 'Downloading…' : 'Download',
        disabled: downloading,
        leading: <DownloadIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => void handleDownload(),
      });
    }
    if (showRemove) {
      items.push({
        id: 'remove-group-post',
        label: deletePending ? 'Removing…' : 'Remove from guild',
        destructive: true,
        disabled: deletePending,
        leading: <TrashIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => {
          setConfirmDelete(true);
        },
      });
    }
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    showGestures,
    standLabel,
    viewerStanding,
    endorseLabel,
    viewerEndorsed,
    pending,
    endorsePending,
    isLoading,
    muted,
    blocked,
    mutePending,
    blockPending,
    showCreateDrop,
    onCreateDrop,
    showCancelScarce,
    onCancelScarce,
    cancelScarcePending,
    href,
    postId,
    receiptId,
    accountId,
    profileHref,
    besideStand,
    openPostHref,
    onOpenPostHref,
    onDownload,
    downloading,
    showProfilePin,
    pinPostId,
    profilePin,
    profilePinPending,
    profilePinned,
    showDelete,
    showRemove,
    deletePending,
  ]);

  return (
    <>
      <div className={`post-card-menu${isOpen ? ' is-open' : ''}`}>
        <button
          type="button"
          hidden={suppressTrigger}
          className={`post-card-menu-trigger${isOpen ? ' is-open' : ''}`}
          onPointerDown={(event) => {
            event.stopPropagation();
            if (showGestures) setGesturesArmed(true);
          }}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!isOpen) {
              if (showGestures) setGesturesArmed(true);
              onMenuOpen?.();
            }
            setOpen(true);
          }}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-label="More"
        >
          <DotsVerticalIcon className="post-card-menu-icon" aria-hidden />
        </button>

        {menuDrawer.mounted ? (
          <ActionDrawer
            open={isOpen}
            onClose={requestClose}
            onClosed={handleClosed}
            label={authorLabel}
            listAriaLabel={authorLabel}
            closeAriaLabel="Close"
            items={menuItems}
            {...(zIndex != null ? { zIndex } : {})}
          />
        ) : null}
        {blockDrawer.mounted ? (
          <ActionDrawer
            open={confirmBlock}
            stack="auto"
            onClose={() => {
              if (!blockPending) setConfirmBlock(false);
            }}
            onClosed={releaseBlock}
            label={
              blockConfirmCopy({
                accountId,
                profileName: authorProfile?.displayName,
              }).title
            }
            copy={authorLabel}
            closeAriaLabel="Close"
            {...(zIndex != null ? { zIndex } : {})}
          >
            <BlockConfirmPanel
              accountId={accountId}
              profileName={authorProfile?.displayName}
              pending={blockPending}
              onConfirm={() => void handleBlockToggle(true)}
              onCancel={() => setConfirmBlock(false)}
            />
          </ActionDrawer>
        ) : null}
        {deleteDrawer.mounted ? (
          <ActionDrawer
            open={confirmDelete}
            stack="auto"
            onClose={() => {
              if (!deletePending) setConfirmDelete(false);
            }}
            onClosed={releaseDelete}
            label={deleteConfirmTitle}
            copy={authorLabel}
            closeAriaLabel="Close"
            {...(zIndex != null ? { zIndex } : {})}
          >
            <OsActionDrawerConfirm
              body={deleteConfirmBody}
              confirmLabel={showRemove ? 'Remove' : 'Delete'}
              variant="danger"
              pending={deletePending}
              pendingLabel={showRemove ? 'Removing…' : 'Deleting…'}
              onConfirm={() => void handleDelete()}
              onCancel={() => setConfirmDelete(false)}
            />
          </ActionDrawer>
        ) : null}
        {muteDrawer.mounted ? (
          <ActionDrawer
            open={confirmMute}
            stack="auto"
            onClose={() => {
              if (!mutePending) setConfirmMute(false);
            }}
            onClosed={releaseMute}
            label={
              muteConfirmCopy({
                accountId,
                profileName: authorProfile?.displayName,
              }).title
            }
            copy={authorLabel}
            closeAriaLabel="Close"
            {...(zIndex != null ? { zIndex } : {})}
          >
            <MuteConfirmPanel
              accountId={accountId}
              profileName={authorProfile?.displayName}
              pending={mutePending}
              onConfirm={() => void handleMute(true)}
              onCancel={() => setConfirmMute(false)}
            />
          </ActionDrawer>
        ) : null}
      </div>
      {endorseSheet.mounted ? (
        <EndorseComposeSheet
          open={endorseOpen}
          pageAccountId={accountId}
          profileName={authorProfile?.displayName}
          avatarUrl={authorProfile?.avatarUrl}
          intent={viewerEndorsed ? 'auto' : 'create'}
          onOpenChange={(next) => {
            setEndorseOpen(next);
            if (!next) releaseEndorse();
          }}
          {...(zIndex != null ? { zIndex } : {})}
        />
      ) : null}
      {supportSheet.mounted ? (
        <ProfileSupportSheet
          open={supportOpen}
          pageAccountId={accountId}
          profileName={authorProfile?.displayName}
          onOpenChange={(next) => {
            setSupportOpen(next);
            if (!next) releaseSupport();
          }}
          {...(zIndex != null ? { zIndex } : {})}
        />
      ) : null}
    </>
  );
});

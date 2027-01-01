'use client';

import { plainCaughtFailure } from '@/lib/plain-caught-failure';
import {
  useCallback,
  useMemo,
  useState,
  type CSSProperties,
} from 'react';
import { useSlidingTabThumb } from '@/hooks/use-sliding-tab-thumb';
import {
  OsHugSheet,
  OsSurfaceRow,
  OsSurfaceRowList,
  UserCheckIcon,
  UserIcon,
  VolumeUpIcon,
  profileAvatarPriorityForIndex,
  useScrollLock,
} from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import {
  ActionDrawer,
  type ActionDrawerItem,
} from '@/components/ui/action-drawer';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useViewerBlock } from '@/hooks/use-viewer-block';
import { useViewerMute } from '@/hooks/use-viewer-mute';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { BLOCK_LIST_HINT, MUTE_LIST_HINT } from '@/lib/block-confirm-copy';
import { displayName, fallbackLabel } from '@/lib/profile-display';
import { portfolioPath } from '@/lib/overlay-routes';
import { SHEET_Z } from '@/lib/sheet-z';
import { txToastError, txToastSuccess } from '@/lib/transaction-toast-copy';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

interface MuteBlockListsSheetProps {
  open: boolean;
  onClose: () => void;
  pageMoodId?: string | null;
  panelStyle?: CSSProperties;
}

type ListKind = 'muted' | 'blocked';

/**
 * Manage muted (off-chain) and blocked (on-chain) accounts.
 * Hug sheet — content-sized when empty; same shell as storage / tokens.
 */
export function MuteBlockListsSheet({
  open,
  onClose,
  pageMoodId = null,
  panelStyle,
}: MuteBlockListsSheetProps) {
  const { setTxResult } = useAppTransactionFeedback();
  const { trackRef, thumbRef } = useSlidingTabThumb({ enabled: open });
  const {
    mutedAccountIds,
    updateMute,
    isMutePendingForTarget,
    muteSyncVersion,
  } = useViewerMute();
  const {
    blockedAccountIds,
    updateBlock,
    isBlockPendingForTarget,
    blockSyncVersion,
  } = useViewerBlock();
  const [closing, setClosing] = useState(false);
  const [kind, setKind] = useState<ListKind>('muted');
  const [rowMenuAccountId, setRowMenuAccountId] = useState<string | null>(null);

  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const handleClose = useCallback(() => {
    setClosing(true);
  }, []);

  const handleClosed = useCallback(() => {
    setClosing(false);
    onClose();
  }, [onClose]);

  const accounts = useMemo(() => {
    void muteSyncVersion;
    void blockSyncVersion;
    return kind === 'muted' ? mutedAccountIds : blockedAccountIds;
  }, [
    blockedAccountIds,
    blockSyncVersion,
    kind,
    muteSyncVersion,
    mutedAccountIds,
  ]);

  const profiles = usePostAuthorProfiles(accounts);

  const rowItems = useMemo<ActionDrawerItem[]>(() => {
    if (!rowMenuAccountId) return [];
    if (kind === 'muted') {
      return [
        {
          id: 'unmute',
          label: isMutePendingForTarget(rowMenuAccountId)
            ? 'Unmuting…'
            : 'Unmute',
          disabled: isMutePendingForTarget(rowMenuAccountId),
          leading: (
            <VolumeUpIcon className="os-action-drawer-icon" aria-hidden />
          ),
          onSelect: () => {
            void (async () => {
              try {
                await updateMute(rowMenuAccountId, false);
                setTxResult({
                  type: 'success',
                  msg: txToastSuccess.accountUnmuted,
                });
              } catch (error) {
                if (isWalletUserCancellation(error)) return;
                setTxResult({
                  type: 'error',
                  msg: plainCaughtFailure(txToastError.unmuteAccountFailed),
                });
              } finally {
                setRowMenuAccountId(null);
              }
            })();
          },
        },
        {
          id: 'view',
          label: 'View profile',
          leading: <UserIcon className="os-action-drawer-icon" aria-hidden />,
          href: portfolioPath(rowMenuAccountId),
          onSelect: () => setRowMenuAccountId(null),
        },
      ];
    }
    return [
      {
        id: 'unblock',
        label: isBlockPendingForTarget(rowMenuAccountId)
          ? 'Unblocking…'
          : 'Unblock',
        disabled: isBlockPendingForTarget(rowMenuAccountId),
        leading: (
          <UserCheckIcon className="os-action-drawer-icon" aria-hidden />
        ),
        onSelect: () => {
          void (async () => {
            try {
              await updateBlock(rowMenuAccountId, false);
            } catch (error) {
              if (isWalletUserCancellation(error)) return;
              setTxResult({
                type: 'error',
                msg: plainCaughtFailure(txToastError.unblockAccountFailed),
              });
            } finally {
              setRowMenuAccountId(null);
            }
          })();
        },
      },
      {
        id: 'view',
        label: 'View profile',
        leading: <UserIcon className="os-action-drawer-icon" aria-hidden />,
        href: portfolioPath(rowMenuAccountId),
        onSelect: () => setRowMenuAccountId(null),
      },
    ];
  }, [
    isBlockPendingForTarget,
    isMutePendingForTarget,
    kind,
    rowMenuAccountId,
    setTxResult,
    updateBlock,
    updateMute,
  ]);

  const rowMenuLabel = rowMenuAccountId
    ? displayName(rowMenuAccountId, profiles[rowMenuAccountId]?.displayName)
    : 'Account';

  return (
    <>
      <OsHugSheet
        open={sheetOpen}
        onClose={handleClose}
        onClosed={handleClosed}
        label="Muted and blocked"
        closeAriaLabel="Close muted and blocked"
        backdropLabel="Close muted and blocked"
        zIndex={SHEET_Z.list}
        panelClassName={`account-storage-panel os-sheet-cap-standard${pageMoodId ? ' account-storage-panel--page-mood' : ''}`}
        {...(panelStyle ? { panelStyle } : {})}
        titleId="mute-block-lists-title"
      >
        <div className="app-storage-sheet">
          <div
            ref={trackRef}
            className="app-storage-mode-toggle os-sliding-tab-track os-sliding-tab-track--chrome"
            role="tablist"
            aria-label="List"
            onKeyDown={(event) => {
              if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
                return;
              }
              event.preventDefault();
              setKind(event.key === 'ArrowRight' ? 'blocked' : 'muted');
            }}
          >
            <span
              ref={thumbRef}
              className="os-sliding-tab-thumb os-sliding-tab-thumb--animated"
              aria-hidden
            />
            <button
              type="button"
              role="tab"
              aria-selected={kind === 'muted'}
              tabIndex={kind === 'muted' ? 0 : -1}
              className={`app-storage-mode os-disabled-ink${kind === 'muted' ? ' is-active' : ''}`}
              onClick={() => setKind('muted')}
            >
              Muted
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={kind === 'blocked'}
              tabIndex={kind === 'blocked' ? 0 : -1}
              className={`app-storage-mode os-disabled-ink${kind === 'blocked' ? ' is-active' : ''}`}
              onClick={() => setKind('blocked')}
            >
              Blocked
            </button>
          </div>

          <p className="app-storage-hint app-storage-hint--compact">
            {kind === 'muted' ? MUTE_LIST_HINT : BLOCK_LIST_HINT}
          </p>

          {accounts.length === 0 ? (
            <p className="app-storage-meta">
              {kind === 'muted' ? 'No muted accounts.' : 'No blocked accounts.'}
            </p>
          ) : (
            <OsSurfaceRowList
              aria-label={
                kind === 'muted' ? 'Muted accounts' : 'Blocked accounts'
              }
            >
              {accounts.map((accountId, index) => {
                const profile = profiles[accountId];
                const name = displayName(accountId, profile?.displayName);
                const handle = fallbackLabel(accountId);
                return (
                  <OsSurfaceRow
                    key={accountId}
                    label={name}
                    description={name !== handle ? `@${handle}` : undefined}
                    leading={
                      <AccountAvatar
                        accountId={accountId}
                        kind={profile?.kind}
                        src={profile?.avatarUrl ?? undefined}
                        fallbackInitial={name.slice(0, 1)}
                        size="sm"
                        priority={profileAvatarPriorityForIndex(index)}
                      />
                    }
                    trailing="navigate"
                    onClick={() => setRowMenuAccountId(accountId)}
                  />
                );
              })}
            </OsSurfaceRowList>
          )}
        </div>
      </OsHugSheet>
      <ActionDrawer
        open={Boolean(rowMenuAccountId)}
        onClose={() => setRowMenuAccountId(null)}
        label={rowMenuLabel}
        items={rowItems}
      />
    </>
  );
}

'use client';

import { plainCaughtFailure } from '@/lib/plain-caught-failure';
import { useCallback, useEffect, useState } from 'react';
import {
  Divider,
  OsHugSheet,
  profileAvatarPriorityForIndex,
} from '@onsocial/ui';
import type { Notification } from '@onsocial/sdk';
import { ProfileSocialListRow } from '@/components/panels/profile-social-list-row';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useViewerStanding } from '@/hooks/use-viewer-standing';
import { formatDmDaySeparator } from '@/features/messages/dm-time';
import { accountIdsEqual } from '@/lib/account-match';
import { formatNotificationTime } from '@/lib/notification-display';
import { loadProfileListAccounts } from '@/lib/load-profile-list-accounts';
import {
  profileListAccountToStandingSummary,
  type ProfileListAccount,
} from '@/lib/profile-list-account';
import { SHEET_Z } from '@/lib/sheet-z';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

/** Skeleton until the batch lands; after a failed batch, the bare id row. */
function fallbackAccount(
  accountId: string,
  loaded: boolean
): ProfileListAccount {
  return {
    accountId,
    name: null,
    avatarUrl: null,
    standingCount: 0,
    standingWithCount: 0,
    mutualStandingCount: 0,
    endorsementsReceivedCount: 0,
    endorsementsGivenCount: 0,
    viewerStanding: false,
    theyStandWithViewer: false,
    targetEndorsedViewer: false,
    viewerEndorsed: false,
    rowHydrated: loaded,
  };
}

/**
 * Who stood the same day. Same person row as fans and likes.
 * A single stand never reaches this sheet.
 */
export function ActivityStandGroupSheet({
  items,
  onClose,
}: {
  items: Notification[] | null;
  onClose: () => void;
}) {
  const people = (items ?? []).filter((item) => item.actor?.trim());
  const day = people[0] ? formatDmDaySeparator(people[0].createdAt) : '';
  const open = people.length > 1;
  const { accountId: viewerAccountId, isConnected } = useAppWallet();
  const { setTxResult } = useAppTransactionFeedback();
  const { updateStanding, isStandingPendingForTarget } = useViewerStanding(
    'activity-stand-group'
  );
  const idsKey = people.map((item) => item.actor?.trim() ?? '').join('\n');
  const loadKey = `${viewerAccountId ?? ''}\n${idsKey}`;
  const [loadedRows, setLoadedRows] = useState<{
    key: string;
    rows: Record<string, ProfileListAccount>;
  } | null>(null);
  // Another group or viewer must not paint the previous batch as loaded.
  const hydrated = loadedRows?.key === loadKey ? loadedRows.rows : null;

  useEffect(() => {
    if (!open) return;
    const ids = idsKey.split('\n').filter(Boolean);
    let cancelled = false;
    void loadProfileListAccounts(ids, viewerAccountId ?? null)
      .then((rows) => {
        if (cancelled) return;
        const next: Record<string, ProfileListAccount> = {};
        for (const row of rows) next[row.accountId] = row;
        setLoadedRows({ key: loadKey, rows: next });
      })
      .catch(() => {
        if (!cancelled) setLoadedRows({ key: loadKey, rows: {} });
      });
    return () => {
      cancelled = true;
    };
  }, [idsKey, loadKey, open, viewerAccountId]);

  const handleUpdateStanding = useCallback(
    async (account: ProfileListAccount, shouldStand: boolean) => {
      try {
        await updateStanding(
          profileListAccountToStandingSummary(account),
          shouldStand
        );
        setLoadedRows((current) =>
          current
            ? {
                ...current,
                rows: {
                  ...current.rows,
                  [account.accountId]: {
                    ...(current.rows[account.accountId] ?? account),
                    viewerStanding: shouldStand,
                  },
                },
              }
            : current
        );
      } catch (cause) {
        if (!isWalletUserCancellation(cause)) {
          setTxResult({
            type: 'error',
            msg: plainCaughtFailure('Couldn’t update standing.'),
          });
        }
      }
    },
    [setTxResult, updateStanding]
  );

  return (
    <OsHugSheet
      open={open}
      onClose={onClose}
      label="Stood with you"
      {...(day ? { copy: day } : {})}
      closeAriaLabel="Close stands"
      backdropLabel="Close stands"
      zIndex={SHEET_Z.list}
      panelClassName="scarce-fans-sheet-panel os-sheet-cap-standard"
    >
      <div
        className="standing-list scarce-fans-standing"
        role="list"
        onClick={(event) => {
          const target = event.target;
          if (!(target instanceof Element)) return;
          if (target.closest('a.standing-row-hit')) onClose();
        }}
      >
        {people.map((item, index) => {
          const accountId = item.actor?.trim() ?? '';
          const account =
            hydrated?.[accountId] ??
            fallbackAccount(accountId, hydrated !== null);
          const when = formatNotificationTime(item.createdAt);
          const isSelf =
            Boolean(viewerAccountId) &&
            accountIdsEqual(viewerAccountId!, accountId);
          return (
            <div key={item.id} role="listitem">
              {index > 0 ? <Divider variant="item" /> : null}
              <ProfileSocialListRow
                account={account}
                density="person"
                standingTimeMode="never"
                avatarPriority={profileAvatarPriorityForIndex(index)}
                asideTime={
                  when.label
                    ? {
                        label: when.label,
                        description: when.title || when.label,
                      }
                    : null
                }
                viewerAccountId={viewerAccountId ?? null}
                canUpdateStanding={isConnected && !isSelf}
                isPending={isStandingPendingForTarget(accountId)}
                onUpdateStanding={(shouldStand) => {
                  void handleUpdateStanding(account, shouldStand);
                }}
              />
            </div>
          );
        })}
      </div>
    </OsHugSheet>
  );
}
